import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, View } from 'react-native';
import { Alert } from '../lib/alert';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { Badge, Button, Card, Chips, DateField, EmptyState, ErrorNote, ErrorView, Fab, Input, LoadingView, PageHeader, ProgressBar, Row, Screen, SectionHeader, T } from '../components/ui';
import { useTheme, radii, spacing } from '../lib/theme';
import { api, buildQuery, errorMessage } from '../lib/api';
import { mutateOrQueue } from '../lib/offline';
import { addDays, todayInTimezone } from '@lifepilot/shared';
import { formatDate, plural, today as todayStr } from '../lib/format';

function scheduleText(s: any): string {
  if (!s) return '';
  if (s.frequency === 'daily') return s.interval > 1 ? `Every ${s.interval} days` : 'Every day';
  if (s.frequency === 'weekly') {
    const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const days = (s.weekdays ?? []).map((d: number) => names[d]).join(', ');
    return `${s.interval > 1 ? `Every ${s.interval} weeks` : 'Weekly'}${days ? ` · ${days}` : ''}`;
  }
  return s.interval > 1 ? `Every ${s.interval} months` : `Monthly on day ${s.dayOfMonth ?? 'start'}`;
}

export function HabitsScreen() {
  const router = useRouter();
  const { c, shadowSm } = useTheme();
  const qc = useQueryClient();
  const today = todayStr();
  const q = useQuery({ queryKey: ['habits', today], queryFn: () => api.get<{ data: any[] }>(`/habits?date=${today}`) });
  const logging = React.useRef<string | null>(null);
  const invalidate = () => { ['habits', 'dashboard', 'habit-stats', 'habit-logs'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); };
  const log = async (h: any) => {
    if (logging.current) return;
    logging.current = h.id;
    try {
      const value = h.completed ? 0 : h.currentTarget;
      const result = await mutateOrQueue(`/habit-logs/${h.id}/${today}`, 'PUT', { value }, { label: `Log ${h.name}` });
      if (result.queued) Alert.alert('Saved offline', 'Your check-in will sync when you’re back online.');
      invalidate();
    } catch (e) { Alert.alert('Could not log habit', errorMessage(e)); } finally { logging.current = null; }
  };
  const habits = q.data?.data ?? [];
  const scheduled = habits.filter((h) => h.scheduled);
  const done = scheduled.filter((h) => h.completed).length;
  const pct = scheduled.length ? Math.round((done / scheduled.length) * 100) : 0;
  const bestStreak = habits.reduce((m, h) => Math.max(m, h.currentStreak ?? 0), 0);
  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <Screen density="compact" refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={c.ink} />} contentStyle={{ paddingBottom: 130 }}>
        <Row justify="space-between" align="flex-end" style={{ paddingTop: spacing.sm }}>
          <View><T variant="title">Habits</T><T variant="small" color={c.inkMuted}>{formatDate(today, 'long')}</T></View>
          <Row gap={spacing.sm}>
            <Pressable onPress={() => router.push('/habits/calendar')} accessibilityLabel="Habit calendar" style={{ width: 46, height: 46, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.cyan, alignItems: 'center', justifyContent: 'center', ...shadowSm(2) }}><Ionicons name="calendar-outline" size={21} color={c.ink} /></Pressable>
            <Pressable onPress={() => router.push('/habits/stats')} accessibilityLabel="Habit statistics" style={{ width: 46, height: 46, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center', ...shadowSm(2) }}><Ionicons name="bar-chart-outline" size={21} color={c.ink} /></Pressable>
          </Row>
        </Row>
        <Card accent="primary" style={{ backgroundColor: c.cream, gap: spacing.md, paddingVertical: spacing.md }}>
          <Row justify="space-between" align="center">
            <View style={{ flex: 1, gap: 2 }}>
              <T variant="label" color={c.inkSoft}>YOUR BEST ACTIVE STREAK</T>
              <T variant="section" size={26}>{bestStreak > 0 ? `${bestStreak} Day Streak!` : 'Start a streak today'}</T>
              <T variant="small" color={c.inkSoft}>{scheduled.length === 0 ? 'Nothing scheduled — add a habit to begin.' : `${done} of ${scheduled.length} habits completed today.`}</T>
            </View>
            <View style={{ width: 82, height: 82, borderRadius: 41, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignItems: 'center', justifyContent: 'center', ...shadowSm(3) }}>
              <T weight="bold" size={24}>{pct}%</T><T variant="caption" color={c.inkMuted}>today</T>
            </View>
          </Row>
          <ProgressBar value={pct} color={pct === 100 ? c.green : c.primary} height={11} />
        </Card>
        {q.isLoading ? <LoadingView label="Loading habits…" /> : q.isError ? <ErrorView message={errorMessage(q.error)} onRetry={() => void q.refetch()} /> : habits.length === 0 ? (
          <EmptyState icon="flame-outline" title="Build your first habit" message="Start tiny: two litres of water, a ten-minute walk or five minutes of reading. Consistency beats intensity." actionLabel="Create a habit" onAction={() => router.push('/habits/new')} accent="coral" />
        ) : (
          <>
            {scheduled.length > 0 ? <SectionHeader title="Scheduled today" subtitle={`${done} completed · tap to log`} /> : null}
            {scheduled.map((h) => (
              <Card key={h.id} accent={h.completed ? 'green' : 'coral'} style={{ gap: spacing.sm, paddingVertical: spacing.md }}>
                <Row gap={spacing.md} align="center">
                  <Pressable onPress={() => void log(h)} accessibilityRole="checkbox" accessibilityState={{ checked: h.completed }} accessibilityLabel={`${h.completed ? 'Undo' : 'Complete'} ${h.name}`} hitSlop={6} style={{ width: 46, height: 46, borderRadius: 23, borderWidth: 2, borderColor: c.line, backgroundColor: h.completed ? c.green : c.cream, alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name={h.completed ? 'checkmark' : 'add'} size={24} color={c.ink} />
                  </Pressable>
                  <Pressable style={{ flex: 1 }} onPress={() => router.push(`/habits/${h.id}`)}>
                    <T weight="bold" size={18} style={h.completed ? undefined : undefined}>{h.name}</T>
                    <T variant="caption" color={c.inkMuted}>{h.completed ? 'Completed' : `${Number(h.log?.value ?? 0)} / ${h.currentTarget} ${h.currentUnit ?? h.unit}`} · {scheduleText(h.scheduleInfo?.schedule ?? h.schedule)}</T>
                    <Row gap={6} style={{ marginTop: 4 }}>
                      <Badge label={`🔥 ${h.currentStreak ?? 0} day streak`} tone={(h.currentStreak ?? 0) > 0 ? 'yellow' : 'neutral'} />
                      {h.bestStreak > 0 ? <T variant="caption" color={c.inkMuted}>Best {h.bestStreak}</T> : null}
                    </Row>
                  </Pressable>
                  <Pressable onPress={() => router.push(`/habits/${h.id}`)} accessibilityLabel={`Open ${h.name}`} hitSlop={8}><Ionicons name="chevron-forward" size={20} color={c.inkMuted} /></Pressable>
                </Row>
                {!h.completed && h.currentTarget > 1 ? <View style={{ marginLeft: 58 }}><ProgressBar value={(Number(h.log?.value ?? 0) / h.currentTarget) * 100} color={c.coral} height={8} /></View> : null}
              </Card>
            ))}
            {habits.some((h) => !h.scheduled) ? (
              <>
                <SectionHeader title="Rest day" subtitle="Not scheduled today — no pressure" />
                {habits.filter((h) => !h.scheduled).map((h) => (
                  <Card key={h.id} flat onPress={() => router.push(`/habits/${h.id}`)} style={{ paddingVertical: spacing.md }}>
                    <Row gap={spacing.md}><View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: c.paperDeep, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="moon-outline" size={18} color={c.inkSoft} /></View><View style={{ flex: 1 }}><T weight="semi">{h.name}</T><T variant="caption" color={c.inkMuted}>{scheduleText(h.scheduleInfo?.schedule ?? h.schedule)} · streak {h.currentStreak ?? 0}</T></View><Ionicons name="chevron-forward" size={18} color={c.inkMuted} /></Row>
                  </Card>
                ))}
              </>
            ) : null}
          </>
        )}
      </Screen>
      <Fab label="New habit" onPress={() => router.push('/habits/new')} bottom={22} accent="coral" />
    </View>
  );
}

export function HabitFormScreen({ edit = false }: { edit?: boolean }) {
  const router = useRouter();
  const { c } = useTheme();
  const params = useLocalSearchParams<{ id?: string }>();
  const qc = useQueryClient();
  const existing = useQuery({ queryKey: ['habit', params.id], queryFn: () => api.get<{ data: any }>(`/habits/${params.id}`), enabled: edit && Boolean(params.id) });
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('times');
  const [target, setTarget] = useState('1');
  const [freq, setFreq] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [interval, setInterval] = useState('1');
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [dayOfMonth, setDayOfMonth] = useState('1');
  const [reminderTime, setReminderTime] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => {
    if (existing.data?.data && !loaded) {
      const h = existing.data.data;
      setName(h.name); setUnit(h.unit); setTarget(String(Number(h.target)));
      const s = h.scheduleInfo?.schedule ?? h.schedule ?? { frequency: 'daily', interval: 1 };
      setFreq(s.frequency ?? 'daily'); setInterval(String(s.interval ?? 1)); setWeekdays(s.weekdays ?? []); setDayOfMonth(String(s.dayOfMonth ?? 1)); setReminderTime(h.reminderTime ?? '');
      setLoaded(true);
    }
  }, [existing.data, loaded]);
  const save = async () => {
    const t = Number(target);
    if (!name.trim()) { setError('Give your habit a name.'); return; }
    if (!(t > 0)) { setError('Target must be greater than zero.'); return; }
    if (freq === 'weekly' && weekdays.length === 0) { setError('Choose at least one weekday.'); return; }
    if (reminderTime && !/^\d{2}:\d{2}$/.test(reminderTime)) { setError('Reminder time must look like 09:00.'); return; }
    setSaving(true); setError(null);
    const schedule: Record<string, unknown> = { frequency: freq, interval: Math.max(1, Math.min(12, Number(interval) || 1)) };
    if (freq === 'weekly') schedule.weekdays = weekdays;
    if (freq === 'monthly') schedule.dayOfMonth = Math.max(1, Math.min(31, Number(dayOfMonth) || 1));
    const payload: Record<string, unknown> = { name: name.trim(), unit: unit.trim() || 'times', target: t, schedule, reminderTime: reminderTime.trim() || null };
    try {
      if (edit && params.id) {
        if (effectiveFrom) payload.effectiveFrom = effectiveFrom;
        await api.patch(`/habits/${params.id}`, { ...payload, expectedVersion: existing.data?.data?.version ?? 1 });
        await qc.invalidateQueries({ queryKey: ['habit', params.id] });
      } else {
        const res = await api.post<{ data: { id: string } }>('/habits', payload);
        ['habits', 'dashboard'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] }));
        router.replace(`/habits/${res.data.id}`); return;
      }
      ['habits', 'dashboard', 'habit-stats'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] }));
      router.back();
    } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); }
  };
  const archive = () => {
    if (!params.id) return;
    Alert.alert('Archive habit?', 'Past check-ins stay in your history. The habit won’t appear in your daily list.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Archive', onPress: async () => { try { await api.patch(`/habits/${params.id}`, { archived: true, expectedVersion: existing.data?.data?.version ?? 1 }); ['habits', 'dashboard'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); router.replace('/habits'); } catch (e) { Alert.alert('Could not archive', errorMessage(e)); } } }]);
  };
  const remove = () => {
    if (!params.id) return;
    Alert.alert('Delete habit?', 'This removes the habit and its check-ins from your active list.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: async () => { try { await api.delete(`/habits/${params.id}`); ['habits', 'dashboard', 'habit-stats'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); router.replace('/habits'); } catch (e) { Alert.alert('Could not delete', errorMessage(e)); } } }]);
  };
  if (edit && existing.isLoading) return <Screen scroll={false}><LoadingView /></Screen>;
  return (
    <Screen>
      <PageHeader title={edit ? 'Edit habit' : 'New habit'} subtitle="Small, repeatable, yours" fallback="/habits" />
      <Card style={{ gap: spacing.md }}>
        <Input label="Habit name" value={name} onChangeText={setName} placeholder="e.g. Drink water" icon="flame-outline" required maxLength={120} autoFocus={!edit} />
        <Row gap={spacing.sm}>
          <View style={{ flex: 1 }}><Input label="Daily target" value={target} onChangeText={setTarget} keyboardType="decimal-pad" required /></View>
          <View style={{ flex: 1 }}><Input label="Unit" value={unit} onChangeText={setUnit} placeholder="times / litres / pages" /></View>
        </Row>
        <View style={{ gap: spacing.sm }}>
          <T variant="label" color={c.inkSoft}>SCHEDULE</T>
          <Chips options={[{ label: 'Daily', value: 'daily' }, { label: 'Weekly', value: 'weekly' }, { label: 'Monthly', value: 'monthly' }]} value={freq} onChange={(v) => setFreq(v as typeof freq)} accent="coral" />
          <Input label={freq === 'daily' ? 'Every N days' : freq === 'weekly' ? 'Every N weeks' : 'Every N months'} value={interval} onChangeText={setInterval} keyboardType="numeric" />
          {freq === 'weekly' ? (
            <View style={{ gap: spacing.sm }}><T variant="label" color={c.inkSoft}>ON THESE DAYS</T>
              <Row gap={6} wrap>{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => { const day = (i + 1) % 7; const active = weekdays.includes(day); return (
                <Pressable key={d} onPress={() => setWeekdays(active ? weekdays.filter((w) => w !== day) : [...weekdays, day])} accessibilityRole="button" accessibilityState={{ selected: active }} style={{ width: 46, height: 42, borderRadius: 21, borderWidth: 2, borderColor: c.line, backgroundColor: active ? c.coral : c.cream, alignItems: 'center', justifyContent: 'center' }}><T variant="caption" weight="bold" color={active ? c.white : c.ink}>{d}</T></Pressable>
              ); })}</Row>
            </View>
          ) : null}
          {freq === 'monthly' ? <Input label="Day of month (1–31)" value={dayOfMonth} onChangeText={setDayOfMonth} keyboardType="numeric" maxLength={2} /> : null}
          {edit ? <DateField label="Changes take effect from" value={effectiveFrom} onChange={setEffectiveFrom} hint="Leave blank to apply from today. Past logs keep the old schedule." /> : null}
        </View>
        <Input label="Reminder time (optional)" value={reminderTime} onChangeText={setReminderTime} placeholder="HH:MM in 24-hour time, e.g. 07:30" icon="alarm-outline" maxLength={5} hint="Creates a local reminder for habit check-ins." />
        <ErrorNote message={error} />
        <Button title={edit ? 'Save changes' : 'Create habit'} icon="checkmark-circle-outline" loading={saving} onPress={save} size="lg" />
        {edit ? <Row gap={spacing.sm}><Button title="Archive" variant="secondary" icon="archive-outline" style={{ flex: 1 }} onPress={archive} /><Button title="Delete" variant="secondary" icon="trash-outline" style={{ flex: 1 }} onPress={remove} /></Row> : null}
      </Card>
      {!edit ? <Card accent="cyan"><Row gap={spacing.sm}><Ionicons name="information-circle-outline" size={20} color={c.ink} /><T variant="caption" color={c.inkSoft} style={{ flex: 1 }}>Changing a habit’s schedule later never rewrites past check-ins — LifePilot keeps a versioned schedule so history stays honest.</T></Row></Card> : null}
    </Screen>
  );
}

export function HabitDetailScreen() {
  const router = useRouter();
  const { c, shadowSm } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  const today = todayStr();
  const [date, setDate] = useState(today);
  const q = useQuery({ queryKey: ['habit', id, date], queryFn: () => api.get<{ data: any }>(`/habits/${id}?date=${date}`), enabled: Boolean(id) });
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const invalidate = () => { ['habits', 'dashboard', 'habit-stats', 'habit-logs'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); void qc.invalidateQueries({ queryKey: ['habit', id] }); };
  const h = q.data?.data;
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (h) setValue(String(Number(h.log?.value ?? (h.completed ? h.currentTarget : 0)))); }, [q.data, date]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (date > today) setDate(today); }, [today]);
  const saveLog = async (newValue: number) => {
    if (!h) return;
    setSaving(true); setError(null);
    try {
      const result = await mutateOrQueue(`/habit-logs/${h.id}/${date}`, 'PUT', { value: newValue }, { label: `Log ${h.name}` });
      if (result.queued) Alert.alert('Saved offline', 'Check-in will sync when you are online.');
      invalidate();
    } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); }
  };
  const clearLog = () => {
    if (!h) return;
    Alert.alert('Clear this check-in?', formatDate(date, 'long'), [{ text: 'Cancel', style: 'cancel' }, { text: 'Clear', style: 'destructive', onPress: async () => { setSaving(true); try { await api.delete(`/habit-logs/${h.id}/${date}`); invalidate(); } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); } } }]);
  };
  if (q.isLoading) return <Screen scroll={false}><LoadingView /></Screen>;
  if (q.isError) return <Screen><PageHeader title="Habit" fallback="/habits" /><ErrorView message={errorMessage(q.error)} onRetry={() => void q.refetch()} /></Screen>;
  const logs: any[] = h.logs ?? [];
  const lastSeven = Array.from({ length: 7 }, (_, i) => addDays(date, i - 6));
  const logMap = new Map(logs.map((l) => [String(l.localDate).slice(0, 10), l]));
  return (
    <Screen>
      <PageHeader title="Habit" fallback="/habits" right={<Pressable onPress={() => router.push(`/habits/${id}/edit`)} accessibilityLabel="Edit habit" style={{ width: 46, height: 46, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center', ...shadowSm(3) }}><Ionicons name="create-outline" size={21} color={c.ink} /></Pressable>} />
      <Card accent={h.completed ? 'green' : 'coral'} style={{ gap: spacing.md }}>
        <Row gap={spacing.md}>
          <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: h.completed ? c.green : c.coral, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center', ...shadowSm(3) }}><Ionicons name="flame" size={28} color={h.completed ? c.ink : c.white} /></View>
          <View style={{ flex: 1 }}><T variant="section">{h.name}</T><T variant="small" color={c.inkMuted}>{scheduleText(h.scheduleInfo?.schedule ?? h.schedule)}{h.reminderTime ? ` · reminder ${h.reminderTime}` : ''}</T><Row gap={6} style={{ marginTop: 4 }}><Badge label={`🔥 ${h.currentStreak} day streak`} tone="yellow" /><Badge label={`Best ${h.bestStreak}`} tone="neutral" /></Row></View>
        </Row>
        <Row gap={spacing.sm}>
          <View style={{ flex: 1, backgroundColor: c.cream, borderWidth: 2, borderColor: c.line, borderRadius: radii.button, padding: spacing.sm, alignItems: 'center' }}><T weight="bold" size={20}>{h.currentStreak}</T><T variant="caption" color={c.inkMuted}>Current streak</T></View>
          <View style={{ flex: 1, backgroundColor: c.cream, borderWidth: 2, borderColor: c.line, borderRadius: radii.button, padding: spacing.sm, alignItems: 'center' }}><T weight="bold" size={20}>{h.completionRate == null ? '—' : `${h.completionRate}%`}</T><T variant="caption" color={c.inkMuted}>30-day rate</T></View>
          <View style={{ flex: 1, backgroundColor: c.cream, borderWidth: 2, borderColor: c.line, borderRadius: radii.button, padding: spacing.sm, alignItems: 'center' }}><T weight="bold" size={20}>{h.currentTarget}</T><T variant="caption" color={c.inkMuted}>{h.unit} target</T></View>
        </Row>
      </Card>

      <SectionHeader title="Check in" subtitle={formatDate(date, 'long')} actionLabel={date !== today ? 'Jump to today' : undefined} onAction={() => setDate(today)} />
      <Card style={{ gap: spacing.md }}>
        <Row justify="space-between">
          <Pressable onPress={() => setDate(addDays(date, -1))} accessibilityLabel="Previous day" style={{ width: 44, height: 44, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="chevron-back" size={20} color={c.ink} /></Pressable>
          <View style={{ alignItems: 'center' }}><T weight="bold">{formatDate(date, 'day')}</T><T variant="caption" color={c.inkMuted}>{h.scheduled ? 'Scheduled day' : 'Not scheduled'}</T></View>
          <Pressable onPress={() => setDate(addDays(date, 1) > today ? today : addDays(date, 1))} accessibilityLabel="Next day" style={{ width: 44, height: 44, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignItems: 'center', justifyContent: 'center', opacity: date >= today ? 0.35 : 1 }}><Ionicons name="chevron-forward" size={20} color={c.ink} /></Pressable>
        </Row>
        <Row gap={6} justify="space-between">
          {lastSeven.map((d) => { const l = logMap.get(d); const complete = l && Number(l.value) >= h.currentTarget; return (
            <Pressable key={d} onPress={() => setDate(d)} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
              <T variant="caption" color={c.inkMuted}>{formatDate(d, 'day').split(',')[0]?.slice(0, 1)}</T>
              <View style={{ width: 34, height: 34, borderRadius: 17, borderWidth: 2, borderColor: d === date ? c.line : c.line + '44', backgroundColor: complete ? c.green : l ? c.primary : c.cream, alignItems: 'center', justifyContent: 'center' }}>{complete ? <Ionicons name="checkmark" size={16} color={c.ink} /> : l ? <T variant="caption" weight="bold">{Number(l.value)}</T> : null}</View>
            </Pressable>
          ); })}
        </Row>
        {h.completed ? <Badge label={`Completed · ${Number(h.log?.value ?? 0)} / ${h.currentTarget} ${h.unit}`} tone="green" icon="checkmark-circle" /> : <T variant="small" color={c.inkMuted}>{h.log ? `Logged ${Number(h.log.value)} of ${h.currentTarget} ${h.unit}` : `No check-in yet. Target: ${h.currentTarget} ${h.unit}.`}</T>}
        <Row gap={spacing.sm} align="flex-end">
          <View style={{ flex: 1 }}><Input label={`Value (${h.unit})`} value={value} onChangeText={setValue} keyboardType="decimal-pad" placeholder={String(h.currentTarget)} /></View>
          <Button title="Save" icon="checkmark" loading={saving} onPress={() => void saveLog(Number(value) || 0)} full={false} />
        </Row>
        <Row gap={spacing.sm} wrap>
          <Button title="Mark complete" icon="checkmark-done-outline" variant="green" size="sm" full={false} loading={saving} onPress={() => void saveLog(h.currentTarget)} />
          {h.currentTarget > 1 ? <Button title="+1" icon="add" variant="secondary" size="sm" full={false} loading={saving} onPress={() => void saveLog(Number(h.log?.value ?? 0) + 1)} /> : null}
          {h.log ? <Button title="Clear check-in" icon="close-circle-outline" variant="ghost" size="sm" full={false} onPress={clearLog} /> : null}
        </Row>
        <ErrorNote message={error} />
      </Card>
      <Row gap={spacing.sm}><Button title="Statistics" icon="bar-chart-outline" variant="secondary" style={{ flex: 1 }} onPress={() => router.push('/habits/stats')} /><Button title="Calendar" icon="calendar-outline" variant="secondary" style={{ flex: 1 }} onPress={() => router.push('/habits/calendar')} /></Row>
      <SectionHeader title="Recent check-ins" subtitle={`${logs.length} recorded`} />
      {logs.length === 0 ? <Card flat><T variant="small" color={c.inkMuted}>No check-ins yet. Your first log is one tap away above.</T></Card> : (
        <Card padded={false} style={{ paddingHorizontal: spacing.md }}>
          {logs.slice(0, 10).map((l, i, arr) => { const target = l.value >= h.currentTarget; return (
            <Row key={String(l.id)} justify="space-between" style={{ paddingVertical: spacing.sm, minHeight: 48, borderBottomWidth: i === arr.length - 1 ? 0 : 1.5, borderBottomColor: c.line + '18' }}>
              <View><T weight="semi">{formatDate(String(l.localDate).slice(0, 10), 'long')}</T>{l.note ? <T variant="caption" color={c.inkMuted}>{l.note}</T> : null}</View>
              <Badge label={`${Number(l.value)} ${h.unit}${target ? ' · done' : ''}`} tone={target ? 'green' : 'neutral'} />
            </Row>
          ); })}
        </Card>
      )}
    </Screen>
  );
}

function monthCells(month: string) {
  const [y, m] = month.split('-').map(Number);
  const offset = (new Date(y!, m! - 1, 1).getDay() + 6) % 7;
  const start = new Date(y!, m! - 1, 1 - offset);
  return Array.from({ length: 42 }, (_, i) => { const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i); return { date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, inMonth: d.getMonth() === m! - 1 }; });
}
function shiftMonth(month: string, delta: number) { const [y, m] = month.split('-').map(Number); const d = new Date(y!, m! - 1 + delta, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }

export function HabitCalendarScreen() {
  const router = useRouter();
  const { c, shadowSm } = useTheme();
  const today = todayStr();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [selected, setSelected] = useState(today);
  const cells = useMemo(() => monthCells(month), [month]);
  const from = cells[0]!.date; const to = cells[cells.length - 1]!.date;
  const q = useQuery({ queryKey: ['habit-logs', from, to], queryFn: () => api.get<{ data: any[] }>(`/habit-logs${buildQuery({ from, to, limit: 100 })}`) });
  const habits = useQuery({ queryKey: ['habits', selected], queryFn: () => api.get<{ data: any[] }>(`/habits?date=${selected}&includeArchived=true`) });
  const byDay = useMemo(() => { const map = new Map<string, any[]>(); for (const l of q.data?.data ?? []) { const d = String(l.localDate).slice(0, 10); map.set(d, [...(map.get(d) ?? []), l]); } return map; }, [q.data]);
  const selectedLogs = byDay.get(selected) ?? [];
  return (
    <Screen>
      <PageHeader title="Habit calendar" subtitle="Consistency you can see" fallback="/habits" right={<Pressable onPress={() => router.push('/habits/stats')} accessibilityLabel="Habit statistics" style={{ width: 46, height: 46, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center', ...shadowSm(3) }}><Ionicons name="bar-chart-outline" size={21} color={c.ink} /></Pressable>} />
      <Card style={{ gap: spacing.sm }}>
        <Row justify="space-between">
          <Pressable onPress={() => setMonth(shiftMonth(month, -1))} accessibilityLabel="Previous month" style={{ width: 44, height: 44, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="chevron-back" size={20} color={c.ink} /></Pressable>
          <T variant="section">{new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</T>
          <Pressable onPress={() => setMonth(shiftMonth(month, 1))} accessibilityLabel="Next month" style={{ width: 44, height: 44, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="chevron-forward" size={20} color={c.ink} /></Pressable>
        </Row>
        <Row>{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <View key={i} style={{ flex: 1, alignItems: 'center', paddingVertical: 4 }}><T variant="label" color={c.inkMuted}>{d}</T></View>)}</Row>
        {[0, 1, 2, 3, 4, 5].map((w) => (
          <Row key={w} gap={3}>
            {cells.slice(w * 7, w * 7 + 7).map((cell) => {
              const logs = byDay.get(cell.date) ?? [];
              const isSel = cell.date === selected;
              const isToday = cell.date === today;
              return (
                <Pressable key={cell.date} onPress={() => { setSelected(cell.date); if (!cell.inMonth) setMonth(cell.date.slice(0, 7)); }} accessibilityLabel={`${formatDate(cell.date, 'long')}, ${logs.length} check-ins`} style={{ flex: 1, minHeight: 52, borderRadius: 8, borderWidth: 2, borderColor: isSel ? c.line : 'transparent', backgroundColor: isSel ? c.primary : isToday ? c.cyan + '55' : logs.length ? c.green + '35' : 'transparent', alignItems: 'center', justifyContent: 'center', gap: 3, ...(isSel ? shadowSm(2) : {}) }}>
                  <T size={15} weight={isToday || isSel || logs.length ? 'bold' : 'regular'} color={cell.inMonth ? c.ink : c.inkMuted + '88'}>{Number(cell.date.slice(8, 10))}</T>
                  {logs.length > 0 ? <Row gap={2}>{logs.slice(0, 3).map((l, i) => <View key={i} style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: c.green }} />)}{logs.length > 3 ? <T size={9} weight="bold">+</T> : null}</Row> : null}
                </Pressable>
              );
            })}
          </Row>
        ))}
        <Row gap={spacing.md} style={{ marginTop: 4 }}><Row gap={5}><View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: c.green + '55', borderWidth: 1, borderColor: c.line }} /><T variant="caption" color={c.inkMuted}>Has check-in</T></Row><Row gap={5}><View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: c.primary, borderWidth: 1, borderColor: c.line }} /><T variant="caption" color={c.inkMuted}>Selected</T></Row></Row>
      </Card>
      <SectionHeader title={formatDate(selected, 'day')} subtitle={`${selectedLogs.length} check-in${selectedLogs.length === 1 ? '' : 's'} recorded`} actionLabel="Habit list" onAction={() => router.push('/habits')} />
      {selectedLogs.length > 0 ? (
        <Card style={{ gap: spacing.sm }}>
          {selectedLogs.map((l) => (
            <Row key={l.id} justify="space-between"><Pressable style={{ flex: 1 }} onPress={() => router.push(`/habits/${l.habitId}`)}><T weight="semi">{l.habit?.name ?? 'Habit'}</T><T variant="caption" color={c.inkMuted}>{formatDate(String(l.localDate).slice(0, 10))}{l.note ? ` · ${l.note}` : ''}</T></Pressable><Badge label={`${Number(l.value)} ${l.habit?.unit ?? ''}`} tone="green" /></Row>
          ))}
        </Card>
      ) : (
        <Card flat><Row gap={spacing.md}><Ionicons name="sparkles-outline" size={24} color={c.inkMuted} /><View style={{ flex: 1 }}><T weight="semi">No check-ins on this day</T><T variant="caption" color={c.inkMuted}>Pick another date or open a habit to log it.</T></View></Row></Card>
      )}
      {selected === today && (habits.data?.data ?? []).length > 0 ? (
        <>
          <SectionHeader title="Today's habits" subtitle={`${(habits.data?.data ?? []).filter((h) => h.scheduled).length} scheduled`} />
          {(habits.data?.data ?? []).map((h) => (
            <Card key={h.id} onPress={() => router.push(`/habits/${h.id}`)} accent={h.completed ? 'green' : h.scheduled ? 'coral' : undefined} style={{ paddingVertical: spacing.md }}>
              <Row justify="space-between"><View style={{ flex: 1 }}><T weight="semi">{h.name}</T><T variant="caption" color={c.inkMuted}>{h.completed ? 'Done today' : h.scheduled ? `${Number(h.log?.value ?? 0)}/${h.currentTarget} ${h.unit}` : 'Rest day'} · 🔥 {h.currentStreak}</T></View><Ionicons name="chevron-forward" size={18} color={c.inkMuted} /></Row>
            </Card>
          ))}
        </>
      ) : null}
    </Screen>
  );
}

export function HabitStatsScreen() {
  const router = useRouter();
  const { c } = useTheme();
  const today = todayStr();
  const [range, setRange] = useState<'7' | '30' | '90'>('30');
  const from = addDays(today, -(Number(range) - 1));
  const q = useQuery({ queryKey: ['habit-stats', 'all', from, today], queryFn: () => api.get<{ data: any }>(`/habits/stats${buildQuery({ from, to: today })}`) });
  const d = q.data?.data;
  const agg = d?.aggregate;
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={c.ink} />}>
      <PageHeader title="Habit statistics" subtitle="Progress over time, not perfection" fallback="/habits" />
      <Chips options={[{ label: 'Last 7 days', value: '7' }, { label: 'Last 30 days', value: '30' }, { label: 'Last 90 days', value: '90' }]} value={range} onChange={(v) => setRange(v as typeof range)} accent="primary" />
      {q.isLoading ? <LoadingView label="Adding up your wins…" /> : q.isError ? <ErrorView message={errorMessage(q.error)} onRetry={() => void q.refetch()} /> : d ? (
        <>
          <Card accent="primary" style={{ backgroundColor: c.primary, gap: spacing.sm }}>
            <T variant="label" color={c.inkSoft}>COMPLETION RATE · LAST {range} DAYS</T>
            <T variant="display">{agg.completionRate == null ? '—' : `${agg.completionRate}%`}</T>
            <ProgressBar value={agg.completionRate ?? 0} color={c.ink} height={14} />
            <T variant="small" color={c.inkSoft}>{agg.completedDays} of {agg.scheduledDays} scheduled habit-days completed</T>
            {!agg.hasData ? <T variant="caption" color={c.inkSoft}>No scheduled habit days in this range yet. Try a wider range after a few days.</T> : null}
          </Card>
          <SectionHeader title="By habit" subtitle={`${d.habits.length} habits in range`} actionLabel="Overview" onAction={() => router.push('/progress')} />
          {d.habits.length === 0 ? <EmptyState icon="bar-chart-outline" title="No habit data yet" message="Create a habit and log a few days to see stats here." actionLabel="Go to habits" onAction={() => router.push('/habits')} accent="coral" /> : d.habits.map((h: any) => (
            <Card key={h.habitId} accent={(h.currentStreak ?? 0) > 0 ? 'green' : 'coral'} style={{ gap: spacing.sm }}>
              <Row justify="space-between" gap={spacing.sm}><View style={{ flex: 1 }}><T weight="bold" size={18}>{h.name}</T><T variant="caption" color={c.inkMuted}>{h.completedDays} of {h.scheduledDays} scheduled days · {h.unit}</T></View><Badge label={`${h.completionRate ?? 0}%`} tone={(h.completionRate ?? 0) >= 70 ? 'green' : (h.completionRate ?? 0) >= 40 ? 'yellow' : 'coral'} /></Row>
              <ProgressBar value={h.completionRate ?? 0} color={(h.completionRate ?? 0) >= 70 ? c.green : c.coral} height={12} />
              <Row gap={spacing.sm}>
                <View style={{ flex: 1, backgroundColor: c.paper, borderRadius: 8, padding: spacing.sm, alignItems: 'center' }}><T weight="bold">🔥 {h.currentStreak}</T><T variant="caption" color={c.inkMuted}>Current</T></View>
                <View style={{ flex: 1, backgroundColor: c.paper, borderRadius: 8, padding: spacing.sm, alignItems: 'center' }}><T weight="bold">{h.bestStreak}</T><T variant="caption" color={c.inkMuted}>Best in range</T></View>
                <View style={{ flex: 1, backgroundColor: c.paper, borderRadius: 8, padding: spacing.sm, alignItems: 'center' }}><T weight="bold">{h.scheduledDays}</T><T variant="caption" color={c.inkMuted}>Scheduled</T></View>
              </Row>
              <Button title="View habit" variant="secondary" size="sm" icon="arrow-forward" onPress={() => router.push(`/habits/${h.habitId}`)} />
            </Card>
          ))}
          <Card accent="cyan" onPress={() => router.push('/progress')}><Row justify="space-between"><View style={{ flex: 1 }}><T weight="semi">See your whole progress</T><T variant="caption" color={c.inkMuted}>Habits, goals, learning and achievements together.</T></View><Ionicons name="chevron-forward" size={18} color={c.inkMuted} /></Row></Card>
        </>
      ) : null}
    </Screen>
  );
}
