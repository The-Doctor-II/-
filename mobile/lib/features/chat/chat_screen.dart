import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/api_client.dart';
import '../../core/brand.dart';
import '../../core/feedback.dart';
import '../../l10n/app_localizations.dart';
import 'chat_controller.dart';
import 'models/citation.dart';
import 'widgets/chat_bubble.dart';
import 'widgets/chat_input.dart';
import 'widgets/follow_up_chips.dart';

class ChatScreen extends ConsumerStatefulWidget {
  const ChatScreen({super.key});

  @override
  ConsumerState<ChatScreen> createState() => _ChatScreenState();
}

class _ChatScreenState extends ConsumerState<ChatScreen> {
  final _scroll = ScrollController();

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  void _scrollToEnd() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!_scroll.hasClients) return;
      _scroll.animateTo(
        _scroll.position.maxScrollExtent,
        duration: const Duration(milliseconds: 250),
        curve: Curves.easeOut,
      );
    });
  }

  Future<void> _openCitation(Citation citation) async {
    try {
      final url = await ref.read(apiProvider).documentUrl(
            citation.documentId,
            page: citation.page,
          );
      final launched = await launchUrl(Uri.parse(url), webOnlyWindowName: '_blank');
      if (!launched && mounted) {
        showMessage(context, AppLocalizations.of(context).retry);
      }
    } on ApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final chat = ref.watch(chatControllerProvider);
    final controller = ref.read(chatControllerProvider.notifier);
    ref.listen(chatControllerProvider, (previous, next) {
      if (previous?.messages.length != next.messages.length || next.sending) {
        _scrollToEnd();
      }
    });

    final followUps = chat.messages.isEmpty ? const <String>[] : chat.messages.last.followUps;

    return Scaffold(
      appBar: AppBar(
        title: BrandTitle(l10n.appTitle),
        bottom: const PreferredSize(
          preferredSize: Size.fromHeight(3),
          child: SizedBox(
            height: 3,
            width: double.infinity,
            child: DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(colors: [Color(0xFF1F9D55), Color(0xFF0065A1)]),
              ),
            ),
          ),
        ),
        actions: [
          IconButton(
            tooltip: l10n.newChat,
            onPressed: chat.sending ? null : controller.newChat,
            icon: const Icon(Icons.add_comment_outlined),
          ),
        ],
      ),
      body: Column(
        children: [
          Expanded(
            child: chat.loading
                ? const Center(child: CircularProgressIndicator())
                : chat.messages.isEmpty
                    ? _EmptyChat(
                        onExample: controller.send,
                        enabled: !chat.sending,
                      )
                    : ListView.builder(
                        controller: _scroll,
                        padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                        itemCount: chat.messages.length + (chat.sending ? 1 : 0),
                        itemBuilder: (context, index) {
                          if (index == chat.messages.length) {
                            return const _Thinking();
                          }
                          final message = chat.messages[index];
                          return ChatBubble(
                            message: message,
                            onOpenCitation: (_, citationIndex) {
                              _openCitation(message.citations[citationIndex]);
                            },
                          );
                        },
                      ),
          ),
          if (chat.error != null)
            MaterialBanner(
              content: Text(chat.error!),
              actions: [
                if (chat.messages.isNotEmpty && chat.messages.last.isUser)
                  TextButton(
                    onPressed: chat.sending ? null : controller.retryLast,
                    child: Text(l10n.retry),
                  ),
                TextButton(
                  onPressed: controller.dismissError,
                  child: Text(l10n.cancel),
                ),
              ],
            ),
          FollowUpChips(
            questions: chat.sending ? const [] : followUps,
            onSelected: controller.send,
          ),
          ChatInput(enabled: !chat.sending && !chat.loading, onSend: controller.send),
        ],
      ),
    );
  }
}

class _EmptyChat extends StatelessWidget {
  const _EmptyChat({required this.onExample, required this.enabled});

  final ValueChanged<String> onExample;
  final bool enabled;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final examples = [l10n.example1, l10n.example2, l10n.example3, l10n.example4];
    final theme = Theme.of(context);
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(20),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 760),
          child: Column(
            children: [
              const IconTile(Icons.school_outlined, size: 64),
              const SizedBox(height: 16),
              Text(
                l10n.greeting,
                textAlign: TextAlign.center,
                style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 24),
              LayoutBuilder(
                builder: (context, box) {
                  final width = box.maxWidth >= 560 ? (box.maxWidth - 12) / 2 : box.maxWidth;
                  return Wrap(
                    spacing: 12,
                    runSpacing: 12,
                    children: [
                      for (final example in examples)
                        SizedBox(
                          width: width,
                          child: DecoratedBox(
                            decoration: BoxDecoration(
                              borderRadius: BorderRadius.circular(16),
                              boxShadow: aauShadow,
                            ),
                            child: Card(
                              margin: EdgeInsets.zero,
                              elevation: 0,
                              clipBehavior: Clip.antiAlias,
                              child: ListTile(
                                enabled: enabled,
                                contentPadding: const EdgeInsets.all(12),
                                leading: const IconTile(Icons.help_outline),
                                title: Text(example, style: theme.textTheme.bodyMedium),
                                onTap: () => onExample(example),
                              ),
                            ),
                          ),
                        ),
                    ],
                  );
                },
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _Thinking extends StatelessWidget {
  const _Thinking();

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Row(
        children: [
          const SizedBox(
            width: 16,
            height: 16,
            child: CircularProgressIndicator(strokeWidth: 2),
          ),
          const SizedBox(width: 12),
          Flexible(child: Text(l10n.thinking)),
        ],
      ),
    );
  }
}
