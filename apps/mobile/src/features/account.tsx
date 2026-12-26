import React, { useEffect, useState } from 'react';
import { Platform, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { Alert } from '../lib/alert';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as WebBrowser from 'expo-web-browser';
import { Ionicons } from '@expo/vector-icons';
import { Badge, Button, Card, Chips, EmptyState, ErrorNote, ErrorView, Input, LoadingView, PageHeader, Row, Screen, SearchBar, SectionHeader, Sheet, T } from '../components/ui';
import { useTheme, radii, spacing } from '../lib/theme';
import { api, buildQuery, errorMessage } from '../lib/api';
import { freshReauthToken, updatePassword, useAuthStore, supabaseConfigured } from '../lib/auth';
import { useAppStore } from '../state/app';
import { formatDate, formatDateTime, initials, plural } from '../lib/format';
import { registerPushNotifications } from '../lib/push';

const TIMEZONES = [{ label: 'India (IST)', value: 'Asia/Kolkata' }, { label: 'UTC', value: 'UTC' }, { label: 'London', value: 'Europe/London' }, { label: 'New York', value: 'America/New_York' }, { label: 'Singapore', value: 'Asia/Singapore' }, { label: 'Dubai', value: 'Asia/Dubai' }];
const AVATARS = [{ label: 'Sun', value: 'sun' }, { label: 'Star', value: 'star' }, { label: 'Wave', value: 'wave' }, { label: 'Leaf', value: 'leaf' }, { label: 'Bolt', value: 'bolt' }];
const AVATAR_ICON: Record<string, any> = { sun: 'sunny', star: 'star', wave: 'water', leaf: 'leaf', bolt: 'flash' };

function ToggleRow({ title, subtitle, value, onChange, disabled }: { title: string; subtitle?: string; value: boolean; onChange: (next: boolean) => void; disabled?: boolean }) {
  const { c } = useTheme();
  return (
    <Row justify="space-between" gap={spacing.md} style={{ paddingVertical: spacing.sm, opacity: disabled ? 0.55 : 1 }}>
      <View style={{ flex: 1 }}><T weight="semi">{title}</T>{subtitle ? <T variant="caption" color={c.inkMuted}>{subtitle}</T> : null}</View>
      <Pressable onPress={() => { if (!disabled) onChange(!value); }} disabled={disabled} accessibilityRole="switch" accessibilityLabel={title} accessibilityState={{ checked: value, disabled }} style={{ width: 58, height: 34, borderRadius: 17, borderWidth: 2, borderColor: c.line, backgroundColor: value ? c.green : c.paperDeep, padding: 2, justifyContent: 'center' }}>
        <View style={{ width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: c.line, backgroundColor: value ? c.cream : c.inkMuted, alignSelf: value ? 'flex-end' : 'flex-start' }} />
      </Pressable>
    </Row>
  );
}

function MenuRow({ icon, title, subtitle, onPress, destructive, badge, last }: { icon: any; title: string; subtitle?: string; onPress: () => void; destructive?: boolean; badge?: string; last?: boolean }) {
  const { c } = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={title} style={({ pressed }) => [{ minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md, borderBottomWidth: last ? 0 : 1.5, borderBottomColor: c.line + '1C', opacity: pressed ? 0.65 : 1 }]}>
      <View style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: destructive ? c.coral + '24' : c.paper, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={icon} size={20} color={destructive ? c.coral : c.ink} /></View>
      <View style={{ flex: 1 }}><T weight="semi" color={destructive ? c.coral : c.ink}>{title}</T>{subtitle ? <T variant="caption" color={c.inkMuted}>{subtitle}</T> : null}</View>
      {badge ? <Badge label={badge} tone="cyan" /> : null}
      <Ionicons name="chevron-forward" size={18} color={c.inkMuted} />
    </Pressable>
  );
}

export function ProfileScreen() {
  const router = useRouter(); const { c, shadowSm } = useTheme(); const qc = useQueryClient();
  const q = useQuery({ queryKey: ['profile'], queryFn: () => api.get<{ data: any }>('/profile') });
  const ach = useQuery({ queryKey: ['achievements'], queryFn: () => api.get<{ data: any }>('/achievements') });
  const token = useAuthStore((s) => s.token); const userId = useAuthStore((s) => s.userId); const signOut = useAuthStore((s) => s.signOut);
  const p = q.data?.data;
  const doSignOut = async () => { await signOut(); qc.clear(); router.replace('/welcome'); };
  const confirmSignOut = () => {
    if (Platform.OS === 'web') { void doSignOut(); return; }
    Alert.alert('Sign out?', 'Your local data stays on this device; you can sign back in any time.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Sign out', onPress: () => void doSignOut() }]);
  };
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { void q.refetch(); void ach.refetch(); }} tintColor={c.ink} />}>
      <PageHeader title="My profile" subtitle="Your LifePilot identity" fallback="/more" right={<Pressable onPress={() => router.push('/profile/edit')} accessibilityLabel="Edit profile" style={{ width: 46, height: 46, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center', ...shadowSm(3) }}><Ionicons name="create-outline" size={21} color={c.ink} /></Pressable>} />
      {q.isLoading ? <LoadingView label="Loading profile…" /> : q.isError || !p ? <ErrorView message={errorMessage(q.error)} onRetry={() => void q.refetch()} /> : (
        <>
          <Card accent="primary" style={{ alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xl }}>
            <View style={{ width: 94, height: 94, borderRadius: 47, backgroundColor: c.primary, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center', ...shadowSm(4), transform: [{ rotate: '-4deg' }] }}><Ionicons name={AVATAR_ICON[p.avatarKey] ?? 'person'} size={46} color={c.ink} /></View>
            <T variant="title" center>{p.displayName}</T>
            <T variant="small" color={c.inkMuted} center>{p.email ?? 'Local development account'}</T>
            <Row gap={spacing.sm} wrap justify="center"><Badge label={p.currency === 'INR' ? 'India · INR ₹' : p.currency} tone="yellow" icon="cash-outline" /><Badge label={p.timezone} tone="cyan" icon="globe-outline" /></Row>
            <T variant="caption" color={c.inkMuted}>Member since {formatDate(p.createdAt, 'long')}</T>
            <Button title="Edit profile" icon="create-outline" variant="secondary" size="sm" full={false} onPress={() => router.push('/profile/edit')} />
          </Card>
          <Row gap={spacing.sm} align="stretch">
            <Card style={{ flex: 1 }} accent="green" onPress={() => router.push('/achievements')}><Ionicons name="trophy-outline" size={23} color={c.ink} /><T weight="bold" size={22} style={{ marginTop: 4 }}>{ach.data?.data?.totalEarned ?? 0}</T><T variant="caption" color={c.inkMuted}>Badges earned</T></Card>
            <Card style={{ flex: 1 }} accent="blue" onPress={() => router.push('/progress')}><Ionicons name="trending-up-outline" size={23} color={c.ink} /><T weight="bold" size={22} style={{ marginTop: 4 }}>Progress</T><T variant="caption" color={c.inkMuted}>See momentum report</T></Card>
          </Row>
          <SectionHeader title="Account" />
          <Card padded={false} style={{ paddingHorizontal: spacing.lg }}>
            <MenuRow icon="settings-outline" title="Settings" subtitle="Theme, notifications, security, data" onPress={() => router.push('/settings')} />
            <MenuRow icon="sparkles-outline" title="LifePilot AI" subtitle="Scopes, consent and history" onPress={() => router.push('/assistant/settings')} />
            <MenuRow icon="finger-print-outline" title="Security & biometric lock" subtitle="Vault lock, sessions, password" onPress={() => router.push('/settings/security')} />
            <MenuRow icon="cloud-download-outline" title="Backup & export" subtitle="Download your data as JSON or CSV" onPress={() => router.push('/settings/data')} />
            <MenuRow icon="shield-checkmark-outline" title="Privacy policy" onPress={() => router.push('/legal/privacy')} last />
          </Card>
          {token && userId ? <Card accent="cyan"><Row gap={spacing.sm}><Ionicons name="phone-portrait-outline" size={19} color={c.inkSoft} /><T variant="caption" color={c.inkSoft} style={{ flex: 1 }}>{supabaseConfigured ? 'Signed in securely with Supabase Auth.' : 'Local development sign-in is active (AUTH_MODE=dev).'} Your vault stays private and is never sent to AI.</T></Row></Card> : null}
          <Button title="Sign out" icon="log-out-outline" variant="secondary" onPress={() => { if (Platform.OS === 'web') { void signOut(); } else { Alert.alert('Sign out?', 'You can sign back in any time.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Sign out', onPress: () => void signOut() }]); } }} />
          <Button title="Delete account" icon="trash-outline" variant="ghost" onPress={() => router.push('/settings/delete')} />
          <Button title="Help & support" icon="help-circle-outline" variant="secondary" onPress={() => router.push('/help')} />
        </>
      )}
    </Screen>
  );
}

export function ProfileEditScreen() {
  const router = useRouter(); const { c } = useTheme(); const qc = useQueryClient();
  const profile = useQuery({ queryKey: ['profile'], queryFn: () => api.get<{ data: any }>('/profile') });
  const [displayName, setDisplayName] = useState(''); const [timezone, setTimezone] = useState('Asia/Kolkata'); const [avatarKey, setAvatarKey] = useState('sun'); const [loaded, setLoaded] = useState(false); const [saving, setSaving] = useState(false); const [error, setError] = useState<string | null>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (profile.data?.data) { const p = profile.data.data; setDisplayName(p.displayName ?? ''); setTimezone(p.timezone ?? 'Asia/Kolkata'); setAvatarKey(p.avatarKey ?? 'sun'); } }, [profile.data]);
  const save = async () => {
    if (!displayName.trim()) { setError('Your display name cannot be empty.'); return; }
    setSaving(true); setError(null);
    try {
      const res = await api.patch<{ data: any }>('/profile', { displayName: displayName.trim(), timezone, avatarKey });
      void qc.invalidateQueries({ queryKey: ['profile'] }); void qc.invalidateQueries({ queryKey: ['session'] }); void qc.invalidateQueries({ queryKey: ['dashboard'] });
      const auth = useAuthStore.getState();
      if (auth.token && auth.userId) await auth.setSession({ token: auth.token, userId: auth.userId, name: res.data.displayName, email: res.data.email ?? auth.email, mode: auth.mode });
      router.back();
    } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); }
  };
  if (profile.isLoading) return <Screen scroll={false}><LoadingView /></Screen>;
  return (
    <Screen>
      <PageHeader title="Edit profile" subtitle="Personalise how LifePilot greets you" fallback="/profile" />
      <Card style={{ gap: spacing.sm, alignItems: 'center' }}>
        <View style={{ width: 82, height: 82, borderRadius: 41, backgroundColor: c.primary, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={AVATAR_ICON[avatarKey] ?? 'person'} size={40} color={c.ink} /></View>
        <T variant="caption" color={c.inkMuted}>Choose an avatar mark</T>
        <Chips options={AVATARS} value={avatarKey} onChange={(v) => setAvatarKey(String(v))} accent="primary" />
      </Card>
      <Card style={{ gap: spacing.md }}>
        <Input label="Display name" value={displayName} onChangeText={setDisplayName} placeholder="How should we call you?" icon="person-outline" required maxLength={80} autoFocus />
        {profile.data?.data?.email ? <Input label="Email" value={profile.data.data.email} editable={false} icon="mail-outline" hint="Contact support if you need to change your sign-in email." /> : null}
        <View style={{ gap: spacing.sm }}><T variant="label" color={c.inkSoft}>TIMEZONE</T><Chips options={TIMEZONES} value={timezone} onChange={(v) => setTimezone(String(v))} accent="cyan" /><T variant="caption" color={c.inkMuted}>Used for “today”, daily briefings, habits, finance dates and reminder scheduling.</T></View>
        <View style={{ backgroundColor: c.paperDeep, borderRadius: radii.button, borderWidth: 2, borderColor: c.line, padding: spacing.md }}><Row justify="space-between"><T variant="small" color={c.inkSoft}>Currency</T><Badge label="INR ₹ only" tone="yellow" /></Row><T variant="caption" color={c.inkMuted} style={{ marginTop: 4 }}>LifePilot V1 is INR-only. There is no currency switching, forex or paid plan.</T></View>
        <ErrorNote message={error} />
        <Button title="Save changes" icon="checkmark-circle-outline" loading={saving} onPress={() => void save()} size="lg" />
      </Card>
    </Screen>
  );
}

export function SettingsScreen() {
  const router = useRouter(); const { c } = useTheme(); const qc = useQueryClient();
  const profile = useQuery({ queryKey: ['profile'], queryFn: () => api.get<{ data: any }>('/profile') });
  const auth = useAuthStore();
  const signOut = async () => { await auth.signOut(); qc.clear(); router.replace('/welcome'); };
  const p = profile.data?.data;
  return (
    <Screen>
      <PageHeader title="Settings" subtitle="Make LifePilot feel like yours" fallback="/more" />
      <Card accent="primary" onPress={() => router.push('/profile')}>
        <Row gap={spacing.md}><View style={{ width: 50, height: 50, borderRadius: 25, backgroundColor: c.primary, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><T weight="bold" size={20}>{initials(p?.displayName ?? auth.name)}</T></View><View style={{ flex: 1 }}><T weight="bold" size={18}>{p?.displayName ?? auth.name ?? 'Your profile'}</T><T variant="caption" color={c.inkMuted}>{p?.email ?? auth.email ?? 'Signed in'}</T></View><Ionicons name="chevron-forward" size={19} color={c.inkMuted} /></Row>
      </Card>
      <SectionHeader title="Appearance & language" />
      <Card padded={false} style={{ paddingHorizontal: spacing.lg }}>
        <MenuRow icon="color-palette-outline" title="Theme" subtitle="Light, dark or match your system" badge={p ? undefined : undefined} onPress={() => router.push('/settings/theme')} />
        <MenuRow icon="language-outline" title="Language & accessibility" subtitle="Text size, simplified mode, read aloud" onPress={() => router.push('/voice/settings')} last />
      </Card>
      <SectionHeader title="Time, money & AI" />
      <Card padded={false} style={{ paddingHorizontal: spacing.lg }}>
        <MenuRow icon="notifications-outline" title="Notifications & quiet hours" subtitle="Reminders, habits, finance, Together" onPress={() => router.push('/settings/notifications')} />
        <MenuRow icon="sparkles-outline" title="LifePilot AI" subtitle="Opt-in consent, scopes, memory retention" onPress={() => router.push('/assistant/settings')} />
        <MenuRow icon="cash-outline" title="Currency" subtitle="Indian Rupees (INR ₹) only in V1" badge="INR" onPress={() => Alert.alert('INR only in V1', 'LifePilot V1 supports Indian Rupees only. There is no currency switching or foreign exchange, and no paid plans.')} last />
      </Card>
      <SectionHeader title="Privacy, security & data" />
      <Card padded={false} style={{ paddingHorizontal: spacing.lg }}>
        <MenuRow icon="finger-print-outline" title="Security & biometric lock" subtitle="Vault lock, active sessions, password" onPress={() => router.push('/settings/security')} />
        <MenuRow icon="cloud-download-outline" title="Backup & export" subtitle="Full JSON or finance CSV exports" onPress={() => router.push('/settings/data')} />
        <MenuRow icon="document-lock-outline" title="Digital Vault" subtitle="Private documents — never available to AI" onPress={() => router.push('/vault')} />
        <MenuRow icon="shield-checkmark-outline" title="Privacy policy" onPress={() => router.push('/legal/privacy')} />
        <MenuRow icon="reader-outline" title="Terms & conditions" onPress={() => router.push('/legal/terms')} last />
      </Card>
      <SectionHeader title="Support" />
      <Card padded={false} style={{ paddingHorizontal: spacing.lg }}>
        <MenuRow icon="help-circle-outline" title="Help center" subtitle="Guides and frequently asked questions" onPress={() => router.push('/help')} />
        <MenuRow icon="chatbubble-ellipses-outline" title="Send feedback" subtitle="Report a bug or suggest an idea" onPress={() => router.push('/feedback')} />
        <MenuRow icon="trash-outline" title="Delete account" subtitle="Permanently remove your data after 30 days" destructive onPress={() => router.push('/settings/delete')} last />
      </Card>
      <Card accent="cyan"><Row gap={spacing.sm}><Ionicons name="information-circle-outline" size={20} color={c.inkSoft} /><T variant="caption" color={c.inkSoft} style={{ flex: 1 }}>LifePilot V1 is free, ad-free and INR-only. No subscriptions paid to LifePilot, no premium locks, and no selling your data.</T></Row></Card>
      <Button title="Sign out" icon="log-out-outline" variant="secondary" onPress={() => { if (Platform.OS === 'web') { void signOut(); } else { Alert.alert('Sign out?', 'You can sign back in any time.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Sign out', onPress: () => void signOut() }]); } }} />
    </Screen>
  );
}

export function ThemeSettingsScreen() {
  const router = useRouter(); const { c } = useTheme(); const qc = useQueryClient();
  const prefs = useQuery({ queryKey: ['preferences'], queryFn: () => api.get<{ data: any }>('/preferences') });
  const setPrefs = useAppStore((s) => s.setFromPreferences);
  const [theme, setTheme] = useState<'light' | 'dark' | 'system'>('light'); const [loaded, setLoaded] = useState(false); const [saving, setSaving] = useState(false); const [error, setError] = useState<string | null>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (prefs.data?.data) { setTheme((prefs.data.data.theme as any) ?? 'light'); } }, [prefs.data]);
  const choose = (value: string) => { const t = value as 'light' | 'dark' | 'system'; setTheme(t); useAppStore.getState().patch({ theme: t }); };
  const save = async () => {
    if (!prefs.data?.data) return; setSaving(true); setError(null);
    try { const res = await api.patch<{ data: any }>('/preferences', { theme, expectedVersion: prefs.data.data.version }); setPrefs(res.data); void qc.invalidateQueries({ queryKey: ['preferences'] }); void qc.invalidateQueries({ queryKey: ['session'] }); router.back(); } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); }
  };
  const options: { value: 'light' | 'dark' | 'system'; label: string; desc: string; icon: any; bg: string; fg: string }[] = [
    { value: 'light', label: 'Light', desc: 'Warm paper background with bright ink', icon: 'sunny-outline', bg: '#FCEFE3', fg: '#181510' },
    { value: 'dark', label: 'Dark', desc: 'Dim paper and soft cream text for night', icon: 'moon-outline', bg: '#17140F', fg: '#FFF6E8' },
    { value: 'system', label: 'Match device', desc: 'Follows your phone’s appearance setting', icon: 'phone-portrait-outline', bg: c.cyan, fg: c.ink },
  ];
  return (
    <Screen>
      <PageHeader title="Theme" subtitle="Retro Memphis, light or dark" fallback="/settings" />
      {prefs.isLoading ? <LoadingView /> : prefs.isError ? <ErrorView message={errorMessage(prefs.error)} onRetry={() => void prefs.refetch()} /> : (
        <>
          {options.map((opt) => { const active = theme === opt.value; return (
            <Pressable key={opt.value} onPress={() => choose(opt.value)} accessibilityRole="radio" accessibilityState={{ selected: active }} accessibilityLabel={`${opt.label} theme`} style={{ borderRadius: radii.card, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, padding: spacing.md, gap: spacing.sm, ...(active ? { boxShadow: `0px 4px 0px ${c.line}`, elevation: 4 } : {}) }}>
              <Row gap={spacing.md}><View style={{ width: 58, height: 58, borderRadius: 12, borderWidth: 2, borderColor: '#181510', backgroundColor: opt.bg, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={opt.icon} size={26} color={opt.fg} /></View><View style={{ flex: 1 }}><T weight="bold" size={18}>{opt.label}</T><T variant="caption" color={c.inkMuted}>{opt.desc}</T></View><View style={{ width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: c.line, backgroundColor: active ? c.primary : c.paper, alignItems: 'center', justifyContent: 'center' }}>{active ? <Ionicons name="checkmark" size={18} color={c.ink} /> : null}</View></Row>
              <View style={{ flexDirection: 'row', gap: 6 }}>{[opt.bg === '#17140F' ? '#FFF6E8' : '#181510', opt.bg === '#17140F' ? '#73CAD6' : '#FFDF00', '#FF5158', '#75BD45', '#7585F5'].map((col, i) => <View key={i} style={{ flex: 1, height: 14, borderRadius: 7, backgroundColor: col, borderWidth: 1.5, borderColor: '#181510' }} />)}</View>
            </Pressable>
          ); })}
          <Card accent="cyan" style={{ gap: spacing.sm }}><T weight="bold">Retro Memphis palette</T><T variant="small" color={c.inkSoft}>Warm paper #FCEFE3, bold ink #181510 and primary yellow #FFDF00 with coral, cyan, green and blue accents. 2dp borders, offset shadows and chunky 48dp touch targets.</T></Card>
          <ErrorNote message={error} />
          <Button title="Save theme" icon="checkmark-circle-outline" loading={saving} onPress={() => void save()} size="lg" />
          <Button title="Cancel" variant="secondary" onPress={() => { if (prefs.data?.data) useAppStore.getState().patch({ theme: (prefs.data.data.theme as any) ?? 'light' }); router.back(); }} />
        </>
      )}
    </Screen>
  );
}

export function NotificationSettingsScreen() {
  const router = useRouter(); const { c } = useTheme(); const qc = useQueryClient();
  const prefs = useQuery({ queryKey: ['preferences'], queryFn: () => api.get<{ data: any }>('/preferences') });
  const [channels, setChannels] = useState<Record<string, boolean>>({ reminders: true, habits: true, finance: true, together: true, achievements: true }); const [quietOn, setQuietOn] = useState(false); const [start, setStart] = useState('22:00'); const [end, setEnd] = useState('07:00'); const [loaded, setLoaded] = useState(false); const [saving, setSaving] = useState(false); const [error, setError] = useState<string | null>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (prefs.data?.data) { const p = prefs.data.data; setChannels({ reminders: true, habits: true, finance: true, together: true, achievements: true, ...(p.notificationPrefs ?? {}) }); const qh = p.quietHours; if (qh) { setQuietOn(Boolean(qh.enabled)); setStart(qh.start ?? '22:00'); setEnd(qh.end ?? '07:00'); } } }, [prefs.data]);
  const validTime = (t: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
  const save = async () => {
    if (!prefs.data?.data) return;
    if (quietOn && (!validTime(start) || !validTime(end))) { setError('Quiet hours must use 24-hour HH:MM, e.g. 22:00 and 07:00.'); return; }
    setSaving(true); setError(null);
    try { const res = await api.patch<{ data: any }>('/preferences', { notificationPrefs: channels, quietHours: { enabled: quietOn, start, end }, expectedVersion: prefs.data.data.version }); useAppStore.getState().setFromPreferences(res.data); void qc.invalidateQueries({ queryKey: ['preferences'] }); void qc.invalidateQueries({ queryKey: ['session'] }); router.back(); } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); }
  };
  const channelMeta: { key: string; title: string; desc: string }[] = [
    { key: 'reminders', title: 'Reminders', desc: 'Personal and accepted shared reminders' },
    { key: 'habits', title: 'Habit nudges', desc: 'Gentle reminders for scheduled habits' },
    { key: 'finance', title: 'Finance', desc: 'Budget warnings, bill and subscription dates' },
    { key: 'together', title: 'Together', desc: 'Friend requests, shared tasks, goals and reminders' },
    { key: 'achievements', title: 'Achievements', desc: 'Milestone and streak celebrations' },
  ];
  return (
    <Screen>
      <PageHeader title="Notifications" subtitle="Only the nudges you want" fallback="/settings" />
      {prefs.isLoading ? <LoadingView /> : prefs.isError ? <ErrorView message={errorMessage(prefs.error)} onRetry={() => void prefs.refetch()} /> : (
        <>
          <Card style={{ gap: spacing.xs }}>
            <T variant="label" color={c.inkSoft} style={{ marginBottom: 4 }}>WHAT TO NOTIFY ME ABOUT</T>
            {channelMeta.map((m) => <ToggleRow key={m.key} title={m.title} subtitle={m.desc} value={channels[m.key] !== false} onChange={(v) => setChannels((prev) => ({ ...prev, [m.key]: v }))} />)}
          </Card>
          <Card accent="cyan" style={{ gap: spacing.md }}>
            <ToggleRow title="Quiet hours" subtitle="Hide non-urgent notifications overnight" value={quietOn} onChange={setQuietOn} />
            {quietOn ? <Row gap={spacing.sm}><View style={{ flex: 1 }}><Input label="Start (HH:MM)" value={start} onChangeText={setStart} placeholder="22:00" icon="moon-outline" maxLength={5} /></View><View style={{ flex: 1 }}><Input label="End (HH:MM)" value={end} onChangeText={setEnd} placeholder="07:00" icon="sunny-outline" maxLength={5} /></View></Row> : null}
            <T variant="caption" color={c.inkMuted}>Quiet hours use your profile timezone ({prefs.data?.data ? 'profile local time' : 'local time'}). Personal reminders due in the window are delivered at the end of quiet hours; reminders never get lost.</T>
          </Card>
          <Card accent="yellow" style={{ gap: spacing.sm }}><Row gap={spacing.sm}><Ionicons name="notifications-outline" size={20} color={c.ink} /><T weight="bold" style={{ flex: 1 }}>Device delivery</T></Row><T variant="small" color={c.inkSoft}>LifePilot delivers reminders through push notifications when the background worker is running and a device token is registered. In-app notifications always appear in your inbox.</T><Row gap={spacing.sm}><Button title="Enable device notifications" icon="notifications-circle-outline" variant="secondary" size="sm" style={{ flex: 1 }} onPress={async () => { const result = await registerPushNotifications(); Alert.alert(result.registered ? 'Notifications enabled' : 'Permission needed', result.registered ? 'This device is registered for LifePilot reminders.' : 'Allow notifications in Android settings, then try again.', [{ text: 'OK' }]); }} /><Button title="Open inbox" icon="mail-unread-outline" variant="secondary" size="sm" style={{ flex: 1 }} onPress={() => router.push('/notifications')} /></Row></Card>
          <ErrorNote message={error} />
          <Button title="Save notification settings" icon="checkmark-circle-outline" loading={saving} onPress={() => void save()} size="lg" />
        </>
      )}
    </Screen>
  );
}

export function SecurityScreen() {
  const router = useRouter(); const { c } = useTheme(); const qc = useQueryClient();
  const biometricLock = useAppStore((s) => s.biometricLock); const patch = useAppStore((s) => s.patch);
  const sessions = useQuery({ queryKey: ['auth-sessions'], queryFn: () => api.get<{ data: any[] }>('/auth/sessions') });
  const [password, setPassword] = useState(''); const [confirm, setConfirm] = useState(''); const [pwBusy, setPwBusy] = useState(false); const [pwError, setPwError] = useState<string | null>(null); const [pwOk, setPwOk] = useState<string | null>(null);
  const revoke = (s: any) => Alert.alert('Sign out this device?', s.device ?? 'This session will be revoked.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Sign out device', style: 'destructive', onPress: async () => { try { await api.delete(`/auth/sessions/${s.id}`); void qc.invalidateQueries({ queryKey: ['auth-sessions'] }); } catch (e) { Alert.alert('Could not revoke session', errorMessage(e)); } } }]);
  const changePassword = async () => {
    if (password.length < 8) { setPwError('Password must be at least 8 characters.'); return; }
    if (password !== confirm) { setPwError('Passwords do not match.'); return; }
    setPwBusy(true); setPwError(null); setPwOk(null);
    try { await updatePassword(password); setPwOk('Password updated.'); setPassword(''); setConfirm(''); } catch (e) { setPwError(errorMessage(e)); } finally { setPwBusy(false); }
  };
  return (
    <Screen>
      <PageHeader title="Security" subtitle="Protect your vault and account" fallback="/settings" />
      <Card accent="coral" style={{ gap: spacing.sm }}>
        <Row gap={spacing.sm}><View style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: c.coral, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="finger-print" size={23} color={c.white} /></View><View style={{ flex: 1 }}><T variant="section">Biometric vault lock</T><T variant="caption" color={c.inkMuted}>Use device biometrics or passcode before opening the Digital Vault on this device.</T></View></Row>
        <ToggleRow title="Require device unlock" subtitle={Platform.OS === 'web' ? 'Web preview cannot use device biometrics; a secure confirmation is still required.' : 'Fingerprint, face or device passcode when available'} value={biometricLock} onChange={(v) => patch({ biometricLock: v })} />
        <Button title="Open Digital Vault" icon="lock-closed-outline" variant="secondary" onPress={() => router.push('/vault')} />
      </Card>
      <Card accent="cyan" style={{ gap: spacing.sm }}>
        <T variant="section">Fresh authentication for sensitive actions</T>
        <Row gap={spacing.sm}><Ionicons name="shield-checkmark-outline" size={19} color={c.ink} /><T variant="small" color={c.inkSoft} style={{ flex: 1 }}>Opening vault files, changing password, deleting exports and deleting your account require a recent sign-in. In Supabase mode LifePilot refreshes your session; in local development mode the API trusts the local dev session.</T></Row>
        <Button title="Sign out all other devices" icon="refresh-outline" variant="secondary" size="sm" onPress={() => { const others = (sessions.data?.data ?? []).filter((s) => !s.current); if (others.length === 0) { Alert.alert('No other sessions', 'Only this device is signed in.'); return; } Alert.alert('Sign out other devices?', `${others.length} other ${others.length === 1 ? 'session' : 'sessions'} will be revoked.`, [{ text: 'Cancel', style: 'cancel' }, { text: 'Sign out others', style: 'destructive', onPress: async () => { try { let failed = 0; for (const s of others) { try { await api.delete(`/auth/sessions/${s.id}`); } catch { failed += 1; } } void qc.invalidateQueries({ queryKey: ['auth-sessions'] }); Alert.alert(failed ? 'Partly done' : 'Done', failed ? `${failed} session${failed === 1 ? '' : 's'} could not be revoked. They may already be expired.` : 'Other sessions have been signed out.'); } catch (e) { Alert.alert('Could not sign out other sessions', errorMessage(e)); } } }]); }} />
      </Card>
      <SectionHeader title="Active sessions" subtitle="Devices signed in to your account" />
      <Card style={{ gap: spacing.sm }}>
        {sessions.isLoading ? <LoadingView compact /> : sessions.isError ? <ErrorNote message={errorMessage(sessions.error)} /> : (sessions.data?.data ?? []).map((s) => (
          <Row key={s.id} gap={spacing.md} style={{ paddingVertical: spacing.sm, borderBottomWidth: 1.5, borderBottomColor: c.line + '1A' }}>
            <View style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: c.paper, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={s.platform === 'ios' ? 'phone-portrait-outline' : s.platform === 'web' ? 'laptop-outline' : 'phone-portrait-outline'} size={20} color={c.ink} /></View>
            <View style={{ flex: 1 }}><Row gap={6}><T weight="semi" numberOfLines={1} style={{ flexShrink: 1 }}>{s.device || 'Unknown device'}</T>{s.current ? <Badge label="This device" tone="green" /> : null}</Row><T variant="caption" color={c.inkMuted}>Active {s.lastActiveAt ? formatDateTime(s.lastActiveAt) : 'recently'}</T></View>
            {!s.current ? <Pressable onPress={() => revoke(s)} accessibilityLabel="Sign out device" style={{ minHeight: 38, paddingHorizontal: 11, borderRadius: 9, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, justifyContent: 'center' }}><T variant="caption" weight="bold" color={c.coral}>Sign out</T></Pressable> : null}
          </Row>
        ))}
        <Button title="Refresh sessions" icon="refresh-outline" variant="ghost" size="sm" onPress={() => void sessions.refetch()} />
      </Card>
      <SectionHeader title="Password" subtitle={supabaseConfigured ? 'Update your Supabase sign-in password' : 'Managed by Supabase Auth in deployed builds'} />
      <Card style={{ gap: spacing.md }}>
        {!supabaseConfigured ? <Card flat accent="yellow"><T variant="small" color={c.inkSoft}>Local development mode is active. Passwords are not stored by the local API; configure Supabase Auth for real credentials and password reset.</T></Card> : (
          <>
            <Input label="New password" value={password} onChangeText={setPassword} secureTextEntry icon="key-outline" placeholder="At least 8 characters" autoCapitalize="none" />
            <Input label="Confirm new password" value={confirm} onChangeText={setConfirm} secureTextEntry icon="key-outline" placeholder="Type it again" autoCapitalize="none" />
            <ErrorNote message={pwError} />
            {pwOk ? <Card flat accent="green"><T variant="small" weight="semi">{pwOk}</T></Card> : null}
            <Button title="Update password" icon="lock-closed-outline" loading={pwBusy} disabled={!password || !confirm} onPress={() => void changePassword()} />
          </>
        )}
      </Card>
      <Card accent="cyan"><Row gap={spacing.sm}><Ionicons name="eye-off-outline" size={19} color={c.inkSoft} /><T variant="caption" color={c.inkSoft} style={{ flex: 1 }}>Security tip: never share your one-time codes. LifePilot support will never ask for your password, OTP or vault files.</T></Row></Card>
    </Screen>
  );
}

export function DataSettingsScreen() {
  const router = useRouter(); const { c } = useTheme(); const qc = useQueryClient();
  const exportsQ = useQuery({ queryKey: ['exports'], queryFn: () => api.get<{ data: any[] }>('/exports'), refetchInterval: (query) => ((query.state.data?.data ?? []).some((e) => e.status === 'queued' || e.status === 'processing') ? 3000 : false) });
  const [type, setType] = useState<'full' | 'finance_csv' | 'transactions_csv'>('full'); const [creating, setCreating] = useState(false); const [error, setError] = useState<string | null>(null);
  const invalidate = () => void qc.invalidateQueries({ queryKey: ['exports'] });
  const create = async () => {
    setCreating(true); setError(null);
    try { await api.post('/exports', { type }); invalidate(); } catch (e) { setError(errorMessage(e)); } finally { setCreating(false); }
  };
  const open = async (ex: any) => {
    try { const res = await api.get<{ data: any }>(`/exports/${ex.id}`); if (!res.data.downloadUrl) { Alert.alert('Not ready yet', res.data.status === 'expired' ? 'This export has expired. Create a new one.' : 'Your export is still being prepared. Try again in a few seconds.'); invalidate(); return; } await WebBrowser.openBrowserAsync(res.data.downloadUrl); } catch (e) { Alert.alert('Could not open export', errorMessage(e)); }
  };
  const remove = (ex: any) => Alert.alert('Delete export?', 'The generated file will be removed immediately.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: async () => { try { await api.delete(`/exports/${ex.id}`); invalidate(); } catch (e) { Alert.alert('Could not delete export', errorMessage(e)); } } }]);
  const statusTone = (s: string): 'green' | 'yellow' | 'coral' | 'neutral' => s === 'ready' ? 'green' : s === 'failed' || s === 'expired' ? 'coral' : s === 'queued' || s === 'processing' ? 'yellow' : 'neutral';
  const types: { value: typeof type; label: string; title: string; desc: string; icon: any }[] = [
    { value: 'full', label: 'Full JSON', title: 'Full account backup', desc: 'All module data, preferences, profile and vault metadata (not file contents).', icon: 'archive-outline' },
    { value: 'finance_csv', label: 'Finance CSV', title: 'Finance export', desc: 'Transactions, budgets, categories, savings and subscriptions in CSV.', icon: 'stats-chart-outline' },
    { value: 'transactions_csv', label: 'Transactions CSV', title: 'Transactions only', desc: 'A spreadsheet-friendly list of income and expenses.', icon: 'receipt-outline' },
  ];
  return (
    <Screen refreshControl={<RefreshControl refreshing={exportsQ.isRefetching} onRefresh={() => void exportsQ.refetch()} tintColor={c.ink} />}>
      <PageHeader title="Backup & export" subtitle="Your data belongs to you" fallback="/settings" />
      <Card accent="primary" style={{ gap: spacing.md }}>
        <T variant="section">Create an export</T>
        <T variant="small" color={c.inkSoft}>Exports are prepared securely by the background worker. Download links expire after 7 days. Vault file contents are never included — metadata only in a full backup.</T>
        <View style={{ gap: spacing.sm }}>{types.map((t) => { const active = type === t.value; return (
          <Pressable key={t.value} onPress={() => setType(t.value)} accessibilityRole="radio" accessibilityState={{ selected: active }} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, borderRadius: radii.button, borderWidth: 2, borderColor: c.line, backgroundColor: active ? c.primary + '55' : c.cream }}>
            <View style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: active ? c.primary : c.paper, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={t.icon} size={20} color={c.ink} /></View>
            <View style={{ flex: 1 }}><T weight="semi">{t.title}</T><T variant="caption" color={c.inkMuted}>{t.desc}</T></View>
            <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: c.line, backgroundColor: active ? c.ink : c.cream, alignItems: 'center', justifyContent: 'center' }}>{active ? <Ionicons name="checkmark" size={15} color={c.primary} /> : null}</View>
          </Pressable>
        ); })}</View>
        <ErrorNote message={error} />
        <Button title="Request export" icon="cloud-download-outline" loading={creating} onPress={() => void create()} />
      </Card>
      <SectionHeader title="Your exports" subtitle="Newest first · available for 7 days" />
      {exportsQ.isLoading ? <LoadingView compact /> : exportsQ.isError ? <ErrorView message={errorMessage(exportsQ.error)} onRetry={() => void exportsQ.refetch()} /> : (exportsQ.data?.data ?? []).length === 0 ? <EmptyState icon="cloud-download-outline" title="No exports yet" message="Choose a format above and request your first backup. You can keep up to 3 exports in progress." accent="cyan" /> : (exportsQ.data?.data ?? []).map((ex) => (
        <Card key={ex.id} accent={ex.status === 'ready' ? 'green' : 'cyan'} style={{ gap: spacing.sm }}>
          <Row justify="space-between" gap={spacing.sm} align="flex-start"><View style={{ flex: 1 }}><T weight="bold" size={17}>{ex.type === 'full' ? 'Full JSON backup' : ex.type === 'finance_csv' ? 'Finance CSV' : 'Transactions CSV'}</T><T variant="caption" color={c.inkMuted}>Requested {formatDateTime(ex.createdAt)}</T>{ex.status === 'ready' && ex.expiresAt ? <T variant="caption" color={c.inkMuted}>Expires {formatDateTime(ex.expiresAt)}</T> : null}</View><Badge label={String(ex.status).toUpperCase()} tone={ex.status === 'ready' ? 'green' : statusTone(ex.status)} /></Row>
          {ex.status === 'queued' || ex.status === 'processing' ? <T variant="caption" color={c.inkMuted}>Preparing your file… This updates automatically. The background worker must be running.</T> : null}
          {ex.status === 'ready' ? <Row gap={spacing.sm}><Button title="Open / download" icon="download-outline" size="sm" style={{ flex: 1 }} onPress={() => void open(ex)} /><Button title="Delete" icon="trash-outline" variant="secondary" size="sm" full={false} onPress={() => remove(ex)} /></Row> : ex.status === 'failed' || ex.status === 'expired' ? <Button title="Remove" icon="trash-outline" variant="secondary" size="sm" onPress={() => remove(ex)} /> : null}
        </Card>
      ))}
      <Card accent="cyan" style={{ gap: spacing.sm }}><T weight="bold">What’s included?</T><T variant="small" color={c.inkSoft}>Tasks, habits, finance, goals, learning, notes, bookmarks, snippets, reminders, achievements, Together content you can access and preferences. Your vault files stay private on secure storage; only document names and metadata appear in a full export.</T></Card>
      <Button title="Delete account" icon="trash-outline" variant="ghost" onPress={() => router.push('/settings/delete')} />
    </Screen>
  );
}

export function LegalScreen({ documentKey }: { documentKey: 'terms' | 'privacy' }) {
  const router = useRouter(); const { c } = useTheme();
  const q = useQuery({ queryKey: ['legal', documentKey], queryFn: () => api.get<{ data: any }>(`/legal/${documentKey}`) });
  const doc = q.data?.data;
  const lines = String(doc?.body ?? '').split(/\r?\n/);
  return (
    <Screen>
      <PageHeader title={documentKey === 'terms' ? 'Terms & conditions' : 'Privacy policy'} subtitle={doc ? `Version ${doc.version} · Effective ${formatDate(doc.effectiveDate, 'long')}` : 'LifePilot legal'} fallback="/settings" />
      {q.isLoading ? <LoadingView label="Loading document…" /> : q.isError || !doc ? <ErrorView message={errorMessage(q.error)} onRetry={() => void q.refetch()} /> : (
        <>
          <Card accent={documentKey === 'terms' ? 'blue' : 'green'} style={{ gap: spacing.sm }}>
            <T variant="section">{doc.title ?? (documentKey === 'terms' ? 'Terms & Conditions' : 'Privacy Policy')}</T>
            <Row gap={6} wrap><Badge label={`Version ${doc.version}`} tone="cyan" /><Badge label={`Effective ${formatDate(doc.effectiveDate)}`} tone="yellow" /></Row>
            <T variant="caption" color={c.inkMuted}>This is the current active legal document served by LifePilot. Your continued use means you accept this version.</T>
          </Card>
          <Card style={{ gap: spacing.sm }}>
            {lines.map((line, i) => {
              const t = line.trim();
              if (!t) return <View key={i} style={{ height: 4 }} />;
              if (t.startsWith('## ')) return <T key={i} variant="subtitle" weight="bold" style={{ marginTop: spacing.sm }}>{t.slice(3)}</T>;
              if (t.startsWith('# ')) return <T key={i} variant="section" style={{ marginTop: spacing.sm }}>{t.slice(2)}</T>;
              if (t.startsWith('- ')) return <Row key={i} gap={spacing.sm} align="flex-start"><T variant="body" color={c.inkMuted}>•</T><T variant="small" style={{ flex: 1, lineHeight: 21 }}>{t.slice(2)}</T></Row>;
              return <T key={i} variant="small" style={{ lineHeight: 22 }} color={c.inkSoft}>{t.replace(/\*\*/g, '')}</T>;
            })}
          </Card>
          <Card accent="yellow"><Row gap={spacing.sm}><Ionicons name="information-circle-outline" size={20} color={c.ink} /><T variant="caption" color={c.inkSoft} style={{ flex: 1 }}>Privacy summary: your Digital Vault is never available to AI. LifePilot V1 is INR-only, has no paid plans and never sells your data.</T></Row></Card>
          <Button title="Open privacy policy" variant="secondary" icon="shield-checkmark-outline" onPress={() => router.push('/legal/privacy')} />
          <Button title="Open terms & conditions" variant="secondary" icon="reader-outline" onPress={() => router.push('/legal/terms')} />
          <Button title="Help center" variant="ghost" icon="help-circle-outline" onPress={() => router.push('/help')} />
        </>
      )}
    </Screen>
  );
}

export function DeleteAccountScreen() {
  const router = useRouter(); const { c } = useTheme(); const qc = useQueryClient();
  const [confirmation, setConfirmation] = useState(''); const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null); const [done, setDone] = useState(false);
  const del = async () => {
    if (confirmation.trim().toUpperCase() !== 'DELETE') { setError('Type DELETE exactly to confirm account deletion.'); return; }
    setBusy(true); setError(null);
    try {
      const fresh = await freshReauthToken();
      if (!fresh) {
        setError('Please sign in again, then retry account deletion.');
        await useAuthStore.getState().signOut();
        router.replace('/login');
        return;
      }
      await api.delete('/account', { body: { confirmation: 'DELETE', reason: reason.trim() || undefined }, headers: { 'X-Reauth': 'true' }, token: fresh });
      setDone(true);
      await useAuthStore.getState().signOut(); qc.clear();
    } catch (e) {
      if (e instanceof Error && 'code' in e && (e as { code?: string }).code === 'REAUTH_REQUIRED') {
        setError('Please sign in again to confirm this sensitive action, then retry.');
      } else {
        setError(errorMessage(e));
      }
    } finally { setBusy(false); }
  };
  if (done) return (
    <Screen>
      <PageHeader title="Account deletion" subtitle="Request received" fallback="/welcome" back={false} />
      <Card accent="coral" style={{ alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xxl }}>
        <View style={{ width: 76, height: 76, borderRadius: 38, backgroundColor: c.coral, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="hourglass-outline" size={34} color={c.white} /></View>
        <T variant="section" center>Your account is scheduled for deletion</T>
        <T variant="small" color={c.inkSoft} center>Access has been disabled immediately. All sharing, reminders and push tokens were revoked. Your data will be permanently purged by the background worker 30 days from now.</T>
        <T variant="caption" color={c.inkMuted} center>Changed your mind within 30 days? Contact support before the purge completes.</T>
        <Button title="Back to welcome" icon="home-outline" onPress={() => router.replace('/welcome')} />
      </Card>
    </Screen>
  );
  return (
    <Screen>
      <PageHeader title="Delete account" subtitle="This is permanent and cannot be undone after 30 days" fallback="/settings" />
      <Card accent="coral" style={{ gap: spacing.md }}>
        <Row gap={spacing.sm}><View style={{ width: 46, height: 46, borderRadius: 12, backgroundColor: c.coral, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="warning-outline" size={24} color={c.white} /></View><View style={{ flex: 1 }}><T variant="section">What happens when you delete your account</T><T variant="caption" color={c.inkMuted}>30-day grace period before permanent purge</T></View></Row>
        {['You are signed out everywhere immediately and can no longer sign in.', 'Personal reminders are disabled, push tokens removed and shared reminders cancelled.', 'Active friendships end, shared spaces are archived and pending friend requests are cancelled.', 'Your profile, tasks, habits, finance, goals, learning, notes, reminders, achievements and vault files are permanently purged after 30 days.', 'Some records may be retained where law requires it, as described in the Privacy Policy.'].map((text, i) => <Row key={i} gap={spacing.sm} align="flex-start"><Ionicons name="alert-circle-outline" size={18} color={c.coral} style={{ marginTop: 2 }} /><T variant="small" color={c.inkSoft} style={{ flex: 1 }}>{text}</T></Row>)}
      </Card>
      <Card accent="yellow" style={{ gap: spacing.sm }}><T weight="bold">Prefer a backup first?</T><T variant="small" color={c.inkSoft}>Export your data before deleting. Exports are also removed during the purge.</T><Button title="Go to backup & export" icon="cloud-download-outline" variant="secondary" size="sm" onPress={() => router.push('/settings/data')} /></Card>
      <Card style={{ gap: spacing.md }}>
        <T variant="label" color={c.inkSoft}>CONFIRM DELETION</T>
        <Input label="Type DELETE to confirm" value={confirmation} onChangeText={setConfirmation} placeholder="DELETE" autoCapitalize="characters" autoCorrect={false} icon="warning-outline" required />
        <Input label="Reason (optional)" value={reason} onChangeText={setReason} placeholder="Help us understand what went wrong" multiline maxLength={500} />
        <ErrorNote message={error} />
        <Button title="Delete my account permanently" icon="trash-outline" variant="danger" loading={busy} onPress={() => { if (confirmation.trim().toUpperCase() !== 'DELETE') { setError('Type DELETE exactly to confirm account deletion.'); return; } if (Platform.OS === 'web') { void del(); } else { Alert.alert('Delete account?', 'Your account will be blocked now and all data permanently purged after 30 days.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete account', style: 'destructive', onPress: () => void del() }]); } }} size="lg" />
        <Button title="Cancel" variant="secondary" onPress={() => router.back()} />
      </Card>
    </Screen>
  );
}

export function HelpScreen() {
  const router = useRouter(); const { c } = useTheme();
  const [search, setSearch] = useState(''); const [q, setQ] = useState(''); const [selected, setSelected] = useState<any>(null);
  useEffect(() => { const t = setTimeout(() => setQ(search.trim()), 250); return () => clearTimeout(t); }, [search]);
  const help = useQuery({ queryKey: ['help', q], queryFn: () => api.get<{ data: any[] }>(`/help${buildQuery({ q: q || undefined })}`) });
  const rows = help.data?.data ?? [];
  const faqs = ['Is LifePilot free?', 'Can AI see my vault?', 'How do offline changes sync?', 'How do I export or delete my data?'];
  return (
    <Screen refreshControl={<RefreshControl refreshing={help.isRefetching} onRefresh={() => void help.refetch()} tintColor={c.ink} />}>
      <PageHeader title="Help center" subtitle="Guides, privacy and quick answers" fallback="/more" />
      <SearchBar value={search} onChange={setSearch} placeholder="Search help articles…" />
      <Card accent="primary" style={{ gap: spacing.sm }}><Row gap={spacing.sm}><View style={{ width: 42, height: 42, borderRadius: 12, backgroundColor: c.primary, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="chatbubble-ellipses-outline" size={21} color={c.ink} /></View><View style={{ flex: 1 }}><T weight="bold">Still stuck?</T><T variant="caption" color={c.inkMuted}>Send feedback and get a ticket reference.</T></View></Row><Button title="Contact support" icon="paper-plane-outline" variant="secondary" size="sm" onPress={() => router.push('/feedback')} /></Card>
      <Row gap={spacing.sm}><Button title="Privacy" variant="secondary" icon="shield-checkmark-outline" style={{ flex: 1 }} onPress={() => router.push('/legal/privacy')} /><Button title="Terms" variant="secondary" icon="reader-outline" style={{ flex: 1 }} onPress={() => router.push('/legal/terms')} /></Row>
      <SectionHeader title={q ? `Results for “${q}”` : 'Help articles'} subtitle={`${rows.length} ${plural(rows.length, 'article')}`} />
      {help.isLoading ? <LoadingView label="Finding answers…" /> : help.isError ? <ErrorView message={errorMessage(help.error)} onRetry={() => void help.refetch()} /> : rows.length === 0 ? <EmptyState icon="help-circle-outline" title="No articles found" message="Try a simpler search like “vault”, “offline”, “reminders” or “delete”." actionLabel="Send feedback" onAction={() => router.push('/feedback')} accent="cyan" /> : rows.map((a) => (
        <Card key={a.slug} accent="cyan" onPress={() => setSelected(a)} style={{ gap: 6 }}>
          <Row justify="space-between" gap={spacing.sm}><T weight="bold" size={17} style={{ flex: 1 }}>{a.title}</T><Ionicons name="chevron-forward" size={18} color={c.inkMuted} /></Row>
          <T variant="small" color={c.inkMuted} numberOfLines={2}>{String(a.body ?? '').replace(/[#*_`]/g, '').slice(0, 160)}</T>
          <Row gap={5} wrap>{(a.keywords ?? []).slice(0, 4).map((k: string) => <Badge key={k} label={k} tone="neutral" />)}</Row>
        </Card>
      ))}
      {!q ? <><SectionHeader title="Popular questions" />{faqs.map((f) => <Card key={f} onPress={() => setSearch(f.replace(/[?]/g, '').split(' ').slice(-2).join(' '))} style={{ paddingVertical: spacing.md }}><Row justify="space-between"><T variant="small" weight="semi" style={{ flex: 1 }}>{f}</T><Ionicons name="arrow-forward" size={17} color={c.inkMuted} /></Row></Card>)}</> : null}
      <Sheet visible={Boolean(selected)} onClose={() => setSelected(null)} title={selected?.title ?? 'Help article'} footer={<Button title="Close article" variant="secondary" onPress={() => setSelected(null)} />}>
        <ScrollView style={{ maxHeight: 440 }} contentContainerStyle={{ gap: spacing.sm }}>
          {String(selected?.body ?? '').split(/\r?\n/).map((line: string, i: number) => { const t = line.trim(); if (!t) return <View key={i} style={{ height: 4 }} />; if (t.startsWith('## ')) return <T key={i} variant="subtitle" weight="bold">{t.slice(3)}</T>; if (t.startsWith('- ')) return <T key={i} variant="small" color={c.inkSoft}>• {t.slice(2)}</T>; return <T key={i} variant="small" color={c.inkSoft} style={{ lineHeight: 22 }}>{t.replace(/\*\*/g, '')}</T>; })}
        </ScrollView>
      </Sheet>
    </Screen>
  );
}

export function FeedbackScreen() {
  const router = useRouter(); const { c } = useTheme(); const qc = useQueryClient();
  const history = useQuery({ queryKey: ['feedback'], queryFn: () => api.get<{ data: any[] }>('/feedback') });
  const [category, setCategory] = useState('bug'); const [message, setMessage] = useState(''); const [email, setEmail] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null); const [ticket, setTicket] = useState<any>(null);
  const submit = async () => {
    if (message.trim().length < 5) { setError('Please add at least 5 characters so we can understand the issue.'); return; }
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError('Contact email does not look valid.'); return; }
    setBusy(true); setError(null);
    try { const res = await api.post<{ data: any }>('/feedback', { category, message: message.trim(), contactEmail: email.trim() || null }); setTicket(res.data); setMessage(''); void qc.invalidateQueries({ queryKey: ['feedback'] }); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <Screen>
      <PageHeader title="Send feedback" subtitle="Help make LifePilot better" fallback="/more" />
      {ticket ? <Card accent="green" style={{ gap: spacing.sm }}><Row gap={spacing.sm}><Ionicons name="checkmark-circle" size={24} color={c.green} /><View style={{ flex: 1 }}><T weight="bold" size={18}>Thanks — feedback received!</T><T variant="small" color={c.inkSoft}>Your ticket reference is <T weight="bold" size={14}>{ticket.ticketRef}</T>. Keep it for follow-up.</T></View></Row><Button title="Send another" variant="secondary" icon="add" size="sm" onPress={() => setTicket(null)} /></Card> : (
        <Card style={{ gap: spacing.md }}>
          <View style={{ gap: spacing.sm }}><T variant="label" color={c.inkSoft}>WHAT IS THIS ABOUT?</T><Chips options={[{ label: 'Bug', value: 'bug' }, { label: 'Feature idea', value: 'feature' }, { label: 'Content', value: 'content' }, { label: 'Account', value: 'account' }, { label: 'Other', value: 'other' }]} value={category} onChange={(v) => setCategory(String(v))} accent="green" /></View>
          <Input label="Message" value={message} onChangeText={setMessage} placeholder="Describe what happened, what you expected and any steps to reproduce…" multiline inputStyle={{ minHeight: 150 }} required maxLength={5000} hint={`${message.trim().length}/5000 characters`} />
          <Input label="Contact email (optional)" value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" icon="mail-outline" maxLength={200} hint="Leave blank to use your account email." />
          <ErrorNote message={error} />
          <Button title="Submit feedback" icon="paper-plane-outline" loading={busy} onPress={() => void submit()} size="lg" />
          <T variant="caption" color={c.inkMuted}>Please don’t include passwords, OTPs, full card numbers or vault document contents in feedback.</T>
        </Card>
      )}
      <Card accent="cyan"><Row gap={spacing.sm}><Ionicons name="bug-outline" size={20} color={c.inkSoft} /><T variant="caption" color={c.inkSoft} style={{ flex: 1 }}>Bug reports include app platform and version automatically to help us fix issues faster.</T></Row></Card>
      <SectionHeader title="Your feedback" subtitle="Recent submissions and status" />
      {history.isLoading ? <LoadingView compact /> : history.isError ? <ErrorNote message={errorMessage(history.error)} /> : (history.data?.data ?? []).length === 0 ? <EmptyState icon="chatbubble-ellipses-outline" title="No feedback sent yet" message="Found something confusing or broken? Tell us above." accent="cyan" /> : (history.data?.data ?? []).map((f) => (
        <Card key={f.id} style={{ gap: 6 }} accent={f.status === 'resolved' || f.status === 'closed' ? 'green' : 'yellow'}>
          <Row justify="space-between" gap={spacing.sm}><Row gap={6}><Badge label={String(f.category).toUpperCase()} tone="cyan" /><Badge label={String(f.status).replace(/_/g, ' ').toUpperCase()} tone={f.status === 'resolved' || f.status === 'closed' ? 'green' : 'yellow'} /></Row><T variant="caption" color={c.inkMuted}>{f.ticketRef}</T></Row>
          <T variant="small" color={c.inkSoft} numberOfLines={3}>{f.message}</T>
          <T variant="caption" color={c.inkMuted}>Sent {formatDateTime(f.createdAt)}</T>
        </Card>
      ))}
      <Row gap={spacing.sm}><Button title="Help center" variant="secondary" icon="help-circle-outline" style={{ flex: 1 }} onPress={() => router.push('/help')} /><Button title="Privacy" variant="secondary" icon="shield-checkmark-outline" style={{ flex: 1 }} onPress={() => router.push('/legal/privacy')} /></Row>
    </Screen>
  );
}
