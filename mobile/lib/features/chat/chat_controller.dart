import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import 'models/message.dart';

class ChatState {
  const ChatState({
    this.sessionId,
    this.messages = const [],
    this.sending = false,
    this.loading = false,
    this.error,
  });

  final String? sessionId;
  final List<ChatMessage> messages;
  final bool sending;
  final bool loading;
  final String? error;

  ChatState copyWith({
    String? sessionId,
    bool clearSession = false,
    List<ChatMessage>? messages,
    bool? sending,
    bool? loading,
    String? error,
    bool clearError = false,
  }) {
    return ChatState(
      sessionId: clearSession ? null : (sessionId ?? this.sessionId),
      messages: messages ?? this.messages,
      sending: sending ?? this.sending,
      loading: loading ?? this.loading,
      error: clearError ? null : (error ?? this.error),
    );
  }
}

class ChatController extends Notifier<ChatState> {
  @override
  ChatState build() => const ChatState();

  Future<void> send(String text) async {
    final trimmed = text.trim();
    if (trimmed.isEmpty || state.sending || state.loading) return;

    final history = [
      for (final message in state.messages)
        message.followUps.isEmpty
            ? message
            : ChatMessage(
                id: message.id,
                role: message.role,
                content: message.content,
                citations: message.citations,
                createdAt: message.createdAt,
              ),
      ChatMessage(role: 'user', content: trimmed),
    ];
    final sessionId = state.sessionId;
    state = state.copyWith(messages: history, sending: true, clearError: true);

    try {
      final reply = await ref.read(apiProvider).sendMessage(
            message: trimmed,
            sessionId: sessionId,
          );
      state = state.copyWith(
        sessionId: reply.sessionId,
        sending: false,
        messages: [
          ...state.messages,
          ChatMessage(
            role: 'assistant',
            content: reply.answer,
            citations: reply.grounded ? reply.citations : const [],
            followUps: reply.followUps,
          ),
        ],
      );
    } on ApiException catch (error) {
      state = state.copyWith(sending: false, error: error.message);
    }
  }

  Future<void> retryLast() async {
    if (state.sending || state.messages.isEmpty) return;
    final last = state.messages.last;
    if (!last.isUser) return;
    final text = last.content;
    state = state.copyWith(
      messages: state.messages.sublist(0, state.messages.length - 1),
      clearError: true,
    );
    await send(text);
  }

  Future<void> openSession(String id) async {
    state = const ChatState(loading: true);
    try {
      final detail = await ref.read(apiProvider).getSession(id);
      state = ChatState(sessionId: detail.session.id, messages: detail.messages);
    } on ApiException catch (error) {
      state = ChatState(error: error.message);
    }
  }

  void newChat() => state = const ChatState();

  void dismissError() => state = state.copyWith(clearError: true);

  void forgetIf(String id) {
    if (state.sessionId == id) state = const ChatState();
  }
}

final chatControllerProvider =
    NotifierProvider<ChatController, ChatState>(ChatController.new);
