import React, { useState } from 'react';
import { Pressable, RefreshControl, Share, View } from 'react-native';
import { Alert } from '../lib/alert';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { Badge, Button, Card, Chips, DateField, EmptyState, ErrorView, LoadingView, PageHeader, ProgressBar, Row, Screen, SectionHeader, StatTile, T } from '../components/ui';
import { useTheme, radii, spacing } from '../lib/theme';
import { api, buildQuery, errorMessage } from '../lib/api';
import { addDays } from '@lifepilot/shared';
import { formatDate, formatDateTime, today as todayStr } from '../lib/format';

export function AchievementsScreen() {
  const router = useRouter(); const { c, shadowSm } = useTheme();
  const q = useQuery({ queryKey: ['achievements'], queryFn: () => api.get<{ data: any }>('/achievements') });
  const d = q.data?.data; const list: any[] = d?.achievements ?? [];
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={c.ink} />}>
      <PageHeader title="Achievements" subtitle="Milestones from real progress" fallback="/more" right={<Pressable onPress={() => router.push('/badges')} accessibilityLabel="All badges" style={{ width: 46, height: 46, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center', ...shadowSm(3) }}><Ionicons name="ribbon-outline" size={21} color={c.ink} /></Pressable>} />
      {q.isLoading ? <LoadingView label="Polishing your trophies…" /> : q.isError ? <ErrorView message={errorMessage(q.error)} onRetry={() => void q.refetch()} /> : d ? (
        <>
          <Card accent="primary" style={{ backgroundColor: c.primary, gap: spacing.sm }}>
            <Row justify="space-between"><View><T variant="label" color={c.inkSoft}>EARNED SO FAR</T><T variant="display">{d.totalEarned}<T variant="section"> / {d.badgesTotal}</T></T></View><View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: c.cream, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center', ...shadowSm(3) }}><Ionicons name="trophy" size={34} color={c.ink} /></View></Row>
            <ProgressBar value={d.badgesTotal ? (d.totalEarned / d.badgesTotal) * 100 : 0} color={c.ink} height={14} />
            <Row justify="space-between"><T variant="small" color={c.inkSoft}>Badges collected</T><T variant="small" weight="bold">⭐ {d.stars} stars</T></Row>
          </Card>
          <SectionHeader title="Recently earned" subtitle={`${list.length} unlocked · tap to celebrate`} actionLabel="Badge collection" onAction={() => router.push('/badges')} />
          {list.length === 0 ? <EmptyState icon="trophy-outline" title="Your first badge is close" message="Complete tasks, keep habits, log learning and save toward goals — achievements unlock as you go." actionLabel="See all badges" onAction={() => router.push('/badges')} accent="primary" /> : list.map((a) => (
            <Card key={a.id} accent={a.celebratedAt ? 'green' : 'yellow'} onPress={() => router.push(`/celebrate/${a.id}`)} style={{ gap: spacing.sm }}>
              <Row gap={spacing.md}>
                <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: a.celebratedAt ? c.green : c.primary, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={(a.badge?.icon as any) ?? 'ribbon'} size={27} color={c.ink} /></View>
                <View style={{ flex: 1 }}><T weight="bold" size={18}>{a.badge?.name ?? 'Achievement'}</T><T variant="small" color={c.inkSoft}>{a.badge?.description ?? 'A milestone earned through real progress.'}</T><T variant="caption" color={c.inkMuted} style={{ marginTop: 3 }}>Earned {formatDateTime(a.earnedAt)}</T></View>
                <Badge label={a.celebratedAt ? 'Celebrated' : 'New'} tone={a.celebratedAt ? 'green' : 'yellow'} />
              </Row>
            </Card>
          ))}
          <Row gap={spacing.sm}><Button title="All badges" variant="secondary" icon="ribbon-outline" style={{ flex: 1 }} onPress={() => router.push('/badges')} /><Button title="Progress report" variant="secondary" icon="trending-up-outline" style={{ flex: 1 }} onPress={() => router.push('/progress')} /></Row>
        </>
      ) : null}
    </Screen>
  );
}

export function BadgesScreen() {
  const router = useRouter(); const { c } = useTheme();
  const [filter, setFilter] = useState<'all' | 'earned' | 'locked'>('all');
  const q = useQuery({ queryKey: ['badges'], queryFn: () => api.get<{ data: any[] }>('/badges') });
  const rows = (q.data?.data ?? []).filter((b) => filter === 'all' || (filter === 'earned' ? b.earned : !b.earned));
  const earned = (q.data?.data ?? []).filter((b) => b.earned).length; const total = q.data?.data.length ?? 0;
  const celebrate = async (b: any) => { if (b.earned && b.achievementId) router.push(`/celebrate/${b.achievementId}`); else Alert.alert('Not unlocked yet', b.description ?? 'Keep going — this badge unlocks with real progress.'); };
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={c.ink} />}>
      <PageHeader title="Badge collection" subtitle={`${earned} of ${total} unlocked`} fallback="/achievements" />
      <Chips options={[{ label: 'All', value: 'all' }, { label: 'Earned', value: 'earned' }, { label: 'Locked', value: 'locked' }]} value={filter} onChange={(v) => setFilter(v as typeof filter)} accent="primary" />
      {q.isLoading ? <LoadingView /> : q.isError ? <ErrorView message={errorMessage(q.error)} onRetry={() => void q.refetch()} /> : rows.length === 0 ? <EmptyState icon="ribbon-outline" title={filter === 'earned' ? 'No earned badges in this view' : 'No badges here yet'} message="Every badge reflects real activity in LifePilot — no purchases, no shortcuts." accent="yellow" /> : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {rows.map((b) => (
            <Card key={b.id} accent={b.earned ? 'yellow' : undefined} onPress={() => void celebrate(b)} style={{ width: '47.5%', flexGrow: 1, alignItems: 'center', gap: spacing.sm, opacity: b.earned ? 1 : 0.7 }}>
              <View style={{ width: 62, height: 62, borderRadius: 31, backgroundColor: b.earned ? c.primary : c.paperDeep, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={(b.earned ? (b.icon as any) : 'lock-closed') ?? 'ribbon'} size={29} color={b.earned ? c.ink : c.inkMuted} /></View>
              <T weight="bold" center>{b.name}</T>
              <T variant="caption" color={c.inkMuted} center numberOfLines={3}>{b.description}</T>
              <Badge label={b.earned ? 'Earned' : 'Locked'} tone={b.earned ? 'green' : 'neutral'} icon={b.earned ? 'checkmark-circle' : 'lock-closed-outline'} />
            </Card>
          ))}
        </View>
      )}
      <T variant="caption" color={c.inkMuted} center>Badges are earned only through activity in LifePilot. There is no premium tier or paid shortcut.</T>
      <Button title="Back to achievements" variant="secondary" icon="arrow-back" onPress={() => router.replace('/achievements')} />
    </Screen>
  );
}

export function CelebrateScreen() {
  const router = useRouter(); const { c, shadowSm } = useTheme(); const { id } = useLocalSearchParams<{ id: string }>(); const qc = useQueryClient();
  const q = useQuery({ queryKey: ['achievement', id], queryFn: () => api.get<{ data: any }>(`/achievements/${id}`), enabled: Boolean(id) });
  const [busy, setBusy] = useState(false);
  const a = q.data?.data;
  const mark = async () => {
    if (!a) return; setBusy(true);
    try { await api.patch(`/achievements/${id}`, { celebrated: true }); ['achievements', 'badges', 'dashboard'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); void q.refetch(); } catch (e) { Alert.alert('Could not update', errorMessage(e)); } finally { setBusy(false); }
  };
  const share = async () => { if (!a) return; try { await Share.share({ message: `I just earned the “${a.badge?.name}” badge on LifePilot! 🏆 ${a.badge?.description ?? ''}` }); } catch { /* ignore */ } };
  if (q.isLoading) return <Screen scroll={false}><LoadingView label="Popping the confetti…" /></Screen>;
  if (q.isError || !a) return <Screen><PageHeader title="Celebration" fallback="/achievements" /><ErrorView message={errorMessage(q.error)} onRetry={() => void q.refetch()} /></Screen>;
  return (
    <Screen contentStyle={{ alignItems: 'center', paddingTop: spacing.xl }}>
      <View style={{ width: '100%', flexDirection: 'row' }}><Pressable onPress={() => router.replace('/achievements')} accessibilityLabel="Close celebration" style={{ width: 44, height: 44, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="close" size={22} color={c.ink} /></Pressable></View>
      <View style={{ alignItems: 'center', width: '100%', gap: spacing.lg, paddingVertical: spacing.xl }}>
        <View style={{ width: 190, height: 190, borderRadius: 95, backgroundColor: c.primary, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center', ...shadowSm(6), transform: [{ rotate: '-5deg' }] }}>
          <Ionicons name={(a.badge?.icon as any) ?? 'trophy'} size={86} color={c.ink} />
          <View style={{ position: 'absolute', width: 34, height: 34, borderRadius: 17, backgroundColor: c.coral, borderWidth: 2, borderColor: c.line, top: -10, right: -8 }} />
          <View style={{ position: 'absolute', width: 28, height: 28, borderRadius: 7, backgroundColor: c.cyan, borderWidth: 2, borderColor: c.line, bottom: -8, left: -12, transform: [{ rotate: '15deg' }] }} />
          <View style={{ position: 'absolute', width: 20, height: 20, borderRadius: 10, backgroundColor: c.green, borderWidth: 2, borderColor: c.line, bottom: 12, right: -22 }} />
        </View>
        <Badge label="ACHIEVEMENT UNLOCKED" tone="yellow" icon="sparkles" />
        <T variant="display" center>{a.badge?.name ?? 'Well done!'}</T>
        <T color={c.inkSoft} center style={{ maxWidth: 320 }}>{a.badge?.description ?? 'You earned this through consistent progress.'}</T>
        <T variant="caption" color={c.inkMuted} center>Earned {formatDateTime(a.earnedAt)}{a.celebratedAt ? ` · Celebrated ${formatDate(a.celebratedAt)}` : ''}</T>
      </View>
      <Card accent="cyan" style={{ width: '100%', gap: spacing.sm }}>
        <Row gap={spacing.sm}><Ionicons name="heart" size={20} color={c.coral} /><T weight="bold" style={{ flex: 1 }}>A moment to be proud of</T></Row>
        <T variant="small" color={c.inkSoft}>Achievements mark real steps — tasks done, habits kept, goals moved forward. Take a breath and enjoy this one.</T>
      </Card>
      <View style={{ width: '100%', gap: spacing.sm }}>
        {!a.celebratedAt ? <Button title="Mark as celebrated" icon="sparkles-outline" loading={busy} onPress={() => void mark()} /> : <Button title="Celebrated ✓" icon="checkmark-circle" variant="green" disabled onPress={() => undefined} />}
        <Button title="Share this win" icon="share-social-outline" variant="secondary" onPress={() => void share()} />
        <Button title="View all achievements" icon="trophy-outline" variant="ghost" onPress={() => router.replace('/achievements')} />
        <Button title="See my progress report" icon="trending-up-outline" variant="secondary" onPress={() => router.push('/progress')} />
      </View>
    </Screen>
  );
}

export function ProgressScreen() {
  const router = useRouter(); const { c } = useTheme(); const today = todayStr();
  const [range, setRange] = useState<'month' | '30' | '90'>('30');
  const fromValue = range === 'month' ? `${today.slice(0, 7)}-01` : addDays(today, -(Number(range) - 1));
  const [fromDate, setFromDate] = useState(fromValue); const [toDate, setToDate] = useState(today);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  React.useEffect(() => { setFromDate(fromValue); setToDate(today); }, [range, fromValue, today]);
  const q = useQuery({ queryKey: ['progress-report', fromDate, toDate], queryFn: () => api.get<{ data: any }>(`/progress${buildQuery({ from: fromDate, to: toDate })}`), enabled: /^\d{4}-\d{2}-\d{2}$/.test(fromDate) && /^\d{4}-\d{2}-\d{2}$/.test(toDate) });
  const d = q.data?.data;
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={c.ink} />}>
      <PageHeader title="Progress report" subtitle="Real momentum from your records" fallback="/more" />
      <Chips options={[{ label: 'This month', value: 'month' }, { label: 'Last 30 days', value: '30' }, { label: 'Last 90 days', value: '90' }]} value={range} onChange={(v) => setRange(v as typeof range)} accent="blue" />
      <Card style={{ gap: spacing.md }}><Row gap={spacing.sm}><View style={{ flex: 1 }}><DateField label="From" value={fromDate} onChange={setFromDate} /></View><View style={{ flex: 1 }}><DateField label="To" value={toDate} onChange={setToDate} /></View></Row><T variant="caption" color={c.inkMuted}>LifePilot reports real counts only — there is no arbitrary life score.</T></Card>
      {fromDate > toDate ? <ErrorView message="The start date must be on or before the end date." /> : q.isLoading ? <LoadingView label="Looking back at your momentum…" /> : q.isError ? <ErrorView message={errorMessage(q.error)} onRetry={() => void q.refetch()} /> : d ? (
        <>
          <SectionHeader title="Tasks" subtitle={d.tasks.completionRate == null ? 'No tasks created in this period' : `${d.tasks.completionRate}% of created tasks completed`} />
          <Row gap={spacing.sm} align="stretch"><StatTile label="Created" value={String(d.tasks.created)} icon="add-circle-outline" accent="cyan" /><StatTile label="Completed" value={String(d.tasks.completed)} icon="checkmark-done-outline" accent="green" /></Row>
          <Card style={{ gap: spacing.sm }}><ProgressBar value={d.tasks.completionRate ?? 0} color={c.green} height={14} /><T variant="caption" color={c.inkMuted}>{d.tasks.created ? `${d.tasks.completed} of ${d.tasks.created} tasks created in range were completed.` : 'Create a few tasks to see completion rate.'}</T></Card>
          <SectionHeader title="Habits & focus" />
          <Row gap={spacing.sm} align="stretch"><StatTile label="Habit check-ins" value={String(d.habits.logsRecorded)} icon="flame-outline" accent="coral" hint="Logs in range" /><StatTile label="Focus time" value={`${d.focus.sessionsMinutes} min`} icon="timer-outline" accent="primary" hint="Completed sessions" /></Row>
          <SectionHeader title="Learning & goals" />
          <Row gap={spacing.sm} align="stretch"><StatTile label="Learning" value={`${d.learning.hours} hrs`} icon="book-outline" accent="blue" hint={`${d.learning.minutes} minutes`} /><StatTile label="Goals" value={`${d.goals.created} new`} icon="trophy-outline" accent="yellow" hint={`${d.goals.completedTotal} completed all-time`} /></Row>
          <Card accent="primary"><Row justify="space-between"><Row gap={spacing.sm}><Ionicons name="receipt-outline" size={22} color={c.ink} /><View><T weight="bold">Money activity</T><T variant="caption" color={c.inkMuted}>{d.finance.transactionsRecorded} transactions recorded in range</T></View></Row><Ionicons name="chevron-forward" size={18} color={c.inkMuted} /></Row></Card>
          <Card accent="yellow"><T variant="caption" color={c.inkSoft}>{d.note}</T></Card>
          <Row gap={spacing.sm}><Button title="Habit stats" variant="secondary" icon="flame-outline" style={{ flex: 1 }} onPress={() => router.push('/habits/stats')} /><Button title="Achievements" variant="secondary" icon="trophy-outline" style={{ flex: 1 }} onPress={() => router.push('/achievements')} /></Row>
          <Button title="Share a summary" variant="secondary" icon="share-social-outline" onPress={() => { void Share.share({ message: `My LifePilot progress (${formatDate(d.period.from)} – ${formatDate(d.period.to)}): ${d.tasks.completed} tasks completed, ${d.habits.logsRecorded} habit check-ins, ${d.learning.hours} hrs learning, ${d.focus.sessionsMinutes} min focused. 🌱` }); }} />
          <Button title="Back to More" variant="ghost" icon="arrow-back" onPress={() => router.replace('/more')} />
        </>
      ) : null}
    </Screen>
  );
}
