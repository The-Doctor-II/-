# Academic Assistant

Flutter client for the university regulations assistant. One project runs on Android and in the browser. Students chat with page citations. Admins upload, rename, replace, re-index, and delete regulation PDFs.

The app signs in with Supabase email and password, then calls the Express API with that access token. A user is an admin only when Supabase `app_metadata.role` is `admin`.

## Configure

Pass the publishable Supabase key, not the service-role key:

```bash
flutter run -d chrome ^
  flutter run -d chrome ^ --dart-define=SUPABASE_URL=https://YOUR-PROJECT.supabase.co ^ --dart-define=SUPABASE_ANON_KEY=YOUR_ANON_KEY ^ --dart-define=API_BASE_URL=http://localhost:3000
```

On an Android emulator the API on your computer is `http://10.0.2.2:3000`. Debug builds allow that cleartext address. A release build should use HTTPS.

```bash
flutter run ^
  --dart-define=SUPABASE_URL=https://YOUR-PROJECT.supabase.co ^
  --dart-define=SUPABASE_ANON_KEY=YOUR_ANON_KEY ^
  --dart-define=API_BASE_URL=http://10.0.2.2:3000
```

Start the API from `server/` before opening a chat. New accounts are students. Grant admin in the Supabase SQL editor:

```sql
update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'
where email = 'you@university.edu';
```

Sign out and back in after that change so the app receives a token with the new role.

## Screens

- Chat sends `{ message, sessionId }` to `POST /api/chat` and shows citation cards. Opening a card requests a short-lived PDF link.
- History lists sessions, opens one back into the chat, and deletes one.
- Profile switches Arabic and English, light and dark theme, clears history, and signs out.
- Regulations (admins) polls while a document status is `processing`.
