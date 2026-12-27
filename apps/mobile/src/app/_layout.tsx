import React, { useEffect, useRef } from 'react';
import { AppState, Platform, useColorScheme, View, ActivityIndicator } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFonts, JosefinSans_400Regular, JosefinSans_500Medium, JosefinSans_600SemiBold, JosefinSans_700Bold } from '@expo-google-fonts/josefin-sans';
import * as SplashScreen from 'expo-splash-screen';
import { handleSupabaseRedirect, useAuthStore } from '../lib/auth';
import { api, errorMessage } from '../lib/api';
import { flushQueue, subscribeQueue } from '../lib/offline';
import { useAppStore } from '../state/app';
import { useTheme } from '../lib/theme';
import { registerPushNotifications, addNotificationResponseListener } from '../lib/push';

SplashScreen.preventAutoHideAsync().catch(() => undefined);

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 15_000, refetchOnWindowFocus: false }, mutations: { retry: 0 } },
});

const PUBLIC_ROUTES = new Set(['splash', 'welcome', 'onboarding', 'login', 'register', 'forgot', 'verify', 'reset', 'legal']);

function SessionSync() {
  const token = useAuthStore((s) => s.token);
  const userMode = useAuthStore((s) => s.mode);
  const setFromPreferences = useAppStore((s) => s.setFromPreferences);
  const qc = useQueryClient();
  const tokenRef = useRef(token);
  useEffect(() => { tokenRef.current = token; }, [token]);

  const session = useQuery({
    queryKey: ['session', token],
    queryFn: () => api.get<{ data: { preferences: Record<string, unknown>; profile: Record<string, unknown> } }>('/auth/session'),
    enabled: Boolean(token),
    staleTime: 60_000,
  });
  const prefs = useQuery({
    queryKey: ['preferences', token],
    queryFn: () => api.get<{ data: Record<string, unknown> }>('/preferences'),
    enabled: Boolean(token),
    staleTime: 60_000,
  });
  useEffect(() => {
    const data = prefs.data?.data ?? session.data?.data?.preferences;
    if (data) setFromPreferences(data);
  }, [prefs.data, session.data, setFromPreferences]);

  useEffect(() => {
    if (!token) return;
    flushQueue().then((r) => { if (r.synced > 0) void qc.invalidateQueries(); }).catch(() => undefined);
    const timer = setInterval(() => {
      if (tokenRef.current) flushQueue().then((r) => { if (r.synced > 0) void qc.invalidateQueries(); }).catch(() => undefined);
    }, 25_000);
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active' && tokenRef.current) flushQueue().catch(() => undefined); });
    return () => { clearInterval(timer); sub.remove(); };
  }, [token, qc]);
  void userMode;
  return null;
}

function AuthGate() {
  const hydrated = useAuthStore((s) => s.hydrated);
  const token = useAuthStore((s) => s.token);
  const segments = useSegments();
  const router = useRouter();
  const first = segments[0] as string | undefined;
  useEffect(() => {
    if (!hydrated) return;
    const atPublic = !first || PUBLIC_ROUTES.has(first);
    if (!token && !atPublic) router.replace('/welcome');
    else if (token && (first === 'welcome' || first === 'login' || first === 'register' || first === 'forgot' || first === 'verify')) router.replace('/home');
  }, [hydrated, token, first, router]);
  return null;
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({ JosefinSans_400Regular, JosefinSans_500Medium, JosefinSans_600SemiBold, JosefinSans_700Bold });
  const scheme = useColorScheme();
  const hydrate = useAuthStore((s) => s.hydrate);
  const hydrated = useAuthStore((s) => s.hydrated);
  const token = useAuthStore((s) => s.token);
  const setSystemScheme = useAppStore((s) => s.setSystemScheme);
  const setFromPreferences = useAppStore((s) => s.setFromPreferences);
  const resetPrefs = useAppStore((s) => s.reset);
  const router = useRouter();
  const { c, dark } = useTheme();

  useEffect(() => { void hydrate(); }, [hydrate]);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const callbackUrl = new URL(window.location.href);
    const hashParams = new URLSearchParams(callbackUrl.hash.replace(/^#/, ''));
    const authParams = ['code', 'access_token', 'refresh_token', 'token_hash', 'error', 'error_description'];
    if (!authParams.some((key) => callbackUrl.searchParams.has(key) || hashParams.has(key))) return;
    const clearCallbackUrl = () => {
      const cleanUrl = new URL(window.location.href);
      for (const key of [...authParams, 'type', 'expires_at', 'expires_in', 'token_type', 'provider_token', 'provider_refresh_token']) {
        cleanUrl.searchParams.delete(key);
        hashParams.delete(key);
      }
      cleanUrl.hash = '';
      window.history.replaceState({}, '', `${cleanUrl.pathname}${cleanUrl.search}`);
    };
    let active = true;
    void handleSupabaseRedirect(callbackUrl.href).then((flow) => {
      if (!active) return;
      clearCallbackUrl();
      if (flow === 'recovery') router.replace('/reset');
      else if (flow === 'signup') router.replace('/login');
      else if (flow === 'oauth') router.replace('/home');
    }).catch((error: unknown) => {
      if (!active) return;
      const message = errorMessage(error);
      console.warn('[auth] Supabase callback failed:', message);
      clearCallbackUrl();
      useAuthStore.getState().setCallbackError(message);
      router.replace('/login');
    });
    return () => { active = false; };
  }, [router]);
  useEffect(() => { setSystemScheme(scheme === 'dark' ? 'dark' : 'light'); }, [scheme, setSystemScheme]);
  useEffect(() => { if (!token) resetPrefs(); }, [token, resetPrefs]);
  useEffect(() => {
    if ((fontsLoaded || fontError) && hydrated) SplashScreen.hideAsync().catch(() => undefined);
  }, [fontsLoaded, fontError, hydrated]);
  useEffect(() => {
    if (!token) return;
    void registerPushNotifications().catch(() => undefined);
  }, [token]);
  useEffect(() => {
    const subscription = addNotificationResponseListener((response) => {
      const data = response.notification.request.content.data as Record<string, unknown>;
      const screen = typeof data.screen === 'string' ? data.screen : null;
      const url = typeof data.url === 'string' ? data.url : null;
      if (url) router.push(url as never);
      else if (screen === 'reminders') router.push('/reminders' as never);
      else if (screen === 'together') router.push('/together' as never);
    });
    return () => subscription.remove();
  }, [router]);

  if (!fontsLoaded && !fontError) return null;
  if (!hydrated) {
    return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.paper }}><ActivityIndicator size="large" color={c.ink} /></View>;
  }
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <StatusBar style={dark ? 'light' : 'dark'} />
        <SessionSync />
        <AuthGate />
        <Stack screenOptions={{ headerShown: false, animation: 'slide_from_right', contentStyle: { backgroundColor: c.paper } }}>
          <Stack.Screen name="index" options={{ animation: 'none' }} />
          <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
          <Stack.Screen name="splash" options={{ animation: 'fade' }} />
          <Stack.Screen name="welcome" options={{ animation: 'fade' }} />
          <Stack.Screen name="onboarding" options={{ animation: 'fade' }} />
          <Stack.Screen name="assistant/[id]" options={{ animation: 'slide_from_right' }} />
        </Stack>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
