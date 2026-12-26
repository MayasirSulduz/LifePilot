import React, { useMemo, useState } from 'react';
import { Pressable, RefreshControl, View } from 'react-native';
import { Alert } from '../lib/alert';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import * as Speech from 'expo-speech';
import { Badge, Button, Card, Chips, DateField, EmptyState, ErrorNote, ErrorView, Input, LoadingView, MemphisDots, PageHeader, ProgressBar, Row, Screen, SearchBar, SectionHeader, StatTile, T } from '../components/ui';
import { useTheme, radii, spacing, accentFor } from '../lib/theme';
import { api, buildQuery, errorMessage, isNetworkError } from '../lib/api';
import { mutateOrQueue } from '../lib/offline';
import { useAuthStore } from '../lib/auth';
import { useAppStore } from '../state/app';
import { formatDate, formatDateTime, formatTime, inr, initials, plural, today as todayStr } from '../lib/format';

const EMPTY_DASH = '/dashboard';

function useInvalidate() {
  const qc = useQueryClient();
  return (keys: string[]) => keys.forEach((k) => void qc.invalidateQueries({ queryKey: [k] }));
}
void EMPTY_DASH;

export function HomeScreen() {
  const router = useRouter();
  const { c, shadowSm } = useTheme();
  const qc = useQueryClient();
  const name = useAuthStore((s) => s.name);
  const [selectedDate, setSelectedDate] = useState<string | undefined>(undefined);
  const dashboard = useQuery({
    queryKey: ['dashboard', selectedDate ?? 'today'],
    queryFn: () => api.get<{ data: any }>(`/dashboard${buildQuery({ date: selectedDate })}`),
  });
  const invalidate = () => { ['dashboard', 'tasks', 'habit-stats', 'notifications', 'finance-summary'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); };

  const toggleTask = useMutation({
    mutationFn: async (task: { id: string; status: string }) => {
      const detail = await api.get<{ data: { version: number } }>(`/tasks/${task.id}`);
      const nextStatus = task.status === 'completed' ? 'open' : 'completed';
      const result = await mutateOrQueue(`/tasks/${task.id}`, 'PATCH', { status: nextStatus, expectedVersion: detail.data.version }, { label: 'Update task' });
      return result.queued ? 'queued' : 'synced';
    },
    onSuccess: (res) => { if (res === 'queued') Alert.alert('Saved offline', 'We will sync this task when you are back online.'); invalidate(); },
    onError: (e) => Alert.alert('Could not update task', errorMessage(e)),
  });
  const logHabit = useMutation({
    mutationFn: async (habit: { id: string; completed: boolean; target: number; name: string; date: string }) => {
      const value = habit.completed ? 0 : habit.target;
      const result = await mutateOrQueue(`/habit-logs/${habit.id}/${habit.date}`, 'PUT', { value }, { label: `Log ${habit.name}` });
      return result.queued ? 'queued' : 'synced';
    },
    onSuccess: (res) => { if (res === 'queued') Alert.alert('Saved offline', 'Habit check-in will sync when you are online.'); invalidate(); },
    onError: (e) => Alert.alert('Could not log habit', errorMessage(e)),
  });

  if (dashboard.isLoading) return <Screen scroll={false}><LoadingView label="Warming up your day…" /></Screen>;
  if (dashboard.isError) return <Screen><ErrorView message={errorMessage(dashboard.error)} onRetry={() => void dashboard.refetch()} /></Screen>;
  const d = dashboard.data!.data;
  const date: string = d.date;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const budgetPct = d.finance.budgetTotal > 0 ? (d.finance.budgetSpent / d.finance.budgetTotal) * 100 : 0;
  const currentStreak = Math.max(0, ...d.habits.items.map((habit: any) => habit.currentStreak ?? 0));

  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <Screen
        density="compact"
        refreshControl={<RefreshControl refreshing={dashboard.isRefetching} onRefresh={() => void dashboard.refetch()} tintColor={c.ink} />}
        contentStyle={{ paddingBottom: 130 }}
      >
        <Row justify="space-between" align="center" style={{ paddingTop: spacing.sm }}>
          <Row gap={spacing.md} style={{ flex: 1 }}>
            <Pressable onPress={() => router.push('/profile')} accessibilityLabel="Open profile" style={{ width: 50, height: 50, borderRadius: 25, backgroundColor: c.primary, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center', ...shadowSm(3) }}>
              <T weight="bold" size={18}>{initials(d.greetingName || name)}</T>
            </Pressable>
            <View style={{ flex: 1 }}>
              <T variant="caption" color={c.inkSoft}>{greeting}, {d.greetingName || name || 'Pilot'} · {formatDate(date, 'day')}</T>
              <T variant="section" numberOfLines={1}>LifePilot</T>
            </View>
          </Row>
          <Row gap={spacing.sm}>
            <Pressable onPress={() => router.push('/search')} accessibilityLabel="Search" style={{ width: 46, height: 46, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignItems: 'center', justifyContent: 'center', ...shadowSm(2) }}><Ionicons name="search" size={21} color={c.ink} /></Pressable>
            <Pressable onPress={() => router.push('/notifications')} accessibilityLabel={`Notifications, ${d.unreadNotifications} unread`} style={{ width: 46, height: 46, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignItems: 'center', justifyContent: 'center', ...shadowSm(2) }}>
              <Ionicons name="notifications-outline" size={21} color={c.ink} />
              {d.unreadNotifications > 0 ? <View style={{ position: 'absolute', top: -7, right: -7, minWidth: 22, height: 22, borderRadius: 11, backgroundColor: c.coral, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}><T variant="label" size={10} color={c.white}>{d.unreadNotifications > 9 ? '9+' : d.unreadNotifications}</T></View> : null}
            </Pressable>
          </Row>
        </Row>

        <Card accent="coral" style={{ backgroundColor: c.cream, paddingVertical: spacing.md }}>
          <Row justify="space-between" align="center" gap={spacing.md}>
            <View style={{ flex: 1 }}>
              <T variant="label" color={c.inkMuted}>DAILY STREAK</T>
              <T variant="section" size={26}>{currentStreak > 0 ? `${currentStreak} Day Streak!` : 'Start a streak today'}</T>
              <T variant="caption" color={c.inkMuted}>Small, steady wins count.</T>
            </View>
            <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: c.primary, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center', ...shadowSm(2) }}>
              <Ionicons name="trophy-outline" size={25} color={c.ink} />
            </View>
          </Row>
        </Card>

        {d.pendingCelebration ? (
          <Card accent="cyan" onPress={() => router.push(`/celebrate/${d.pendingCelebration.id}`)} style={{ backgroundColor: c.cyan }}>
            <Row justify="space-between">
              <Row gap={spacing.sm} style={{ flex: 1 }}>
                <Ionicons name="trophy" size={26} color={c.ink} />
                <View style={{ flex: 1 }}>
                  <T weight="bold">You earned a badge!</T>
                  <T variant="small" color={c.inkSoft} numberOfLines={1}>{d.pendingCelebration.badge?.name ?? 'New achievement'} — tap to celebrate</T>
                </View>
              </Row>
              <Ionicons name="arrow-forward" size={20} color={c.ink} />
            </Row>
          </Card>
        ) : null}

        {/* Week strip */}
        <Card padded={false} style={{ padding: spacing.md, gap: spacing.sm }}>
          <Row justify="space-between">
            <T variant="label" color={c.inkMuted}>THIS WEEK</T>
            <Pressable onPress={() => router.push('/calendar')} style={{ minHeight: 32, justifyContent: 'center' }}><T variant="caption" weight="bold">Open calendar →</T></Pressable>
          </Row>
          <Row gap={6} justify="space-between">
            {(d.week as any[]).map((w) => {
              const active = w.date === date;
              return (
                <Pressable key={w.date} onPress={() => setSelectedDate(w.isToday ? undefined : w.date)} accessibilityRole="button" accessibilityLabel={formatDate(w.date, 'day')} style={{ flex: 1, minHeight: 72, borderRadius: radii.button, borderWidth: 2, borderColor: c.line, backgroundColor: active ? c.primary : w.isToday ? c.paperDeep : c.cream, alignItems: 'center', justifyContent: 'center', gap: 2, ...(active ? shadowSm(2) : {}) }}>
                  <T variant="caption" weight="bold" color={active ? c.ink : c.inkMuted}>{formatDate(w.date, 'day').split(',')[0]?.slice(0, 3)}</T>
                  <T weight="bold" size={17}>{Number(w.date.slice(8, 10))}</T>
                  <Row gap={3}>
                    {w.openTasks > 0 ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.coral }} /> : null}
                    {w.completedTasks > 0 ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.green }} /> : null}
                    {w.habitsScheduled > 0 ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.blue }} /> : null}
                  </Row>
                </Pressable>
              );
            })}
          </Row>
          {selectedDate && selectedDate !== d.today ? (
            <Row justify="space-between"><T variant="caption" color={c.inkSoft}>Viewing {formatDate(date, 'day')}</T><Pressable onPress={() => setSelectedDate(undefined)} style={{ minHeight: 32, justifyContent: 'center' }}><T variant="caption" weight="bold" style={{ textDecorationLine: 'underline' }}>Back to today</T></Pressable></Row>
          ) : null}
        </Card>

        {/* Daily mission / briefing */}
        {d.dailyMission ? (
          <Card accent="primary" style={{ backgroundColor: c.cream, gap: spacing.sm, paddingVertical: spacing.md }}>
            <Row justify="space-between"><T variant="label">TODAY'S MISSION</T><Badge label={String(d.dailyMission.priority).toUpperCase()} tone={d.dailyMission.priority === 'urgent' || d.dailyMission.priority === 'high' ? 'coral' : 'neutral'} /></Row>
            <T variant="section">{d.dailyMission.title}</T>
            <Row gap={spacing.sm} wrap>
              {d.dailyMission.due && d.dailyMission.due < date ? <Badge label="Overdue" tone="coral" icon="alert-circle-outline" /> : d.dailyMission.due === date ? <Badge label="Due today" icon="time-outline" /> : null}
              <Pressable onPress={() => router.push(`/tasks/${d.dailyMission.taskId}`)} style={{ minHeight: 42, paddingHorizontal: 14, borderRadius: radii.button, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, justifyContent: 'center', flexDirection: 'row', alignItems: 'center', gap: 6, ...shadowSm(2) }}>
                <Ionicons name="open-outline" size={16} color={c.ink} /><T weight="bold" size={14}>View task</T>
              </Pressable>
              <Button title="Start day" icon="arrow-forward" size="sm" full={false} onPress={() => router.push('/briefing')} />
            </Row>
          </Card>
        ) : (
          <Card accent="green" style={{ gap: spacing.sm }}>
            <Row justify="space-between"><View style={{ flex: 1 }}><T variant="label">TODAY'S MISSION</T><T variant="section">All clear — enjoy the space</T><T variant="small" color={c.inkSoft}>No overdue or due-today tasks. Add one or ask LifePilot AI to plan your day.</T></View><Ionicons name="leaf-outline" size={32} color={c.green} /></Row>
            <Row gap={spacing.sm}><Button title="Add task" icon="add" full={false} size="sm" onPress={() => router.push('/tasks/new')} /><Button title="Daily briefing" icon="newspaper-outline" variant="secondary" full={false} size="sm" onPress={() => router.push('/briefing')} /></Row>
          </Card>
        )}

        {/* Quick actions */}
        <Row gap={spacing.sm} wrap>
          {[
            { label: 'Expense', icon: 'arrow-up-circle-outline' as const, href: '/transactions/expense', accent: 'coral' as const },
            { label: 'Add task', icon: 'checkbox-outline' as const, href: '/tasks/new', accent: 'green' as const },
            { label: 'Ask AI', icon: 'sparkles-outline' as const, href: '/assistant', accent: 'blue' as const },
            { label: 'Voice', icon: 'mic-outline' as const, href: '/voice/command', accent: 'cyan' as const },
            { label: 'Together', icon: 'people-outline' as const, href: '/together/friends', accent: 'primary' as const },
            { label: 'Quick add', icon: 'flash-outline' as const, href: '/quick-add', accent: 'primary' as const },
          ].map((a) => (
            <Pressable key={a.label} onPress={() => router.push(a.href as never)} accessibilityRole="button" style={({ pressed }) => [{ flexBasis: '31%', flexGrow: 1, minHeight: 74, borderRadius: radii.card, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignItems: 'center', justifyContent: 'center', gap: 4, ...shadowSm(pressed ? 1 : 3) }, pressed && { transform: [{ translateY: 2 }] }]}>
              <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: accentFor(c, a.accent), borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={a.icon} size={17} color={a.accent === 'coral' || a.accent === 'blue' ? c.white : c.ink} /></View>
              <T variant="caption" weight="bold">{a.label}</T>
            </Pressable>
          ))}
        </Row>

        {/* Snapshot stats */}
        <Row gap={spacing.sm} align="stretch">
          <StatTile label="Tasks done" value={String(d.tasks.completedToday)} hint={`${d.tasks.today} due today`} icon="checkbox-outline" accent="green" onPress={() => router.push('/tasks/completed')} />
          <StatTile label="Habits" value={`${d.habits.completed}/${d.habits.scheduled}`} hint="Done today" icon="flame-outline" accent="coral" onPress={() => router.push('/habits')} />
        </Row>
        <Card accent="cyan" onPress={() => router.push('/money')} style={{ gap: spacing.sm }}>
          <Row justify="space-between">
            <View><T variant="label" color={c.inkMuted}>THIS MONTH'S BALANCE</T><T variant="section" size={26}>{inr(d.finance.balance)}</T></View>
            <View style={{ alignItems: 'flex-end' }}><T variant="caption" color={c.green} weight="bold">+ {inr(d.finance.income, { compact: true })}</T><T variant="caption" color={c.coral} weight="bold">− {inr(d.finance.expenses, { compact: true })}</T></View>
          </Row>
          {d.finance.budgetTotal > 0 ? (
            <View style={{ gap: 4 }}>
              <ProgressBar value={budgetPct} color={budgetPct > 100 ? c.coral : budgetPct > 80 ? c.primary : c.green} />
              <Row justify="space-between"><T variant="caption" color={c.inkMuted}>Budget used {inr(d.finance.budgetSpent, { compact: true })} / {inr(d.finance.budgetTotal, { compact: true })}</T><T variant="caption" weight="bold" color={budgetPct > 100 ? c.coral : c.inkSoft}>{Math.round(budgetPct)}%</T></Row>
            </View>
          ) : <T variant="caption" color={c.inkMuted}>No budgets yet — set one to keep spending on track.</T>}
        </Card>

        {/* Tasks */}
        <SectionHeader title="Daily focus summary" subtitle={`${d.tasks.overdue} overdue · ${d.tasks.today} due on this day`} actionLabel="All tasks" onAction={() => router.push('/tasks')} />
        {d.tasks.priorities.length === 0 ? (
          <Card flat><Row gap={spacing.md}><Ionicons name="cafe-outline" size={26} color={c.inkSoft} /><View style={{ flex: 1 }}><T weight="semi">Nothing urgent on this day</T><T variant="caption" color={c.inkMuted}>Add a task or check upcoming ones in Calendar.</T></View></Row></Card>
        ) : (
          <Card padded={false} style={{ paddingHorizontal: spacing.md }}>
            {d.tasks.priorities.map((task: any, idx: number) => {
              const done = task.status === 'completed';
              const overdue = task.dueOn && task.dueOn < date && !done;
              return (
                <Row key={task.id} gap={spacing.md} style={{ paddingVertical: spacing.md, minHeight: 58, borderBottomWidth: idx === d.tasks.priorities.length - 1 ? 0 : 1.5, borderBottomColor: c.line + '18' }}>
                  <Pressable onPress={() => toggleTask.mutate(task)} disabled={toggleTask.isPending} accessibilityRole="checkbox" accessibilityState={{ checked: done }} accessibilityLabel={`${done ? 'Reopen' : 'Complete'} ${task.title}`} hitSlop={8} style={{ width: 30, height: 30, borderRadius: 8, borderWidth: 2, borderColor: c.line, backgroundColor: done ? c.green : c.white, alignItems: 'center', justifyContent: 'center' }}>
                    {done ? <Ionicons name="checkmark" size={18} color={c.ink} /> : null}
                  </Pressable>
                  <Pressable style={{ flex: 1 }} onPress={() => router.push(`/tasks/${task.id}`)} accessibilityRole="button">
                    <T weight="semi" style={done ? { textDecorationLine: 'line-through', color: c.inkMuted } : undefined} numberOfLines={2}>{task.title}</T>
                    <Row gap={6} style={{ marginTop: 3 }} wrap>
                      {task.dueOn ? <T variant="caption" color={overdue ? c.coral : c.inkMuted} weight={overdue ? 'bold' : 'regular'}>{overdue ? `Overdue · ${formatDate(task.dueOn)}` : task.dueOn === date ? 'Due this day' : formatDate(task.dueOn)}</T> : null}
                      {task.priority !== 'medium' ? <Badge label={String(task.priority).toUpperCase()} tone={task.priority === 'urgent' ? 'coral' : task.priority === 'high' ? 'yellow' : 'neutral'} /> : null}
                      {task.subtaskCount > 0 ? <T variant="caption" color={c.inkMuted}>{task.subtasksDone}/{task.subtaskCount} subtasks</T> : null}
                    </Row>
                  </Pressable>
                  <Ionicons name="chevron-forward" size={18} color={c.inkMuted} />
                </Row>
              );
            })}
          </Card>
        )}

        {/* Habits today */}
        <SectionHeader title="Habits on this day" subtitle={`${d.habits.completed} of ${d.habits.scheduled} done`} actionLabel="Manage" onAction={() => router.push('/habits')} />
        {d.habits.items.length === 0 ? (
          <Card flat onPress={() => router.push('/habits/new')}><Row justify="space-between"><View style={{ flex: 1 }}><T weight="semi">Start a tiny habit</T><T variant="caption" color={c.inkMuted}>Small daily wins build big streaks.</T></View><Ionicons name="add-circle" size={28} color={c.ink} /></Row></Card>
        ) : (
          <View style={{ gap: spacing.sm }}>
            {d.habits.items.filter((h: any) => h.scheduled || h.completed).map((h: any) => (
              <Card key={h.id} accent={h.completed ? 'green' : 'coral'} style={{ paddingVertical: spacing.md }}>
                <Row justify="space-between" gap={spacing.sm}>
                  <Pressable style={{ flex: 1 }} onPress={() => router.push(`/habits/${h.id}`)}>
                    <T weight="bold">{h.name}</T>
                    <T variant="caption" color={c.inkMuted}>{h.completed ? 'Done' : `${h.value}/${h.target} ${h.unit}`} · 🔥 {h.currentStreak} day streak</T>
                  </Pressable>
                  <Pressable onPress={() => logHabit.mutate({ ...h, date })} disabled={logHabit.isPending} accessibilityLabel={`${h.completed ? 'Undo' : 'Complete'} ${h.name}`} style={{ minHeight: 42, paddingHorizontal: 14, borderRadius: radii.pill, borderWidth: 2, borderColor: c.line, backgroundColor: h.completed ? c.green : c.primary, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <Ionicons name={h.completed ? 'checkmark-circle' : 'add-circle-outline'} size={17} color={c.ink} />
                    <T weight="bold" size={14}>{h.completed ? 'Done' : 'Log'}</T>
                  </Pressable>
                </Row>
              </Card>
            ))}
            {d.habits.items.every((h: any) => !h.scheduled && !h.completed) ? <Card flat><T variant="small" color={c.inkMuted}>No habits scheduled for this day. Rest is part of the plan.</T></Card> : null}
          </View>
        )}

        {/* Goals */}
        {d.goals.length > 0 ? (
          <>
            <SectionHeader title="Goals in motion" actionLabel="All goals" onAction={() => router.push('/goals')} />
            <Card padded={false} style={{ padding: spacing.md, gap: spacing.md }}>
              {d.goals.map((g: any) => (
                <Pressable key={g.id} onPress={() => router.push(`/goals/${g.id}`)} accessibilityRole="button" style={{ gap: 6 }}>
                  <Row justify="space-between"><T weight="semi" numberOfLines={1} style={{ flex: 1 }}>{g.title}</T><T variant="caption" weight="bold">{g.progressPercent}%</T></Row>
                  <ProgressBar value={g.progressPercent} color={g.progressPercent >= 100 ? c.green : c.blue} height={10} />
                  <T variant="caption" color={c.inkMuted}>{g.current} / {g.target} {g.unit}</T>
                </Pressable>
              ))}
            </Card>
          </>
        ) : null}

        {/* Briefing & reminders */}
        <Row gap={spacing.sm} align="stretch">
          <Card accent="yellow" style={{ flex: 1 }} onPress={() => router.push('/briefing')}>
            <Ionicons name="newspaper-outline" size={24} color={c.ink} />
            <T weight="bold" style={{ marginTop: 6 }}>Daily briefing</T>
            <T variant="caption" color={c.inkSoft}>A calm summary you can read or listen to.</T>
          </Card>
          <Card accent="coral" style={{ flex: 1 }} onPress={() => router.push('/reminders')}>
            <Ionicons name="alarm-outline" size={24} color={c.ink} />
            <T weight="bold" style={{ marginTop: 6 }}>Reminders</T>
            <T variant="caption" color={c.inkSoft}>{d.reminders.length > 0 ? `Next: ${d.reminders[0].title}` : 'Nothing scheduled'}</T>
          </Card>
        </Row>

        <T variant="caption" color={c.inkMuted} center>Private by design · Your vault is never shared with AI</T>
      </Screen>
      <Pressable onPress={() => router.push('/quick-add')} accessibilityRole="button" accessibilityLabel="Quick add" style={({ pressed }) => [{ position: 'absolute', right: spacing.lg, bottom: 22, width: 58, height: 58, borderRadius: 29, backgroundColor: c.primary, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center', ...shadowSm(4), transform: [{ rotate: pressed ? '0deg' : '-4deg' }] }]}>
        <Ionicons name="add" size={30} color={c.ink} />
      </Pressable>
    </View>
  );
}

export function BriefingScreen() {
  const router = useRouter();
  const { c, shadowSm } = useTheme();
  const readAloud = useAppStore((s) => s.readAloud);
  const [speaking, setSpeaking] = useState(false);
  const q = useQuery({ queryKey: ['briefing'], queryFn: () => api.get<{ data: any }>('/dashboard/briefing') });
  const speak = () => {
    if (!q.data) return;
    if (speaking) { void Speech.stop(); setSpeaking(false); return; }
    const b = q.data.data;
    const text = `Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 17 ? 'afternoon' : 'evening'}, ${b.greetingName}. ${b.summary}`;
    setSpeaking(true);
    Speech.speak(text, { rate: useAppStore.getState().speechRate, onDone: () => setSpeaking(false), onStopped: () => setSpeaking(false), onError: () => setSpeaking(false) });
  };
  if (q.isLoading) return <Screen scroll={false}><LoadingView label="Writing your briefing…" /></Screen>;
  if (q.isError) return <Screen><PageHeader title="Daily briefing" /><ErrorView message={errorMessage(q.error)} onRetry={() => void q.refetch()} /></Screen>;
  const b = q.data!.data;
  return (
    <Screen>
      <PageHeader title="Daily briefing" subtitle={formatDate(b.date, 'long')} right={<Pressable onPress={speak} accessibilityRole="button" accessibilityLabel={speaking ? 'Stop reading' : 'Read briefing aloud'} style={{ width: 48, height: 48, borderRadius: 12, borderWidth: 2, borderColor: c.line, backgroundColor: speaking ? c.coral : c.cyan, alignItems: 'center', justifyContent: 'center', ...shadowSm(3) }}><Ionicons name={speaking ? 'stop' : 'volume-high-outline'} size={22} color={c.ink} /></Pressable>} />
      <Card accent="primary" style={{ backgroundColor: c.primary, gap: spacing.sm }}>
        <Row gap={spacing.sm}><Ionicons name="sunny-outline" size={26} color={c.ink} /><T variant="section">Good {new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 17 ? 'afternoon' : 'evening'}, {b.greetingName}</T></Row>
        <T style={{ lineHeight: 24 }}>{b.summary}</T>
        {readAloud ? <T variant="caption" color={c.inkSoft}>Tap the speaker icon to hear this briefing.</T> : null}
      </Card>
      <Row gap={spacing.sm} align="stretch">
        <StatTile label="Tasks due" value={String(b.priorities.length)} icon="checkbox-outline" accent="green" />
        <StatTile label="Habits done" value={`${b.habits.completed}/${b.habits.scheduled}`} icon="flame-outline" accent="coral" />
      </Row>
      <Card accent="cyan">
        <Row justify="space-between"><View><T variant="label" color={c.inkMuted}>MONTH BALANCE</T><T variant="section">{inr(b.finance.balance)}</T></View><View style={{ alignItems: 'flex-end' }}><T variant="caption" color={c.green} weight="bold">Income {inr(b.finance.income, { compact: true })}</T><T variant="caption" color={c.coral} weight="bold">Spent {inr(b.finance.expenses, { compact: true })}</T></View></Row>
      </Card>
      <SectionHeader title="Top priorities" actionLabel="All tasks" onAction={() => router.push('/tasks')} />
      {b.priorities.length === 0 ? <Card flat><T variant="small" color={c.inkMuted}>No urgent tasks. A good day to get ahead or rest.</T></Card> : (
        <Card padded={false} style={{ paddingHorizontal: spacing.md }}>
          {b.priorities.map((t: any, i: number) => (
            <Pressable key={t.id} onPress={() => router.push(`/tasks/${t.id}`)} style={{ paddingVertical: spacing.md, flexDirection: 'row', gap: spacing.sm, alignItems: 'center', borderBottomWidth: i === b.priorities.length - 1 ? 0 : 1.5, borderBottomColor: c.line + '18' }}>
              <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: t.status === 'completed' ? c.green : c.paperDeep, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}>{t.status === 'completed' ? <Ionicons name="checkmark" size={15} color={c.ink} /> : null}</View>
              <View style={{ flex: 1 }}><T weight="semi">{t.title}</T><T variant="caption" color={c.inkMuted}>{t.dueOn ? `Due ${formatDate(t.dueOn)}` : 'No due date'} · {t.priority}</T></View>
              <Ionicons name="chevron-forward" size={18} color={c.inkMuted} />
            </Pressable>
          ))}
        </Card>
      )}
      {b.goals?.length ? (
        <>
          <SectionHeader title="Goals check-in" actionLabel="All goals" onAction={() => router.push('/goals')} />
          <Card style={{ gap: spacing.md }}>{b.goals.map((g: any) => <View key={g.id} style={{ gap: 5 }}><Row justify="space-between"><T weight="semi" style={{ flex: 1 }} numberOfLines={1}>{g.title}</T><T variant="caption" weight="bold">{g.progressPercent}%</T></Row><ProgressBar value={g.progressPercent} color={c.blue} /></View>)}</Card>
        </>
      ) : null}
      <SectionHeader title="Reminders" actionLabel="All reminders" onAction={() => router.push('/reminders')} />
      {b.schedule?.length ? <Card style={{ gap: spacing.sm }}>{b.schedule.map((r: any) => <Row key={r.id} justify="space-between"><T weight="semi" style={{ flex: 1 }} numberOfLines={1}>{r.title}</T><T variant="caption" color={c.inkMuted}>{formatDateTime(r.scheduledAt)}</T></Row>)}</Card> : <Card flat><T variant="small" color={c.inkMuted}>No upcoming reminders.</T></Card>}
      <Row gap={spacing.sm}><Button title="Plan with AI" icon="sparkles-outline" variant="blue" style={{ flex: 1 }} onPress={() => router.push('/assistant')} /><Button title="Voice command" icon="mic-outline" variant="secondary" style={{ flex: 1 }} onPress={() => router.push('/voice/command')} /></Row>
    </Screen>
  );
}

type QuickKind = 'task' | 'expense' | 'income' | 'habit' | 'reminder';

export function QuickAddScreen() {
  const router = useRouter();
  const { c } = useTheme();
  const qc = useQueryClient();
  const [kind, setKind] = useState<QuickKind>('task');
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayStr());
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [unit, setUnit] = useState('times');
  const [target, setTarget] = useState('1');
  const [time, setTime] = useState('09:00');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const categories = useQuery({ queryKey: ['categories'], queryFn: () => api.get<{ data: any[] }>('/categories') });
  const filteredCats = useMemo(() => (categories.data?.data ?? []).filter((x) => x.type === (kind === 'income' ? 'income' : 'expense') && !x.archivedAt), [categories.data, kind]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  React.useEffect(() => { if (filteredCats.length && !filteredCats.some((c) => c.id === categoryId)) setCategoryId(filteredCats[0].id); }, [filteredCats, kind]);

  const submit = async () => {
    setError(null);
    if (kind === 'task' && !title.trim()) { setError('Give your task a title.'); return; }
    if ((kind === 'expense' || kind === 'income') && (!(Number(amount) > 0) || !categoryId)) { setError('Enter an amount above zero and pick a category.'); return; }
    if (kind === 'habit' && !title.trim()) { setError('Name your habit.'); return; }
    if (kind === 'reminder' && !title.trim()) { setError('What should we remind you about?'); return; }
    setSaving(true);
    try {
      if (kind === 'task') {
        const res = await api.post<{ data: { id: string } }>('/tasks', { title: title.trim(), dueOn: date || undefined });
        qc.invalidateQueries({ queryKey: ['dashboard'] }); qc.invalidateQueries({ queryKey: ['tasks'] });
        router.replace(`/tasks/${res.data.id}`);
      } else if (kind === 'expense' || kind === 'income') {
        await api.post('/transactions', { type: kind, amount: Number(amount), categoryId, occurredOn: date, note: title.trim() || undefined });
        qc.invalidateQueries({ queryKey: ['dashboard'] }); qc.invalidateQueries({ queryKey: ['finance-summary'] }); qc.invalidateQueries({ queryKey: ['transactions'] });
        Alert.alert('Saved', `${kind === 'expense' ? 'Expense' : 'Income'} of ${inr(Number(amount))} added.`);
        router.back();
      } else if (kind === 'habit') {
        const res = await api.post<{ data: { id: string } }>('/habits', { name: title.trim(), unit: unit.trim() || 'times', target: Number(target) || 1, schedule: { frequency: 'daily', interval: 1 } });
        qc.invalidateQueries({ queryKey: ['habits'] }); qc.invalidateQueries({ queryKey: ['dashboard'] });
        router.replace(`/habits/${res.data.id}`);
      } else if (kind === 'reminder') {
        const [y, m, d] = date.split('-').map(Number);
        const [hh, mm] = time.split(':').map(Number);
        const tz = 'Asia/Kolkata';
        const scheduledAt = new Date(`${date}T${time.padStart(5, '0')}:00+05:30`).toISOString();
        await api.post('/reminders', { title: title.trim(), scheduledAt, timezone: tz });
        qc.invalidateQueries({ queryKey: ['reminders'] }); qc.invalidateQueries({ queryKey: ['dashboard'] });
        void y; void m; void d; void hh; void mm;
        Alert.alert('Reminder set', `We’ll remind you on ${formatDate(date)} at ${time}.`);
        router.back();
      }
    } catch (e) { if (isNetworkError(e)) Alert.alert('Offline', 'Reconnect to add this item. Your form is still here.'); else setError(errorMessage(e)); } finally { setSaving(false); }
  };

  const kinds: { value: QuickKind; label: string; icon: any }[] = [
    { value: 'task', label: 'Task', icon: 'checkbox-outline' },
    { value: 'expense', label: 'Expense', icon: 'arrow-up-circle-outline' },
    { value: 'income', label: 'Income', icon: 'arrow-down-circle-outline' },
    { value: 'habit', label: 'Habit', icon: 'flame-outline' },
    { value: 'reminder', label: 'Reminder', icon: 'alarm-outline' },
  ];
  return (
    <Screen>
      <PageHeader title="Quick add" subtitle="Capture it now, refine it later" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {kinds.map((k) => { const active = k.value === kind; return (
          <Pressable key={k.value} onPress={() => { setKind(k.value); setError(null); }} accessibilityRole="button" accessibilityState={{ selected: active }} style={{ flexBasis: '18%', flexGrow: 1, minHeight: 62, borderRadius: radii.card, borderWidth: 2, borderColor: c.line, backgroundColor: active ? c.primary : c.cream, alignItems: 'center', justifyContent: 'center', gap: 2 }}>
            <Ionicons name={k.icon} size={19} color={c.ink} /><T variant="caption" weight="bold">{k.label}</T>
          </Pressable>
        ); })}
      </View>
      <Card style={{ gap: spacing.md }}>
        <Input label={kind === 'expense' || kind === 'income' ? 'Note (optional)' : kind === 'reminder' ? 'Remind me to…' : kind === 'habit' ? 'Habit name' : 'Task title'} value={title} onChangeText={setTitle} placeholder={kind === 'expense' ? 'e.g. Chai and snacks' : kind === 'habit' ? 'e.g. Drink 2L water' : kind === 'reminder' ? 'e.g. Pay electricity bill' : 'e.g. Call the bank'} required={kind !== 'expense' && kind !== 'income'} autoFocus />
        {kind === 'expense' || kind === 'income' ? (
          <>
            <Input label="Amount (INR)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0" icon="cash-outline" required />
            <View style={{ gap: spacing.sm }}><T variant="label" color={c.inkSoft}>CATEGORY</T><Chips options={filteredCats.map((x) => ({ label: x.name, value: x.id }))} value={categoryId} onChange={(v) => setCategoryId(String(v))} accent={kind === 'income' ? 'green' : 'coral'} /></View>
            <DateField label="Date" value={date} onChange={setDate} />
          </>
        ) : null}
        {kind === 'task' ? <DateField label="Due date (optional)" value={date} onChange={setDate} hint="Leave blank for someday." /> : null}
        {kind === 'habit' ? (
          <Row gap={spacing.sm}>
            <View style={{ flex: 1 }}><Input label="Daily target" value={target} onChangeText={setTarget} keyboardType="numeric" /></View>
            <View style={{ flex: 1 }}><Input label="Unit" value={unit} onChangeText={setUnit} placeholder="times" /></View>
          </Row>
        ) : null}
        {kind === 'reminder' ? (
          <>
            <DateField label="Date" value={date} onChange={setDate} />
            <Input label="Time (24-hour)" value={time} onChangeText={setTime} placeholder="09:00" icon="time-outline" keyboardType="numbers-and-punctuation" maxLength={5} />
          </>
        ) : null}
        <ErrorNote message={error} />
        <Button title="Save" icon="checkmark-circle-outline" loading={saving} onPress={submit} size="lg" />
      </Card>
      <Row gap={spacing.sm}>
        <Button title="Full habit form" variant="secondary" size="sm" style={{ flex: 1 }} onPress={() => router.push('/habits/new')} />
        <Button title="Add reminder" variant="secondary" size="sm" style={{ flex: 1 }} onPress={() => router.push('/reminders/new')} />
      </Row>
      <Card accent="blue" onPress={() => router.push('/assistant')}><Row gap={spacing.md}><Ionicons name="sparkles" size={24} color={c.ink} /><View style={{ flex: 1 }}><T weight="bold">Would you rather just say it?</T><T variant="caption" color={c.inkSoft}>Try a voice command or ask LifePilot AI.</T></View><Ionicons name="chevron-forward" size={18} color={c.inkMuted} /></Row></Card>
    </Screen>
  );
}

export function NotificationsScreen() {
  const router = useRouter();
  const { c } = useTheme();
  const qc = useQueryClient();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const q = useQuery({ queryKey: ['notifications', filter], queryFn: () => api.get<{ data: any[]; unreadCount: number }>(`/notifications${buildQuery({ unread: filter === 'unread' ? 'true' : undefined, limit: 100 })}`) });
  const markAll = useMutation({ mutationFn: () => api.post('/notifications/read-all', { read: true }), onSuccess: () => { qc.invalidateQueries({ queryKey: ['notifications'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); } });
  const toggle = useMutation({ mutationFn: (n: { id: string; readAt: string | null }) => api.patch(`/notifications/${n.id}`, { read: !n.readAt }), onSuccess: () => { qc.invalidateQueries({ queryKey: ['notifications'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); } });
  const openNotification = (n: any) => {
    if (!n.readAt) toggle.mutate(n);
    const data = n.data ?? {};
    if (n.type === 'reminder') router.push('/reminders');
    else if (n.type === 'shared_reminder' || data.spaceId) router.push(`/together/${data.spaceId ?? ''}` as never);
    else if (n.type === 'achievement') router.push('/achievements');
    else if (n.type === 'budget' || n.type === 'budget_alert') router.push('/budgets');
  };
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={c.ink} />}>
      <PageHeader title="Notifications" subtitle={q.data ? `${q.data.unreadCount} unread` : 'Updates and gentle nudges'} right={<Pressable onPress={() => markAll.mutate()} disabled={!q.data?.unreadCount || markAll.isPending} style={{ minHeight: 44, paddingHorizontal: 12, borderRadius: radii.button, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, justifyContent: 'center', opacity: q.data?.unreadCount ? 1 : 0.45 }}><T variant="small" weight="bold">Mark all read</T></Pressable>} />
      <Chips options={[{ label: 'All', value: 'all' }, { label: 'Unread', value: 'unread' }]} value={filter} onChange={(v) => setFilter(v as 'all' | 'unread')} accent="cyan" />
      {q.isLoading ? <LoadingView /> : q.isError ? <ErrorView message={errorMessage(q.error)} onRetry={() => void q.refetch()} /> : (q.data?.data.length ?? 0) === 0 ? (
        <EmptyState icon="notifications-off-outline" title={filter === 'unread' ? 'You’re all caught up' : 'No notifications yet'} message="Reminders, streak nudges and Together updates will show up here." accent="cyan" />
      ) : (
        <View style={{ gap: spacing.sm }}>
          {q.data!.data.map((n) => (
            <Card key={n.id} accent={!n.readAt ? 'coral' : undefined} onPress={() => openNotification(n)} style={{ opacity: n.readAt ? 0.82 : 1, gap: 4 }}>
              <Row justify="space-between" gap={spacing.sm}>
                <Row gap={spacing.sm} style={{ flex: 1 }}>
                  <View style={{ width: 34, height: 34, borderRadius: 17, borderWidth: 2, borderColor: c.line, backgroundColor: n.type.includes('reminder') ? c.primary : n.type.includes('shared') ? c.cyan : n.type.includes('budget') ? c.coral : c.green, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={(n.type.includes('reminder') ? 'alarm-outline' : n.type.includes('shared') ? 'people-outline' : n.type.includes('budget') ? 'wallet-outline' : 'sparkles-outline') as any} size={16} color={c.ink} /></View>
                  <View style={{ flex: 1 }}><T weight="bold" numberOfLines={2}>{n.title}</T>{n.body ? <T variant="small" color={c.inkSoft}>{n.body}</T> : null}</View>
                </Row>
                {!n.readAt ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.coral, borderWidth: 2, borderColor: c.line }} /> : null}
              </Row>
              <T variant="caption" color={c.inkMuted} style={{ marginLeft: 42 }}>{formatDateTime(n.createdAt)}</T>
            </Card>
          ))}
        </View>
      )}
    </Screen>
  );
}

export function SearchScreen() {
  const router = useRouter();
  const { c } = useTheme();
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  React.useEffect(() => { const t = setTimeout(() => setQuery(text.trim()), 280); return () => clearTimeout(t); }, [text]);
  const q = useQuery({ queryKey: ['search', query], queryFn: () => api.get<{ data: { query: string; groups: any[] } }>(`/search${buildQuery({ q: query })}`), enabled: query.length > 0 });
  const recent = ['tax', 'budget', 'meeting'];
  return (
    <Screen>
      <PageHeader title="Search" subtitle="Tasks, notes, goals, money and more" fallback="/home" />
      <SearchBar value={text} onChange={setText} placeholder="Search LifePilot…" />
      <View style={{ backgroundColor: c.cyan + '28', borderWidth: 2, borderColor: c.line, borderRadius: radii.card, padding: spacing.md, flexDirection: 'row', gap: spacing.sm }}>
        <Ionicons name="lock-closed-outline" size={18} color={c.ink} />
        <T variant="caption" color={c.inkSoft} style={{ flex: 1 }}>Digital Vault documents are never included in search results, even when unlocked. Open the Vault to look inside.</T>
      </View>
      {query.length === 0 ? (
        <View style={{ gap: spacing.md }}>
          <T variant="label" color={c.inkMuted}>TRY SEARCHING FOR</T>
          <Row wrap gap={spacing.sm}>{recent.map((r) => <Pressable key={r} onPress={() => setText(r)} style={{ minHeight: 40, paddingHorizontal: 14, borderRadius: 20, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, justifyContent: 'center' }}><T variant="small" weight="semi">{r}</T></Pressable>)}</Row>
          <EmptyState icon="search-outline" title="Find anything, fast" message="Search across tasks, habits, transactions, notes, bookmarks, snippets and learning logs." accent="blue" />
        </View>
      ) : q.isLoading ? <LoadingView compact label="Searching…" /> : q.isError ? <ErrorView message={errorMessage(q.error)} onRetry={() => void q.refetch()} /> : (q.data?.data.groups.length ?? 0) === 0 ? (
        <EmptyState icon="file-tray-outline" title={`No matches for “${query}”`} message="Try a shorter or different word." accent="coral" />
      ) : (
        <View style={{ gap: spacing.md }}>
          {q.data!.data.groups.map((group) => (
            <Card key={group.type} style={{ gap: 2 }}>
              <Row justify="space-between" style={{ marginBottom: spacing.xs }}><T variant="label" color={c.inkMuted}>{group.label.toUpperCase()}</T><Badge label={String(group.items.length)} tone="neutral" /></Row>
              {group.items.map((item: any, idx: number) => (
                <Pressable key={item.id} onPress={() => router.push(item.href as never)} style={{ paddingVertical: spacing.sm, minHeight: 52, borderBottomWidth: idx === group.items.length - 1 ? 0 : 1.5, borderBottomColor: c.line + '18', flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                  <View style={{ flex: 1 }}><T weight="semi" numberOfLines={1}>{item.title}</T><T variant="caption" color={c.inkMuted} numberOfLines={1}>{item.subtitle}</T></View>
                  <Ionicons name="chevron-forward" size={18} color={c.inkMuted} />
                </Pressable>
              ))}
            </Card>
          ))}
        </View>
      )}
    </Screen>
  );
}

export function MoreScreen() {
  const router = useRouter();
  const { c, shadowSm } = useTheme();
  const name = useAuthStore((s) => s.name);
  const email = useAuthStore((s) => s.email);
  const signOut = useAuthStore((s) => s.signOut);
  const [busy, setBusy] = useState(false);
  const [moduleSearch, setModuleSearch] = useState('');
  const [signOutSheet, setSignOutSheet] = useState(false);
  const session = useQuery({ queryKey: ['session'], queryFn: () => api.get<{ data: { profile: any; user: any } }>('/auth/session'), enabled: false });
  const profileName = session.data?.data.profile.displayName ?? name ?? 'Pilot';
  const sections: { title: string; items: { label: string; sub: string; icon: any; href: string; accent: 'primary' | 'coral' | 'cyan' | 'green' | 'blue' }[] }[] = [
    { title: 'Plan & grow', items: [
      { label: 'Goals', sub: 'Big things, broken down', icon: 'trophy-outline', href: '/goals', accent: 'primary' },
      { label: 'Learning & Skills', sub: 'Skills, roadmap and logs', icon: 'school-outline', href: '/learning', accent: 'blue' },
      { label: 'Reminders', sub: 'Never miss what matters', icon: 'alarm-outline', href: '/reminders', accent: 'coral' },
      { label: 'Calendar', sub: 'Your week at a glance', icon: 'calendar-outline', href: '/calendar', accent: 'green' },
    ] },
    { title: 'Capture & remember', items: [
      { label: 'Second Brain', sub: 'Notes, bookmarks, snippets', icon: 'library-outline', href: '/notes', accent: 'cyan' },
      { label: 'Digital Vault', sub: 'Locked documents, AI-excluded', icon: 'shield-checkmark-outline', href: '/vault', accent: 'coral' },
      { label: 'LifePilot AI', sub: 'Opt-in, scoped assistant', icon: 'sparkles-outline', href: '/assistant', accent: 'blue' },
      { label: 'Voice commands', sub: 'Speak to add and complete', icon: 'mic-outline', href: '/voice/command', accent: 'primary' },
    ] },
    { title: 'Together & progress', items: [
      { label: 'Together', sub: 'Friends, spaces and shared goals', icon: 'people-outline', href: '/together/friends', accent: 'cyan' },
      { label: 'Achievements', sub: 'Badges and milestones', icon: 'ribbon-outline', href: '/achievements', accent: 'green' },
      { label: 'Progress', sub: 'Your momentum over time', icon: 'trending-up-outline', href: '/progress', accent: 'blue' },
      { label: 'Daily briefing', sub: 'Read or listen to your day', icon: 'newspaper-outline', href: '/briefing', accent: 'primary' },
    ] },
    { title: 'Account & support', items: [
      { label: 'Settings', sub: 'Theme, notifications, security, data', icon: 'settings-outline', href: '/settings', accent: 'primary' },
      { label: 'Help & FAQ', sub: 'Quick answers and guides', icon: 'help-circle-outline', href: '/help', accent: 'cyan' },
      { label: 'Send feedback', sub: 'Help shape LifePilot', icon: 'chatbubble-ellipses-outline', href: '/feedback', accent: 'green' },
    ] },
  ];
  const visibleSections = sections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => `${item.label} ${item.sub}`.toLowerCase().includes(moduleSearch.trim().toLowerCase())),
    }))
    .filter((section) => section.items.length > 0);
  const doSignOut = async () => { setBusy(true); try { await signOut(); router.replace('/welcome'); } finally { setBusy(false); } };
  return (
    <Screen density="compact" contentStyle={{ paddingBottom: 120 }}>
      <View style={{ paddingTop: spacing.sm }}><T variant="title">More &amp; Settings</T><T variant="small" color={c.inkMuted}>Modules, preferences and support</T></View>
      <Card accent="primary" onPress={() => router.push('/profile')} style={{ backgroundColor: c.primary }}>
        <Row gap={spacing.md}>
          <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: c.cream, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center', ...shadowSm(2) }}><T weight="bold" size={20}>{initials(profileName)}</T></View>
          <View style={{ flex: 1 }}><T variant="section" numberOfLines={1}>{profileName}</T><T variant="caption" color={c.inkSoft} numberOfLines={1}>{email ?? 'Private profile · View & edit'}</T></View>
          <Ionicons name="chevron-forward" size={22} color={c.ink} />
        </Row>
      </Card>
      <SearchBar value={moduleSearch} onChange={setModuleSearch} placeholder="Find a module or setting…" />
      {visibleSections.length === 0 ? <EmptyState icon="search-outline" title="No matching modules" message="Try another name or keyword." accent="cyan" /> : null}
      {visibleSections.map((sec) => (
        <View key={sec.title} style={{ gap: spacing.sm }}>
          <T variant="label" color={c.inkMuted} style={{ marginTop: spacing.xs }}>{sec.title.toUpperCase()}</T>
          <Card padded={false} style={{ paddingHorizontal: spacing.md }}>
            {sec.items.map((item, i) => (
              <Pressable key={item.label} onPress={() => router.push(item.href as never)} style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md, minHeight: 60, borderBottomWidth: i === sec.items.length - 1 ? 0 : 1.5, borderBottomColor: c.line + '18' }, pressed && { opacity: 0.65 }]}>
                <View style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: accentFor(c, item.accent), borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={item.icon} size={20} color={item.accent === 'coral' || item.accent === 'blue' ? c.white : c.ink} /></View>
                <View style={{ flex: 1 }}><T weight="semi">{item.label}</T><T variant="caption" color={c.inkMuted}>{item.sub}</T></View>
                <Ionicons name="chevron-forward" size={18} color={c.inkMuted} />
              </Pressable>
            ))}
          </Card>
        </View>
      ))}
      <Button title="Sign out" variant="secondary" icon="log-out-outline" loading={busy} onPress={() => setSignOutSheet(true)} />
      <T variant="caption" color={c.inkMuted} center>LifePilot v1.0 · Made for calm, capable days.</T>

      {/* Sign out confirmation sheet */}
      {signOutSheet ? (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: c.overlay, alignItems: 'center', justifyContent: 'center', padding: spacing.md }}>
          <Card style={{ gap: spacing.md, width: '100%', maxWidth: 420 }}>
            <T weight="bold" size={18}>Sign out</T>
            <T variant="small" color={c.inkMuted}>You will need to sign in again to access your data.</T>
            <Row gap={spacing.sm}>
              <Button title="Cancel" variant="secondary" size="sm" style={{ flex: 1 }} onPress={() => setSignOutSheet(false)} />
              <Button title="Sign out" variant="danger" size="sm" style={{ flex: 1 }} loading={busy} onPress={() => void doSignOut()} />
            </Row>
          </Card>
        </View>
      ) : null}
    </Screen>
  );
}
