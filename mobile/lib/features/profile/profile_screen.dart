import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../core/api_client.dart';
import '../../core/feedback.dart';
import '../../core/role.dart';
import '../../l10n/app_localizations.dart';
import '../chat/chat_controller.dart';
import '../history/history_controller.dart';
import '../settings/preference_pickers.dart';
import '../auth/auth_controller.dart';

class ProfileScreen extends ConsumerWidget {
  const ProfileScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final user = ref.watch(sessionUserProvider);
    final role = roleFromMetadata(user?.appMetadata);
    final isAdmin = role == 'admin';

    return Scaffold(
      appBar: AppBar(title: Text(l10n.profile)),
      body: ListView(
        padding: const EdgeInsets.all(24),
        children: [
          Text(user?.email ?? l10n.dash, style: Theme.of(context).textTheme.titleLarge),
          const SizedBox(height: 8),
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: Chip(
              avatar: Icon(isAdmin ? Icons.admin_panel_settings_outlined : Icons.school_outlined),
              label: Text('${l10n.role}: ${isAdmin ? l10n.roleAdmin : l10n.roleStudent}'),
            ),
          ),
          const SizedBox(height: 24),
          Text(l10n.language, style: Theme.of(context).textTheme.titleSmall),
          const SizedBox(height: 8),
          const LanguagePicker(),
          const SizedBox(height: 24),
          Text(l10n.theme, style: Theme.of(context).textTheme.titleSmall),
          const SizedBox(height: 8),
          const ThemePicker(),
          const SizedBox(height: 32),
          OutlinedButton.icon(
            onPressed: () async {
              final ok = await confirm(
                context,
                title: l10n.clearHistoryTitle,
                body: l10n.clearHistoryBody,
                confirmLabel: l10n.delete,
                cancelLabel: l10n.cancel,
                destructive: true,
              );
              if (!ok) return;
              try {
                await ref.read(apiProvider).deleteAllSessions();
                ref.read(chatControllerProvider.notifier).newChat();
                ref.read(historyControllerProvider.notifier).clear();
              } on ApiException catch (error) {
                if (context.mounted) showMessage(context, error.message);
              }
            },
            icon: const Icon(Icons.delete_sweep_outlined),
            label: Text(l10n.clearHistory),
          ),
          const SizedBox(height: 12),
          FilledButton.icon(
            onPressed: () => Supabase.instance.client.auth.signOut(),
            icon: const Icon(Icons.logout),
            label: Text(l10n.signOut),
          ),
        ],
      ),
    );
  }
}
