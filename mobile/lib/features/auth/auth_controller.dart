import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../core/config.dart';
import '../../core/role.dart';

class AuthFormState {
  const AuthFormState({
    this.loading = false,
    this.error,
    this.confirmEmail = false,
  });

  final bool loading;
  final String? error;
  final bool confirmEmail;
}

class AuthController extends Notifier<AuthFormState> {
  @override
  AuthFormState build() => const AuthFormState();

  void reset() => state = const AuthFormState();

  Future<void> signIn(String email, String password) async {
    state = const AuthFormState(loading: true);
    try {
      await Supabase.instance.client.auth.signInWithPassword(
        email: email.trim(),
        password: password,
      );
      state = const AuthFormState();
    } on AuthException catch (error) {
      state = AuthFormState(error: error.message);
    } catch (error) {
      state = AuthFormState(error: error.toString());
    }
  }

  Future<void> signUp(String email, String password) async {
    state = const AuthFormState(loading: true);
    try {
      final response = await Supabase.instance.client.auth.signUp(
        email: email.trim(),
        password: password,
      );
      state = AuthFormState(confirmEmail: response.session == null);
    } on AuthException catch (error) {
      state = AuthFormState(error: error.message);
    } catch (error) {
      state = AuthFormState(error: error.toString());
    }
  }
}

final authControllerProvider =
    NotifierProvider<AuthController, AuthFormState>(AuthController.new);

class SessionUser extends Notifier<User?> {
  @override
  User? build() {
    if (!AppConfig.isConfigured) return null;
    final subscription =
        Supabase.instance.client.auth.onAuthStateChange.listen((event) {
      state = event.session?.user;
    });
    ref.onDispose(subscription.cancel);
    return Supabase.instance.client.auth.currentUser;
  }
}

final sessionUserProvider =
    NotifierProvider<SessionUser, User?>(SessionUser.new);

final isAdminProvider = Provider<bool>((ref) {
  final user = ref.watch(sessionUserProvider);
  return roleFromMetadata(user?.appMetadata) == 'admin';
});

class AuthRefresh extends ChangeNotifier {
  AuthRefresh() {
    _subscription =
        Supabase.instance.client.auth.onAuthStateChange.listen((_) {
      notifyListeners();
    });
  }

  late final StreamSubscription<AuthState> _subscription;

  @override
  void dispose() {
    _subscription.cancel();
    super.dispose();
  }
}

final authRefreshProvider = Provider<AuthRefresh>((ref) {
  final refresh = AuthRefresh();
  ref.onDispose(refresh.dispose);
  return refresh;
});
