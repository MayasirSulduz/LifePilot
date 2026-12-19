import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, RefreshControl, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { Badge, Button, Card, Chips, DateField, EmptyState, ErrorNote, ErrorView, Fab, Input, LoadingView, PageHeader, ProgressBar, Row, Screen, SearchBar, SectionHeader, Segmented, T } from '../components/ui';
import { useTheme, radii, spacing } from '../lib/theme';
import { api, buildQuery, errorMessage } from '../lib/api';
import { mutateOrQueue } from '../lib/offline';
import { addDays, todayInTimezone } from '@lifepilot/shared';
import { formatDate, formatDateTime, formatTime, today as todayStr } from '../lib/format';

const PRIORITIES = [{ label: 'Low', value: 'low' }, { label: 'Medium', value: 'medium' }, { label: 'High', value: 'high' }, { label: 'Urgent', value: 'urgent' }];
const priorityTone = (p: string): 'coral' | 'yellow' | 'cyan' | 'neutral' => p === 'urgent' ? 'coral' : p === 'high' ? 'yellow' : p === 'low' ? 'cyan' : 'neutral';

function TaskCheck({ done, onPress, disabled, label }: { done: boolean; onPress: () => void; disabled?: boolean; label: string }) {
  const { c } = useTheme();
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="checkbox" accessibilityState={{ checked: done }} accessibilityLabel={label} hitSlop={8} style={{ width: 30, height: 30, borderRadius: 8, borderWidth: 2, borderColor: c.line, backgroundColor: done ? c.green : c.white, alignItems: 'center', justifyContent: 'center' }}>
      {done ? <Ionicons name="checkmark" size={18} color={c.ink} /> : null}
    </Pressable>
  );
}

function useToggleTask(onDone?: () => void) {
  return useMutation({
    mutationFn: async (task: { id: string; status: string; version?: number }) => {
      let version = task.version;
      if (!version) { const res = await api.get<{ data: { version: number } }>(`/tasks/${task.id}`); version = res.data.version; }
      const result = await mutateOrQueue(`/tasks/${task.id}`, 'PATCH', { status: task.status === 'completed' ? 'open' : 'completed', expectedVersion: version }, { label: 'Toggle task' });
      return result.queued ? 'queued' : 'synced';
    },
    onSuccess: (res) => { if (res === 'queued') Alert.alert('Saved offline', 'This task change will sync when you are online.'); onDone?.(); },
    onError: (e) => Alert.alert('Could not update task', errorMessage(e)),
  });
}

export function TasksScreen() {
  const router = useRouter();
  const { c, shadowSm } = useTheme();
  const qc = useQueryClient();
  const [filter, setFilter] = useState<'all' | 'today' | 'overdue' | 'completed'>('all');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { const t = setTimeout(() => setQ(search.trim()), 280); return () => clearTimeout(t); }, [search]);
  const today = todayStr();
  const tasks = useQuery({ queryKey: ['tasks', q], queryFn: () => api.get<{ data: any[] }>(`/tasks${buildQuery({ q: q || undefined, limit: 100 })}`) });
  const invalidate = () => { ['tasks', 'dashboard', 'session'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); };
  const toggle = useToggleTask(invalidate);

  const all = tasks.data?.data ?? [];
  const counts = {
    all: all.filter((t) => t.status !== 'completed').length,
    today: all.filter((t) => t.status !== 'completed' && t.dueOn && String(t.dueOn).slice(0, 10) <= today).length,
    overdue: all.filter((t) => t.status !== 'completed' && t.dueOn && String(t.dueOn).slice(0, 10) < today).length,
    completed: all.filter((t) => t.status === 'completed').length,
  };
  const visible = all.filter((t) => {
    if (filter === 'completed') return t.status === 'completed';
    if (t.status === 'completed') return false;
    if (filter === 'today') return t.dueOn && String(t.dueOn).slice(0, 10) <= today;
    if (filter === 'overdue') return t.dueOn && String(t.dueOn).slice(0, 10) < today;
    return true;
  });
  const sections = useMemo(() => {
    const overdue = visible.filter((t) => t.dueOn && String(t.dueOn).slice(0, 10) < today);
    const dueToday = visible.filter((t) => t.dueOn && String(t.dueOn).slice(0, 10) === today);
    const upcoming = visible.filter((t) => t.dueOn && String(t.dueOn).slice(0, 10) > today);
    const someday = visible.filter((t) => !t.dueOn);
    if (filter === 'completed') return [{ title: 'Completed', items: visible }];
    return [
      { title: 'Overdue', items: overdue }, { title: 'Today', items: dueToday }, { title: 'Upcoming', items: upcoming }, { title: 'Someday', items: someday },
    ].filter((s) => s.items.length > 0);
  }, [visible, filter, today]);

  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <Screen refreshControl={<RefreshControl refreshing={tasks.isRefetching} onRefresh={() => void tasks.refetch()} tintColor={c.ink} />} contentStyle={{ paddingBottom: 130 }}>
        <Row justify="space-between" align="flex-end" style={{ paddingTop: spacing.sm }}>
          <View><T variant="title">Tasks</T><T variant="small" color={c.inkMuted}>{counts.all} open · {counts.completed} done</T></View>
          <Row gap={spacing.sm}>
            <Pressable onPress={() => router.push('/calendar')} accessibilityLabel="Open calendar" style={{ width: 46, height: 46, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignItems: 'center', justifyContent: 'center', ...shadowSm(2) }}><Ionicons name="calendar-outline" size={21} color={c.ink} /></Pressable>
            <Pressable onPress={() => router.push('/tasks/completed')} accessibilityLabel="Completed tasks" style={{ width: 46, height: 46, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignItems: 'center', justifyContent: 'center', ...shadowSm(2) }}><Ionicons name="archive-outline" size={21} color={c.ink} /></Pressable>
          </Row>
        </Row>
        <SearchBar value={search} onChange={setSearch} placeholder="Search tasks…" />
        <Row gap={spacing.sm} wrap>
          {[
            { key: 'all', label: `Open ${counts.all}` }, { key: 'today', label: `Today ${counts.today}` }, { key: 'overdue', label: `Overdue ${counts.overdue}` }, { key: 'completed', label: `Done ${counts.completed}` },
          ].map((f) => { const active = filter === f.key; return (
            <Pressable key={f.key} onPress={() => setFilter(f.key as typeof filter)} accessibilityRole="button" accessibilityState={{ selected: active }} style={{ minHeight: 42, paddingHorizontal: 14, borderRadius: 21, borderWidth: 2, borderColor: c.line, backgroundColor: active ? c.primary : c.cream, justifyContent: 'center', ...(active ? shadowSm(2) : {}) }}>
              <T weight="bold" size={14}>{f.label}</T>
            </Pressable>
          ); })}
        </Row>
        {tasks.isLoading ? <LoadingView label="Loading tasks…" /> : tasks.isError ? <ErrorView message={errorMessage(tasks.error)} onRetry={() => void tasks.refetch()} /> : visible.length === 0 ? (
          <EmptyState icon={filter === 'completed' ? 'archive-outline' : 'checkbox-outline'} title={q ? `No tasks match “${q}”` : filter === 'completed' ? 'Nothing completed yet' : filter === 'overdue' ? 'Nothing overdue — breathe easy' : 'Your list is clear'} message="Add a task, or use Quick Add and Voice to capture it in seconds." actionLabel="Add a task" onAction={() => router.push('/tasks/new')} accent="green" />
        ) : (
          sections.map((section) => (
            <View key={section.title} style={{ gap: spacing.sm }}>
              <SectionHeader title={section.title} subtitle={`${section.items.length} ${section.items.length === 1 ? 'task' : 'tasks'}`} />
              {section.items.map((task) => {
                const done = task.status === 'completed';
                const overdue = !done && task.dueOn && String(task.dueOn).slice(0, 10) < today;
                const total = task.subtasks?.length ?? 0;
                const doneSubs = task.subtasks?.filter((s: any) => s.completed).length ?? 0;
                return (
                  <Card key={task.id} accent={overdue ? 'coral' : done ? 'green' : task.priority === 'urgent' ? 'coral' : task.priority === 'high' ? 'yellow' : undefined} style={{ gap: spacing.sm, paddingVertical: spacing.md }}>
                    <Row gap={spacing.md} align="flex-start">
                      <TaskCheck done={done} onPress={() => toggle.mutate({ id: task.id, status: task.status })} disabled={toggle.isPending} label={`${done ? 'Reopen' : 'Complete'} ${task.title}`} />
                      <Pressable style={{ flex: 1, gap: 4 }} onPress={() => router.push(`/tasks/${task.id}`)} accessibilityRole="button">
                        <T weight="semi" style={done ? { textDecorationLine: 'line-through', color: c.inkMuted } : undefined}>{task.title}</T>
                        {task.description ? <T variant="caption" color={c.inkMuted} numberOfLines={2}>{task.description}</T> : null}
                        <Row gap={6} wrap style={{ marginTop: 2 }}>
                          {task.dueOn ? <Badge label={overdue ? `Overdue · ${formatDate(task.dueOn)}` : formatDate(task.dueOn)} tone={overdue ? 'coral' : task.dueOn.slice(0, 10) === today ? 'yellow' : 'neutral'} icon="calendar-outline" /> : null}
                          {task.priority !== 'medium' ? <Badge label={String(task.priority).toUpperCase()} tone={priorityTone(task.priority)} /> : null}
                          {task.recurrence ? <Badge label={String(task.recurrence.frequency ?? 'repeats')} tone="cyan" icon="repeat-outline" /> : null}
                        </Row>
                      </Pressable>
                      <Pressable onPress={() => router.push(`/tasks/${task.id}/edit`)} accessibilityLabel={`Edit ${task.title}`} hitSlop={8} style={{ width: 38, height: 38, borderRadius: 9, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="create-outline" size={18} color={c.ink} /></Pressable>
                    </Row>
                    {total > 0 ? (
                      <View style={{ marginLeft: 42, gap: 4 }}>
                        <ProgressBar value={(doneSubs / total) * 100} color={doneSubs === total ? c.green : c.cyan} height={8} />
                        <T variant="caption" color={c.inkMuted}>{doneSubs} of {total} subtasks done</T>
                      </View>
                    ) : null}
                  </Card>
                );
              })}
            </View>
          ))
        )}
      </Screen>
      <Fab onPress={() => router.push('/tasks/new')} label="New task" bottom={22} />
    </View>
  );
}

export function TaskFormScreen({ edit = false }: { edit?: boolean }) {
  const router = useRouter();
  const { c } = useTheme();
  const params = useLocalSearchParams<{ id?: string; date?: string }>();
  const qc = useQueryClient();
  const existing = useQuery({ queryKey: ['task', params.id], queryFn: () => api.get<{ data: any }>(`/tasks/${params.id}`), enabled: edit && Boolean(params.id) });
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dueOn, setDueOn] = useState(params.date ?? '');
  const [dueTime, setDueTime] = useState('');
  const [priority, setPriority] = useState('medium');
  const [freq, setFreq] = useState<'none' | 'daily' | 'weekly' | 'monthly'>('none');
  const [interval, setInterval] = useState('1');
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [endDate, setEndDate] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (existing.data?.data && !loaded) {
      const t = existing.data.data;
      setTitle(t.title ?? ''); setDescription(t.description ?? ''); setDueOn(t.dueOn ? String(t.dueOn).slice(0, 10) : ''); setPriority(t.priority ?? 'medium');
      if (t.recurrence) { setFreq(t.recurrence.frequency ?? 'none'); setInterval(String(t.recurrence.interval ?? 1)); setWeekdays(t.recurrence.weekdays ?? []); setEndDate(t.recurrence.endDate ?? ''); }
      setLoaded(true);
    }
  }, [existing.data, loaded]);

  const save = async () => {
    if (!title.trim()) { setError('Give this task a title.'); return; }
    if (dueOn && !/^\d{4}-\d{2}-\d{2}$/.test(dueOn)) { setError('Due date must look like YYYY-MM-DD.'); return; }
    if (dueTime && !/^\d{1,2}:\d{2}$/.test(dueTime)) { setError('Time must look like HH:MM (24-hour).'); return; }
    if (freq === 'weekly' && weekdays.length === 0) { setError('Pick at least one weekday for a weekly task.'); return; }
    setSaving(true); setError(null);
    const recurrence = freq === 'none' ? null : { frequency: freq, interval: Math.max(1, Math.min(12, Number(interval) || 1)), ...(freq === 'weekly' ? { weekdays } : {}), ...(endDate ? { endDate } : {}) };
    const dueAt = dueOn && dueTime ? new Date(`${dueOn}T${dueTime.padStart(5, '0')}:00+05:30`).toISOString() : null;
    const payload: Record<string, unknown> = { title: title.trim(), description: description.trim() || null, dueOn: dueOn || null, dueAt, priority, recurrence };
    try {
      if (edit && params.id) {
        const current = existing.data?.data;
        await api.patch(`/tasks/${params.id}`, { ...payload, expectedVersion: current?.version ?? 1 });
        await qc.invalidateQueries({ queryKey: ['task', params.id] });
      } else {
        const res = await api.post<{ data: { id: string } }>('/tasks', payload);
        router.replace(`/tasks/${res.data.id}`);
        ['tasks', 'dashboard'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] }));
        return;
      }
      ['tasks', 'dashboard'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] }));
      router.back();
    } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); }
  };

  const remove = () => {
    if (!params.id) return;
    Alert.alert('Delete task?', 'This moves the task to deleted items. Linked subtasks are removed.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: async () => { try { await api.delete(`/tasks/${params.id}`); ['tasks', 'dashboard'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); router.replace('/tasks'); } catch (e) { Alert.alert('Could not delete', errorMessage(e)); } } }]);
  };

  if (edit && existing.isLoading) return <Screen scroll={false}><LoadingView /></Screen>;
  void c;
  return (
    <Screen>
      <PageHeader title={edit ? 'Edit task' : 'New task'} subtitle="Keep it clear and doable" fallback="/tasks" />
      {edit && existing.isError ? <ErrorNote message={errorMessage(existing.error)} /> : null}
      <Card style={{ gap: spacing.md }}>
        <Input label="Title" value={title} onChangeText={setTitle} placeholder="What needs doing?" icon="checkbox-outline" required maxLength={200} autoFocus={!edit} />
        <Input label="Notes" value={description} onChangeText={setDescription} placeholder="Add context, links or a mini plan…" multiline maxLength={4000} />
        <DateField label="Due date" value={dueOn} onChange={setDueOn} hint="Dates use your local timezone." />
        <Input label="Time (optional, 24h)" value={dueTime} onChangeText={setDueTime} placeholder="e.g. 09:30" icon="time-outline" keyboardType="numbers-and-punctuation" maxLength={5} hint="Adds a reminder-style time to the task." />
        <View style={{ gap: spacing.sm }}><T variant="label" color={c.inkSoft}>PRIORITY</T><Chips options={PRIORITIES} value={priority} onChange={(v) => setPriority(String(v))} accent={priority === 'urgent' || priority === 'high' ? 'coral' : 'primary'} /></View>
        <View style={{ gap: spacing.sm }}>
          <T variant="label" color={c.inkSoft}>REPEAT</T>
          <Chips options={[{ label: 'Does not repeat', value: 'none' }, { label: 'Daily', value: 'daily' }, { label: 'Weekly', value: 'weekly' }, { label: 'Monthly', value: 'monthly' }]} value={freq} onChange={(v) => setFreq(v as typeof freq)} accent="cyan" />
          {freq !== 'none' ? (
            <Row gap={spacing.sm}>
              <View style={{ flex: 1 }}><Input label="Every" value={interval} onChangeText={setInterval} keyboardType="numeric" right={<T variant="small" color={c.inkMuted}>{freq === 'daily' ? 'days' : freq === 'weekly' ? 'weeks' : 'months'}</T>} /></View>
              <View style={{ flex: 1 }}><DateField label="Repeat until (optional)" value={endDate} onChange={setEndDate} /></View>
            </Row>
          ) : null}
          {freq === 'weekly' ? (
            <View style={{ gap: spacing.sm }}><T variant="label" color={c.inkSoft}>ON THESE DAYS</T>
              <Row gap={6} wrap>{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => { const day = (i + 1) % 7; const active = weekdays.includes(day); return (
                <Pressable key={d} onPress={() => setWeekdays(active ? weekdays.filter((w) => w !== day) : [...weekdays, day])} accessibilityRole="button" accessibilityState={{ selected: active }} style={{ width: 46, height: 42, borderRadius: 21, borderWidth: 2, borderColor: c.line, backgroundColor: active ? c.primary : c.cream, alignItems: 'center', justifyContent: 'center' }}><T variant="caption" weight="bold">{d}</T></Pressable>
              ); })}</Row>
            </View>
          ) : null}
          {freq !== 'none' ? <T variant="caption" color={c.inkMuted}>LifePilot creates each occurrence once per date in your local calendar.</T> : null}
        </View>
        <ErrorNote message={error} />
        <Button title={edit ? 'Save changes' : 'Create task'} icon="checkmark-circle-outline" loading={saving} onPress={save} size="lg" />
        {edit ? <Button title="Delete task" variant="secondary" icon="trash-outline" onPress={remove} /> : null}
      </Card>
    </Screen>
  );
}

export function TaskDetailScreen() {
  const router = useRouter();
  const { c, shadowSm } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['task', id], queryFn: () => api.get<{ data: any }>(`/tasks/${id}`), enabled: Boolean(id) });
  const [subtaskTitle, setSubtaskTitle] = useState('');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const invalidate = () => { void qc.invalidateQueries({ queryKey: ['task', id] }); ['tasks', 'dashboard'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); };
  const toggle = useToggleTask(invalidate);
  const addSubtask = async () => {
    if (!subtaskTitle.trim()) return;
    setAdding(true); setError(null);
    try { await api.post(`/tasks/${id}/subtasks`, { title: subtaskTitle.trim(), position: (q.data?.data.subtasks?.length ?? 0) }); setSubtaskTitle(''); invalidate(); } catch (e) { setError(errorMessage(e)); } finally { setAdding(false); }
  };
  const toggleSubtask = async (sub: any) => {
    try { await api.patch(`/subtasks/${sub.id}`, { completed: !sub.completed, expectedVersion: sub.version }); invalidate(); } catch (e) { Alert.alert('Could not update subtask', errorMessage(e)); }
  };
  const deleteSubtask = async (sub: any) => {
    Alert.alert('Remove subtask?', sub.title, [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: async () => { try { await api.delete(`/subtasks/${sub.id}`); invalidate(); } catch (e) { Alert.alert('Could not remove', errorMessage(e)); } } }]);
  };
  const startFocus = async () => {
    try {
      const res = await api.post<{ data: { id: string } }>('/focus-sessions', { taskId: id, elapsedSeconds: 0 });
      router.push({ pathname: '/focus', params: { taskId: String(id), sessionId: res.data.id } });
    } catch (e) { Alert.alert('Could not start focus', errorMessage(e)); }
  };

  if (q.isLoading) return <Screen scroll={false}><LoadingView /></Screen>;
  if (q.isError) return <Screen><PageHeader title="Task" fallback="/tasks" /><ErrorView message={errorMessage(q.error)} onRetry={() => void q.refetch()} /></Screen>;
  const task = q.data!.data;
  const done = task.status === 'completed';
  const subs = task.subtasks ?? [];
  const doneSubs = subs.filter((s: any) => s.completed).length;
  return (
    <Screen>
      <PageHeader title="Task details" fallback="/tasks" right={<Pressable onPress={() => router.push(`/tasks/${id}/edit`)} accessibilityLabel="Edit task" style={{ width: 46, height: 46, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center', ...shadowSm(3) }}><Ionicons name="create-outline" size={21} color={c.ink} /></Pressable>} />
      <Card accent={done ? 'green' : task.priority === 'urgent' ? 'coral' : 'yellow'} style={{ gap: spacing.md }}>
        <Row gap={spacing.md} align="flex-start">
          <TaskCheck done={done} onPress={() => toggle.mutate({ id: task.id, status: task.status, version: task.version })} disabled={toggle.isPending} label={done ? 'Reopen task' : 'Complete task'} />
          <View style={{ flex: 1, gap: 6 }}>
            <T variant="section" style={done ? { textDecorationLine: 'line-through', color: c.inkMuted } : undefined}>{task.title}</T>
            <Row gap={6} wrap>
              <Badge label={done ? 'Completed' : 'Open'} tone={done ? 'green' : 'yellow'} />
              <Badge label={String(task.priority).toUpperCase()} tone={priorityTone(task.priority)} />
              {task.recurrence ? <Badge label={`Repeats ${task.recurrence.frequency}`} tone="cyan" icon="repeat-outline" /> : null}
            </Row>
          </View>
        </Row>
        {task.description ? <View style={{ backgroundColor: c.paper, borderRadius: radii.button, padding: spacing.md, borderWidth: 1.5, borderColor: c.line + '22' }}><T color={c.inkSoft}>{task.description}</T></View> : null}
        <View style={{ gap: 6 }}>
          <Row justify="space-between"><Row gap={6}><Ionicons name="calendar-outline" size={16} color={c.inkSoft} /><T variant="small" color={c.inkSoft}>Due</T></Row><T variant="small" weight="semi">{task.dueOn ? formatDate(task.dueOn, 'long') : task.dueAt ? formatDateTime(task.dueAt) : 'Someday'}</T></Row>
          {task.dueAt ? <Row justify="space-between"><Row gap={6}><Ionicons name="time-outline" size={16} color={c.inkSoft} /><T variant="small" color={c.inkSoft}>Time</T></Row><T variant="small" weight="semi">{formatTime(task.dueAt)}</T></Row> : null}
          {task.completedAt ? <Row justify="space-between"><Row gap={6}><Ionicons name="checkmark-done-outline" size={16} color={c.inkSoft} /><T variant="small" color={c.inkSoft}>Completed</T></Row><T variant="small" weight="semi">{formatDateTime(task.completedAt)}</T></Row> : null}
          <Row justify="space-between"><Row gap={6}><Ionicons name="sync-outline" size={16} color={c.inkSoft} /><T variant="small" color={c.inkSoft}>Updated</T></Row><T variant="small" weight="semi">{formatDateTime(task.updatedAt)}</T></Row>
        </View>
      </Card>

      {!done ? <Row gap={spacing.sm}><Button title="Start focus" icon="timer-outline" style={{ flex: 1 }} onPress={() => void startFocus()} /><Button title="Edit" icon="create-outline" variant="secondary" style={{ flex: 1 }} onPress={() => router.push(`/tasks/${id}/edit`)} /></Row> : null}

      <SectionHeader title="Subtasks" subtitle={subs.length ? `${doneSubs} of ${subs.length} done` : 'Break it into small steps'} />
      <Card style={{ gap: spacing.sm }}>
        {subs.length > 0 ? <ProgressBar value={subs.length ? (doneSubs / subs.length) * 100 : 0} color={c.green} /> : null}
        {subs.map((sub: any, i: number) => (
          <Row key={sub.id} gap={spacing.sm} style={{ paddingVertical: 6, minHeight: 48, borderBottomWidth: i === subs.length - 1 ? 0 : 1.5, borderBottomColor: c.line + '18' }}>
            <Pressable onPress={() => void toggleSubtask(sub)} accessibilityRole="checkbox" accessibilityState={{ checked: sub.completed }} hitSlop={8} style={{ width: 26, height: 26, borderRadius: 7, borderWidth: 2, borderColor: c.line, backgroundColor: sub.completed ? c.green : c.white, alignItems: 'center', justifyContent: 'center' }}>{sub.completed ? <Ionicons name="checkmark" size={16} color={c.ink} /> : null}</Pressable>
            <T style={[{ flex: 1 }, sub.completed ? { textDecorationLine: 'line-through', color: c.inkMuted } : undefined]}>{sub.title}</T>
            <Pressable onPress={() => void deleteSubtask(sub)} accessibilityLabel={`Remove ${sub.title}`} hitSlop={10}><Ionicons name="close-circle-outline" size={20} color={c.inkMuted} /></Pressable>
          </Row>
        ))}
        <Row gap={spacing.sm}>
          <View style={{ flex: 1 }}><Input value={subtaskTitle} onChangeText={setSubtaskTitle} placeholder="Add a subtask…" onSubmitEditing={() => void addSubtask()} returnKeyType="done" /></View>
          <Button title="Add" icon="add" full={false} loading={adding} onPress={() => void addSubtask()} style={{ height: 50 }} />
        </Row>
        <ErrorNote message={error} />
      </Card>
      <Button title="Delete task" variant="secondary" icon="trash-outline" onPress={() => {
        Alert.alert('Delete task?', 'You can still find it in deleted items later.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: async () => { try { await api.delete(`/tasks/${id}`); ['tasks', 'dashboard'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); router.replace('/tasks'); } catch (e) { Alert.alert('Could not delete', errorMessage(e)); } } }]);
      }} />
    </Screen>
  );
}

export function CompletedTasksScreen() {
  const router = useRouter();
  const { c } = useTheme();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const q = useQuery({ queryKey: ['tasks', 'completed'], queryFn: () => api.get<{ data: any[] }>('/tasks?view=completed&limit=100') });
  const toggle = useToggleTask(() => { void qc.invalidateQueries({ queryKey: ['tasks'] }); void qc.invalidateQueries({ queryKey: ['dashboard'] }); });
  const rows = (q.data?.data ?? []).filter((t) => t.title.toLowerCase().includes(search.toLowerCase()));
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={c.ink} />}>
      <PageHeader title="Completed tasks" subtitle={`${rows.length} wins in the archive`} fallback="/tasks" />
      <SearchBar value={search} onChange={setSearch} placeholder="Search completed tasks…" />
      {q.isLoading ? <LoadingView /> : q.isError ? <ErrorView message={errorMessage(q.error)} onRetry={() => void q.refetch()} /> : rows.length === 0 ? (
        <EmptyState icon="trophy-outline" title="No completed tasks yet" message="Tick something off and it will land here — a little museum of progress." actionLabel="Open tasks" onAction={() => router.replace('/tasks')} accent="green" />
      ) : rows.map((task) => (
        <Card key={task.id} accent="green" style={{ paddingVertical: spacing.md }}>
          <Row gap={spacing.md} align="flex-start">
            <TaskCheck done onPress={() => toggle.mutate({ id: task.id, status: task.status, version: task.version })} disabled={toggle.isPending} label={`Reopen ${task.title}`} />
            <Pressable style={{ flex: 1 }} onPress={() => router.push(`/tasks/${task.id}`)}>
              <T weight="semi" style={{ textDecorationLine: 'line-through', color: c.inkSoft }}>{task.title}</T>
              <T variant="caption" color={c.inkMuted}>Completed {task.completedAt ? formatDateTime(task.completedAt) : 'recently'}{task.dueOn ? ` · was due ${formatDate(task.dueOn)}` : ''}</T>
            </Pressable>
            <Badge label="Done" tone="green" />
          </Row>
        </Card>
      ))}
    </Screen>
  );
}

function monthDays(month: string): Array<{ date: string; inMonth: boolean }> {
  const [y, m] = month.split('-').map(Number);
  const first = new Date(y!, m! - 1, 1);
  const offset = (first.getDay() + 6) % 7;
  const start = new Date(y!, m! - 1, 1 - offset);
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return { date: iso, inMonth: d.getMonth() === m! - 1 };
  });
}
function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y!, m! - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function CalendarScreen() {
  const router = useRouter();
  const { c, shadowSm } = useTheme();
  const today = todayStr();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [selected, setSelected] = useState(today);
  const days = useMemo(() => monthDays(month), [month]);
  const from = days[0]!.date;
  const to = days[days.length - 1]!.date;
  const q = useQuery({ queryKey: ['calendar', from, to], queryFn: () => api.get<{ data: any[] }>(`/tasks${buildQuery({ from, to, limit: 100 })}`) });
  const dayQ = useQuery({ queryKey: ['dashboard', selected], queryFn: () => api.get<{ data: any }>(`/dashboard${buildQuery({ date: selected })}`) });
  const qc = useQueryClient();
  const toggle = useToggleTask(() => { void qc.invalidateQueries({ queryKey: ['calendar'] }); void qc.invalidateQueries({ queryKey: ['dashboard'] }); void qc.invalidateQueries({ queryKey: ['tasks'] }); });
  const byDay = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const t of q.data?.data ?? []) {
      const d = t.dueOn ? String(t.dueOn).slice(0, 10) : t.dueAt ? String(t.dueAt).slice(0, 10) : null;
      if (!d) continue;
      map.set(d, [...(map.get(d) ?? []), t]);
    }
    return map;
  }, [q.data]);
  const dayTasks = byDay.get(selected) ?? [];
  const habits = dayQ.data?.data.habits;
  const monthLabel = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  return (
    <Screen>
      <PageHeader title="Calendar" subtitle="Tasks and habits in local time" fallback="/tasks" right={<Pressable onPress={() => router.push('/habits/calendar')} accessibilityLabel="Habit calendar" style={{ width: 46, height: 46, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.cyan, alignItems: 'center', justifyContent: 'center', ...shadowSm(3) }}><Ionicons name="flame-outline" size={21} color={c.ink} /></Pressable>} />
      <Card style={{ gap: spacing.sm }}>
        <Row justify="space-between">
          <Pressable onPress={() => { const m = shiftMonth(month, -1); setMonth(m); }} accessibilityLabel="Previous month" style={{ width: 44, height: 44, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="chevron-back" size={20} color={c.ink} /></Pressable>
          <T variant="section">{monthLabel}</T>
          <Pressable onPress={() => { const m = shiftMonth(month, 1); setMonth(m); }} accessibilityLabel="Next month" style={{ width: 44, height: 44, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="chevron-forward" size={20} color={c.ink} /></Pressable>
        </Row>
        <Row gap={2}>{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <View key={i} style={{ flex: 1, alignItems: 'center', paddingVertical: 4 }}><T variant="label" color={c.inkMuted}>{d}</T></View>)}</Row>
        {[0, 1, 2, 3, 4, 5].map((week) => (
          <Row key={week} gap={3}>
            {days.slice(week * 7, week * 7 + 7).map((day) => {
              const items = byDay.get(day.date) ?? [];
              const open = items.filter((t) => t.status !== 'completed').length;
              const done = items.filter((t) => t.status === 'completed').length;
              const isSelected = selected === day.date;
              const isToday = today === day.date;
              return (
                <Pressable key={day.date} onPress={() => { setSelected(day.date); if (!day.inMonth) setMonth(day.date.slice(0, 7)); }} accessibilityRole="button" accessibilityState={{ selected: isSelected }} accessibilityLabel={`${formatDate(day.date, 'long')}, ${items.length} tasks`} style={{ flex: 1, minHeight: 52, borderRadius: 8, borderWidth: 2, borderColor: isSelected ? c.line : 'transparent', backgroundColor: isSelected ? c.primary : isToday ? c.cyan + '55' : 'transparent', alignItems: 'center', justifyContent: 'center', gap: 3, ...(isSelected ? shadowSm(2) : {}) }}>
                  <T weight={isToday || isSelected ? 'bold' : 'regular'} size={15} color={day.inMonth ? c.ink : c.inkMuted + '88'}>{Number(day.date.slice(8, 10))}</T>
                  <Row gap={2}>{open > 0 ? <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: c.coral }} /> : null}{done > 0 ? <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: c.green }} /> : null}{items.length > 0 && open === 0 && done === 0 ? <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: c.blue }} /> : null}</Row>
                </Pressable>
              );
            })}
          </Row>
        ))}
      </Card>
      <SectionHeader title={formatDate(selected, 'day')} subtitle={selected === today ? 'Today' : formatDate(selected, 'long')} actionLabel="Add task" onAction={() => router.push({ pathname: '/tasks/new', params: { date: selected } })} />
      {dayTasks.length === 0 ? (
        <Card flat><Row gap={spacing.md}><Ionicons name="calendar-clear-outline" size={24} color={c.inkMuted} /><View style={{ flex: 1 }}><T weight="semi">No tasks due this day</T><T variant="caption" color={c.inkMuted}>Tap “Add task” to plan something for {formatDate(selected, 'day')}.</T></View></Row></Card>
      ) : (
        <View style={{ gap: spacing.sm }}>{dayTasks.map((t) => (
          <Card key={t.id} accent={t.status === 'completed' ? 'green' : 'yellow'} style={{ paddingVertical: spacing.md }}>
            <Row gap={spacing.md}>
              <TaskCheck done={t.status === 'completed'} onPress={() => toggle.mutate({ id: t.id, status: t.status, version: t.version })} label={`Toggle ${t.title}`} />
              <Pressable style={{ flex: 1 }} onPress={() => router.push(`/tasks/${t.id}`)}><T weight="semi" style={t.status === 'completed' ? { textDecorationLine: 'line-through', color: c.inkMuted } : undefined}>{t.title}</T><T variant="caption" color={c.inkMuted}>{t.dueAt ? `At ${formatTime(t.dueAt)}` : 'All day'} · {t.priority} priority</T></Pressable>
              <Ionicons name="chevron-forward" size={18} color={c.inkMuted} />
            </Row>
          </Card>
        ))}</View>
      )}
      {habits ? (
        <Card accent="cyan" onPress={() => router.push('/habits')}>
          <Row justify="space-between"><View><T variant="label" color={c.inkMuted}>HABITS ON THIS DAY</T><T weight="semi">{habits.completed} of {habits.scheduled} completed</T></View><Ionicons name="flame" size={26} color={c.coral} /></Row>
          {habits.items.filter((h: any) => h.scheduled || h.completed).map((h: any) => <Row key={h.id} justify="space-between" style={{ marginTop: 8 }}><T variant="small">{h.name}</T><Badge label={h.completed ? 'Done' : `${h.value}/${h.target} ${h.unit}`} tone={h.completed ? 'green' : 'neutral'} /></Row>)}
        </Card>
      ) : null}
      <Button title="Open habit calendar" variant="secondary" icon="flame-outline" onPress={() => router.push('/habits/calendar')} />
    </Screen>
  );
}

function fmtClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m >= 60) return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export function FocusScreen() {
  const router = useRouter();
  const { c, shadowSm } = useTheme();
  const qc = useQueryClient();
  const [now, setNow] = useState(Date.now());
  const [targetMinutes, setTargetMinutes] = useState(25);
  const sessions = useQuery({ queryKey: ['focus-sessions'], queryFn: () => api.get<{ data: any[] }>('/focus-sessions?limit=20') });
  const tasks = useQuery({ queryKey: ['tasks', 'focus-pick'], queryFn: () => api.get<{ data: any[] }>('/tasks?limit=50') });
  const [taskId, setTaskId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const list = sessions.data?.data ?? [];
  const active = list.find((s) => s.status === 'running' || s.status === 'paused');
  const openTasks = (tasks.data?.data ?? []).filter((t) => t.status === 'open');
  const invalidate = () => { void qc.invalidateQueries({ queryKey: ['focus-sessions'] }); ['dashboard', 'tasks'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); };
  const mutateSession = async (method: 'post' | 'patch', path: string, body: unknown) => {
    setBusy(true);
    try {
      if (method === 'post') await api.post(path, body); else await api.patch(path, body);
      invalidate();
    } catch (e) { Alert.alert('Focus session', errorMessage(e)); } finally { setBusy(false); }
  };
  const start = async () => {
    setBusy(true);
    try { await api.post('/focus-sessions', { taskId, elapsedSeconds: 0 }); invalidate(); } catch (e) { Alert.alert('Could not start focus', errorMessage(e)); } finally { setBusy(false); }
  };
  const complete = () => {
    if (!active) return;
    Alert.alert('Finish focus session?', 'We will save the time you focused.', [{ text: 'Keep going', style: 'cancel' }, { text: 'Finish', onPress: async () => {
      setBusy(true);
      try { await api.patch(`/focus-sessions/${active.id}`, { status: 'completed' }); invalidate(); Alert.alert('Nice focus!', 'Session saved.'); } catch (e) { Alert.alert('Could not finish', errorMessage(e)); } finally { setBusy(false); }
    } }]);
  };
  const cancel = () => {
    if (!active) return;
    Alert.alert('Discard this session?', 'Your elapsed time will not be kept.', [{ text: 'Keep', style: 'cancel' }, { text: 'Discard', style: 'destructive', onPress: async () => { setBusy(true); try { await api.patch(`/focus-sessions/${active.id}`, { status: 'cancelled' }); invalidate(); } catch (e) { Alert.alert('Could not discard', errorMessage(e)); } finally { setBusy(false); } } }]);
  };
  const elapsed = active ? active.elapsedSeconds + (active.status === 'running' && active.resumedAt ? Math.max(0, (now - new Date(active.resumedAt).getTime()) / 1000) : 0) : 0;
  const target = targetMinutes * 60;
  const pct = Math.min(100, (elapsed / target) * 100);
  const linkedTask = active?.taskId ? (tasks.data?.data ?? []).find((t) => t.id === active.taskId) : null;
  const completed = list.filter((s) => s.status === 'completed');
  const weekTotal = completed.reduce((sum, s) => sum + (s.elapsedSeconds ?? 0), 0);
  return (
    <Screen>
      <PageHeader title="Focus" subtitle="One thing at a time" fallback="/tasks" />
      <Card accent={active?.status === 'paused' ? 'coral' : 'primary'} style={{ alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xl }}>
        <Badge label={active ? (active.status === 'running' ? 'FOCUSING' : 'PAUSED') : 'READY WHEN YOU ARE'} tone={active?.status === 'paused' ? 'coral' : 'yellow'} />
        <View style={{ width: 200, height: 200, borderRadius: 100, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignItems: 'center', justifyContent: 'center', ...shadowSm(5) }}>
          <T weight="bold" size={48} style={{ fontVariant: ['tabular-nums'] }}>{fmtClock(active ? target - Math.min(target, elapsed) >= 0 && elapsed < target ? target - elapsed : elapsed : target)}</T>
          <T variant="caption" color={c.inkMuted}>{active && elapsed > target ? 'over target · counting up' : 'remaining'}</T>
        </View>
        <View style={{ width: '100%', gap: 6 }}>
          <ProgressBar value={pct} color={pct >= 100 ? c.green : c.primary} height={14} />
          <Row justify="space-between"><T variant="caption" color={c.inkMuted}>{active ? (linkedTask ? linkedTask.title : 'Unlinked focus') : 'Pick a target and a task'}</T><T variant="caption" weight="bold">{Math.round(pct)}%</T></Row>
        </View>
        {!active ? (
          <Row gap={spacing.sm}>{[15, 25, 50].map((m) => <Pressable key={m} onPress={() => setTargetMinutes(m)} accessibilityRole="button" accessibilityState={{ selected: targetMinutes === m }} style={{ minHeight: 42, paddingHorizontal: 16, borderRadius: 21, borderWidth: 2, borderColor: c.line, backgroundColor: targetMinutes === m ? c.primary : c.cream, justifyContent: 'center' }}><T weight="bold" size={14}>{m} min</T></Pressable>)}</Row>
        ) : null}
        <Row gap={spacing.sm} style={{ width: '100%' }}>
          {!active ? <Button title="Start focus" icon="play" loading={busy} style={{ flex: 1 }} onPress={() => void start()} />
            : active.status === 'running' ? <Button title="Pause" icon="pause" variant="secondary" style={{ flex: 1 }} onPress={() => void mutateSession('patch', `/focus-sessions/${active.id}`, { status: 'paused' })} />
              : <Button title="Resume" icon="play" style={{ flex: 1 }} onPress={() => void mutateSession('patch', `/focus-sessions/${active.id}`, { status: 'running' })} />}
          {active ? <Button title="Finish" icon="checkmark-done" variant="green" style={{ flex: 1 }} onPress={complete} /> : null}
        </Row>
        {active ? <Button title="Discard session" variant="ghost" full={false} size="sm" onPress={cancel} /> : null}
      </Card>
      {!active ? (
        <>
          <SectionHeader title="What are you focusing on?" subtitle="Optional — link an open task" />
          {openTasks.length === 0 ? <Card flat><T variant="small" color={c.inkMuted}>No open tasks. You can still focus without linking one.</T></Card> : (
            <Row wrap gap={spacing.sm}>
              {openTasks.slice(0, 8).map((t) => <Pressable key={t.id} onPress={() => setTaskId(taskId === t.id ? null : t.id)} accessibilityRole="button" accessibilityState={{ selected: taskId === t.id }} style={{ minHeight: 42, paddingHorizontal: 14, borderRadius: 21, borderWidth: 2, borderColor: c.line, backgroundColor: taskId === t.id ? c.cyan : c.cream, flexDirection: 'row', alignItems: 'center', gap: 5 }}>{taskId === t.id ? <Ionicons name="checkmark" size={14} color={c.ink} /> : null}<T variant="small" weight="semi" numberOfLines={1}>{t.title}</T></Pressable>)}
            </Row>
          )}
        </>
      ) : null}
      <SectionHeader title="Recent sessions" subtitle={`${completed.length} completed · ${Math.round(weekTotal / 60)} min focused`} />
      {completed.length === 0 ? <Card flat><T variant="small" color={c.inkMuted}>Completed focus sessions will appear here.</T></Card> : (
        <Card padded={false} style={{ paddingHorizontal: spacing.md }}>
          {completed.slice(0, 8).map((s, i) => (
            <Row key={s.id} justify="space-between" style={{ paddingVertical: spacing.sm, minHeight: 48, borderBottomWidth: i === Math.min(completed.length, 8) - 1 ? 0 : 1.5, borderBottomColor: c.line + '18' }}>
              <View><T weight="semi">{fmtClock(s.elapsedSeconds)}</T><T variant="caption" color={c.inkMuted}>{formatDateTime(s.endedAt ?? s.startedAt)}</T></View>
              <Badge label="Completed" tone="green" />
            </Row>
          ))}
        </Card>
      )}
      <Card accent="cyan" onPress={() => router.push('/tasks')}><Row justify="space-between"><View style={{ flex: 1 }}><T weight="semi">Back to tasks</T><T variant="caption" color={c.inkMuted}>Choose your next most important thing.</T></View><Ionicons name="chevron-forward" size={18} color={c.inkMuted} /></Row></Card>
    </Screen>
  );
}
