import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, Share, View } from 'react-native';
import { Alert } from '../lib/alert';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { Badge, Button, Card, Chips, DateField, EmptyState, ErrorNote, ErrorView, Input, LoadingView, PageHeader, ProgressBar, Row, Screen, SearchBar, SectionHeader, Sheet, T } from '../components/ui';
import { useTheme, radii, spacing } from '../lib/theme';
import { api, errorMessage, makeIdempotencyKey } from '../lib/api';
import { useAuthStore } from '../lib/auth';
import { formatDate, formatDateTime, formatTime, initials, today as todayStr } from '../lib/format';
import { addDays } from '@lifepilot/shared';

const TZ_OFFSETS: Record<string, string> = { 'Asia/Kolkata': '+05:30', 'UTC': '+00:00', 'Europe/London': '+00:00', 'Asia/Dubai': '+04:00', 'Asia/Singapore': '+08:00', 'America/New_York': '-05:00' };
const SPACE_TZ = [{ label: 'India (IST)', value: 'Asia/Kolkata' }, { label: 'UTC', value: 'UTC' }, { label: 'London', value: 'Europe/London' }, { label: 'New York', value: 'America/New_York' }, { label: 'Singapore', value: 'Asia/Singapore' }];
const EVENT_LABEL: Record<string, string> = { space_joined: 'joined the space', shared_goal_created: 'created a shared goal', shared_goal_contribution: 'added progress to a goal', shared_goal_agreed: 'agreed to a shared goal', shared_goal_completed: 'completed a shared goal', shared_goal_archived: 'archived a shared goal', shared_goal_updated: 'updated a shared goal', shared_task_created: 'created a shared task', shared_task_completed: 'completed a shared task', shared_task_reopened: 'reopened a shared task', shared_task_updated: 'updated a shared task', shared_habit_created: 'created a shared habit', shared_habit_completed: 'checked in to a shared habit', shared_habit_updated: 'updated a shared habit', shared_habit_archived: 'archived a shared habit', shared_reminder_created: 'set a shared reminder', shared_reminder_accepted: 'accepted a shared reminder', shared_reminder_declined: 'declined a shared reminder', shared_reminder_cancelled: 'cancelled a shared reminder', shared_reminder_updated: 'updated a shared reminder' };
const REACTIONS = [{ type: 'heart', emoji: '❤️', label: 'Love' }, { type: 'clap', emoji: '👏', label: 'Clap' }, { type: 'star', emoji: '⭐', label: 'Star' }, { type: 'rocket', emoji: '🚀', label: 'Rocket' }, { type: 'fire', emoji: '🔥', label: 'Fire' }];
const isoFromLocal = (date: string, time: string, tz: string) => new Date(`${date}T${time}:00${TZ_OFFSETS[tz] ?? '+05:30'}`).toISOString();

function SpaceNav({ id, current }: { id: string; current: string }) {
  const router = useRouter(); const { c } = useTheme();
  const items = [{ key: 'home', label: 'Overview', icon: 'home-outline', href: `/together/${id}` }, { key: 'goals', label: 'Goals', icon: 'trophy-outline', href: `/together/${id}/goals` }, { key: 'tasks', label: 'Tasks', icon: 'checkbox-outline', href: `/together/${id}/tasks` }, { key: 'habits', label: 'Habits', icon: 'flame-outline', href: `/together/${id}/habits` }, { key: 'calendar', label: 'Calendar', icon: 'calendar-outline', href: `/together/${id}/calendar` }, { key: 'progress', label: 'Progress', icon: 'trending-up-outline', href: `/together/${id}/progress` }, { key: 'settings', label: 'Safety', icon: 'shield-checkmark-outline', href: `/together/${id}/settings` }];
  return <Row gap={spacing.sm} wrap>{items.map((it) => <Pressable key={it.key} onPress={() => { if (it.key !== current) router.push(it.href as never); }} accessibilityRole="button" accessibilityLabel={it.label} style={{ minHeight: 40, paddingHorizontal: 12, borderRadius: 20, borderWidth: 2, borderColor: c.line, backgroundColor: it.key === current ? c.primary : c.cream, flexDirection: 'row', alignItems: 'center', gap: 5 }}><Ionicons name={it.icon as any} size={15} color={c.ink} /><T variant="caption" weight="bold">{it.label}</T></Pressable>)}</Row>;
}
function useSpace(id: string) { return useQuery({ queryKey: ['space', id], queryFn: () => api.get<{ data: any }>(`/spaces/${id}`), enabled: Boolean(id) }); }

export function TogetherReferScreen() {
  const router = useRouter(); const { c, shadowSm } = useTheme(); const qc = useQueryClient();
  const q = useQuery({ queryKey: ['referrals'], queryFn: () => api.get<{ data: any }>('/referrals') });
  const [code, setCode] = useState(''); const [redeeming, setRedeeming] = useState(false); const [error, setError] = useState<string | null>(null); const [copied, setCopied] = useState(false);
  const d = q.data?.data;
  const copy = async () => { if (!d?.code) return; await Clipboard.setStringAsync(d.code); setCopied(true); setTimeout(() => setCopied(false), 1800); };
  const share = async () => { if (!d) return; try { await Share.share({ message: `Join me on LifePilot — a calm home for tasks, money, habits and goals. Use my friend code ${d.code} in Together → Refer a friend: ${d.shareUrl}` }); } catch { /* ignore */ } };
  const redeem = async () => {
    const value = code.trim().toUpperCase(); if (!value) { setError('Enter a friend’s referral code.'); return; }
    setRedeeming(true); setError(null);
    try { const res = await api.post<{ data: { space: { id: string } } }>('/referrals/redeem', { code: value }); ['referrals', 'friends', 'friend-requests', 'spaces', 'notifications', 'dashboard'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); Alert.alert('You’re connected!', 'You and your friend are now friends with a private Together space.', [{ text: 'Open our space', onPress: () => router.replace(`/together/${res.data.space.id}`) }, { text: 'Stay here', style: 'cancel' }]); }
    catch (e) { setError(errorMessage(e)); } finally { setRedeeming(false); }
  };
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={c.ink} />}>
      <PageHeader title="Refer a friend" subtitle="Your personal invite code" fallback="/together/friends" right={<Pressable onPress={() => router.push('/together/friends')} accessibilityLabel="Friends and requests" style={{ width: 46, height: 46, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.cyan, alignItems: 'center', justifyContent: 'center', ...shadowSm(3) }}><Ionicons name="people-outline" size={21} color={c.ink} /></Pressable>} />
      {q.isLoading ? <LoadingView label="Generating your code…" /> : q.isError || !d ? <ErrorView message={errorMessage(q.error)} onRetry={() => void q.refetch()} /> : (
        <>
          <Card accent="primary" style={{ alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xl, backgroundColor: c.primary }}>
            <T variant="label" color={c.inkSoft}>YOUR PERMANENT FRIEND CODE</T>
            <View style={{ borderWidth: 2, borderStyle: 'dashed', borderColor: c.line, borderRadius: radii.card, backgroundColor: c.cream, paddingVertical: spacing.md, paddingHorizontal: spacing.xl, ...shadowSm(3) }}><T weight="bold" size={36} style={{ letterSpacing: 3 }}>{d.code}</T></View>
            <T variant="small" color={c.inkSoft} center style={{ maxWidth: 300 }}>Share this code with a friend. When they redeem it once, you become friends and get a private Together space automatically.</T>
            <Row gap={spacing.sm}><Button title={copied ? 'Copied!' : 'Copy code'} icon={copied ? 'checkmark' : 'copy-outline'} variant={copied ? 'green' : 'secondary'} size="sm" full={false} onPress={() => void copy()} /><Button title="Share invite" icon="share-social-outline" variant="secondary" size="sm" full={false} onPress={() => void share()} /></Row>
          </Card>
          <Card style={{ gap: spacing.md }}>
            <T variant="section">Have a friend’s code?</T>
            <T variant="small" color={c.inkSoft}>Redeem it to connect instantly. Each person can redeem one code, and your own code cannot be used by you.</T>
            <Input label="Friend’s referral code" value={code} onChangeText={(v) => setCode(v.toUpperCase())} placeholder="e.g. LP1A2B3C" icon="key-outline" autoCapitalize="characters" autoCorrect={false} maxLength={20} />
            <ErrorNote message={error} />
            <Button title="Redeem & connect" icon="people-outline" loading={redeeming} onPress={() => void redeem()} />
          </Card>
          <SectionHeader title="Friends who joined with your code" subtitle={`${d.referrals?.length ?? 0} connected`} />
          {(d.referrals ?? []).length === 0 ? <EmptyState icon="person-add-outline" title="No one has used your code yet" message="Send your code to a friend you’d like to share goals, tasks and habits with." actionLabel="Share invite" onAction={() => void share()} accent="cyan" /> : (d.referrals ?? []).map((r: any) => (
            <Card key={r.id} accent="cyan" style={{ paddingVertical: spacing.md }}><Row gap={spacing.md}><View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: c.cyan, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><T weight="bold">{initials(r.invitee?.displayName)}</T></View><View style={{ flex: 1 }}><T weight="semi">{r.invitee?.displayName ?? 'LifePilot friend'}</T><T variant="caption" color={c.inkMuted}>Joined {formatDate(r.acceptedAt ?? r.createdAt)}</T></View><Badge label={String(r.status).toUpperCase()} tone={r.status === 'accepted' ? 'green' : 'yellow'} /></Row></Card>
          ))}
          <Card accent="yellow"><Row gap={spacing.sm}><Ionicons name="shield-checkmark-outline" size={19} color={c.ink} /><T variant="caption" color={c.inkSoft} style={{ flex: 1 }}>{d.note} You can block or report anyone from a shared space’s Safety tab.</T></Row></Card>
        </>
      )}
    </Screen>
  );
}

export function TogetherFriendsScreen() {
  const router = useRouter(); const { c, shadowSm } = useTheme(); const qc = useQueryClient(); const myId = useAuthStore((s) => s.userId);
  const [sheet, setSheet] = useState(false); const [code, setCode] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null); const [search, setSearch] = useState(''); const [tab, setTab] = useState<'friends' | 'requests' | 'spaces'>('friends');
  const friends = useQuery({ queryKey: ['friends'], queryFn: () => api.get<{ data: any[] }>('/friends') });
  const requests = useQuery({ queryKey: ['friend-requests'], queryFn: () => api.get<{ data: any[] }>('/friend-requests?direction=all') });
  const spaces = useQuery({ queryKey: ['spaces'], queryFn: () => api.get<{ data: any[] }>('/spaces') });
  const invalidate = () => ['friends', 'friend-requests', 'spaces', 'referrals', 'notifications', 'dashboard'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] }));
  const send = async () => {
    if (!code.trim()) { setError('Enter your friend’s referral code.'); return; }
    setBusy(true); setError(null);
    try { await api.post('/friend-requests', { code: code.trim().toUpperCase() }); setSheet(false); setCode(''); setTab('requests'); invalidate(); Alert.alert('Request sent', 'Your friend has 30 days to accept. You’ll see it under Requests → Sent.'); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  const respond = async (r: any, action: 'accept' | 'reject' | 'cancel') => {
    try { await api.patch(`/friend-requests/${r.id}`, { action }); invalidate(); if (action === 'accept') Alert.alert('You’re now friends!', 'A private Together space is ready for you both.', [{ text: 'Later', style: 'cancel' }, { text: 'Open space', onPress: () => { setTab('spaces'); void spaces.refetch(); } }]); } catch (e) { Alert.alert('Could not update request', errorMessage(e)); }
  };
  const openFriend = async (f: any) => {
    if (f.spaceId) { router.push(`/together/${f.spaceId}`); return; }
    try { const res = await api.post<{ data: { id: string } }>('/spaces', { friendId: f.userId }); invalidate(); router.push(`/together/${res.data.id}`); } catch (e) { Alert.alert('Could not open space', errorMessage(e)); }
  };
  const friendRows = (friends.data?.data ?? []).filter((f) => !search.trim() || f.displayName?.toLowerCase().includes(search.trim().toLowerCase()));
  const reqRows = requests.data?.data ?? []; const incoming = reqRows.filter((r) => r.direction === 'incoming'); const outgoing = reqRows.filter((r) => r.direction === 'outgoing');
  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <Screen refreshControl={<RefreshControl refreshing={friends.isRefetching || requests.isRefetching || spaces.isRefetching} onRefresh={() => { void friends.refetch(); void requests.refetch(); void spaces.refetch(); }} tintColor={c.ink} />}>
        <PageHeader title="Together" subtitle="Share the load with people you trust" fallback="/more" right={<Pressable onPress={() => router.push('/together/refer')} accessibilityLabel="Refer a friend" style={{ width: 46, height: 46, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center', ...shadowSm(3) }}><Ionicons name="gift-outline" size={22} color={c.ink} /></Pressable>} />
        <Card accent="cyan" style={{ backgroundColor: c.cyan, gap: spacing.sm }}>
          <Row gap={spacing.sm}><View style={{ width: 46, height: 46, borderRadius: 12, backgroundColor: c.cream, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="people" size={25} color={c.ink} /></View><View style={{ flex: 1 }}><T variant="section">Friends make habits stick</T><T variant="caption" color={c.inkSoft}>Shared goals, tasks, habits and reminders in private pair spaces.</T></View></Row>
          <Row gap={spacing.sm}><Button title="Refer a friend" icon="gift-outline" variant="secondary" size="sm" style={{ flex: 1 }} onPress={() => router.push('/together/refer')} /><Button title="Add by code" icon="person-add-outline" size="sm" style={{ flex: 1 }} onPress={() => { setError(null); setSheet(true); }} /></Row>
        </Card>
        <Chips options={[{ label: `Friends · ${friends.data?.data?.length ?? 0}`, value: 'friends' }, { label: `Requests · ${reqRows.length}`, value: 'requests' }, { label: `Spaces · ${spaces.data?.data?.length ?? 0}`, value: 'spaces' }]} value={tab} onChange={(v) => setTab(v as typeof tab)} accent="primary" />
        {tab === 'friends' ? (
          <>
            <SearchBar value={search} onChange={setSearch} placeholder="Search friends…" />
            {friends.isLoading ? <LoadingView label="Loading friends…" /> : friends.isError ? <ErrorView message={errorMessage(friends.error)} onRetry={() => void friends.refetch()} /> : friendRows.length === 0 ? <EmptyState icon="people-outline" title={search ? 'No friends match that name' : 'No friends yet'} message="Share your personal code or ask a friend for theirs. Once connected, a private Together space opens automatically." actionLabel="Refer a friend" onAction={() => router.push('/together/refer')} accent="cyan" /> : friendRows.map((f) => (
              <Card key={f.friendshipId} accent="green" onPress={() => void openFriend(f)} style={{ gap: spacing.sm }}>
                <Row gap={spacing.md}><View style={{ width: 50, height: 50, borderRadius: 25, backgroundColor: c.primary, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><T weight="bold" size={19}>{initials(f.displayName)}</T></View><View style={{ flex: 1 }}><T weight="bold" size={18}>{f.displayName}</T><T variant="caption" color={c.inkMuted}>Friends since {formatDate(f.friendsSince)}</T></View><View style={{ width: 38, height: 38, borderRadius: 10, backgroundColor: c.cream, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="arrow-forward" size={19} color={c.ink} /></View></Row>
                <Row gap={6}><Badge label="Private pair space" tone="cyan" icon="lock-closed-outline" /><Badge label="Chat-free" tone="neutral" /></Row>
              </Card>
            ))}
            <Card accent="yellow"><Row gap={spacing.sm}><Ionicons name="hand-left-outline" size={19} color={c.ink} /><T variant="caption" color={c.inkSoft} style={{ flex: 1 }}>Together has no open feed or private messaging. You only see shared goals, tasks, habits, reminders and opt-in progress with your friend.</T></Row></Card>
          </>
        ) : null}
        {tab === 'requests' ? (
          <>
            <Button title="Send a friend request by code" icon="person-add-outline" onPress={() => { setError(null); setSheet(true); }} />
            <SectionHeader title="Received" subtitle={`${incoming.length} waiting for you`} />
            {requests.isLoading ? <LoadingView compact /> : incoming.length === 0 ? <Card flat><Row gap={spacing.sm}><Ionicons name="mail-open-outline" size={20} color={c.inkMuted} /><T variant="small" color={c.inkMuted} style={{ flex: 1 }}>No incoming requests. Requests expire automatically after 30 days.</T></Row></Card> : incoming.map((r) => (
              <Card key={r.id} accent="primary" style={{ gap: spacing.sm }}>
                <Row gap={spacing.md}><View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.primary, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><T weight="bold">{initials(r.sender?.displayName)}</T></View><View style={{ flex: 1 }}><T weight="bold">{r.sender?.displayName ?? 'LifePilot user'}</T><T variant="caption" color={c.inkMuted}>Wants to connect · expires {formatDate(r.expiresAt)}</T></View></Row>
                <Row gap={spacing.sm}><Button title="Accept" icon="checkmark" variant="green" size="sm" style={{ flex: 1 }} onPress={() => void respond(r, 'accept')} /><Button title="Decline" icon="close" variant="secondary" size="sm" style={{ flex: 1 }} onPress={() => void respond(r, 'reject')} /></Row>
              </Card>
            ))}
            <SectionHeader title="Sent" subtitle={`${outgoing.length} pending`} />
            {outgoing.length === 0 ? <Card flat><T variant="small" color={c.inkMuted}>No sent requests waiting. Share your own code from Refer a friend to let others connect with you.</T></Card> : outgoing.map((r) => (
              <Card key={r.id} accent="cyan" style={{ paddingVertical: spacing.md }}><Row gap={spacing.md}><View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c.cyan, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><T weight="bold">{initials(r.recipient?.displayName)}</T></View><View style={{ flex: 1 }}><T weight="semi">{r.recipient?.displayName ?? 'LifePilot user'}</T><T variant="caption" color={c.inkMuted}>Sent {formatDate(r.createdAt)} · expires {formatDate(r.expiresAt)}</T></View><Button title="Cancel" variant="secondary" size="sm" full={false} onPress={() => void respond(r, 'cancel')} /></Row></Card>
            ))}
          </>
        ) : null}
        {tab === 'spaces' ? (
          <>
            {spaces.isLoading ? <LoadingView label="Opening shared spaces…" /> : spaces.isError ? <ErrorView message={errorMessage(spaces.error)} onRetry={() => void spaces.refetch()} /> : (spaces.data?.data ?? []).length === 0 ? <EmptyState icon="home-outline" title="No shared spaces yet" message="Connect with a friend to open a private space for shared goals, tasks, habits and reminders." actionLabel="Add a friend" onAction={() => { setError(null); setSheet(true); }} accent="primary" /> : (spaces.data?.data ?? []).map((s) => (
              <Card key={s.id} accent="primary" onPress={() => router.push(`/together/${s.id}`)} style={{ gap: spacing.sm }}>
                <Row gap={spacing.md}><View style={{ width: 50, height: 50, borderRadius: 14, backgroundColor: c.primary, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="home" size={24} color={c.ink} /></View><View style={{ flex: 1 }}><T weight="bold" size={18}>{s.title}</T><T variant="caption" color={c.inkMuted}>{(s.members ?? []).map((m: any) => m.displayName).join(' & ')}</T></View><Ionicons name="chevron-forward" size={19} color={c.inkMuted} /></Row>
                <Row gap={6} wrap><Badge label={`${s.counts?.goals ?? 0} goals`} tone="yellow" /><Badge label={`${s.counts?.tasks ?? 0} tasks`} tone="cyan" /><Badge label={`${s.counts?.habits ?? 0} habits`} tone="green" /><Badge label={`${s.counts?.upcomingReminders ?? 0} reminders`} tone="coral" /></Row>
                {s.muted ? <Badge label="Muted" tone="neutral" icon="notifications-off-outline" /> : null}
              </Card>
            ))}
            <Card accent="cyan"><Row gap={spacing.sm}><Ionicons name="lock-closed-outline" size={19} color={c.ink} /><T variant="caption" color={c.inkSoft} style={{ flex: 1 }}>Each friendship gets its own private space. Leaving or blocking someone immediately removes access and archives the space.</T></Row></Card>
          </>
        ) : null}
      </Screen>
      <Sheet visible={sheet} onClose={() => setSheet(false)} title="Add a friend by code" footer={<Button title="Send friend request" loading={busy} onPress={() => void send()} />}>
        <T variant="small" color={c.inkSoft}>Ask your friend for the code on their Together → Refer a friend screen. Requests expire after 30 days.</T>
        <Input label="Friend’s code" value={code} onChangeText={(v) => setCode(v.toUpperCase())} placeholder="e.g. LP1A2B3C" icon="key-outline" autoCapitalize="characters" autoCorrect={false} required maxLength={20} autoFocus />
        <ErrorNote message={error} />
        <Button title="Scan? No — just enter the code" variant="ghost" size="sm" onPress={() => setSheet(false)} />
      </Sheet>
    </View>
  );
}

export function SharedSpaceScreen() {
  const router = useRouter(); const { c, shadowSm } = useTheme(); const { id } = useLocalSearchParams<{ id: string }>();
  const space = useSpace(String(id));
  const activity = useQuery({ queryKey: ['space-activity', id, 6], queryFn: () => api.get<{ data: any[] }>(`/spaces/${id}/activity?limit=6`), enabled: Boolean(id) });
  const s = space.data?.data;
  const tiles: Array<{ label: string; sub: string; icon: any; href: string; accent: 'primary' | 'cyan' | 'green' | 'coral' | 'blue' | 'yellow'; count?: number }> = [
    { label: 'Shared goals', sub: 'Agree, contribute, celebrate', icon: 'trophy-outline', href: `/together/${id}/goals`, accent: 'primary', count: s?.counts?.goals },
    { label: 'Shared tasks', sub: 'Assign and complete together', icon: 'checkbox-outline', href: `/together/${id}/tasks`, accent: 'cyan', count: s?.counts?.tasks },
    { label: 'Shared habits', sub: 'Opt in and check in', icon: 'flame-outline', href: `/together/${id}/habits`, accent: 'coral', count: s?.counts?.habits },
    { label: 'Reminders & calendar', sub: 'Accept before you get nudged', icon: 'calendar-outline', href: `/together/${id}/calendar`, accent: 'blue', count: s?.counts?.upcomingReminders },
    { label: 'Progress & cheers', sub: 'See momentum, send reactions', icon: 'trending-up-outline', href: `/together/${id}/progress`, accent: 'green' },
    { label: 'Privacy & safety', sub: 'Policies, mute, report, leave', icon: 'shield-checkmark-outline', href: `/together/${id}/settings`, accent: 'yellow' },
  ];
  return (
    <Screen refreshControl={<RefreshControl refreshing={space.isRefetching || activity.isRefetching} onRefresh={() => { void space.refetch(); void activity.refetch(); }} tintColor={c.ink} />}>
      <PageHeader title={s?.title ?? 'Shared space'} subtitle="Private Together workspace" fallback="/together/friends" right={<Pressable onPress={() => router.push(`/together/${id}/settings`)} accessibilityLabel="Space safety settings" style={{ width: 46, height: 46, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignItems: 'center', justifyContent: 'center', ...shadowSm(3) }}><Ionicons name="settings-outline" size={21} color={c.ink} /></Pressable>} />
      {space.isLoading ? <LoadingView label="Opening your shared space…" /> : space.isError || !s ? <ErrorView message={errorMessage(space.error)} onRetry={() => void space.refetch()} /> : (
        <>
          <Card accent="primary" style={{ backgroundColor: c.primary, gap: spacing.md }}>
            <Row gap={spacing.md}>
              <View style={{ flexDirection: 'row' }}>{(s.members ?? []).slice(0, 2).map((m: any, i: number) => <View key={m.userId} style={{ width: 54, height: 54, borderRadius: 27, marginLeft: i === 0 ? 0 : -14, backgroundColor: i === 0 ? c.cream : c.cyan, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><T weight="bold" size={19}>{initials(m.displayName)}</T></View>)}</View>
              <View style={{ flex: 1 }}><T variant="section">{s.title}</T><T variant="caption" color={c.inkSoft}>{(s.members ?? []).map((m: any) => m.displayName).join(' & ')}</T><Row gap={6} style={{ marginTop: 5 }}><Badge label={s.role === 'owner' ? 'You own this space' : 'Member'} tone="cyan" /><Badge label={s.muted ? 'Muted' : 'Notifications on'} tone={s.muted ? 'neutral' : 'green'} /></Row></View>
            </Row>
            <Button title="Open privacy & safety" variant="secondary" icon="shield-checkmark-outline" size="sm" onPress={() => router.push(`/together/${id}/settings`)} />
          </Card>
          <Row gap={spacing.sm} align="stretch" wrap>
            {tiles.map((t) => (
              <Card key={t.label} accent={t.accent === 'yellow' ? 'primary' : t.accent} onPress={() => router.push(t.href as never)} style={{ flexBasis: '47%', flexGrow: 1, gap: 5, padding: spacing.md }}>
                <View style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: t.accent === 'coral' ? c.coral : t.accent === 'blue' ? c.blue : t.accent === 'cyan' ? c.cyan : t.accent === 'green' ? c.green : t.accent === 'primary' || t.accent === 'yellow' ? c.primary : c.paper, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={t.icon} size={20} color={t.accent === 'coral' || t.accent === 'blue' ? c.white : c.ink} /></View>
                <T weight="bold" size={16}>{t.label}</T>
                <T variant="caption" color={c.inkMuted}>{t.sub}</T>
                {t.count != null ? <Badge label={`${t.count} active`} tone="neutral" /> : null}
              </Card>
            ))}
          </Row>
          <Row gap={spacing.sm}><Button title="Add goal" icon="trophy-outline" variant="secondary" size="sm" style={{ flex: 1 }} onPress={() => router.push(`/together/${id}/goals` as never)} /><Button title="Add task" icon="checkbox-outline" variant="secondary" size="sm" style={{ flex: 1 }} onPress={() => router.push(`/together/${id}/tasks` as never)} /><Button title="Add habit" icon="flame-outline" variant="secondary" size="sm" style={{ flex: 1 }} onPress={() => router.push(`/together/${id}/habits` as never)} /></Row>
          <SectionHeader title="Recent activity" actionLabel="See progress" onAction={() => router.push(`/together/${id}/progress`)} />
          {activity.isLoading ? <LoadingView compact /> : (activity.data?.data ?? []).length === 0 ? <Card flat><T variant="small" color={c.inkMuted}>Nothing shared yet. Add a goal or task and it will show up here for your friend.</T></Card> : activity.data!.data.map((a) => (
            <Card key={a.id} style={{ paddingVertical: spacing.md }} accent="cyan"><Row gap={spacing.md}><View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: c.paper, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="sparkles-outline" size={17} color={c.ink} /></View><View style={{ flex: 1 }}><T variant="small" weight="semi">{a.actorName} {EVENT_LABEL[a.eventType] ?? String(a.eventType).replace(/_/g, ' ')}</T><T variant="caption" color={c.inkMuted} numberOfLines={1}>{a.metadata?.title ?? ''}{a.metadata?.title ? ' · ' : ''}{formatDateTime(a.createdAt)}</T></View></Row></Card>
          ))}
          <Card accent="cyan"><Row gap={spacing.sm}><Ionicons name="lock-closed-outline" size={19} color={c.ink} /><T variant="caption" color={c.inkSoft} style={{ flex: 1 }}>This is a private space for accepted friends. Shared data is never visible to people outside this space, and your personal Vault is never shared.</T></Row></Card>
        </>
      )}
    </Screen>
  );
}

export function SharedGoalsScreen() {
  const router = useRouter(); const { c } = useTheme(); const { id } = useLocalSearchParams<{ id: string }>(); const qc = useQueryClient(); const myId = useAuthStore((s) => s.userId);
  const space = useSpace(String(id)); const goals = useQuery({ queryKey: ['space-goals', id], queryFn: () => api.get<{ data: any[] }>(`/spaces/${id}/goals`), enabled: Boolean(id) });
  const [sheet, setSheet] = useState<'new' | 'contribution' | null>(null); const [activeGoal, setActiveGoal] = useState<any>(null); const [title, setTitle] = useState(''); const [target, setTarget] = useState(''); const [unit, setUnit] = useState('units'); const [dueDate, setDueDate] = useState(''); const [amount, setAmount] = useState(''); const [note, setNote] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const invalidate = () => ['space-goals', 'space', 'spaces', 'space-progress', 'space-activity', 'notifications', 'dashboard'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] }));
  const create = async () => {
    const t = Number(target); if (!title.trim() || !(t > 0)) { setError('Give the goal a title and a target above zero.'); return; }
    setBusy(true); setError(null);
    try { await api.post(`/spaces/${id}/goals`, { title: title.trim(), target: t, unit: unit.trim() || 'units', dueAt: dueDate ? `${dueDate}T12:00:00.000Z` : null }); setSheet(null); setTitle(''); setTarget(''); setUnit('units'); setDueDate(''); invalidate(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  const act = async (goal: any, action: string) => { try { await api.patch(`/shared-goals/${goal.id}`, { action, expectedVersion: goal.version }); invalidate(); } catch (e) { Alert.alert('Could not update goal', errorMessage(e)); } };
  const contribute = async () => {
    const a = Number(amount); if (!activeGoal || !Number.isFinite(a) || a === 0) { setError('Enter a non-zero amount (negative corrects a mistake).'); return; }
    setBusy(true); setError(null);
    try { await api.post(`/shared-goals/${activeGoal.id}/contributions`, { amount: a, note: note.trim() || null }, { headers: { 'Idempotency-Key': makeIdempotencyKey('contrib') } }); setSheet(null); setAmount(''); setNote(''); invalidate(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  const remove = (goal: any) => { Alert.alert('Delete shared goal?', 'Its progress history will be removed for both friends.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: async () => { try { await api.delete(`/shared-goals/${goal.id}`); invalidate(); } catch (e) { Alert.alert('Could not delete goal', errorMessage(e)); } } }]); };
  const removeContribution = (goal: any, cItem: any) => { Alert.alert('Remove contribution?', `Remove ${cItem.amount} ${goal.unit} added by ${cItem.userName}?`, [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: async () => { try { await api.delete(`/shared-goals/${goal.id}/contributions/${cItem.id}`); invalidate(); } catch (e) { Alert.alert('Could not remove contribution', errorMessage(e)); } } }]); };
  const rows = goals.data?.data ?? [];
  const statusTone = (s: string): 'yellow' | 'green' | 'coral' | 'neutral' => s === 'active' ? 'green' : s === 'completed' ? 'yellow' : s === 'pending_agreement' ? 'coral' : 'neutral';
  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <Screen refreshControl={<RefreshControl refreshing={goals.isRefetching} onRefresh={() => void goals.refetch()} tintColor={c.ink} />} contentStyle={{ paddingBottom: 100 }}>
        <PageHeader title="Shared goals" subtitle={space.data?.data?.title ?? 'Together'} fallback={`/together/${id}`} />
        <SpaceNav id={String(id)} current="goals" />
        <Card accent="primary" style={{ gap: spacing.sm }}><Row gap={spacing.sm}><Ionicons name="hand-left-outline" size={21} color={c.ink} /><View style={{ flex: 1 }}><T weight="bold">Two yeses to begin</T><T variant="caption" color={c.inkMuted}>A new shared goal starts as awaiting agreement. Your friend must agree before it becomes active and accepts contributions.</T></View></Row><Button title="New shared goal" icon="add" onPress={() => { setError(null); setSheet('new'); }} /></Card>
        {goals.isLoading ? <LoadingView label="Loading shared goals…" /> : goals.isError ? <ErrorView message={errorMessage(goals.error)} onRetry={() => void goals.refetch()} /> : rows.length === 0 ? <EmptyState icon="trophy-outline" title="No shared goals yet" message="Pick something you both want to work toward — saving for a trip, reading a book, or moving more." actionLabel="Create shared goal" onAction={() => { setError(null); setSheet('new'); }} accent="primary" /> : rows.map((g) => {
          const mine = g.createdBy === myId; const pendingForMe = g.status === 'pending_agreement' && !mine;
          return (
            <Card key={g.id} accent={g.status === 'completed' ? 'green' : g.status === 'pending_agreement' ? 'yellow' : 'primary'} style={{ gap: spacing.sm }}>
              <Row justify="space-between" gap={spacing.sm} align="flex-start"><View style={{ flex: 1 }}><T variant="section">{g.title}</T><T variant="caption" color={c.inkMuted}>Created by {g.createdByName}{g.dueAt ? ` · due ${formatDate(g.dueAt)}` : ''}</T></View><Badge label={g.status === 'pending_agreement' ? 'Needs agreement' : String(g.status).toUpperCase()} tone={statusTone(g.status)} /></Row>
              <ProgressBar value={g.progressPercent} color={g.status === 'completed' ? c.green : c.blue} height={14} />
              <Row justify="space-between"><T weight="bold" size={16}>{g.current} / {g.target} <T variant="small" color={c.inkMuted}>{g.unit}</T></T><T variant="caption" color={c.inkMuted}>{g.progressPercent}% · {g.remaining > 0 ? `${g.remaining} to go` : 'target reached'}</T></Row>
              {(g.memberTotals ?? []).length > 0 ? <Row gap={6} wrap>{g.memberTotals.map((m: any) => <Badge key={m.userId} label={`${m.displayName}: ${m.total} ${g.unit}`} tone={m.userId === myId ? 'yellow' : 'cyan'} />)}</Row> : null}
              {g.status === 'pending_agreement' ? (
                pendingForMe ? <Row gap={spacing.sm}><Button title="Agree to goal" icon="checkmark" variant="green" size="sm" style={{ flex: 1 }} onPress={() => void act(g, 'agree')} /><Button title="Reject" icon="close" variant="secondary" size="sm" style={{ flex: 1 }} onPress={() => void act(g, 'reject')} /></Row>
                  : <View style={{ backgroundColor: c.primary + '33', borderWidth: 2, borderColor: c.line, borderRadius: radii.button, padding: spacing.md }}><T variant="small" weight="semi">Waiting for your friend to agree</T><T variant="caption" color={c.inkMuted}>You can add progress once they accept. Only you can edit it while it awaits agreement.</T></View>
              ) : null}
              {g.status === 'active' ? <Row gap={spacing.sm} wrap><Button title="Add progress" icon="add-circle-outline" size="sm" full={false} onPress={() => { setActiveGoal(g); setAmount(''); setNote(''); setError(null); setSheet('contribution'); }} /><Button title="Mark complete" icon="checkmark-done-outline" variant="green" size="sm" full={false} onPress={() => void act(g, 'complete')} /><Button title="Edit title" icon="create-outline" variant="secondary" size="sm" full={false} onPress={() => { Alert.prompt?.('Rename shared goal', 'Both friends will see the new title', async (text) => { if (text?.trim()) { try { await api.patch(`/shared-goals/${g.id}`, { title: text.trim(), expectedVersion: g.version }); invalidate(); } catch (e) { Alert.alert('Could not rename goal', errorMessage(e)); } } }, g.title); if (!Alert.prompt) Alert.alert('Rename shared goal', 'Goal titles can be edited by creating a new goal if you need a different name on this device.'); }} /></Row> : null}
              {g.status === 'completed' || g.status === 'rejected' ? <Button title="Reopen goal" icon="refresh-outline" variant="secondary" size="sm" onPress={() => void act(g, 'reopen')} /> : null}
              {(g.contributions ?? []).length > 0 ? <View style={{ gap: 4, borderTopWidth: 1.5, borderTopColor: c.line + '18', paddingTop: spacing.sm }}><T variant="label" color={c.inkSoft}>RECENT PROGRESS</T>{(g.contributions ?? []).slice(0, 4).map((ci: any) => <Row key={ci.id} justify="space-between" gap={spacing.sm}><T variant="caption" color={c.inkSoft} style={{ flex: 1 }}>{ci.userName} · {ci.occurredOn ? formatDate(ci.occurredOn) : formatDate(ci.createdAt)}{ci.note ? ` · ${ci.note}` : ''}</T><Row gap={5}><T variant="small" weight="bold" color={ci.amount >= 0 ? c.green : c.coral}>{ci.amount > 0 ? '+' : ''}{ci.amount} {g.unit}</T><Pressable onPress={() => removeContribution(g, ci)} accessibilityLabel="Remove contribution" hitSlop={8}><Ionicons name="close-circle-outline" size={17} color={c.inkMuted} /></Pressable></Row></Row>)}</View> : null}
              {mine ? <Row gap={spacing.sm}><Button title="Archive goal" icon="archive-outline" variant="ghost" size="sm" full={false} onPress={() => void act(g, 'archive')} /><Button title="Delete" icon="trash-outline" variant="ghost" size="sm" full={false} onPress={() => remove(g)} /></Row> : null}
            </Card>
          );
        })}
        <Card accent="cyan"><Row gap={spacing.sm}><Ionicons name="shield-checkmark-outline" size={19} color={c.ink} /><T variant="caption" color={c.inkSoft} style={{ flex: 1 }}>Shared goals are separate from your personal goals and never appear in LifePilot AI unless you explicitly choose. Money goals use abstract units and don’t move real money.</T></Row></Card>
      </Screen>
      <Sheet visible={sheet === 'new'} onClose={() => setSheet(null)} title="New shared goal" footer={<Button title="Send for agreement" icon="paper-plane-outline" loading={busy} onPress={() => void create()} />}>
        <Input label="Goal title" value={title} onChangeText={setTitle} placeholder="e.g. Save for Goa trip" required maxLength={160} autoFocus />
        <Row gap={spacing.sm}><View style={{ flex: 1 }}><Input label="Target" value={target} onChangeText={setTarget} keyboardType="decimal-pad" placeholder="10000" required /></View><View style={{ flex: 1 }}><Input label="Unit" value={unit} onChangeText={setUnit} placeholder="₹ / pages / km" required maxLength={30} /></View></Row>
        <DateField label="Target date (optional)" value={dueDate} onChange={setDueDate} />
        <ErrorNote message={error} />
        <T variant="caption" color={c.inkMuted}>Your friend must accept before the goal becomes active. You can log contributions once active.</T>
      </Sheet>
      <Sheet visible={sheet === 'contribution'} onClose={() => setSheet(null)} title={activeGoal ? `Add to “${activeGoal.title}”` : 'Add progress'} footer={<Button title="Add contribution" icon="add-circle-outline" loading={busy} onPress={() => void contribute()} />}>
        <Input label={`Amount (${activeGoal?.unit ?? 'units'})`} value={amount} onChangeText={setAmount} keyboardType="numbers-and-punctuation" placeholder="e.g. 500" required autoFocus hint="Use a negative number to correct a mistake." />
        <Input label="Note (optional)" value={note} onChangeText={setNote} placeholder="e.g. Week 1 saving" maxLength={300} />
        <ErrorNote message={error} />
      </Sheet>
    </View>
  );
}

export function SharedTasksScreen() {
  const router = useRouter(); const { c } = useTheme(); const { id } = useLocalSearchParams<{ id: string }>(); const qc = useQueryClient(); const myId = useAuthStore((s) => s.userId);
  const space = useSpace(String(id)); const tasks = useQuery({ queryKey: ['space-tasks', id], queryFn: () => api.get<{ data: any[] }>(`/spaces/${id}/tasks`), enabled: Boolean(id) });
  const [sheet, setSheet] = useState(false); const [title, setTitle] = useState(''); const [assigneeId, setAssigneeId] = useState<string | null>(null); const [dueDate, setDueDate] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null); const [filter, setFilter] = useState<'all' | 'open' | 'completed'>('all');
  const invalidate = () => ['space-tasks', 'space', 'spaces', 'space-progress', 'space-activity', 'notifications', 'dashboard'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] }));
  const create = async () => {
    if (!title.trim()) { setError('Give the task a title.'); return; } setBusy(true); setError(null);
    try { await api.post(`/spaces/${id}/tasks`, { title: title.trim(), assigneeId: assigneeId || null, dueAt: dueDate ? `${dueDate}T12:00:00.000Z` : null }); setSheet(false); setTitle(''); setAssigneeId(null); setDueDate(''); invalidate(); if (assigneeId && assigneeId !== myId) Alert.alert('Assignment sent', 'Your friend needs to accept the assignment before it’s theirs.'); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  const update = async (task: any, payload: Record<string, unknown>) => { try { await api.patch(`/shared-tasks/${task.id}`, { ...payload, expectedVersion: task.version }); invalidate(); } catch (e) { Alert.alert('Could not update task', errorMessage(e)); } };
  const toggle = (task: any) => { if (task.status === 'completed') void update(task, { status: 'open', action: 'reopen' }); else void update(task, { status: 'completed' }); };
  const remove = (task: any) => { Alert.alert('Delete shared task?', task.title, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: async () => { try { await api.delete(`/shared-tasks/${task.id}`); invalidate(); } catch (e) { Alert.alert('Could not delete task', errorMessage(e)); } } }]); };
  const members = space.data?.data?.members ?? [];
  const rows = (tasks.data?.data ?? []).filter((t) => filter === 'all' || (filter === 'open' ? t.status === 'open' : t.status === 'completed'));
  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <Screen refreshControl={<RefreshControl refreshing={tasks.isRefetching} onRefresh={() => void tasks.refetch()} tintColor={c.ink} />} contentStyle={{ paddingBottom: 100 }}>
        <PageHeader title="Shared tasks" subtitle={space.data?.data?.title ?? 'Together'} fallback={`/together/${id}`} />
        <SpaceNav id={String(id)} current="tasks" />
        <Card accent="cyan" style={{ gap: spacing.sm }}><Row gap={spacing.sm}><Ionicons name="checkbox-outline" size={22} color={c.ink} /><View style={{ flex: 1 }}><T weight="bold">Divide and conquer</T><T variant="caption" color={c.inkMuted}>Assign a task to your friend and they’ll be asked to accept. By default, either the creator or assignee can edit it.</T></View></Row><Button title="New shared task" icon="add" onPress={() => { setError(null); setSheet(true); }} /></Card>
        <Chips options={[{ label: `All · ${tasks.data?.data?.length ?? 0}`, value: 'all' }, { label: 'Open', value: 'open' }, { label: 'Completed', value: 'completed' }]} value={filter} onChange={(v) => setFilter(v as typeof filter)} accent="cyan" />
        {tasks.isLoading ? <LoadingView label="Loading shared tasks…" /> : tasks.isError ? <ErrorView message={errorMessage(tasks.error)} onRetry={() => void tasks.refetch()} /> : rows.length === 0 ? <EmptyState icon="checkbox-outline" title={filter === 'completed' ? 'Nothing completed yet' : 'No shared tasks yet'} message="Add a task for yourself or assign it to your friend. Shared tasks are visible only to the two of you." actionLabel="New shared task" onAction={() => { setError(null); setSheet(true); }} accent="cyan" /> : rows.map((t) => {
          const mine = t.assigneeId === myId; const pendingForMe = t.assignmentStatus === 'pending' && mine; const done = t.status === 'completed';
          return (
            <Card key={t.id} accent={done ? 'green' : pendingForMe ? 'yellow' : 'cyan'} style={{ gap: spacing.sm, opacity: done ? 0.88 : 1 }}>
              <Row gap={spacing.md} align="flex-start">
                <Pressable onPress={() => toggle(t)} accessibilityRole="checkbox" accessibilityState={{ checked: done }} accessibilityLabel={done ? `Reopen ${t.title}` : `Complete ${t.title}`} hitSlop={6} style={{ width: 32, height: 32, borderRadius: 8, borderWidth: 2, borderColor: c.line, backgroundColor: done ? c.green : c.cream, alignItems: 'center', justifyContent: 'center' }}>{done ? <Ionicons name="checkmark" size={19} color={c.ink} /> : null}</Pressable>
                <View style={{ flex: 1, gap: 4 }}><T weight="bold" size={17} style={done ? { textDecorationLine: 'line-through', color: c.inkMuted } : undefined}>{t.title}</T><Row gap={6} wrap><Badge label={done ? 'Completed' : 'Open'} tone={done ? 'green' : 'cyan'} />{t.assigneeName ? <Badge label={`For ${t.assigneeName}`} tone={pendingForMe ? 'yellow' : 'neutral'} icon="person-outline" /> : <Badge label="Anyone" tone="neutral" />}{t.assignmentStatus === 'pending' ? <Badge label="Awaiting acceptance" tone="yellow" /> : t.assignmentStatus === 'declined' ? <Badge label="Declined" tone="coral" /> : null}</Row><T variant="caption" color={c.inkMuted}>Added by {t.createdByName}{t.dueAt ? ` · due ${formatDate(t.dueAt)}` : ''}{done && t.completedByName ? ` · done by ${t.completedByName}` : ''}</T></View>
                <Pressable onPress={() => remove(t)} accessibilityLabel={`Delete ${t.title}`} hitSlop={8}><Ionicons name="trash-outline" size={19} color={c.coral} /></Pressable>
              </Row>
              {pendingForMe ? <Row gap={spacing.sm}><Button title="Accept task" icon="checkmark" variant="green" size="sm" style={{ flex: 1 }} onPress={() => void update(t, { action: 'accept_assignment' })} /><Button title="Decline" icon="close" variant="secondary" size="sm" style={{ flex: 1 }} onPress={() => void update(t, { action: 'decline_assignment' })} /></Row> : null}
              {!done && t.createdBy === myId && members.length > 1 ? <Row gap={spacing.sm} wrap>{members.map((m: any) => <Pressable key={m.userId} onPress={() => void update(t, { assigneeId: m.userId })} disabled={t.assigneeId === m.userId} style={{ minHeight: 36, paddingHorizontal: 11, borderRadius: 18, borderWidth: 2, borderColor: c.line, backgroundColor: t.assigneeId === m.userId ? c.primary : c.cream, justifyContent: 'center', opacity: t.assigneeId === m.userId ? 1 : 0.8 }}><T variant="caption" weight="bold">{t.assigneeId === m.userId ? 'Assigned to ' : 'Assign '}{m.userId === myId ? 'me' : m.displayName}</T></Pressable>)}</Row> : null}
              {t.status === 'open' && done ? <Button title="Reopen task" icon="refresh-outline" variant="secondary" size="sm" onPress={() => toggle(t)} /> : null}
            </Card>
          );
        })}
        <Card accent="cyan"><Row gap={spacing.sm}><Ionicons name="lock-closed-outline" size={19} color={c.ink} /><T variant="caption" color={c.inkSoft} style={{ flex: 1 }}>Accepting a shared task confirms you’re willing to take it on. You can decline and it returns to the space unassigned. Either friend can decline an assignment at any time.</T></Row></Card>
      </Screen>
      <Sheet visible={sheet} onClose={() => setSheet(false)} title="New shared task" footer={<Button title="Create shared task" loading={busy} onPress={() => void create()} />}>
        <Input label="Task title" value={title} onChangeText={setTitle} placeholder="e.g. Book the cab for Saturday" required maxLength={160} autoFocus />
        <View style={{ gap: spacing.sm }}><T variant="label" color={c.inkSoft}>WHO IS THIS FOR?</T><Chips options={[{ label: 'Anyone', value: '' }, ...members.map((m: any) => ({ label: m.userId === myId ? 'Me' : m.displayName, value: m.userId }))]} value={assigneeId ?? ''} onChange={(v) => setAssigneeId(String(v) || null)} accent="cyan" /></View>
        <DateField label="Due date (optional)" value={dueDate} onChange={setDueDate} />
        <ErrorNote message={error} />
      </Sheet>
    </View>
  );
}

export function SharedHabitsScreen() {
  const router = useRouter(); const { c } = useTheme(); const { id } = useLocalSearchParams<{ id: string }>(); const qc = useQueryClient(); const myId = useAuthStore((s) => s.userId);
  const profile = useQuery({ queryKey: ['profile'], queryFn: () => api.get<{ data: any }>('/profile') }); const tz = profile.data?.data?.timezone ?? 'Asia/Kolkata'; const date = todayStr(tz);
  const space = useSpace(String(id)); const habits = useQuery({ queryKey: ['space-habits', id, date], queryFn: () => api.get<{ data: any[] }>(`/spaces/${id}/habits?date=${date}`), enabled: Boolean(id) });
  const [sheet, setSheet] = useState(false); const [title, setTitle] = useState(''); const [frequency, setFrequency] = useState<'daily' | 'weekly'>('daily'); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const invalidate = () => ['space-habits', 'space', 'spaces', 'space-progress', 'space-activity', 'notifications', 'dashboard'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] }));
  const create = async () => {
    if (!title.trim()) { setError('Give the shared habit a name.'); return; } setBusy(true); setError(null);
    try { await api.post(`/spaces/${id}/habits`, { title: title.trim(), schedule: { frequency, interval: 1 }, timezone: tz }); setSheet(false); setTitle(''); invalidate(); Alert.alert('Shared habit created', 'Your friend will be invited to opt in. Only people who opt in can check in and share progress.'); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  const toggleOptIn = async (h: any, optIn: boolean) => { try { await api.patch(`/shared-habits/${h.id}`, { optIn, expectedVersion: h.version }); invalidate(); } catch (e) { Alert.alert('Could not update habit', errorMessage(e)); } };
  const checkin = async (h: any, completed: boolean) => { try { await api.put(`/shared-habits/${h.id}/checkins/${date}`, { completed }); invalidate(); } catch (e) { Alert.alert('Could not check in', errorMessage(e)); } };
  const archive = (h: any) => { Alert.alert('Archive shared habit?', h.title, [{ text: 'Cancel', style: 'cancel' }, { text: 'Archive', onPress: async () => { try { await api.patch(`/shared-habits/${h.id}`, { archived: true, expectedVersion: h.version }); invalidate(); } catch (e) { Alert.alert('Could not archive habit', errorMessage(e)); } } }]); };
  const rows = habits.data?.data ?? [];
  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <Screen refreshControl={<RefreshControl refreshing={habits.isRefetching} onRefresh={() => void habits.refetch()} tintColor={c.ink} />} contentStyle={{ paddingBottom: 100 }}>
        <PageHeader title="Shared habits" subtitle={space.data?.data?.title ?? 'Together'} fallback={`/together/${id}`} />
        <SpaceNav id={String(id)} current="habits" />
        <Card accent="coral" style={{ gap: spacing.sm }}><Row gap={spacing.sm}><Ionicons name="flame-outline" size={22} color={c.ink} /><View style={{ flex: 1 }}><T weight="bold">Opt in, then cheer each other on</T><T variant="caption" color={c.inkMuted}>Shared habits only show your check-ins to your friend after you opt in. You can opt out at any time and future check-ins stay private.</T></View></Row><Button title="New shared habit" icon="add" onPress={() => { setError(null); setSheet(true); }} /></Card>
        <Card accent="cyan" style={{ paddingVertical: spacing.md }}><Row gap={spacing.sm}><Ionicons name="calendar-outline" size={18} color={c.inkSoft} /><T variant="caption" color={c.inkSoft} style={{ flex: 1 }}>Showing today, {formatDate(date, 'long')} in {tz}.</T></Row></Card>
        {habits.isLoading ? <LoadingView label="Loading shared habits…" /> : habits.isError ? <ErrorView message={errorMessage(habits.error)} onRetry={() => void habits.refetch()} /> : rows.length === 0 ? <EmptyState icon="flame-outline" title="No shared habits yet" message="Try a tiny habit you both want — drink water, stretch for five minutes, or read before bed." actionLabel="Create shared habit" onAction={() => { setError(null); setSheet(true); }} accent="coral" /> : rows.map((h) => {
          const members: any[] = h.members ?? []; const me = members.find((m) => m.userId === myId); const optedIn = Boolean(me?.optedIn); const done = Boolean(me?.completedToday);
          return (
            <Card key={h.id} accent={done ? 'green' : optedIn ? 'coral' : 'yellow'} style={{ gap: spacing.sm }}>
              <Row justify="space-between" gap={spacing.sm} align="flex-start"><View style={{ flex: 1 }}><T variant="section">{h.title}</T><T variant="caption" color={c.inkMuted}>Repeats {h.schedule?.frequency ?? 'daily'}{h.schedule?.interval > 1 ? ` every ${h.schedule.interval}` : ''} · {h.timezone}</T></View><Badge label={optedIn ? (done ? 'Done today' : 'Opted in') : 'Not opted in'} tone={done ? 'green' : optedIn ? 'coral' : 'neutral'} /></Row>
              <Row gap={spacing.sm} wrap>{members.map((m) => <View key={m.userId} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, borderWidth: 2, borderColor: c.line, backgroundColor: m.completedToday ? c.green : c.cream }}><Ionicons name={m.completedToday ? 'checkmark-circle' : m.optedIn ? 'ellipse-outline' : 'remove-circle-outline'} size={15} color={c.ink} /><T variant="caption" weight="bold">{m.userId === myId ? 'You' : m.displayName}{!m.optedIn ? ' · not in' : m.completedToday ? ' · done' : ''}</T></View>)}</Row>
              {optedIn ? <Row gap={spacing.sm}><Button title={done ? 'Undo today' : 'Check in for today'} icon={done ? 'arrow-undo-outline' : 'checkmark-circle-outline'} variant={done ? 'secondary' : 'green'} size="sm" style={{ flex: 1 }} onPress={() => void checkin(h, !done)} /><Button title="Opt out" icon="exit-outline" variant="secondary" size="sm" full={false} onPress={() => void toggleOptIn(h, false)} /></Row> : <><Button title="Opt in to this habit" icon="hand-left-outline" size="sm" onPress={() => void toggleOptIn(h, true)} /><T variant="caption" color={c.inkMuted}>You’ll be able to check in and your friend will see your shared check-ins.</T></>}
              {h.createdBy === myId ? <Button title="Archive habit" icon="archive-outline" variant="ghost" size="sm" full={false} onPress={() => archive(h)} /> : null}
            </Card>
          );
        })}
        <Card accent="cyan"><Row gap={spacing.sm}><Ionicons name="eye-off-outline" size={19} color={c.ink} /><T variant="caption" color={c.inkSoft} style={{ flex: 1 }}>Private by default: if you haven’t opted in, your check-ins aren’t shown and cannot be recorded for this shared habit. Shared habits never affect your personal habit streaks.</T></Row></Card>
      </Screen>
      <Sheet visible={sheet} onClose={() => setSheet(false)} title="New shared habit" footer={<Button title="Create shared habit" loading={busy} onPress={() => void create()} />}>
        <Input label="Habit name" value={title} onChangeText={setTitle} placeholder="e.g. Walk 20 minutes" required maxLength={120} autoFocus />
        <View style={{ gap: spacing.sm }}><T variant="label" color={c.inkSoft}>SCHEDULE</T><Chips options={[{ label: 'Every day', value: 'daily' }, { label: 'Every week', value: 'weekly' }]} value={frequency} onChange={(v) => setFrequency(v as typeof frequency)} accent="coral" /></View>
        <ErrorNote message={error} />
        <T variant="caption" color={c.inkMuted}>You’ll be opted in automatically as the creator. Your friend can choose to opt in after it’s created.</T>
      </Sheet>
    </View>
  );
}

export function SharedCalendarScreen() {
  const router = useRouter(); const { c } = useTheme(); const { id } = useLocalSearchParams<{ id: string }>(); const qc = useQueryClient(); const myId = useAuthStore((s) => s.userId);
  const profile = useQuery({ queryKey: ['profile'], queryFn: () => api.get<{ data: any }>('/profile') }); const tz = profile.data?.data?.timezone ?? 'Asia/Kolkata'; const from = todayStr(tz); const to = addDays(from, 30);
  const space = useSpace(String(id)); const cal = useQuery({ queryKey: ['space-calendar', id, from], queryFn: () => api.get<{ data: { events: any[]; habits: any[] } }>(`/spaces/${id}/calendar?from=${from}&to=${to}`), enabled: Boolean(id) });
  const [sheet, setSheet] = useState(false); const [title, setTitle] = useState(''); const [date, setDate] = useState(from); const [time, setTime] = useState('09:00'); const [timezone, setTimezone] = useState(tz); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const invalidate = () => ['space-calendar', 'space', 'spaces', 'space-activity', 'notifications', 'reminders'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] }));
  const create = async () => {
    if (!title.trim()) { setError('What should the reminder say?'); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) { setError('Use YYYY-MM-DD for date and HH:MM for time.'); return; }
    setBusy(true); setError(null);
    try { await api.post(`/spaces/${id}/reminders`, { title: title.trim(), scheduledAt: isoFromLocal(date, time, timezone), timezone, recurrence: null }); setSheet(false); setTitle(''); invalidate(); Alert.alert('Reminder sent for acceptance', 'Your friend will only receive this reminder after they accept it.'); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  const respond = async (r: any, action: 'accept' | 'decline' | 'cancel') => { try { await api.patch(`/shared-reminders/${r.id}`, { action, expectedVersion: r.version }); invalidate(); } catch (e) { Alert.alert('Could not update reminder', errorMessage(e)); } };
  const events = cal.data?.data?.events ?? []; const groups = useMemo(() => { const map = new Map<string, any[]>(); for (const ev of events) { const key = String(ev.date).slice(0, 10); map.set(key, [...(map.get(key) ?? []), ev]); } return Array.from(map.entries()); }, [events]);
  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <Screen refreshControl={<RefreshControl refreshing={cal.isRefetching} onRefresh={() => void cal.refetch()} tintColor={c.ink} />} contentStyle={{ paddingBottom: 100 }}>
        <PageHeader title="Shared calendar" subtitle={space.data?.data?.title ?? 'Together'} fallback={`/together/${id}`} />
        <SpaceNav id={String(id)} current="calendar" />
        <Card accent="blue" style={{ gap: spacing.sm }}><Row gap={spacing.sm}><Ionicons name="calendar-outline" size={22} color={c.ink} /><View style={{ flex: 1 }}><T weight="bold">Next 30 days</T><T variant="caption" color={c.inkMuted}>{formatDate(from)} – {formatDate(to)} · reminders and due tasks in one shared view.</T></View></Row><Button title="New shared reminder" icon="alarm-outline" onPress={() => { setError(null); setSheet(true); }} /></Card>
        {cal.isLoading ? <LoadingView label="Loading shared calendar…" /> : cal.isError ? <ErrorView message={errorMessage(cal.error)} onRetry={() => void cal.refetch()} /> : (
          <>
            <SectionHeader title="Upcoming events" subtitle={`${events.length} ${events.length === 1 ? 'event' : 'events'}`} />
            {groups.length === 0 ? <EmptyState icon="calendar-outline" title="Nothing scheduled yet" message="Create a shared reminder for a bill, a plan or a little nudge. Due shared tasks appear here automatically." actionLabel="New shared reminder" onAction={() => { setError(null); setSheet(true); }} accent="blue" /> : groups.map(([day, dayEvents]) => (
              <View key={day} style={{ gap: spacing.sm }}>
                <Row gap={spacing.sm}><View style={{ backgroundColor: day === from ? c.primary : c.cream, borderWidth: 2, borderColor: c.line, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 }}><T variant="caption" weight="bold">{day === from ? `TODAY · ${formatDate(day, 'day')}` : formatDate(day, 'long')}</T></View><View style={{ flex: 1, height: 2, backgroundColor: c.line, opacity: 0.15 }} /></Row>
                {dayEvents.map((ev) => {
                  if (ev.kind === 'task') return <Card key={`task-${ev.id}`} accent="cyan" style={{ paddingVertical: spacing.md }}><Row gap={spacing.md}><View style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: c.cyan, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="checkbox-outline" size={20} color={c.ink} /></View><View style={{ flex: 1 }}><T weight="semi">{ev.title}</T><T variant="caption" color={c.inkMuted}>Shared task due · {ev.data?.status === 'completed' ? 'Completed' : 'Open'}</T></View><Pressable onPress={() => router.push(`/together/${id}/tasks` as never)} accessibilityLabel="Open shared tasks" hitSlop={8}><Ionicons name="arrow-forward-circle" size={24} color={c.ink} /></Pressable></Row></Card>;
                  const r = ev.data; const recipients: any[] = r?.recipients ?? []; const me = recipients.find((x) => x.userId === myId); const pendingForMe = me?.consent === 'pending'; const isCreator = r?.createdBy === myId;
                  return (
                    <Card key={`rem-${ev.id}`} accent={pendingForMe ? 'yellow' : 'blue'} style={{ gap: spacing.sm }}>
                      <Row gap={spacing.md} align="flex-start"><View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c.blue, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="alarm-outline" size={20} color={c.white} /></View><View style={{ flex: 1 }}><T weight="bold" size={17}>{r?.title ?? ev.title}</T><T variant="caption" color={c.inkMuted}>{formatTime(r?.scheduledAt ?? ev.date)} · {r?.timezone ?? tz} · set by {r?.createdByName ?? 'friend'}</T></View></Row>
                      <Row gap={6} wrap>{recipients.map((x) => <Badge key={x.id} label={`${x.userId === myId ? 'You' : x.displayName}: ${x.consent}`} tone={x.consent === 'accepted' ? 'green' : x.consent === 'declined' ? 'coral' : 'yellow'} />)}</Row>
                      {pendingForMe ? <Row gap={spacing.sm}><Button title="Accept reminder" icon="checkmark" variant="green" size="sm" style={{ flex: 1 }} onPress={() => void respond(r, 'accept')} /><Button title="Decline" icon="close" variant="secondary" size="sm" style={{ flex: 1 }} onPress={() => void respond(r, 'decline')} /></Row> : null}
                      {isCreator ? <Button title="Cancel reminder" icon="trash-outline" variant="ghost" size="sm" full={false} onPress={() => Alert.alert('Cancel shared reminder?', r?.title ?? ev.title, [{ text: 'Keep', style: 'cancel' }, { text: 'Cancel reminder', style: 'destructive', onPress: () => void respond(r, 'cancel') }])} /> : null}
                      {!pendingForMe && !isCreator ? <T variant="caption" color={c.inkMuted}>Only friends who accept receive this reminder.</T> : null}
                    </Card>
                  );
                })}
              </View>
            ))}
            {(cal.data?.data?.habits ?? []).length > 0 ? <><SectionHeader title="Shared habits in this space" subtitle="Check in from the Shared habits tab" /><Card style={{ gap: spacing.sm }}>{(cal.data?.data?.habits ?? []).map((h: any) => <Row key={h.id} gap={spacing.sm}><Ionicons name="flame-outline" size={18} color={c.inkSoft} /><T variant="small" style={{ flex: 1 }} weight="semi">{h.title}</T><Badge label={h.schedule?.frequency ?? 'daily'} tone="coral" /></Row>)}</Card></> : null}
          </>
        )}
        <Card accent="cyan"><Row gap={spacing.sm}><Ionicons name="shield-checkmark-outline" size={19} color={c.ink} /><T variant="caption" color={c.inkSoft} style={{ flex: 1 }}>Shared reminders require the recipient’s acceptance before any notification is delivered. Declining or ignoring an invitation means no reminders reach you. You can cancel reminders you created.</T></Row></Card>
      </Screen>
      <Sheet visible={sheet} onClose={() => setSheet(false)} title="New shared reminder" footer={<Button title="Send for acceptance" icon="alarm-outline" loading={busy} onPress={() => void create()} />}>
        <Input label="Remind us to…" value={title} onChangeText={setTitle} placeholder="e.g. Book train tickets" required maxLength={160} autoFocus />
        <DateField label="Date" value={date} onChange={setDate} required />
        <Input label="Time (24-hour HH:MM)" value={time} onChangeText={setTime} placeholder="09:00" icon="time-outline" required maxLength={5} />
        <View style={{ gap: spacing.sm }}><T variant="label" color={c.inkSoft}>TIMEZONE</T><Chips options={SPACE_TZ} value={timezone} onChange={(v) => setTimezone(String(v))} accent="blue" /></View>
        <ErrorNote message={error} />
        <T variant="caption" color={c.inkMuted}>Your friend must accept the reminder invitation before it will deliver to them. You will be registered automatically.</T>
      </Sheet>
    </View>
  );
}

export function SharedProgressScreen() {
  const router = useRouter(); const { c } = useTheme(); const { id } = useLocalSearchParams<{ id: string }>(); const qc = useQueryClient(); const myId = useAuthStore((s) => s.userId);
  const space = useSpace(String(id)); const progress = useQuery({ queryKey: ['space-progress', id], queryFn: () => api.get<{ data: any }>(`/spaces/${id}/progress`), enabled: Boolean(id) });
  const activity = useQuery({ queryKey: ['space-activity', id, 30], queryFn: () => api.get<{ data: any[] }>(`/spaces/${id}/activity?limit=30`), enabled: Boolean(id) });
  const react = async (a: any, type: string) => { try { await api.post(`/shared-activity/${a.id}/reactions`, { type }); void qc.invalidateQueries({ queryKey: ['space-activity', id] }); } catch (e) { Alert.alert('Could not react', errorMessage(e)); } };
  const d = progress.data?.data; const maxDone = Math.max(1, ...((d?.members ?? []).map((m: any) => Number(m.completedTasks) + Number(m.habitCheckins))));
  const eventText = (a: any) => `${a.actorName} ${EVENT_LABEL[a.eventType] ?? String(a.eventType).replace(/_/g, ' ')}${a.metadata?.title ? `: ${a.metadata.title}` : ''}`;
  return (
    <Screen refreshControl={<RefreshControl refreshing={progress.isRefetching || activity.isRefetching} onRefresh={() => { void progress.refetch(); void activity.refetch(); }} tintColor={c.ink} />}>
      <PageHeader title="Progress & cheers" subtitle={space.data?.data?.title ?? 'Together'} fallback={`/together/${id}`} />
      <SpaceNav id={String(id)} current="progress" />
      {progress.isLoading ? <LoadingView label="Counting shared wins…" /> : progress.isError || !d ? <ErrorView message={errorMessage(progress.error)} onRetry={() => void progress.refetch()} /> : (
        <>
          <Row gap={spacing.sm} align="stretch"><Card style={{ flex: 1 }} accent="green"><Ionicons name="trophy-outline" size={22} color={c.ink} /><T weight="bold" size={26} style={{ marginTop: 4 }}>{d.completedGoals}</T><T variant="caption" color={c.inkMuted}>Shared goals completed</T></Card><Card style={{ flex: 1 }} accent="cyan"><Ionicons name="checkbox-outline" size={22} color={c.ink} /><T weight="bold" size={26} style={{ marginTop: 4 }}>{d.tasks.completed}<T variant="small" color={c.inkMuted}> / {d.tasks.total}</T></T><T variant="caption" color={c.inkMuted}>Tasks completed</T></Card></Row>
          <Card accent="primary" style={{ gap: spacing.md }}><T variant="section">Shared tasks</T><ProgressBar value={d.tasks.total ? (d.tasks.completed / d.tasks.total) * 100 : 0} color={c.green} height={14} /><Row justify="space-between"><T variant="small" color={c.inkSoft}>{d.tasks.open} still open</T><T variant="small" weight="bold">{d.tasks.total ? Math.round((d.tasks.completed / d.tasks.total) * 100) : 0}% done</T></Row></Card>
          <SectionHeader title="Who did what" subtitle="Completed tasks and shared habit check-ins" />
          <Card style={{ gap: spacing.md }}>{(d.members ?? []).map((m: any, i: number) => {
            const total = Number(m.completedTasks) + Number(m.habitCheckins);
            return <View key={m.userId} style={{ gap: 5 }}><Row justify="space-between"><Row gap={spacing.sm}><View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: m.userId === myId ? c.primary : c.cyan, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><T variant="caption" weight="bold">{initials(m.displayName)}</T></View><View><T variant="small" weight="semi">{m.userId === myId ? 'You' : m.displayName}</T><T variant="caption" color={c.inkMuted}>{m.completedTasks} tasks · {m.habitCheckins} habit check-ins</T></View></Row><T weight="bold" size={18}>{total}</T></Row><ProgressBar value={(total / maxDone) * 100} color={i % 2 === 0 ? c.coral : c.blue} height={10} /></View>;
          })}<T variant="caption" color={c.inkMuted}>Encouragement is positive only — LifePilot doesn’t rank or shame. Counts reflect real shared actions in this space.</T></Card>
          {(d.goals ?? []).length > 0 ? <><SectionHeader title="Shared goals snapshot" actionLabel="Open goals" onAction={() => router.push(`/together/${id}/goals` as never)} />{d.goals.map((g: any) => <Card key={g.id} accent={g.status === 'completed' ? 'green' : 'yellow'} style={{ paddingVertical: spacing.md, gap: spacing.sm }}><Row justify="space-between" gap={spacing.sm}><T weight="semi" style={{ flex: 1 }}>{g.title}</T><Badge label={String(g.status).replace(/_/g, ' ')} tone={g.status === 'completed' ? 'green' : 'yellow'} /></Row><ProgressBar value={g.progressPercent} color={g.status === 'completed' ? c.green : c.blue} height={10} /><T variant="caption" color={c.inkMuted}>{g.current} / {g.target} {g.unit}</T></Card>)}</> : null}
        </>
      )}
      <SectionHeader title="Encouragement feed" subtitle="React to each other’s progress" />
      {activity.isLoading ? <LoadingView compact /> : activity.isError ? <ErrorView message={errorMessage(activity.error)} onRetry={() => void activity.refetch()} /> : (activity.data?.data ?? []).length === 0 ? <EmptyState icon="sparkles-outline" title="No shared activity yet" message="Complete a shared task, log a shared goal contribution or check in to a shared habit and it will show up here." accent="green" /> : (activity.data?.data ?? []).map((a) => (
        <Card key={a.id} accent="cyan" style={{ gap: spacing.sm }}>
          <Row gap={spacing.md} align="flex-start"><View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: c.paper, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="sparkles-outline" size={18} color={c.ink} /></View><View style={{ flex: 1 }}><T variant="small" weight="semi">{eventText(a)}</T><T variant="caption" color={c.inkMuted}>{formatDateTime(a.createdAt)}</T></View></Row>
          <Row gap={spacing.sm} wrap>{REACTIONS.map((r) => {
            const mineCount = (a.reactions ?? []).filter((x: any) => x.type === r.type).length; const mine = (a.reactions ?? []).some((x: any) => x.type === r.type && x.actorId === myId);
            return <Pressable key={r.type} onPress={() => void react(a, r.type)} accessibilityRole="button" accessibilityLabel={`${r.label} reaction${mine ? ', sent by you' : ''}`} style={{ minHeight: 38, paddingHorizontal: 10, borderRadius: 19, borderWidth: 2, borderColor: c.line, backgroundColor: mine ? c.primary : c.cream, flexDirection: 'row', alignItems: 'center', gap: 4 }}><T size={15}>{r.emoji}</T><T variant="caption" weight="bold">{mineCount > 0 ? mineCount : r.label}</T></Pressable>;
          })}</Row>
          {(a.reactions ?? []).some((x: any) => x.mine) ? <T variant="caption" color={c.inkMuted}>You sent a little encouragement. Tap an emoji to toggle your own reaction count.</T> : null}
        </Card>
      ))}
      <Card accent="yellow"><Row gap={spacing.sm}><Ionicons name="heart-outline" size={19} color={c.ink} /><T variant="caption" color={c.inkSoft} style={{ flex: 1 }}>Cheering is public only inside this pair space. Reactions are attached to shared activity, never to your private modules.</T></Row></Card>
    </Screen>
  );
}

export function SharedSpaceSettingsScreen() {
  const router = useRouter(); const { c } = useTheme(); const { id } = useLocalSearchParams<{ id: string }>(); const qc = useQueryClient(); const myId = useAuthStore((s) => s.userId);
  const space = useSpace(String(id)); const blocks = useQuery({ queryKey: ['blocks'], queryFn: () => api.get<{ data: any[] }>('/blocks') });
  const s = space.data?.data; const others: any[] = (s?.members ?? []).filter((m: any) => m.userId !== myId);
  const [title, setTitle] = useState(''); const [policy, setPolicy] = useState<'assignee_or_creator' | 'both'>('assignee_or_creator'); const [shareActivity, setShareActivity] = useState(true); const [muted, setMuted] = useState(false); const [loaded, setLoaded] = useState(false); const [busy, setBusy] = useState<string | null>(null); const [error, setError] = useState<string | null>(null); const [targetId, setTargetId] = useState<string | null>(null); const [reason, setReason] = useState('inappropriate'); const [details, setDetails] = useState('');
  useEffect(() => { if (s && !loaded) { setTitle(s.title); setPolicy(s.preferences?.taskEditPolicy === 'both' ? 'both' : 'assignee_or_creator'); setShareActivity(s.preferences?.shareActivity !== false); setMuted(Boolean(s.muted)); if (others[0]?.userId) setTargetId(others[0].userId); setLoaded(true); } }, [s, loaded, others]);
  const invalidate = () => ['space', id, 'spaces', 'friends', 'space-activity', 'blocks'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] }));
  const savePrefs = async () => { setBusy('prefs'); setError(null); try { await api.patch(`/spaces/${id}/preferences`, { taskEditPolicy: policy, shareActivity, muted }); invalidate(); Alert.alert('Saved', 'Space privacy preferences updated.'); } catch (e) { setError(errorMessage(e)); } finally { setBusy(null); } };
  const rename = async () => { if (!s || !title.trim()) { setError('Space name cannot be empty.'); return; } setBusy('title'); setError(null); try { await api.patch(`/spaces/${id}`, { title: title.trim(), expectedVersion: s.version }); invalidate(); Alert.alert('Renamed', 'Your shared space has a new name.'); } catch (e) { setError(errorMessage(e)); } finally { setBusy(null); } };
  const report = async () => { if (!targetId) { setError('Choose who you want to report.'); return; } if (details.trim().length < 5) { setError('Add a few details so the safety team can review this report.'); return; } setBusy('report'); setError(null); try { const res = await api.post<{ data: any }>('/reports', { subjectId: targetId, reason, details: details.trim(), resourceType: 'space', resourceId: id }); setDetails(''); Alert.alert('Report submitted', res.data?.message ?? 'Thank you. Our safety team will review this report.'); } catch (e) { setError(errorMessage(e)); } finally { setBusy(null); } };
  const block = (userId: string, name: string) => { Alert.alert(`Block ${name}?`, 'Blocking immediately ends your friendship, archives this shared space, removes access for both of you, cancels pending requests and shared reminders, and hides each other from Together.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Block', style: 'destructive', onPress: async () => { setBusy('block'); try { await api.post('/blocks', { userId }); invalidate(); router.replace('/together/friends'); Alert.alert('Blocked', `${name} has been blocked and the shared space is now closed.`); } catch (e) { Alert.alert('Could not block', errorMessage(e)); } finally { setBusy(null); } } }]); };
  const unblock = async (b: any) => { try { await api.delete(`/blocks/${b.blockedId}`); void qc.invalidateQueries({ queryKey: ['blocks'] }); } catch (e) { Alert.alert('Could not unblock', errorMessage(e)); } };
  const leave = () => { Alert.alert('Leave shared space?', 'You will immediately lose access. If you are the owner, ownership transfers to the other active member. Shared goals, tasks and habits remain with the space.', [{ text: 'Stay', style: 'cancel' }, { text: 'Leave space', style: 'destructive', onPress: async () => { setBusy('leave'); try { await api.post(`/spaces/${id}/leave`, {}); ['spaces', 'friends', 'space', id].forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); router.replace('/together/friends'); } catch (e) { Alert.alert('Could not leave space', errorMessage(e)); } finally { setBusy(null); } } }]); };
  return (
    <Screen>
      <PageHeader title="Privacy & safety" subtitle={s?.title ?? 'Together space'} fallback={`/together/${id}`} />
      <SpaceNav id={String(id)} current="settings" />
      {space.isLoading ? <LoadingView /> : space.isError || !s ? <ErrorView message={errorMessage(space.error)} onRetry={() => void space.refetch()} /> : (
        <>
          {s.role === 'owner' ? <Card accent="primary" style={{ gap: spacing.md }}><T variant="section">Space name</T><T variant="caption" color={c.inkMuted}>Only the space owner can rename it.</T><Input label="Shared space name" value={title} onChangeText={setTitle} maxLength={80} required /><Button title="Rename space" icon="create-outline" loading={busy === 'title'} onPress={() => void rename()} /></Card> : null}
          <Card accent="cyan" style={{ gap: spacing.md }}>
            <T variant="section">Editing & attention</T>
            <View style={{ gap: spacing.sm }}><T variant="label" color={c.inkSoft}>WHO CAN EDIT SHARED TASKS?</T><Chips options={[{ label: 'Creator or assignee (default)', value: 'assignee_or_creator' }, { label: 'Both friends', value: 'both' }]} value={policy} onChange={(v) => setPolicy(v as any)} accent="cyan" /><T variant="caption" color={c.inkMuted}>Creator or assignee is safer: only the person who added a task or the person assigned to it can change it.</T></View>
            <Row justify="space-between" gap={spacing.md} style={{ borderTopWidth: 1.5, borderTopColor: c.line + '1C', paddingTop: spacing.md }}><View style={{ flex: 1 }}><T weight="semi">Share my activity in this space</T><T variant="caption" color={c.inkMuted}>Show my completed goals, tasks and habit check-ins in shared progress and the activity feed.</T></View><Pressable onPress={() => setShareActivity(!shareActivity)} accessibilityRole="switch" accessibilityLabel="Share activity" accessibilityState={{ checked: shareActivity }} style={{ width: 58, height: 34, borderRadius: 17, borderWidth: 2, borderColor: c.line, backgroundColor: shareActivity ? c.green : c.paperDeep, padding: 2, justifyContent: 'center' }}><View style={{ width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignSelf: shareActivity ? 'flex-end' : 'flex-start' }} /></Pressable></Row>
            <Row justify="space-between" gap={spacing.md}><View style={{ flex: 1 }}><T weight="semi">Mute space notifications</T><T variant="caption" color={c.inkMuted}>Mute Together nudges from this space on this account. You can still open it and see updates.</T></View><Pressable onPress={() => setMuted(!muted)} accessibilityRole="switch" accessibilityLabel="Mute space" accessibilityState={{ checked: muted }} style={{ width: 58, height: 34, borderRadius: 17, borderWidth: 2, borderColor: c.line, backgroundColor: muted ? c.green : c.paperDeep, padding: 2, justifyContent: 'center' }}><View style={{ width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignSelf: muted ? 'flex-end' : 'flex-start' }} /></Pressable></Row>
            <ErrorNote message={error} />
            <Button title="Save preferences" icon="checkmark-circle-outline" loading={busy === 'prefs'} onPress={() => void savePrefs()} />
          </Card>
          <Card accent="yellow" style={{ gap: spacing.sm }}>
            <T variant="section">Privacy promise</T>
            {['Only you and your friend can see anything in this space.', 'Your personal modules and Digital Vault are never shared, and AI cannot read Together data unless you explicitly allow Together in a future scope (not available in V1).', 'Shared reminders require each recipient to accept before delivery.', 'Shared habits hide check-ins from anyone who has not opted in.', 'You can leave, block or report at any time. Blocks are immediate and permanent until you unblock.'].map((t, i) => <Row key={i} gap={spacing.sm} align="flex-start"><Ionicons name="checkmark-circle-outline" size={18} color={c.inkSoft} style={{ marginTop: 2 }} /><T variant="small" color={c.inkSoft} style={{ flex: 1 }}>{t}</T></Row>)}
          </Card>
          {others.length > 0 ? (
            <Card accent="coral" style={{ gap: spacing.md }}>
              <T variant="section">Report a friend</T>
              <T variant="small" color={c.inkSoft}>Reports are private and limited to 5 per day to prevent abuse. We review every report.</T>
              {others.length > 1 ? <Chips options={others.map((m) => ({ label: m.displayName, value: m.userId }))} value={targetId} onChange={(v) => setTargetId(String(v))} accent="coral" /> : <Row gap={spacing.sm}><Ionicons name="person-outline" size={17} color={c.inkSoft} /><T variant="small" weight="semi">Reporting {others[0]?.displayName}</T></Row>}
              <View style={{ gap: spacing.sm }}><T variant="label" color={c.inkSoft}>REASON</T><Chips options={[{ label: 'Harassment', value: 'harassment' }, { label: 'Spam', value: 'spam' }, { label: 'Inappropriate', value: 'inappropriate' }, { label: 'Impersonation', value: 'impersonation' }, { label: 'Other', value: 'other' }]} value={reason} onChange={(v) => setReason(String(v))} accent="coral" /></View>
              <Input label="What happened?" value={details} onChangeText={setDetails} placeholder="Share enough detail for our safety team to understand…" multiline maxLength={2000} required />
              <Button title="Submit report" icon="flag-outline" variant="secondary" loading={busy === 'report'} onPress={() => void report()} />
            </Card>
          ) : null}
          <SectionHeader title="Blocking" subtitle="Blocked accounts can’t connect, share or contact you" />
          {others.map((m) => <Card key={m.userId} accent="coral" style={{ gap: spacing.sm }}><Row gap={spacing.md}><View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: c.coral, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><T weight="bold" color={c.white}>{initials(m.displayName)}</T></View><View style={{ flex: 1 }}><T weight="bold">{m.displayName}</T><T variant="caption" color={c.inkMuted}>{m.role === 'owner' ? 'Space owner' : 'Friend'}</T></View></Row><Button title={`Block ${m.displayName}`} icon="ban-outline" variant="secondary" loading={busy === 'block'} onPress={() => block(m.userId, m.displayName)} /><T variant="caption" color={c.inkMuted}>Blocking ends your friendship and archives this space immediately.</T></Card>)}
          {(blocks.data?.data ?? []).length > 0 ? <Card style={{ gap: spacing.sm }}><T variant="label" color={c.inkSoft}>PEOPLE YOU’VE BLOCKED</T>{(blocks.data?.data ?? []).map((b) => <Row key={b.id} justify="space-between" gap={spacing.sm}><View style={{ flex: 1 }}><T weight="semi">{b.displayName}</T><T variant="caption" color={c.inkMuted}>Blocked {formatDate(b.createdAt)}</T></View><Button title="Unblock" variant="secondary" size="sm" full={false} onPress={() => void unblock(b)} /></Row>)}</Card> : null}
          <Card accent="coral" style={{ gap: spacing.sm }}><T variant="section">Leave this space</T><T variant="small" color={c.inkSoft}>Leaving removes your access immediately. If you own the space, ownership transfers to your friend. Your friendship stays unless you block them; you can be re-added to a space later.</T><Button title="Leave shared space" icon="exit-outline" variant="secondary" loading={busy === 'leave'} onPress={leave} /></Card>
        </>
      )}
    </Screen>
  );
}
