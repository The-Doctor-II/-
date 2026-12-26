/// Role is stored in Supabase `app_metadata` and is not writable by the client.
/// A missing role is treated as a student, matching the API.
String roleFromMetadata(Map<String, dynamic>? appMetadata) {
  final role = appMetadata?['role'];
  if (role is String && role.isNotEmpty) return role;
  return 'student';
}
