import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'core/config.dart';
import 'core/supabase_client.dart';
import 'features/admin/documents_screen.dart';
import 'features/auth/auth_controller.dart';
import 'features/auth/login_screen.dart';
import 'features/auth/setup_screen.dart';
import 'features/chat/chat_screen.dart';
import 'features/history/history_screen.dart';
import 'features/profile/profile_screen.dart';
import 'shell/home_shell.dart';

final routerProvider = Provider<GoRouter>((ref) {
  final refresh = AppConfig.isConfigured ? ref.watch(authRefreshProvider) : null;
  final router = GoRouter(
    initialLocation: '/chat',
    refreshListenable: refresh,
    redirect: (context, state) {
      final location = state.matchedLocation;
      if (!AppConfig.isConfigured) {
        return location == '/setup' ? null : '/setup';
      }
      final onLogin = location == '/login';
      if (!hasSupabaseSession) return onLogin ? null : '/login';
      if (onLogin || location == '/setup') return '/chat';
      if (location.startsWith('/admin') && !isCurrentUserAdmin) return '/chat';
      return null;
    },
    routes: [
      GoRoute(
        path: '/setup',
        builder: (context, state) => const SetupScreen(),
      ),
      GoRoute(
        path: '/login',
        builder: (context, state) => const LoginScreen(),
      ),
      ShellRoute(
        builder: (context, state, child) => HomeShell(child: child),
        routes: [
          GoRoute(
            path: '/chat',
            builder: (context, state) => const ChatScreen(),
          ),
          GoRoute(
            path: '/history',
            builder: (context, state) => const HistoryScreen(),
          ),
          GoRoute(
            path: '/profile',
            builder: (context, state) => const ProfileScreen(),
          ),
          GoRoute(
            path: '/admin',
            builder: (context, state) => const DocumentsScreen(),
          ),
        ],
      ),
    ],
  );
  ref.onDispose(router.dispose);
  return router;
});
