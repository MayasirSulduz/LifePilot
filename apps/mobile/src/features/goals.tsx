import React, { useEffect, useState } from 'react';
import { Pressable, RefreshControl, View } from 'react-native';
import { Alert } from '../lib/alert';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { Badge, Button, Card, Chips, DateField, EmptyState, ErrorNote, ErrorView, Fab, Input, LoadingView, PageHeader, ProgressBar, Row, Screen, SectionHeader, T } from '../components/ui';
import { useTheme, radii, spacing } from '../lib/theme';
import { api, errorMessage } from '../lib/api';
import { formatDate } from '../lib/format';

const STATUS_OPTIONS = [{ label: 'Active', value: 'active' }, { label: 'Completed', value: 'completed' }, { label: 'Archived', value: 'archived' }];

export function GoalsScreen() {
  const router = useRouter(); const { c, shadowSm } = useTheme();
  const [status, setStatus] = useState<'active' | 'completed' | 'archived'>('active');
  const q = useQuery({ queryKey: ['goals', status], queryFn: () => api.get<{ data: any[] }>(`/goals?status=${status}`) });
  const rows = q.data?.data ?? [];
  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={c.ink} />} contentStyle={{ paddingBottom: 120 }}>
        <PageHeader title="Goals" subtitle="Big things, broken into steps" fallback="/more" right={<Pressable onPress={() => router.push('/together/friends')} accessibilityLabel="Shared goals with friends" style={{ width: 46, height: 46, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.cyan, alignItems: 'center', justifyContent: 'center', ...shadowSm(3) }}><Ionicons name="people-outline" size={21} color={c.ink} /></Pressable>} />
        <Chips options={STATUS_OPTIONS} value={status} onChange={(v) => setStatus(v as typeof status)} accent="primary" />
        {q.isLoading ? <LoadingView label="Loading goals…" /> : q.isError ? <ErrorView message={errorMessage(q.error)} onRetry={() => void q.refetch()} /> : rows.length === 0 ? (
          <EmptyState icon="trophy-outline" title={status === 'active' ? 'No active goals yet' : `No ${status} goals`} message="Pick something meaningful, set a target and log small steps toward it." actionLabel="Create a goal" onAction={() => router.push('/goals/new')} accent="primary" />
        ) : rows.map((g) => (
          <Card key={g.id} accent={g.status === 'completed' ? 'green' : g.progressPercent >= 100 ? 'green' : 'yellow'} onPress={() => router.push(`/goals/${g.id}`)} style={{ gap: spacing.sm }}>
            <Row justify="space-between" gap={spacing.sm} align="flex-start">
              <View style={{ flex: 1 }}><T variant="section">{g.title}</T>{g.description ? <T variant="caption" color={c.inkMuted} numberOfLines={2}>{g.description}</T> : null}</View>
              <Badge label={g.status === 'completed' || g.progressPercent >= 100 ? 'Reached' : g.deadline && String(g.deadline).slice(0, 10) < new Date().toISOString().slice(0, 10) && g.progressPercent < 100 ? 'Overdue' : 'In progress'} tone={g.status === 'completed' || g.progressPercent >= 100 ? 'green' : 'yellow'} />
            </Row>
            <ProgressBar value={g.progressPercent} color={g.progressPercent >= 100 ? c.green : c.blue} height={14} />
            <Row justify="space-between">
              <T variant="small" weight="bold">{g.current} / {g.target} {g.unit}</T>
              <T variant="caption" color={c.inkMuted}>{g.progressPercent}%{g.deadline ? ` · ${formatDate(g.deadline)}` : ''}</T>
            </Row>
            <Row justify="space-between"><T variant="caption" color={c.inkMuted}>{g.milestones?.length ?? 0} milestones · {g.logs?.length ?? 0} updates</T><Ionicons name="chevron-forward" size={18} color={c.inkMuted} /></Row>
          </Card>
        ))}
      </Screen>
      <Fab label="New goal" onPress={() => router.push('/goals/new')} bottom={22} />
    </View>
  );
}

export function GoalFormScreen({ edit = false }: { edit?: boolean }) {
  const router = useRouter(); const { c } = useTheme();
  const { id } = useLocalSearchParams<{ id?: string }>(); const qc = useQueryClient();
  const existing = useQuery({ queryKey: ['goal', id], queryFn: () => api.get<{ data: any }>(`/goals/${id}`), enabled: edit && Boolean(id) });
  const [title, setTitle] = useState(''); const [description, setDescription] = useState(''); const [target, setTarget] = useState(''); const [unit, setUnit] = useState('units'); const [deadline, setDeadline] = useState(''); const [status, setStatus] = useState('active'); const [saving, setSaving] = useState(false); const [error, setError] = useState<string | null>(null); const [loaded, setLoaded] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (existing.data?.data && !loaded) { const g = existing.data.data; setTitle(g.title); setDescription(g.description ?? ''); setTarget(String(g.target)); setUnit(g.unit); setDeadline(g.deadline ? String(g.deadline).slice(0, 10) : ''); setStatus(g.status); setLoaded(true); } }, [existing.data, loaded]);
  const save = async () => {
    const t = Number(target);
    if (!title.trim() || !(t > 0)) { setError('Add a title and a target greater than zero.'); return; }
    if (deadline && !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) { setError('Deadline must be YYYY-MM-DD.'); return; }
    setSaving(true); setError(null);
    const payload = { title: title.trim(), description: description.trim() || null, target: t, unit: unit.trim() || 'units', deadline: deadline || null, status };
    try {
      if (edit && id) { await api.patch(`/goals/${id}`, { ...payload, expectedVersion: existing.data?.data?.version ?? 1 }); await qc.invalidateQueries({ queryKey: ['goal', id] }); ['goals', 'dashboard'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); router.back(); }
      else { const res = await api.post<{ data: { id: string } }>('/goals', payload); ['goals', 'dashboard'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); router.replace(`/goals/${res.data.id}`); }
    } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); }
  };
  const remove = () => { if (!id) return; Alert.alert('Delete goal?', 'Milestones and progress updates are removed too.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: async () => { try { await api.delete(`/goals/${id}`); ['goals', 'dashboard'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); router.replace('/goals'); } catch (e) { Alert.alert('Could not delete', errorMessage(e)); } } }]); };
  if (edit && existing.isLoading) return <Screen scroll={false}><LoadingView /></Screen>;
  return (
    <Screen>
      <PageHeader title={edit ? 'Edit goal' : 'New goal'} subtitle="Define what done looks like" fallback="/goals" />
      <Card style={{ gap: spacing.md }}>
        <Input label="Goal title" value={title} onChangeText={setTitle} placeholder="e.g. Run a 10K" icon="trophy-outline" required maxLength={160} autoFocus={!edit} />
        <Input label="Why it matters (optional)" value={description} onChangeText={setDescription} placeholder="A sentence to remind future you…" multiline maxLength={4000} />
        <Row gap={spacing.sm}><View style={{ flex: 1 }}><Input label="Target" value={target} onChangeText={setTarget} keyboardType="decimal-pad" placeholder="10" required /></View><View style={{ flex: 1 }}><Input label="Unit" value={unit} onChangeText={setUnit} placeholder="km / sessions / ₹" required /></View></Row>
        <DateField label="Deadline (optional)" value={deadline} onChange={setDeadline} />
        {edit ? <View style={{ gap: spacing.sm }}><T variant="label" color={c.inkSoft}>STATUS</T><Chips options={STATUS_OPTIONS} value={status} onChange={(v) => setStatus(String(v))} accent="primary" /></View> : null}
        <ErrorNote message={error} />
        <Button title={edit ? 'Save changes' : 'Create goal'} icon="checkmark-circle-outline" loading={saving} onPress={save} size="lg" />
        {edit ? <Button title="Delete goal" variant="secondary" icon="trash-outline" onPress={remove} /> : null}
      </Card>
    </Screen>
  );
}

export function GoalDetailScreen() {
  const router = useRouter(); const { c, shadowSm } = useTheme(); const { id } = useLocalSearchParams<{ id: string }>(); const qc = useQueryClient();
  const q = useQuery({ queryKey: ['goal', id], queryFn: () => api.get<{ data: any }>(`/goals/${id}`), enabled: Boolean(id) });
  const [delta, setDelta] = useState(''); const [note, setNote] = useState(''); const [saving, setSaving] = useState(false); const [error, setError] = useState<string | null>(null);
  const invalidate = () => { void qc.invalidateQueries({ queryKey: ['goal', id] }); ['goals', 'dashboard'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); };
  const log = async (amount: number) => {
    if (!Number.isFinite(amount) || amount === 0) { setError('Enter a non-zero amount (negative to correct).'); return; }
    setSaving(true); setError(null);
    try { await api.post(`/goals/${id}/logs`, { delta: amount, note: note.trim() || null }); setDelta(''); setNote(''); invalidate(); } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); }
  };
  const removeLog = (logId: string) => { Alert.alert('Remove progress update?', 'This will recalculate your goal total.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: async () => { try { await api.delete(`/goals/${id}/logs/${logId}`); invalidate(); } catch (e) { Alert.alert('Could not remove', errorMessage(e)); } } }]); };
  const complete = async () => { if (!q.data) return; try { await api.patch(`/goals/${id}`, { status: q.data.data.status === 'completed' ? 'active' : 'completed', expectedVersion: q.data.data.version }); invalidate(); } catch (e) { Alert.alert('Could not update goal', errorMessage(e)); } };
  if (q.isLoading) return <Screen scroll={false}><LoadingView /></Screen>;
  if (q.isError) return <Screen><PageHeader title="Goal" fallback="/goals" /><ErrorView message={errorMessage(q.error)} onRetry={() => void q.refetch()} /></Screen>;
  const g = q.data!.data; const logs: any[] = g.logs ?? []; const milestones: any[] = g.milestones ?? [];
  return (
    <Screen>
      <PageHeader title="Goal" fallback="/goals" right={<Pressable onPress={() => router.push(`/goals/${id}/edit`)} accessibilityLabel="Edit goal" style={{ width: 46, height: 46, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center', ...shadowSm(3) }}><Ionicons name="create-outline" size={21} color={c.ink} /></Pressable>} />
      <Card accent={g.progressPercent >= 100 ? 'green' : 'yellow'} style={{ gap: spacing.md }}>
        <Row justify="space-between" align="flex-start" gap={spacing.sm}><View style={{ flex: 1 }}><T variant="section">{g.title}</T>{g.description ? <T variant="small" color={c.inkSoft} style={{ marginTop: 4 }}>{g.description}</T> : null}</View><Badge label={g.status.toUpperCase()} tone={g.status === 'completed' ? 'green' : 'yellow'} /></Row>
        <View style={{ alignItems: 'center', gap: 4 }}><T weight="bold" size={36}>{g.progressPercent}%</T><T variant="small" color={c.inkMuted}>{g.current} of {g.target} {g.unit}{g.remaining > 0 ? ` · ${g.remaining} to go` : ' · target reached'}</T></View>
        <ProgressBar value={g.progressPercent} color={g.progressPercent >= 100 ? c.green : c.blue} height={16} />
        {g.deadline ? <T variant="caption" color={c.inkMuted} center>Deadline: {formatDate(g.deadline, 'long')}</T> : null}
        <Row gap={spacing.sm} wrap>
          {[1, 5, 10].map((n) => <Button key={n} title={`+${n} ${g.unit}`} size="sm" full={false} loading={saving} onPress={() => void log(n)} />)}
          <Button title={g.status === 'completed' ? 'Reopen goal' : 'Mark reached'} variant={g.status === 'completed' ? 'secondary' : 'green'} icon={g.status === 'completed' ? 'refresh-outline' : 'checkmark-done'} size="sm" full={false} onPress={() => void complete()} />
        </Row>
      </Card>
      <SectionHeader title="Log progress" subtitle="Add any amount — negative numbers correct mistakes" />
      <Card style={{ gap: spacing.md }}>
        <Row gap={spacing.sm} align="flex-end"><View style={{ flex: 1 }}><Input label={`Amount (${g.unit})`} value={delta} onChangeText={setDelta} keyboardType="numbers-and-punctuation" placeholder="e.g. 2" /></View><Button title="Add" icon="add" loading={saving} full={false} onPress={() => void log(Number(delta))} /></Row>
        <Input label="Note (optional)" value={note} onChangeText={setNote} placeholder="What did you do?" maxLength={300} />
        <ErrorNote message={error} />
        {logs.length > 0 ? logs.map((l) => <Row key={l.id} justify="space-between" style={{ paddingVertical: spacing.sm, borderTopWidth: 1.5, borderTopColor: c.line + '18' }}><View style={{ flex: 1 }}><T weight="semi" color={l.delta > 0 ? c.green : c.coral}>{l.delta > 0 ? '+' : ''}{l.delta} {g.unit}</T><T variant="caption" color={c.inkMuted}>{formatDate(l.occurredOn)}{l.note ? ` · ${l.note}` : ''}</T></View><Pressable onPress={() => removeLog(l.id)} accessibilityLabel="Remove progress update" hitSlop={8}><Ionicons name="close-circle-outline" size={20} color={c.inkMuted} /></Pressable></Row>) : <T variant="small" color={c.inkMuted}>No updates yet. Log your first step above.</T>}
      </Card>
      <SectionHeader title="Milestones" subtitle={`${milestones.filter((m) => m.status === 'completed').length} of ${milestones.length} complete`} actionLabel="Manage milestones" onAction={() => router.push(`/goals/${id}/milestones`)} />
      {milestones.length === 0 ? <Card flat onPress={() => router.push(`/goals/${id}/milestones`)}><Row justify="space-between"><View style={{ flex: 1 }}><T weight="semi">Break this goal into checkpoints</T><T variant="caption" color={c.inkMuted}>Milestones make big goals feel lighter.</T></View><Ionicons name="add-circle" size={26} color={c.ink} /></Row></Card> : milestones.slice(0, 3).map((m) => <Row key={m.id} gap={spacing.sm}><Ionicons name={m.status === 'completed' ? 'checkmark-circle' : 'ellipse-outline'} size={20} color={m.status === 'completed' ? c.green : c.inkMuted} /><View style={{ flex: 1 }}><T weight="semi" style={m.status === 'completed' ? { textDecorationLine: 'line-through', color: c.inkMuted } : undefined}>{m.title}</T>{m.dueDate ? <T variant="caption" color={c.inkMuted}>{formatDate(m.dueDate)}</T> : null}</View></Row>)}
      <Button title="Open milestones" variant="secondary" icon="flag-outline" onPress={() => router.push(`/goals/${id}/milestones`)} />
    </Screen>
  );
}

export function MilestonesScreen() {
  const router = useRouter(); const { c } = useTheme(); const { id } = useLocalSearchParams<{ id: string }>(); const qc = useQueryClient();
  const q = useQuery({ queryKey: ['goal', id], queryFn: () => api.get<{ data: any }>(`/goals/${id}`), enabled: Boolean(id) });
  const [title, setTitle] = useState(''); const [dueDate, setDueDate] = useState(''); const [saving, setSaving] = useState(false); const [error, setError] = useState<string | null>(null);
  const invalidate = () => { void qc.invalidateQueries({ queryKey: ['goal', id] }); void qc.invalidateQueries({ queryKey: ['goals'] }); };
  const add = async () => { if (!title.trim()) { setError('Give the milestone a title.'); return; } setSaving(true); setError(null); try { await api.post(`/goals/${id}/milestones`, { title: title.trim(), dueDate: dueDate || null, position: q.data?.data.milestones?.length ?? 0 }); setTitle(''); setDueDate(''); invalidate(); } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); } };
  const toggle = async (m: any) => { try { await api.patch(`/milestones/${m.id}`, { status: m.status === 'completed' ? 'pending' : 'completed', expectedVersion: m.version }); invalidate(); } catch (e) { Alert.alert('Could not update milestone', errorMessage(e)); } };
  const remove = (m: any) => { Alert.alert('Delete milestone?', m.title, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: async () => { try { await api.delete(`/milestones/${m.id}`); invalidate(); } catch (e) { Alert.alert('Could not delete', errorMessage(e)); } } }]); };
  const milestones: any[] = q.data?.data.milestones ?? [];
  return (
    <Screen>
      <PageHeader title="Milestones" subtitle={q.data?.data.title ?? 'Goal checkpoints'} fallback={`/goals/${id}`} />
      <Card style={{ gap: spacing.md }}>
        <Input label="New milestone" value={title} onChangeText={setTitle} placeholder="e.g. Run 5K without stopping" icon="flag-outline" required maxLength={160} />
        <DateField label="Target date (optional)" value={dueDate} onChange={setDueDate} />
        <ErrorNote message={error} />
        <Button title="Add milestone" icon="add" loading={saving} onPress={() => void add()} />
      </Card>
      {q.isLoading ? <LoadingView compact /> : milestones.length === 0 ? <EmptyState icon="flag-outline" title="No milestones yet" message="Add checkpoints to make progress visible along the way." accent="cyan" /> : milestones.map((m) => (
        <Card key={m.id} accent={m.status === 'completed' ? 'green' : 'cyan'} style={{ paddingVertical: spacing.md }}>
          <Row gap={spacing.md}>
            <Pressable onPress={() => void toggle(m)} accessibilityRole="checkbox" accessibilityState={{ checked: m.status === 'completed' }} hitSlop={8} style={{ width: 30, height: 30, borderRadius: 8, borderWidth: 2, borderColor: c.line, backgroundColor: m.status === 'completed' ? c.green : c.white, alignItems: 'center', justifyContent: 'center' }}>{m.status === 'completed' ? <Ionicons name="checkmark" size={18} color={c.ink} /> : null}</Pressable>
            <View style={{ flex: 1 }}><T weight="semi" style={m.status === 'completed' ? { textDecorationLine: 'line-through', color: c.inkMuted } : undefined}>{m.title}</T>{m.dueDate ? <T variant="caption" color={c.inkMuted}>Target {formatDate(m.dueDate)}</T> : <T variant="caption" color={c.inkMuted}>No target date</T>}</View>
            <Pressable onPress={() => remove(m)} accessibilityLabel={`Delete ${m.title}`} hitSlop={8}><Ionicons name="trash-outline" size={19} color={c.coral} /></Pressable>
          </Row>
        </Card>
      ))}
    </Screen>
  );
}
