import React, { useMemo, useState } from 'react';
import { Pressable, RefreshControl, View } from 'react-native';
import { Alert } from '../lib/alert';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { Badge, Button, Card, Chips, DateField, EmptyState, ErrorNote, ErrorView, Fab, Input, LoadingView, PageHeader, ProgressBar, Row, Screen, SectionHeader, Sheet, T } from '../components/ui';
import { useTheme, radii, spacing } from '../lib/theme';
import { api, buildQuery, errorMessage } from '../lib/api';
import { addDays } from '@lifepilot/shared';
import { formatDate, plural, today as todayStr } from '../lib/format';

export function LearningScreen() {
  const router = useRouter(); const { c, shadowSm } = useTheme();
  const q = useQuery({ queryKey: ['learning-summary'], queryFn: () => api.get<{ data: any }>('/learning/summary') });
  const d = q.data?.data; const maxMin = Math.max(1, ...((d?.days ?? []).map((x: any) => x.minutes)));
  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={c.ink} />} contentStyle={{ paddingBottom: 120 }}>
        <PageHeader title="Learning & Skills" subtitle="Grow a little every week" fallback="/more" />
        {q.isLoading ? <LoadingView label="Loading learning…" /> : q.isError ? <ErrorView message={errorMessage(q.error)} onRetry={() => void q.refetch()} /> : d ? (
          <>
            <Card accent="blue" style={{ backgroundColor: c.blue, gap: spacing.sm }}>
              <T variant="label" color={c.white} style={{ opacity: 0.85 }}>THIS WEEK</T>
              <Row justify="space-between" align="flex-end"><T variant="display" color={c.white}>{d.weeklyHours}<T variant="small" color={c.white}> hrs</T></T><Badge label={`${d.weeklyMinutes} min`} tone="yellow" /></Row>
              <T variant="small" color={c.white} style={{ opacity: 0.9 }}>{d.recentSessions.length ? `${d.skillsCount} skills · ${d.roadmap.completed} of ${d.roadmap.total} roadmap topics done` : 'Log a session to start your weekly rhythm.'}</T>
            </Card>
            <Row gap={spacing.sm} align="stretch">
              <Card style={{ flex: 1 }} accent="primary" onPress={() => router.push('/skills')}><Ionicons name="ribbon-outline" size={23} color={c.ink} /><T weight="bold" style={{ marginTop: 4 }}>Skills</T><T variant="caption" color={c.inkMuted}>{d.skillsCount} tracked</T></Card>
              <Card style={{ flex: 1 }} accent="green" onPress={() => router.push('/roadmap')}><Ionicons name="map-outline" size={23} color={c.ink} /><T weight="bold" style={{ marginTop: 4 }}>Roadmap</T><T variant="caption" color={c.inkMuted}>{d.roadmap.completed}/{d.roadmap.total} done</T></Card>
              <Card style={{ flex: 1 }} accent="cyan" onPress={() => router.push('/learning/progress')}><Ionicons name="stats-chart-outline" size={23} color={c.ink} /><T weight="bold" style={{ marginTop: 4 }}>Progress</T><T variant="caption" color={c.inkMuted}>Last 30 days</T></Card>
            </Row>
            <Button title="Log a learning session" icon="add" onPress={() => router.push('/learning/new')} />
            <SectionHeader title="Last 7 days" subtitle="Minutes learned each day" />
            <Card style={{ gap: spacing.sm }}>
              <Row gap={8} align="flex-end" justify="space-between" style={{ height: 140 }}>
                {d.days.map((day: any) => (
                  <View key={day.date} style={{ flex: 1, alignItems: 'center', gap: 4, height: '100%', justifyContent: 'flex-end' }}>
                    <T variant="caption" weight="bold" color={c.inkMuted}>{day.minutes > 0 ? day.minutes : ''}</T>
                    <View style={{ width: '70%', height: Math.max(4, (day.minutes / maxMin) * 92), borderRadius: 6, borderWidth: 2, borderColor: c.line, backgroundColor: day.minutes > 0 ? c.blue : c.paperDeep }} />
                    <T variant="caption" color={c.inkMuted}>{formatDate(day.date, 'day').split(',')[0]?.slice(0, 2)}</T>
                  </View>
                ))}
              </Row>
            </Card>
            <SectionHeader title="Recent sessions" actionLabel="All progress" onAction={() => router.push('/learning/progress')} />
            {d.recentSessions.length === 0 ? <Card flat onPress={() => router.push('/learning/new')}><Row justify="space-between"><View style={{ flex: 1 }}><T weight="semi">Nothing logged yet</T><T variant="caption" color={c.inkMuted}>Even 10 minutes counts. Add your first session.</T></View><Ionicons name="add-circle" size={28} color={c.ink} /></Row></Card> : d.recentSessions.map((s: any) => (
              <Card key={s.id} style={{ paddingVertical: spacing.md }} onPress={() => router.push('/learning/progress')}>
                <Row justify="space-between" gap={spacing.sm}><View style={{ flex: 1 }}><T weight="semi">{s.skill?.name ?? 'General learning'}</T><T variant="caption" color={c.inkMuted}>{s.roadmapItem?.title ?? s.notes ?? 'Study session'} · {formatDate(s.occurredOn)}</T></View><Badge label={`${s.minutes} min`} tone="blue" /></Row>
              </Card>
            ))}
            <Row gap={spacing.sm}><Button title="My skills" variant="secondary" icon="ribbon-outline" style={{ flex: 1 }} onPress={() => router.push('/skills')} /><Button title="Roadmap" variant="secondary" icon="map-outline" style={{ flex: 1 }} onPress={() => router.push('/roadmap')} /></Row>
          </>
        ) : null}
      </Screen>
      <Fab label="Log session" onPress={() => router.push('/learning/new')} bottom={22} accent="blue" />
    </View>
  );
}

export function SkillsScreen() {
  const router = useRouter(); const { c } = useTheme(); const qc = useQueryClient();
  const q = useQuery({ queryKey: ['skills'], queryFn: () => api.get<{ data: any[] }>('/skills') });
  const [sheet, setSheet] = useState<'new' | 'edit' | null>(null); const [editing, setEditing] = useState<any>(null); const [name, setName] = useState(''); const [level, setLevel] = useState(1); const [target, setTarget] = useState(5); const [error, setError] = useState<string | null>(null); const [saving, setSaving] = useState(false);
  const invalidate = () => ['skills', 'learning-summary', 'learning-stats'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] }));
  const openNew = () => { setEditing(null); setName(''); setLevel(1); setTarget(5); setError(null); setSheet('new'); };
  const openEdit = (s: any) => { setEditing(s); setName(s.name); setLevel(s.level); setTarget(s.target); setError(null); setSheet('edit'); };
  const save = async () => {
    if (!name.trim()) { setError('Name your skill.'); return; } if (target < level) { setError('Target level should be at least your current level.'); return; }
    setSaving(true); setError(null);
    try { if (sheet === 'edit' && editing) await api.patch(`/skills/${editing.id}`, { name: name.trim(), level, target, expectedVersion: editing.version }); else await api.post('/skills', { name: name.trim(), level, target }); setSheet(null); invalidate(); } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); }
  };
  const archive = (s: any) => { Alert.alert('Archive skill?', `${s.name} will be hidden from active skills. Logs stay in history.`, [{ text: 'Cancel', style: 'cancel' }, { text: 'Archive', onPress: async () => { try { await api.patch(`/skills/${s.id}`, { archived: true, expectedVersion: s.version }); invalidate(); } catch (e) { Alert.alert('Could not archive', errorMessage(e)); } } }]); };
  const rows = q.data?.data ?? [];
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={c.ink} />} contentStyle={{ paddingBottom: 100 }}>
      <PageHeader title="My skills" subtitle="Rate yourself honestly, then grow" fallback="/learning" right={<Pressable onPress={() => router.push('/roadmap')} accessibilityLabel="Learning roadmap" style={{ width: 46, height: 46, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.cyan, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="map-outline" size={21} color={c.ink} /></Pressable>} />
      <Button title="Add a skill" icon="add" onPress={openNew} />
      {q.isLoading ? <LoadingView /> : q.isError ? <ErrorView message={errorMessage(q.error)} onRetry={() => void q.refetch()} /> : rows.length === 0 ? <EmptyState icon="ribbon-outline" title="No skills yet" message="Add skills you’re building — coding, cooking, a language, anything." actionLabel="Add skill" onAction={openNew} accent="blue" /> : rows.map((s) => (
        <Card key={s.id} accent="blue" style={{ gap: spacing.sm }}>
          <Row justify="space-between" gap={spacing.sm}><View style={{ flex: 1 }}><T variant="section">{s.name}</T><T variant="caption" color={c.inkMuted}>Level {s.level} of {s.target}</T></View><Badge label={`${s.level}/${s.target}`} tone="blue" /></Row>
          <Row gap={6}>{[1, 2, 3, 4, 5].map((n) => <View key={n} style={{ flex: 1, height: 12, borderRadius: 6, borderWidth: 2, borderColor: c.line, backgroundColor: n <= s.level ? c.blue : n <= s.target ? c.paperDeep : 'transparent', opacity: n <= s.target ? 1 : 0.3 }} />)}</Row>
          <Row gap={spacing.sm}><Button title="Edit" variant="secondary" size="sm" full={false} icon="create-outline" onPress={() => openEdit(s)} /><Button title="Archive" variant="ghost" size="sm" full={false} icon="archive-outline" onPress={() => archive(s)} /></Row>
        </Card>
      ))}
      <Sheet visible={sheet !== null} onClose={() => setSheet(null)} title={sheet === 'edit' ? 'Edit skill' : 'New skill'} footer={<Button title="Save skill" loading={saving} onPress={() => void save()} />}>
        <Input label="Skill name" value={name} onChangeText={setName} placeholder="e.g. Public speaking" required maxLength={80} autoFocus />
        <View style={{ gap: spacing.sm }}><T variant="label" color={c.inkSoft}>CURRENT LEVEL</T><Chips options={[1, 2, 3, 4, 5].map((n) => ({ label: ['Curious', 'Beginner', 'Practising', 'Confident', 'Strong'][n - 1] + ` · ${n}`, value: String(n) }))} value={String(level)} onChange={(v) => setLevel(Number(v))} accent="cyan" /></View>
        <View style={{ gap: spacing.sm }}><T variant="label" color={c.inkSoft}>TARGET LEVEL</T><Chips options={[1, 2, 3, 4, 5].map((n) => ({ label: String(n), value: String(n) }))} value={String(target)} onChange={(v) => setTarget(Number(v))} accent="primary" /></View>
        <ErrorNote message={error} />
      </Sheet>
    </Screen>
  );
}

export function RoadmapScreen() {
  const router = useRouter(); const { c } = useTheme(); const qc = useQueryClient();
  const q = useQuery({ queryKey: ['roadmap'], queryFn: () => api.get<{ data: any[] }>('/roadmap-items') });
  const skills = useQuery({ queryKey: ['skills'], queryFn: () => api.get<{ data: any[] }>('/skills') });
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'in_progress' | 'completed'>('all');
  const [sheet, setSheet] = useState(false); const [title, setTitle] = useState(''); const [description, setDescription] = useState(''); const [resourceUrl, setResourceUrl] = useState(''); const [skillId, setSkillId] = useState<string | null>(null); const [error, setError] = useState<string | null>(null); const [saving, setSaving] = useState(false);
  const invalidate = () => ['roadmap', 'skills', 'learning-summary', 'learning-stats'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] }));
  const rows = (q.data?.data ?? []).filter((r) => statusFilter === 'all' || r.status === statusFilter);
  const done = (q.data?.data ?? []).filter((r) => r.status === 'completed').length; const total = q.data?.data.length ?? 0;
  const create = async () => {
    if (!title.trim()) { setError('Give this roadmap item a title.'); return; }
    if (resourceUrl.trim() && !/^https?:\/\//i.test(resourceUrl.trim())) { setError('Resource URL must start with http:// or https://.'); return; }
    setSaving(true); setError(null);
    try { await api.post('/roadmap-items', { title: title.trim(), description: description.trim() || null, resourceUrl: resourceUrl.trim() || null, skillId: skillId || null, status: 'pending' }); setSheet(false); setTitle(''); setDescription(''); setResourceUrl(''); setSkillId(null); invalidate(); } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); }
  };
  const nextStatus = async (item: any) => { const order = ['pending', 'in_progress', 'completed']; const next = order[(order.indexOf(item.status) + 1) % 3]; try { await api.patch(`/roadmap-items/${item.id}`, { status: next, expectedVersion: item.version }); invalidate(); } catch (e) { Alert.alert('Could not update item', errorMessage(e)); } };
  const remove = (item: any) => { Alert.alert('Remove roadmap item?', item.title, [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: async () => { try { await api.delete(`/roadmap-items/${item.id}`); invalidate(); } catch (e) { Alert.alert('Could not remove', errorMessage(e)); } } }]); };
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={c.ink} />}>
      <PageHeader title="Learning roadmap" subtitle="A path from curious to capable" fallback="/learning" />
      <Card accent="green" style={{ gap: spacing.sm }}><Row justify="space-between"><T variant="label" color={c.inkMuted}>TOPIC COMPLETION</T><T weight="bold">{total ? Math.round((done / total) * 100) : 0}%</T></Row><ProgressBar value={total ? (done / total) * 100 : 0} color={c.green} height={14} /><T variant="small" color={c.inkMuted}>{done} of {total} topics completed</T></Card>
      <Button title="Add roadmap topic" icon="add" onPress={() => { setError(null); setSheet(true); }} />
      <Chips options={[{ label: 'All', value: 'all' }, { label: 'To learn', value: 'pending' }, { label: 'In progress', value: 'in_progress' }, { label: 'Done', value: 'completed' }]} value={statusFilter} onChange={(v) => setStatusFilter(v as typeof statusFilter)} accent="cyan" />
      {q.isLoading ? <LoadingView /> : q.isError ? <ErrorView message={errorMessage(q.error)} onRetry={() => void q.refetch()} /> : rows.length === 0 ? <EmptyState icon="map-outline" title="Your roadmap is open" message="Add topics you want to learn, optionally linked to a skill." actionLabel="Add topic" onAction={() => setSheet(true)} accent="green" /> : rows.map((item) => {
        const bg = item.status === 'completed' ? c.green : item.status === 'in_progress' ? c.primary : c.cream;
        return (
          <Card key={item.id} accent={item.status === 'completed' ? 'green' : item.status === 'in_progress' ? 'yellow' : 'cyan'} style={{ gap: spacing.sm }}>
            <Row gap={spacing.md} align="flex-start">
              <Pressable onPress={() => void nextStatus(item)} accessibilityRole="button" accessibilityLabel={`Change status for ${item.title}`} hitSlop={6} style={{ width: 38, height: 38, borderRadius: 19, borderWidth: 2, borderColor: c.line, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={item.status === 'completed' ? 'checkmark' : item.status === 'in_progress' ? 'play' : 'ellipse-outline'} size={18} color={c.ink} /></Pressable>
              <View style={{ flex: 1, gap: 3 }}><T weight="bold" style={item.status === 'completed' ? { textDecorationLine: 'line-through', color: c.inkMuted } : undefined}>{item.title}</T><Row gap={6} wrap><Badge label={item.status === 'in_progress' ? 'In progress' : item.status === 'completed' ? 'Completed' : 'To learn'} tone={item.status === 'completed' ? 'green' : item.status === 'in_progress' ? 'yellow' : 'neutral'} />{item.skill?.name ? <Badge label={item.skill.name} tone="blue" /> : null}</Row>{item.description ? <T variant="small" color={c.inkSoft}>{item.description}</T> : null}</View>
              <Pressable onPress={() => remove(item)} accessibilityLabel={`Remove ${item.title}`} hitSlop={8}><Ionicons name="trash-outline" size={19} color={c.coral} /></Pressable>
            </Row>
            <T variant="caption" color={c.inkMuted}>Tap the circle to move: To learn → In progress → Completed.</T>
          </Card>
        );
      })}
      <Button title="My skills" variant="secondary" icon="ribbon-outline" onPress={() => router.push('/skills')} />
      <Sheet visible={sheet} onClose={() => setSheet(false)} title="New roadmap topic" footer={<Button title="Add topic" loading={saving} onPress={() => void create()} />}>
        <Input label="Topic" value={title} onChangeText={setTitle} placeholder="e.g. React Server Components" required maxLength={160} autoFocus />
        <Input label="Notes (optional)" value={description} onChangeText={setDescription} placeholder="What does ‘done’ look like?" multiline maxLength={2000} />
        <Input label="Resource URL (optional)" value={resourceUrl} onChangeText={setResourceUrl} placeholder="https://…" autoCapitalize="none" keyboardType="url" />
        <View style={{ gap: spacing.sm }}><T variant="label" color={c.inkSoft}>LINK TO SKILL (OPTIONAL)</T><Chips options={[{ label: 'General', value: '' }, ...(skills.data?.data ?? []).map((s) => ({ label: s.name, value: s.id }))]} value={skillId ?? ''} onChange={(v) => setSkillId(String(v) || null)} accent="blue" /></View>
        <ErrorNote message={error} />
      </Sheet>
    </Screen>
  );
}

export function LearningFormScreen() {
  const router = useRouter(); const { c } = useTheme(); const qc = useQueryClient();
  const skills = useQuery({ queryKey: ['skills'], queryFn: () => api.get<{ data: any[] }>('/skills') });
  const roadmap = useQuery({ queryKey: ['roadmap'], queryFn: () => api.get<{ data: any[] }>('/roadmap-items') });
  const [skillId, setSkillId] = useState<string | null>(null); const [roadmapItemId, setRoadmapItemId] = useState<string | null>(null); const [minutes, setMinutes] = useState('30'); const [date, setDate] = useState(todayStr()); const [notes, setNotes] = useState(''); const [saving, setSaving] = useState(false); const [error, setError] = useState<string | null>(null);
  const topics = (roadmap.data?.data ?? []).filter((r) => !skillId || r.skillId === skillId);
  const quickAdd = async (mins: number) => {
    setSaving(true); setError(null);
    try { await api.post('/learning-logs', { skillId: skillId || null, roadmapItemId: roadmapItemId || null, minutes: mins, occurredOn: date, notes: notes.trim() || null }); ['learning-summary', 'learning-stats', 'learning-logs', 'roadmap'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); router.back(); } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); }
  };
  const submit = () => { const m = Number(minutes); if (!Number.isInteger(m) || m <= 0) { setError('Minutes must be a positive whole number.'); return; } if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { setError('Date must use YYYY-MM-DD.'); return; } void quickAdd(m); };
  return (
    <Screen>
      <PageHeader title="Log learning" subtitle="Every session adds up" fallback="/learning" />
      <Card style={{ gap: spacing.md }}>
        <View style={{ gap: spacing.sm }}><T variant="label" color={c.inkSoft}>SKILL (OPTIONAL)</T><Chips options={[{ label: 'General', value: '' }, ...(skills.data?.data ?? []).map((s) => ({ label: s.name, value: s.id }))]} value={skillId ?? ''} onChange={(v) => { setSkillId(String(v) || null); setRoadmapItemId(null); }} accent="blue" /></View>
        {topics.length > 0 ? <View style={{ gap: spacing.sm }}><T variant="label" color={c.inkSoft}>ROADMAP TOPIC (OPTIONAL)</T><Chips options={[{ label: 'None', value: '' }, ...topics.map((t) => ({ label: t.title, value: t.id }))]} value={roadmapItemId ?? ''} onChange={(v) => setRoadmapItemId(String(v) || null)} accent="green" /></View> : null}
        <Row gap={spacing.sm} wrap>{[10, 20, 30, 60].map((m) => <Pressable key={m} onPress={() => setMinutes(String(m))} style={{ minHeight: 42, paddingHorizontal: 14, borderRadius: 21, borderWidth: 2, borderColor: c.line, backgroundColor: Number(minutes) === m ? c.primary : c.cream, justifyContent: 'center' }}><T weight="bold" size={14}>{m} min</T></Pressable>)}</Row>
        <Input label="Minutes" value={minutes} onChangeText={setMinutes} keyboardType="numeric" icon="time-outline" required />
        <DateField label="Date" value={date} onChange={setDate} required />
        <Input label="Notes (optional)" value={notes} onChangeText={setNotes} placeholder="What did you learn or practise?" multiline maxLength={2000} />
        <ErrorNote message={error} />
        <Button title="Save session" icon="checkmark-circle-outline" loading={saving} onPress={submit} size="lg" />
      </Card>
      <Row gap={spacing.sm}><Button title="Skills" variant="secondary" icon="ribbon-outline" style={{ flex: 1 }} onPress={() => router.push('/skills')} /><Button title="Roadmap" variant="secondary" icon="map-outline" style={{ flex: 1 }} onPress={() => router.push('/roadmap')} /></Row>
    </Screen>
  );
}

export function LearningProgressScreen() {
  const router = useRouter(); const { c } = useTheme(); const today = todayStr();
  const [range, setRange] = useState<'7' | '30' | '90'>('30');
  const from = addDays(today, -(Number(range) - 1));
  const stats = useQuery({ queryKey: ['learning-stats', range, from], queryFn: () => api.get<{ data: any }>(`/learning/stats${buildQuery({ from, to: today })}`) });
  const logs = useQuery({ queryKey: ['learning-logs', from], queryFn: () => api.get<{ data: any[] }>(`/learning-logs${buildQuery({ from, to: today, limit: 50 })}`) });
  const d = stats.data?.data;
  return (
    <Screen refreshControl={<RefreshControl refreshing={logs.isRefetching} onRefresh={() => { void stats.refetch(); void logs.refetch(); }} tintColor={c.ink} />}>
      <PageHeader title="Learning progress" subtitle="Look how far you’ve come" fallback="/learning" />
      <Chips options={[{ label: '7 days', value: '7' }, { label: '30 days', value: '30' }, { label: '90 days', value: '90' }]} value={range} onChange={(v) => setRange(v as typeof range)} accent="blue" />
      {stats.isLoading ? <LoadingView label="Adding up the minutes…" /> : stats.isError ? <ErrorView message={errorMessage(stats.error)} onRetry={() => void stats.refetch()} /> : d ? (
        <>
          <Row gap={spacing.sm} align="stretch"><Card accent="blue" style={{ flex: 1 }}><T variant="caption" color={c.inkMuted}>TOTAL TIME</T><T weight="bold" size={22}>{d.totalHours} hrs</T><T variant="caption" color={c.inkMuted}>{d.totalMinutes} minutes</T></Card><Card accent="green" style={{ flex: 1 }}><T variant="caption" color={c.inkMuted}>SESSIONS</T><T weight="bold" size={22}>{d.sessionCount}</T><T variant="caption" color={c.inkMuted}>avg {d.sessionCount ? Math.round(d.totalMinutes / d.sessionCount) : 0} min</T></Card></Row>
          <Card accent="primary" style={{ gap: spacing.sm }}><Row justify="space-between"><T variant="label" color={c.inkMuted}>ROADMAP TOPICS</T><T weight="bold">{d.topicCompletionRate == null ? '—' : `${d.topicCompletionRate}%`}</T></Row><ProgressBar value={d.topicCompletionRate ?? 0} color={c.green} height={14} /><T variant="small" color={c.inkMuted}>{d.topics.completed} completed · {d.topics.inProgress} in progress · {d.topics.total} total</T></Card>
          <SectionHeader title="Time by skill" subtitle={`Last ${range} days`} />
          {d.bySkill.length === 0 ? <Card flat><T variant="small" color={c.inkMuted}>No sessions in this period. Log a short one to get started.</T></Card> : (
            <Card style={{ gap: spacing.md }}>{d.bySkill.map((row: any, i: number) => { const pct = d.totalMinutes ? (row.minutes / d.totalMinutes) * 100 : 0; return (
              <View key={`${row.skillId ?? 'none'}`} style={{ gap: 5 }}><Row justify="space-between"><T variant="small" weight="semi">{row.skillName}</T><T variant="small" weight="bold">{row.hours} hrs <T variant="caption" color={c.inkMuted}>· {Math.round(pct)}%</T></T></Row><ProgressBar value={pct} color={[c.blue, c.green, c.coral, c.cyan, c.primary][i % 5]} height={10} /></View>
            ); })}</Card>
          )}
          <SectionHeader title="Sessions in range" actionLabel="Log session" onAction={() => router.push('/learning/new')} />
          {logs.isLoading ? <LoadingView compact /> : (logs.data?.data.length ?? 0) === 0 ? <EmptyState icon="book-outline" title="No sessions logged" message="Log what you studied or practised and it will appear here." actionLabel="Log session" onAction={() => router.push('/learning/new')} accent="blue" /> : logs.data!.data.map((s) => (
            <Card key={s.id} style={{ paddingVertical: spacing.md }}><Row justify="space-between" gap={spacing.sm}><View style={{ flex: 1 }}><T weight="semi">{s.skill?.name ?? 'General learning'}</T><T variant="caption" color={c.inkMuted}>{s.roadmapItem?.title ?? 'No topic linked'} · {formatDate(s.occurredOn, 'long')}{s.notes ? ` · ${s.notes}` : ''}</T></View><Badge label={plural(s.minutes, 'min', 'min')} tone="blue" /></Row></Card>
          ))}
          <Row gap={spacing.sm}><Button title="Skills" variant="secondary" icon="ribbon-outline" style={{ flex: 1 }} onPress={() => router.push('/skills')} /><Button title="Roadmap" variant="secondary" icon="map-outline" style={{ flex: 1 }} onPress={() => router.push('/roadmap')} /></Row>
        </>
      ) : null}
    </Screen>
  );
}
