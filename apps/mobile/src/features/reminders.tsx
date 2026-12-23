import React, { useEffect, useState } from 'react';
import { Pressable, RefreshControl, View } from 'react-native';
import { Alert } from '../lib/alert';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { Badge, Button, Card, Chips, DateField, EmptyState, ErrorNote, ErrorView, Fab, Input, LoadingView, PageHeader, Row, Screen, SectionHeader, T } from '../components/ui';
import { useTheme, radii, spacing } from '../lib/theme';
import { api, errorMessage } from '../lib/api';
import { useAppStore } from '../state/app';
import { formatDate, formatDateTime, formatTime, today as todayStr } from '../lib/format';

const TZ_OPTIONS = [{ label: 'India (IST)', value: 'Asia/Kolkata' }, { label: 'UTC', value: 'UTC' }, { label: 'London', value: 'Europe/London' }, { label: 'New York', value: 'America/New_York' }, { label: 'Singapore', value: 'Asia/Singapore' }, { label: 'Dubai', value: 'Asia/Dubai' }];

export function RemindersScreen() {
  const router = useRouter(); const { c, shadowSm } = useTheme(); const qc = useQueryClient();
  const [filter, setFilter] = useState<'all' | 'enabled' | 'paused'>('all');
  const q = useQuery({ queryKey: ['reminders'], queryFn: () => api.get<{ data: any[] }>('/reminders?limit=100') });
  const invalidate = () => ['reminders', 'dashboard'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] }));
  const rows = (q.data?.data ?? []).filter((r) => filter === 'all' || (filter === 'enabled' ? r.enabled : !r.enabled));
  const upcoming = rows.filter((r) => r.enabled).sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime());
  const paused = rows.filter((r) => !r.enabled);
  const toggle = async (r: any) => { try { await api.patch(`/reminders/${r.id}`, { enabled: !r.enabled, expectedVersion: r.version }); invalidate(); } catch (e) { Alert.alert('Could not update reminder', errorMessage(e)); } };
  const remove = (r: any) => { Alert.alert('Delete reminder?', r.title, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: async () => { try { await api.delete(`/reminders/${r.id}`); invalidate(); } catch (e) { Alert.alert('Could not delete', errorMessage(e)); } } }]); };
  const renderRow = (r: any) => (
    <Card key={r.id} accent={r.enabled ? 'coral' : undefined} style={{ gap: spacing.sm, paddingVertical: spacing.md, opacity: r.enabled ? 1 : 0.68 }}>
      <Row gap={spacing.md} align="flex-start">
        <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: r.enabled ? c.primary : c.paperDeep, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={r.enabled ? 'alarm' : 'alarm-outline'} size={21} color={c.ink} /></View>
        <Pressable style={{ flex: 1 }} onPress={() => router.push(`/reminders/${r.id}/edit`)}>
          <T weight="bold" style={r.enabled ? undefined : { textDecorationLine: 'line-through', color: c.inkMuted }}>{r.title}</T>
          <T variant="caption" color={c.inkMuted}>{formatDateTime(r.scheduledAt)} · {r.timezone}</T>
          <Row gap={6} style={{ marginTop: 5 }} wrap>{r.recurrence ? <Badge label={`Repeats ${r.recurrence.frequency}`} tone="cyan" icon="repeat-outline" /> : <Badge label="One-off" tone="neutral" />}{r.targetType ? <Badge label={`Linked to ${r.targetType}`} tone="yellow" /> : null}{!r.enabled ? <Badge label="Paused" tone="neutral" /> : null}</Row>
        </Pressable>
        <Pressable onPress={() => void toggle(r)} accessibilityLabel={r.enabled ? `Pause ${r.title}` : `Resume ${r.title}`} hitSlop={8} style={{ width: 38, height: 38, borderRadius: 9, borderWidth: 2, borderColor: c.line, backgroundColor: r.enabled ? c.cream : c.green, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={r.enabled ? 'pause-outline' : 'play-outline'} size={17} color={c.ink} /></Pressable>
      </Row>
      <Row gap={spacing.sm}><Button title="Edit" variant="secondary" size="sm" full={false} icon="create-outline" onPress={() => router.push(`/reminders/${r.id}/edit`)} /><Button title="Delete" variant="ghost" size="sm" full={false} icon="trash-outline" onPress={() => remove(r)} /></Row>
    </Card>
  );
  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={c.ink} />} contentStyle={{ paddingBottom: 120 }}>
        <PageHeader title="Reminders" subtitle="Gentle nudges in your local timezone" fallback="/more" right={<Pressable onPress={() => router.push('/settings/notifications')} accessibilityLabel="Notification settings" style={{ width: 46, height: 46, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.cyan, alignItems: 'center', justifyContent: 'center', ...shadowSm(3) }}><Ionicons name="notifications-outline" size={21} color={c.ink} /></Pressable>} />
        <Chips options={[{ label: 'All', value: 'all' }, { label: 'Active', value: 'enabled' }, { label: 'Paused', value: 'paused' }]} value={filter} onChange={(v) => setFilter(v as typeof filter)} accent="coral" />
        {q.isLoading ? <LoadingView label="Loading reminders…" /> : q.isError ? <ErrorView message={errorMessage(q.error)} onRetry={() => void q.refetch()} /> : rows.length === 0 ? (
          <EmptyState icon="alarm-outline" title="No reminders yet" message="Birthdays, bill dates, medicine or a nudge to call someone — set it once and relax." actionLabel="Create reminder" onAction={() => router.push('/reminders/new')} accent="coral" />
        ) : (
          <>
            {upcoming.length > 0 ? <><SectionHeader title="Upcoming" subtitle={`${upcoming.length} active`} />{upcoming.map(renderRow)}</> : null}
            {paused.length > 0 ? <><SectionHeader title="Paused" subtitle={`${paused.length} not delivering`} />{paused.map(renderRow)}</> : null}
          </>
        )}
        <Card accent="cyan" onPress={() => router.push('/settings/notifications')}><Row justify="space-between"><View style={{ flex: 1 }}><T weight="semi">Quiet hours & notifications</T><T variant="caption" color={c.inkMuted}>Reminders due during quiet hours wait until the window ends.</T></View><Ionicons name="chevron-forward" size={18} color={c.inkMuted} /></Row></Card>
      </Screen>
      <Fab label="New reminder" onPress={() => router.push('/reminders/new')} bottom={22} accent="coral" />
    </View>
  );
}

export function ReminderFormScreen({ edit = false }: { edit?: boolean }) {
  const router = useRouter(); const { c } = useTheme(); const { id } = useLocalSearchParams<{ id?: string }>(); const qc = useQueryClient();
  const existing = useQuery({ queryKey: ['reminder', id], queryFn: () => api.get<{ data: any }>(`/reminders/${id}`), enabled: edit && Boolean(id) });
  const defaultTz = 'Asia/Kolkata';
  const [title, setTitle] = useState(''); const [date, setDate] = useState(todayStr()); const [time, setTime] = useState('09:00'); const [timezone, setTimezone] = useState(defaultTz); const [freq, setFreq] = useState<'none' | 'daily' | 'weekly' | 'monthly'>('none'); const [interval, setInterval] = useState('1'); const [enabled, setEnabled] = useState(true); const [saving, setSaving] = useState(false); const [error, setError] = useState<string | null>(null); const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (existing.data?.data && !loaded) {
      const r = existing.data.data; setTitle(r.title); setTimezone(r.timezone || defaultTz); setEnabled(r.enabled);
      const d = new Date(r.scheduledAt); const local = new Date(d.getTime() + 5.5 * 3600000);
      setDate(local.toISOString().slice(0, 10)); setTime(local.toISOString().slice(11, 16));
      if (r.recurrence) { setFreq(r.recurrence.frequency ?? 'none'); setInterval(String(r.recurrence.interval ?? 1)); }
      setLoaded(true);
    }
  }, [existing.data, loaded]);
  const save = async () => {
    if (!title.trim()) { setError('What should we remind you about?'); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { setError('Date must use YYYY-MM-DD.'); return; }
    if (!/^\d{2}:\d{2}$/.test(time) || Number(time.slice(0, 2)) > 23 || Number(time.slice(3, 5)) > 59) { setError('Time must use 24-hour HH:MM.'); return; }
    const offset = timezone === 'Asia/Kolkata' ? '+05:30' : timezone === 'UTC' || timezone === 'Europe/London' ? '+00:00' : timezone === 'Asia/Dubai' ? '+04:00' : timezone === 'Asia/Singapore' ? '+08:00' : '-05:00';
    const scheduledAt = new Date(`${date}T${time}:00${offset}`).toISOString();
    const recurrence = freq === 'none' ? null : { frequency: freq, interval: Math.max(1, Math.min(12, Number(interval) || 1)) };
    setSaving(true); setError(null);
    const payload = { title: title.trim(), scheduledAt, timezone, recurrence, enabled };
    try {
      if (edit && id) { await api.patch(`/reminders/${id}`, { ...payload, expectedVersion: existing.data?.data?.version ?? 1 }); await qc.invalidateQueries({ queryKey: ['reminder', id] }); }
      else { const res = await api.post<{ data: { id: string } }>('/reminders', payload); void res; }
      ['reminders', 'dashboard'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); router.back();
    } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); }
  };
  const remove = () => { if (!id) return; Alert.alert('Delete reminder?', 'It will stop delivering immediately.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: async () => { try { await api.delete(`/reminders/${id}`); ['reminders', 'dashboard'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); router.replace('/reminders'); } catch (e) { Alert.alert('Could not delete', errorMessage(e)); } } }]); };
  if (edit && existing.isLoading) return <Screen scroll={false}><LoadingView /></Screen>;
  return (
    <Screen>
      <PageHeader title={edit ? 'Edit reminder' : 'New reminder'} subtitle="LifePilot will nudge you at the right moment" fallback="/reminders" />
      <Card style={{ gap: spacing.md }}>
        <Input label="Remind me to…" value={title} onChangeText={setTitle} placeholder="e.g. Pay electricity bill" icon="alarm-outline" required maxLength={160} autoFocus={!edit} />
        <DateField label="Date" value={date} onChange={setDate} required />
        <Input label="Time (24-hour)" value={time} onChangeText={setTime} placeholder="09:00" icon="time-outline" required maxLength={5} hint="Use HH:MM, e.g. 18:30." />
        <View style={{ gap: spacing.sm }}><T variant="label" color={c.inkSoft}>TIMEZONE</T><Chips options={TZ_OPTIONS} value={timezone} onChange={(v) => setTimezone(String(v))} accent="cyan" /></View>
        <View style={{ gap: spacing.sm }}><T variant="label" color={c.inkSoft}>REPEAT</T><Chips options={[{ label: 'Once', value: 'none' }, { label: 'Daily', value: 'daily' }, { label: 'Weekly', value: 'weekly' }, { label: 'Monthly', value: 'monthly' }]} value={freq} onChange={(v) => setFreq(v as typeof freq)} accent="coral" />{freq !== 'none' ? <Input label="Every N intervals" value={interval} onChangeText={setInterval} keyboardType="numeric" /> : null}</View>
        <Row justify="space-between" style={{ backgroundColor: c.paper, borderRadius: radii.button, padding: spacing.md, borderWidth: 2, borderColor: c.line }}><View style={{ flex: 1 }}><T weight="semi">Reminder active</T><T variant="caption" color={c.inkMuted}>Paused reminders keep their schedule but don’t deliver.</T></View><Pressable onPress={() => setEnabled(!enabled)} accessibilityRole="switch" accessibilityState={{ checked: enabled }} style={{ width: 58, height: 34, borderRadius: 17, borderWidth: 2, borderColor: c.line, backgroundColor: enabled ? c.green : c.paperDeep, padding: 2, justifyContent: 'center' }}><View style={{ width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignSelf: enabled ? 'flex-end' : 'flex-start' }} /></Pressable></Row>
        <ErrorNote message={error} />
        <Button title={edit ? 'Save changes' : 'Set reminder'} icon="alarm-outline" loading={saving} onPress={() => void save()} size="lg" />
        {edit ? <Button title="Delete reminder" variant="secondary" icon="trash-outline" onPress={remove} /> : null}
      </Card>
      <Card accent="cyan"><Row gap={spacing.sm}><Ionicons name="moon-outline" size={19} color={c.ink} /><T variant="caption" color={c.inkSoft} style={{ flex: 1 }}>Quiet hours are respected: reminders due inside your quiet window are deferred to the end of it. Recurring reminders advance in the reminder’s own timezone.</T></Row></Card>
    </Screen>
  );
}
