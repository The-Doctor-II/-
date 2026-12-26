import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'config.dart';
import 'role.dart';

const _sessionKey = 'university-assistant-auth';

/// Android keeps the Supabase session in encrypted storage.
/// Web uses shared preferences, which lands in the browser's local storage.
class SecureSessionStorage extends LocalStorage {
  SecureSessionStorage({required this.persistSessionKey});

  final String persistSessionKey;
  final FlutterSecureStorage _storage = const FlutterSecureStorage();

  @override
  Future<void> initialize() async {}

  @override
  Future<String?> accessToken() => _storage.read(key: persistSessionKey);

  @override
  Future<bool> hasAccessToken() async =>
      await _storage.read(key: persistSessionKey) != null;

  @override
  Future<void> persistSession(String persistSessionString) {
    return _storage.write(key: persistSessionKey, value: persistSessionString);
  }

  @override
  Future<void> removePersistedSession() {
    return _storage.delete(key: persistSessionKey);
  }
}

Future<void> initSupabase() {
  return Supabase.initialize(
    url: AppConfig.supabaseUrl,
    anonKey: AppConfig.supabaseAnonKey,
    authOptions: FlutterAuthClientOptions(
      localStorage: kIsWeb
          ? SharedPreferencesLocalStorage(persistSessionKey: _sessionKey)
          : SecureSessionStorage(persistSessionKey: _sessionKey),
    ),
  );
}

String? currentAccessToken() =>
    Supabase.instance.client.auth.currentSession?.accessToken;

bool get hasSupabaseSession =>
    Supabase.instance.client.auth.currentSession != null;

bool get isCurrentUserAdmin =>
    roleFromMetadata(Supabase.instance.client.auth.currentUser?.appMetadata) ==
    'admin';

Future<void> signOutFromExpiredSession() async {
  final auth = Supabase.instance.client.auth;
  if (auth.currentSession == null) return;
  await auth.signOut();
}
