import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL;
const chave = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export const chaveSessaoSupabase = url ? `bovitrack-supabase-${new URL(url).host}` : null;
export const supabase = url && chave ? createClient(url, chave, {
  auth: {
    storageKey: chaveSessaoSupabase,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: "pkce",
  },
}) : null;
