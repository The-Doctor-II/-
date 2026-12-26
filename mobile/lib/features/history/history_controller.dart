import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../chat/models/records.dart';

class HistoryState {
  const HistoryState({
    this.sessions = const [],
    this.nextBefore,
    this.loading = false,
    this.loadingMore = false,
    this.error,
  });

  final List<ChatSessionSummary> sessions;
  final String? nextBefore;
  final bool loading;
  final bool loadingMore;
  final String? error;

  bool get hasMore => nextBefore != null;

  HistoryState copyWith({
    List<ChatSessionSummary>? sessions,
    String? nextBefore,
    bool clearCursor = false,
    bool? loading,
    bool? loadingMore,
    String? error,
    bool clearError = false,
  }) {
    return HistoryState(
      sessions: sessions ?? this.sessions,
      nextBefore: clearCursor ? null : (nextBefore ?? this.nextBefore),
      loading: loading ?? this.loading,
      loadingMore: loadingMore ?? this.loadingMore,
      error: clearError ? null : (error ?? this.error),
    );
  }
}

class HistoryController extends Notifier<HistoryState> {
  @override
  HistoryState build() => const HistoryState(loading: true);

  Future<void> refresh() async {
    state = state.copyWith(loading: true, clearError: true);
    try {
      final page = await ref.read(apiProvider).listSessions();
      state = HistoryState(sessions: page.sessions, nextBefore: page.nextBefore);
    } on ApiException catch (error) {
      state = state.copyWith(loading: false, error: error.message);
    }
  }

  Future<void> loadMore() async {
    final cursor = state.nextBefore;
    if (cursor == null || state.loadingMore || state.loading) return;
    state = state.copyWith(loadingMore: true, clearError: true);
    try {
      final page = await ref.read(apiProvider).listSessions(before: cursor);
      state = state.copyWith(
        loadingMore: false,
        sessions: [...state.sessions, ...page.sessions],
        nextBefore: page.nextBefore,
        clearCursor: page.nextBefore == null,
      );
    } on ApiException catch (error) {
      state = state.copyWith(loadingMore: false, error: error.message);
    }
  }

  Future<void> delete(String id) async {
    await ref.read(apiProvider).deleteSession(id);
    state = state.copyWith(
      sessions: [for (final item in state.sessions) if (item.id != id) item],
    );
  }

  void clear() => state = const HistoryState();
}

final historyControllerProvider =
    NotifierProvider<HistoryController, HistoryState>(HistoryController.new);
