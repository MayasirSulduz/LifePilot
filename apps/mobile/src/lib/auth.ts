import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';
import { rawRequest, setAuthToken, ApiError } from './api';
import { getSecret, setSecret } from './storage';
import { create } from 'zustand';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
export const supabaseConfigured = Boolean(supabaseUrl && supabaseKey);
const isWebServer = Platform.OS === 'web' && typeof window === 'undefined';
export const supabase: SupabaseClient | null = supabaseConfigured && !isWebServer
  ? createClient(supabaseUrl!, supabaseKey!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        storage: {
          getItem: (key) => getSecret(`supabase.${key}`),
          setItem: (key, value) => setSecret(`supabase.${key}`, value),
          removeItem: (key) => setSecret(`supabase.${key}`, null),
        },
      },
    })
  : null;

export interface StoredAuth { token: string; userId: string; name: string | null; email: string | null; mode: 'dev' | 'supabase'; }
interface AuthState {
  hydrated: boolean;
  token: string | null;
  userId: string | null;
  name: string | null;
  email: string | null;
  mode: 'dev' | 'supabase';
  setSession: (session: StoredAuth) => Promise<void>;
  signOut: () => Promise<void>;
  hydrate: () => Promise<void>;
}
export const useAuthStore = create<AuthState>((set, get) => ({
  hydrated: false, token: null, userId: null, name: null, email: null, mode: supabaseConfigured ? 'supabase' : 'dev',
  setSession: async (session) => {
    setAuthToken(session.token);
    await setSecret('session', JSON.stringify(session));
    set({ token: session.token, userId: session.userId, name: session.name, email: session.email, mode: session.mode, hydrated: true });
  },
  signOut: async () => {
    const token = get().token;
    if (token) {
      try { await rawRequest('/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
    }
    if (supabase) { try { await supabase.auth.signOut(); } catch { /* ignore */ } }
    setAuthToken(null);
    await setSecret('session', null);
    await setSecret('supabase.access-token', null);
    await setSecret('supabase.refresh-token', null);
    set({ token: null, userId: null, name: null, email: null, mode: supabaseConfigured ? 'supabase' : 'dev', hydrated: true });
  },
  hydrate: async () => {
    const stored = await getSecret('session');
    if (stored) {
      try {
        const session = JSON.parse(stored) as StoredAuth;
        if (session.mode === 'dev' && supabaseConfigured) {
          setAuthToken(null);
          await setSecret('session', null);
          set({ token: null, userId: null, name: null, email: null, mode: 'supabase', hydrated: true });
          return;
        }
        let token = session.token;
        if (session.mode === 'supabase') {
          const { data, error } = supabase ? await supabase.auth.getSession() : { data: { session: null }, error: new Error('Supabase is unavailable') };
          if (error || !data.session) {
            setAuthToken(null);
            await setSecret('session', null);
            set({ token: null, userId: null, name: null, email: null, mode: 'supabase', hydrated: true });
            return;
          }
          token = data.session.access_token;
        }
        setAuthToken(token);
        set({ token, userId: session.userId, name: session.name, email: session.email, mode: session.mode, hydrated: true });
        return;
      } catch { await setSecret('session', null); }
    }
    set({ hydrated: true });
  },
}));

// async function finishAuth(token: string, mode: 'dev' | 'supabase', fallback: { name?: string | null; email?: string | null } = {}) {
//   setAuthToken(token);
//   const session = await rawRequest<{ data: { profile: { displayName: string; userId: string }; user?: { email?: string | null } } }>('/auth/session');
//   const merged: StoredAuth = { token, userId: session.data.profile.userId, name: session.data.profile.displayName ?? fallback.name ?? null, email: fallback.email ?? null, mode };
//   await useAuthStore.getState().setSession(merged);
//   return merged;
// }

// export async function devLogin(input: { name: string; email?: string }): Promise<StoredAuth> {
//   const res = await rawRequest<{ data: { token: string; userId: string; name: string | null; email: string | null } }>('/auth/dev-login', { method: 'POST', body: { name: input.name.trim() || 'Pilot', email: input.email?.trim() || undefined }, token: null });
//   return finishAuth(res.data.token, 'dev', { name: res.data.name, email: res.data.email });
// }

export async function signInWithEmail(email: string, password: string): Promise<StoredAuth> {
  if (!supabase) return devLogin({ name: email.split('@')[0] || 'Pilot', email });
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.session) throw new ApiError(401, 'INVALID_CREDENTIALS', error?.message ?? 'Could not sign in.');
  return finishAuth(data.session.access_token, 'supabase', { email });
}

export async function signUpWithEmail(name: string, email: string, password: string): Promise<{ session: StoredAuth | null; needsVerification: boolean }> {
  if (!supabase) return { session: await devLogin({ name, email }), needsVerification: false };
  const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { full_name: name } } });
  if (error) throw new ApiError(400, 'SIGNUP_FAILED', error.message);
  if (!data.session) return { session: null, needsVerification: true };
  const session = await finishAuth(data.session.access_token, 'supabase', { name, email });
  try { await rawRequest('/profile', { method: 'PATCH', body: { displayName: name } }); } catch { /* ignore */ }
  return { session, needsVerification: false };
}

export async function sendPasswordReset(email: string): Promise<void> {
  if (!supabase) return;
  const redirectTo = Platform.OS === 'web' && typeof window !== 'undefined'
    ? `${window.location.origin}/reset`
    : undefined;
  const { error } = await supabase.auth.resetPasswordForEmail(email, redirectTo ? { redirectTo } : undefined);
  if (error) throw new ApiError(400, 'RESET_FAILED', error.message);
}

export async function handleSupabaseRedirect(url: string): Promise<'recovery' | 'signup' | null> {
  if (!supabase) return null;
  const parsed = new URL(url);
  const hash = new URLSearchParams(parsed.hash.replace(/^#/, ''));
  const type = hash.get('type') ?? parsed.searchParams.get('type');
  const code = parsed.searchParams.get('code');
  let session: Awaited<ReturnType<typeof supabase.auth.getSession>>['data']['session'] = null;

  if (code) {
    const result = await supabase.auth.exchangeCodeForSession(code);
    if (result.error || !result.data.session) throw new ApiError(400, 'AUTH_CALLBACK_FAILED', result.error?.message ?? 'Could not complete the email link.');
    session = result.data.session;
  } else {
    const accessToken = hash.get('access_token') ?? parsed.searchParams.get('access_token');
    const refreshToken = hash.get('refresh_token') ?? parsed.searchParams.get('refresh_token');
    if (accessToken && refreshToken) {
      const result = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
      if (result.error || !result.data.session) throw new ApiError(400, 'AUTH_CALLBACK_FAILED', result.error?.message ?? 'Could not complete the email link.');
      session = result.data.session;
    }
  }

  if (session) await finishAuth(session.access_token, 'supabase', { email: session.user.email });
  if (type === 'recovery' || parsed.pathname.endsWith('/reset')) return 'recovery';
  if (type === 'signup') return 'signup';
  return null;
}

export async function verifyEmailCode(email: string, token: string): Promise<StoredAuth> {
  if (!supabase) return devLogin({ name: email.split('@')[0] || 'Pilot', email });
  const { data, error } = await supabase.auth.verifyOtp({ email, token, type: 'signup' });
  if (error || !data.session) throw new ApiError(400, 'INVALID_CODE', error?.message ?? 'Invalid verification code.');
  return finishAuth(data.session.access_token, 'supabase', { email });
}

export async function resendVerification(email: string): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.auth.resend({ type: 'signup', email });
  if (error) throw new ApiError(400, 'RESEND_FAILED', error.message);
}

export async function updatePassword(password: string): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw new ApiError(400, 'UPDATE_FAILED', error.message);
}

export async function freshReauthToken(): Promise<string | null> {
  const state = useAuthStore.getState();
  if (state.mode === 'supabase' && supabase) {
    const { data } = await supabase.auth.refreshSession();
    if (data.session) { setAuthToken(data.session.access_token); return data.session.access_token; }
    return null;
  }
  return state.token;
}

export async function signInWithGoogle(): Promise<StoredAuth> {
  if (!supabase) throw new ApiError(400, 'NOT_CONFIGURED', 'Google sign-in needs Supabase OAuth configuration. Use email sign-in for local development.');
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const redirectTo = `${window.location.origin}/login`;
    const { data, error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo, skipBrowserRedirect: true } });
    if (error || !data.url) throw new ApiError(400, 'OAUTH_FAILED', error?.message ?? 'Could not start Google sign-in.');
    window.location.assign(data.url);
    return new Promise(() => undefined);
  }

  const redirectTo = process.env.EXPO_PUBLIC_OAUTH_REDIRECT_URL || 'lifepilot://auth/callback';
  const { data, error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo, skipBrowserRedirect: true } });
  if (error || !data.url) throw new ApiError(400, 'OAUTH_FAILED', error?.message ?? 'Could not start Google sign-in.');
  const WebBrowser = await import('expo-web-browser');
  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type !== 'success' || !result.url) throw new ApiError(400, 'OAUTH_CANCELLED', 'Google sign-in was cancelled.');
  const parsed = new URL(result.url);
  const params = new URLSearchParams(parsed.hash.replace(/^#/, '') || parsed.search.replace(/^\?/, ''));
  const accessToken = params.get('access_token');
  const refreshToken = params.get('refresh_token');
  if (!accessToken) throw new ApiError(400, 'OAUTH_FAILED', 'No access token returned from Google sign-in.');
  if (refreshToken) await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
  return finishAuth(accessToken, 'supabase');
}

export async function refreshApiSession() {
  await rawRequest('/auth/session');
  return true;
}
