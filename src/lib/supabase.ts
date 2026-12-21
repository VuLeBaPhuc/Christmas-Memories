import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const rawUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '';
const rawAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || '';

export const supabaseUrl = rawUrl.replace(/\/+$/, '');
export const supabaseAnonKey = rawAnonKey;

export const isSupabaseConfigured = Boolean(
  rawUrl &&
    rawAnonKey &&
    rawUrl.startsWith('http') &&
    !rawUrl.includes('YOUR_SUPABASE') &&
    !rawAnonKey.includes('YOUR_SUPABASE')
);

let clientInstance: SupabaseClient | null = null;

if (isSupabaseConfigured) {
  clientInstance = createClient(rawUrl, rawAnonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
    realtime: {
      params: {
        eventsPerSecond: 15,
      },
    },
  });
}

export const supabase: SupabaseClient | null = clientInstance;

export function requireSupabase(): SupabaseClient {
  if (!supabase) {
    throw new Error(
      'SUPABASE_NOT_CONFIGURED: Vui lòng cấu hình VITE_SUPABASE_URL và VITE_SUPABASE_ANON_KEY trong biến môi trường.'
    );
  }
  return supabase;
}
