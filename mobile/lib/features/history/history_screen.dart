import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api_client.dart';
import '../../core/feedback.dart';
import '../../core/format.dart';
import '../../l10n/app_localizations.dart';
import '../chat/chat_controller.dart';
import 'history_controller.dart';

class HistoryScreen extends ConsumerStatefulWidget {
  const HistoryScreen({super.key});

  @override
  ConsumerState<HistoryScreen> createState() => _HistoryScreenState();
}

class _HistoryScreenState extends ConsumerState<HistoryScreen> {
  @override
  void initState() {
    super.initState();
    Future.microtask(() => ref.read(historyControllerProvider.notifier).refresh());
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final history = ref.watch(historyControllerProvider);
    final controller = ref.read(historyControllerProvider.notifier);
    final locale = Localizations.localeOf(context).languageCode;

    return Scaffold(
      appBar: AppBar(title: Text(l10n.history)),
      body: RefreshIndicator(
        onRefresh: controller.refresh,
        child: history.loading && history.sessions.isEmpty
            ? const Center(child: CircularProgressIndicator())
            : history.sessions.isEmpty
                ? ListView(
                    children: [
                      const SizedBox(height: 80),
                      if (history.error != null)
                        _ErrorPane(message: history.error!, onRetry: controller.refresh)
                      else
                        Center(child: Text(l10n.emptyHistory)),
                    ],
                  )
                : ListView.separated(
                    itemCount: history.sessions.length + 1,
                    separatorBuilder: (_, _) => const Divider(height: 1),
                    itemBuilder: (context, index) {
                      if (index == history.sessions.length) {
                        if (history.error != null) {
                          return _ErrorPane(message: history.error!, onRetry: controller.refresh);
                        }
                        if (!history.hasMore) return const SizedBox(height: 24);
                        return Padding(
                          padding: const EdgeInsets.all(16),
                          child: OutlinedButton(
                            onPressed: history.loadingMore ? null : controller.loadMore,
                            child: history.loadingMore
                                ? const SizedBox(
                                    width: 18,
                                    height: 18,
                                    child: CircularProgressIndicator(strokeWidth: 2),
                                  )
                                : Text(l10n.loadMore),
                          ),
                        );
                      }
                      final session = history.sessions[index];
                      final title = (session.title ?? '').trim();
                      return ListTile(
                        title: Text(title.isEmpty ? l10n.dash : title),
                        subtitle: Text(formatStamp(session.updatedAt, locale)),
                        onTap: () async {
                          await ref
                              .read(chatControllerProvider.notifier)
                              .openSession(session.id);
                          if (context.mounted) context.go('/chat');
                        },
                        trailing: IconButton(
                          tooltip: l10n.delete,
                          icon: const Icon(Icons.delete_outline),
                          onPressed: () async {
                            final ok = await confirm(
                              context,
                              title: l10n.deleteSessionTitle,
                              body: l10n.deleteSessionBody,
                              confirmLabel: l10n.delete,
                              cancelLabel: l10n.cancel,
                              destructive: true,
                            );
                            if (!ok) return;
                            try {
                              await controller.delete(session.id);
                              ref.read(chatControllerProvider.notifier).forgetIf(session.id);
                            } on ApiException catch (error) {
                              if (context.mounted) showMessage(context, error.message);
                            }
                          },
                        ),
                      );
                    },
                  ),
      ),
    );
  }
}

class _ErrorPane extends StatelessWidget {
  const _ErrorPane({required this.message, required this.onRetry});

  final String message;
  final Future<void> Function() onRetry;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return Padding(
      padding: const EdgeInsets.all(24),
      child: Column(
        children: [
          Text(message, textAlign: TextAlign.center),
          const SizedBox(height: 8),
          TextButton(onPressed: onRetry, child: Text(l10n.retry)),
        ],
      ),
    );
  }
}
