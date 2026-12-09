import { createClient } from "@supabase/supabase-js";
import { config } from "../config";

// Service-role client: server only, never ship this key to the app.
export const supabase = createClient(
  config.SUPABASE_URL,
  config.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } }
);
