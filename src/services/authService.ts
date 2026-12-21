import type { User } from '@supabase/supabase-js';
import {
  isSupabaseConfigured,
  requireSupabase,
  supabase,
  supabaseAnonKey,
  supabaseUrl,
} from '../lib/supabase';

export const ADMIN_EMAIL = 'phucba2007@gmail.com';

export interface AuthUser {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  avatarUrl?: string;
}

function isUserEmailVerified(user: User): boolean {
  if (user.email_confirmed_at) return true;
  const metaVerified = user.user_metadata?.email_verified;
  return metaVerified === true || metaVerified === 'true';
}

export function mapSupabaseUser(user: User | null): AuthUser | null {
  if (!user) return null;
  const email = (user.email || '').trim();
  const metaName =
    typeof user.user_metadata?.full_name === 'string'
      ? user.user_metadata.full_name
      : typeof user.user_metadata?.name === 'string'
      ? user.user_metadata.name
      : '';
  const displayName =
    metaName.trim() || (email ? email.split('@')[0] : '') || 'Thành viên';

  return {
    uid: user.id,
    email,
    displayName: displayName.slice(0, 80),
    emailVerified: isUserEmailVerified(user),
    avatarUrl:
      typeof user.user_metadata?.avatar_url === 'string'
        ? user.user_metadata.avatar_url
        : undefined,
  };
}

export function subscribeAuthState(onChange: (user: AuthUser | null) => void): () => void {
  if (!isSupabaseConfigured || !supabase) {
    onChange(null);
    return () => {};
  }

  let active = true;

  void supabase.auth
    .getSession()
    .then(({ data }) => {
      if (!active) return;
      onChange(mapSupabaseUser(data.session?.user ?? null));
    })
    .catch(() => {
      if (active) onChange(null);
    });

  const {
    data: { subscription },
  } = supabase.auth.onAuthStateChange((_event, session) => {
    if (!active) return;
    onChange(mapSupabaseUser(session?.user ?? null));
  });

  return () => {
    active = false;
    subscription.unsubscribe();
  };
}

export async function signInWithGoogleOAuth(): Promise<void> {
  const client = requireSupabase();

  if (supabaseUrl && supabaseAnonKey) {
    try {
      const resp = await fetch(`${supabaseUrl}/auth/v1/settings`, {
        headers: { apikey: supabaseAnonKey },
      });
      if (resp.ok) {
        const settings = (await resp.json()) as {
          external?: Record<string, boolean>;
        };
        if (settings?.external && settings.external.google === false) {
          throw new Error(
            'GOOGLE_PROVIDER_DISABLED: Unsupported provider: provider is not enabled'
          );
        }
      }
    } catch (checkErr) {
      if (
        checkErr instanceof Error &&
        checkErr.message.includes('GOOGLE_PROVIDER_DISABLED')
      ) {
        throw checkErr;
      }
      // If settings pre-check fails due to network/CORS, fall through to standard OAuth
    }
  }

  const redirectTo =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : undefined;

  const { error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo,
      queryParams: {
        prompt: 'select_account',
      },
    },
  });

  if (error) {
    throw error;
  }
}

export async function signOutCurrentUser(): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) {
    throw error;
  }
}

export async function checkIsAdminUser(user: AuthUser | null): Promise<boolean> {
  if (!user || !user.emailVerified) return false;
  if (user.email.toLowerCase() === ADMIN_EMAIL) {
    return true;
  }
  if (!supabase) return false;

  const { data, error } = await supabase
    .from('admin_users')
    .select('user_id')
    .eq('user_id', user.uid)
    .maybeSingle();

  if (error) return false;
  return Boolean(data);
}
