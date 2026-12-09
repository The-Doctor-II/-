-- Supabase no longer grants new tables in the `public` schema to the API roles automatically
-- (new projects from 2026-05-30, existing projects from 2026-10-30). Without these grants the
-- server fails with:  permission denied for table documents  [42501]
--
-- Only the Express server touches these tables (with the service_role key); the Flutter app goes
-- through the API. So service_role is the only role that needs access. Do NOT grant to `anon`.

grant select, insert, update, delete on table
  public.documents,
  public.document_chunks,
  public.chat_sessions,
  public.chat_messages
to service_role;

-- rpc("match_document_chunks", ...) is a function call, which needs its own grant
grant execute on function public.match_document_chunks(vector, int, float) to service_role;

-- Any table you create later gets the same access automatically
alter default privileges for role postgres in schema public
  grant select, insert, update, delete on tables to service_role;

-- To verify (you should see 4 tables x 4 privileges for service_role):
--   select table_name, privilege_type from information_schema.table_privileges
--   where table_schema = 'public' and grantee = 'service_role'
--     and table_name in ('documents','document_chunks','chat_sessions','chat_messages')
--   order by 1, 2;
