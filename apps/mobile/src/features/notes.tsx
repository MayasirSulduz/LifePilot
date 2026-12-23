import React, { useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, RefreshControl, View } from 'react-native';
import { Alert } from '../lib/alert';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { Badge, Button, Card, Chips, EmptyState, ErrorNote, ErrorView, Fab, Input, LoadingView, PageHeader, Row, Screen, SearchBar, SectionHeader, Sheet, T } from '../components/ui';
import { useTheme, radii, spacing } from '../lib/theme';
import { api, buildQuery, errorMessage } from '../lib/api';
import { formatDate, trimText } from '../lib/format';

function parseTags(text: string): string[] { return Array.from(new Set(text.split(',').map((t) => t.trim().toLowerCase().replace(/^#/, '')).filter(Boolean))).slice(0, 20); }

export function NotesScreen() {
  const router = useRouter(); const { c, shadowSm } = useTheme();
  const [search, setSearch] = useState(''); const [q, setQ] = useState(''); const [pinnedOnly, setPinnedOnly] = useState(false);
  useEffect(() => { const t = setTimeout(() => setQ(search.trim()), 280); return () => clearTimeout(t); }, [search]);
  const notes = useQuery({ queryKey: ['notes', q, pinnedOnly], queryFn: () => api.get<{ data: any[] }>(`/notes${buildQuery({ q: q || undefined, pinned: pinnedOnly ? 'true' : undefined, limit: 100 })}`) });
  const rows = notes.data?.data ?? [];
  const tags = useMemo(() => Array.from(new Set(rows.flatMap((n) => n.tags ?? []))).slice(0, 8), [rows]);
  const [tag, setTag] = useState<string | null>(null);
  const visible = tag ? rows.filter((n) => (n.tags ?? []).includes(tag)) : rows;
  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <Screen refreshControl={<RefreshControl refreshing={notes.isRefetching} onRefresh={() => void notes.refetch()} tintColor={c.ink} />} contentStyle={{ paddingBottom: 120 }}>
        <PageHeader title="Second Brain" subtitle="Notes, links and snippets in one place" fallback="/more" right={<Pressable onPress={() => router.push('/search')} accessibilityLabel="Search everything" style={{ width: 46, height: 46, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.cyan, alignItems: 'center', justifyContent: 'center', ...shadowSm(3) }}><Ionicons name="search" size={21} color={c.ink} /></Pressable>} />
        <Row gap={spacing.sm}><View style={{ flex: 1 }}><SearchBar value={search} onChange={setSearch} placeholder="Search notes…" /></View></Row>
        <Row gap={spacing.sm} wrap>
          <Pressable onPress={() => router.push('/bookmarks')} style={{ minHeight: 42, paddingHorizontal: 13, borderRadius: 21, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, flexDirection: 'row', alignItems: 'center', gap: 5 }}><Ionicons name="bookmark-outline" size={15} color={c.ink} /><T variant="small" weight="bold">Bookmarks</T></Pressable>
          <Pressable onPress={() => router.push('/snippets')} style={{ minHeight: 42, paddingHorizontal: 13, borderRadius: 21, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, flexDirection: 'row', alignItems: 'center', gap: 5 }}><Ionicons name="code-slash-outline" size={15} color={c.ink} /><T variant="small" weight="bold">Snippets</T></Pressable>
          <Pressable onPress={() => setPinnedOnly(!pinnedOnly)} style={{ minHeight: 42, paddingHorizontal: 13, borderRadius: 21, borderWidth: 2, borderColor: c.line, backgroundColor: pinnedOnly ? c.primary : c.cream, flexDirection: 'row', alignItems: 'center', gap: 5 }}><Ionicons name="pin-outline" size={15} color={c.ink} /><T variant="small" weight="bold">Pinned</T></Pressable>
        </Row>
        {tags.length > 0 ? <Row gap={6} wrap>{tags.map((t) => <Pressable key={t} onPress={() => setTag(tag === t ? null : t)} style={{ minHeight: 34, paddingHorizontal: 10, borderRadius: 17, borderWidth: 2, borderColor: c.line, backgroundColor: tag === t ? c.cyan : c.cream, justifyContent: 'center' }}><T variant="caption" weight="bold">#{t}</T></Pressable>)}</Row> : null}
        {notes.isLoading ? <LoadingView label="Opening your notes…" /> : notes.isError ? <ErrorView message={errorMessage(notes.error)} onRetry={() => void notes.refetch()} /> : visible.length === 0 ? (
          <EmptyState icon="document-text-outline" title={q ? `No notes match “${q}”` : 'A quiet place for thoughts'} message="Meeting notes, ideas, journalling — write freely. Your Vault remains separate and private." actionLabel="Write a note" onAction={() => router.push('/notes/editor')} accent="cyan" />
        ) : (
          <View style={{ gap: spacing.sm }}>{visible.map((n) => (
            <Card key={n.id} accent={n.pinned ? 'yellow' : 'cyan'} onPress={() => router.push(`/notes/editor/${n.id}`)} style={{ gap: 6 }}>
              <Row justify="space-between" gap={spacing.sm} align="flex-start"><T weight="bold" size={18} style={{ flex: 1 }} numberOfLines={2}>{n.title}</T>{n.pinned ? <Ionicons name="pin" size={17} color={c.ink} /> : null}</Row>
              {n.body ? <T variant="small" color={c.inkSoft} numberOfLines={3}>{n.body}</T> : <T variant="caption" color={c.inkMuted}>Empty note</T>}
              <Row justify="space-between"><Row gap={5} wrap>{(n.tags ?? []).slice(0, 4).map((t: string) => <Badge key={t} label={`#${t}`} tone="cyan" />)}</Row><T variant="caption" color={c.inkMuted}>{formatDate(n.updatedAt)}</T></Row>
            </Card>
          ))}</View>
        )}
        <Card accent="yellow" onPress={() => router.push('/notes/editor')}><Row justify="space-between"><Row gap={spacing.sm}><Ionicons name="create-outline" size={22} color={c.ink} /><View><T weight="bold">Quick note</T><T variant="caption" color={c.inkMuted}>Capture a thought before it floats away.</T></View></Row><Ionicons name="chevron-forward" size={18} color={c.ink} /></Row></Card>
      </Screen>
      <Fab label="New note" onPress={() => router.push('/notes/editor')} bottom={22} accent="cyan" />
    </View>
  );
}

export function NoteEditorScreen() {
  const router = useRouter(); const { c } = useTheme(); const { id } = useLocalSearchParams<{ id?: string }>(); const qc = useQueryClient();
  const existing = useQuery({ queryKey: ['note', id], queryFn: () => api.get<{ data: any }>(`/notes/${id}`), enabled: Boolean(id) });
  const [title, setTitle] = useState(''); const [body, setBody] = useState(''); const [tagText, setTagText] = useState(''); const [pinned, setPinned] = useState(false); const [saving, setSaving] = useState(false); const [error, setError] = useState<string | null>(null); const [loaded, setLoaded] = useState(false);
  useEffect(() => { if (existing.data?.data && !loaded) { const n = existing.data.data; setTitle(n.title); setBody(n.body ?? ''); setTagText((n.tags ?? []).join(', ')); setPinned(Boolean(n.pinned)); setLoaded(true); } }, [existing.data, loaded]);
  const save = async () => {
    if (!title.trim()) { setError('Add a title so you can find this note later.'); return; }
    setSaving(true); setError(null);
    const payload = { title: title.trim(), body, tags: parseTags(tagText), pinned };
    try {
      if (id) { await api.patch(`/notes/${id}`, { ...payload, expectedVersion: existing.data?.data?.version ?? 1 }); await qc.invalidateQueries({ queryKey: ['note', id] }); ['notes'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); router.back(); }
      else { const res = await api.post<{ data: { id: string } }>('/notes', payload); void qc.invalidateQueries({ queryKey: ['notes'] }); router.replace(`/notes/editor/${res.data.id}`); }
    } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); }
  };
  const remove = () => { if (!id) return; Alert.alert('Delete note?', 'This note will be moved to trash.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: async () => { try { await api.delete(`/notes/${id}`); void qc.invalidateQueries({ queryKey: ['notes'] }); router.replace('/notes'); } catch (e) { Alert.alert('Could not delete', errorMessage(e)); } } }]); };
  if (id && existing.isLoading) return <Screen scroll={false}><LoadingView /></Screen>;
  return (
    <Screen>
      <PageHeader title={id ? 'Edit note' : 'New note'} subtitle={id && existing.data ? `Updated ${formatDate(existing.data.data.updatedAt)}` : 'Write it down, let it go'} fallback="/notes" right={<Pressable onPress={() => setPinned(!pinned)} accessibilityRole="button" accessibilityLabel={pinned ? 'Unpin note' : 'Pin note'} style={{ width: 46, height: 46, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: pinned ? c.primary : c.cream, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={pinned ? 'pin' : 'pin-outline'} size={21} color={c.ink} /></Pressable>} />
      {id && existing.isError ? <ErrorNote message={errorMessage(existing.error)} /> : null}
      <Card style={{ gap: spacing.md }}>
        <Input label="Title" value={title} onChangeText={setTitle} placeholder="Give this note a clear title" icon="document-text-outline" required maxLength={200} />
        <Input label="Note" value={body} onChangeText={setBody} placeholder="Start writing…" multiline inputStyle={{ minHeight: 240 }} maxLength={100000} />
        <Input label="Tags (comma separated)" value={tagText} onChangeText={setTagText} placeholder="ideas, work, reading" autoCapitalize="none" hint="Up to 20 tags, 30 characters each." maxLength={300} />
        <ErrorNote message={error} />
        <Button title={id ? 'Save note' : 'Create note'} icon="checkmark-circle-outline" loading={saving} onPress={() => void save()} size="lg" />
        {id ? <Button title="Delete note" variant="secondary" icon="trash-outline" onPress={remove} /> : null}
      </Card>
      <Card accent="cyan"><Row gap={spacing.sm}><Ionicons name="lock-closed-outline" size={18} color={c.ink} /><T variant="caption" color={c.inkSoft} style={{ flex: 1 }}>Notes can be used by LifePilot AI only when you enable that scope in AI settings. For sensitive documents, use the Digital Vault — it is never shared with AI.</T></Row></Card>
    </Screen>
  );
}

export function BookmarksScreen() {
  const router = useRouter(); const { c } = useTheme(); const qc = useQueryClient();
  const [search, setSearch] = useState(''); const [sheet, setSheet] = useState<'new' | 'edit' | null>(null); const [editing, setEditing] = useState<any>(null); const [url, setUrl] = useState(''); const [title, setTitle] = useState(''); const [tagText, setTagText] = useState(''); const [error, setError] = useState<string | null>(null); const [saving, setSaving] = useState(false);
  const q = useQuery({ queryKey: ['bookmarks'], queryFn: () => api.get<{ data: any[] }>('/bookmarks?limit=100') });
  const rows = (q.data?.data ?? []).filter((b) => !search || `${b.title} ${b.url} ${(b.tags ?? []).join(' ')}`.toLowerCase().includes(search.toLowerCase()));
  const invalidate = () => void qc.invalidateQueries({ queryKey: ['bookmarks'] });
  const openNew = () => { setEditing(null); setUrl(''); setTitle(''); setTagText(''); setError(null); setSheet('new'); };
  const openEdit = (b: any) => { setEditing(b); setUrl(b.url); setTitle(b.title); setTagText((b.tags ?? []).join(', ')); setError(null); setSheet('edit'); };
  const save = async () => {
    if (!title.trim() || !/^https?:\/\//i.test(url.trim())) { setError('Add a title and a link starting with http:// or https://.'); return; }
    setSaving(true); setError(null);
    try { const payload = { title: title.trim(), url: url.trim(), tags: parseTags(tagText) }; if (sheet === 'edit' && editing) await api.patch(`/bookmarks/${editing.id}`, { ...payload, expectedVersion: editing.version }); else await api.post('/bookmarks', payload); setSheet(null); invalidate(); } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); }
  };
  const remove = (b: any) => { Alert.alert('Delete bookmark?', b.title, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: async () => { try { await api.delete(`/bookmarks/${b.id}`); invalidate(); } catch (e) { Alert.alert('Could not delete', errorMessage(e)); } } }]); };
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={c.ink} />}>
      <PageHeader title="Bookmarks" subtitle="Links worth finding again" fallback="/notes" />
      <SearchBar value={search} onChange={setSearch} placeholder="Search bookmarks…" />
      <Button title="Add bookmark" icon="add" onPress={openNew} />
      {q.isLoading ? <LoadingView /> : q.isError ? <ErrorView message={errorMessage(q.error)} onRetry={() => void q.refetch()} /> : rows.length === 0 ? <EmptyState icon="bookmark-outline" title="No bookmarks yet" message="Save articles, tools and references you want to revisit." actionLabel="Add bookmark" onAction={openNew} accent="primary" /> : rows.map((b) => (
        <Card key={b.id} accent="primary" style={{ gap: spacing.sm }}>
          <Row justify="space-between" gap={spacing.sm} align="flex-start"><View style={{ flex: 1 }}><T weight="bold" size={17}>{b.title}</T><T variant="caption" color={c.inkMuted} numberOfLines={1}>{b.url}</T></View><Row gap={6}><Pressable onPress={() => openEdit(b)} accessibilityLabel={`Edit ${b.title}`} hitSlop={6} style={{ width: 38, height: 38, borderRadius: 9, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="create-outline" size={17} color={c.ink} /></Pressable><Pressable onPress={() => remove(b)} accessibilityLabel={`Delete ${b.title}`} hitSlop={6} style={{ width: 38, height: 38, borderRadius: 9, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="trash-outline" size={17} color={c.coral} /></Pressable></Row></Row>
          {(b.tags ?? []).length > 0 ? <Row gap={5} wrap>{b.tags.map((t: string) => <Badge key={t} label={`#${t}`} tone="cyan" />)}</Row> : null}
          <Button title="Open link" icon="open-outline" variant="secondary" size="sm" full={false} onPress={() => { Linking.openURL(b.url).catch(() => Alert.alert('Could not open link', b.url)); }} />
        </Card>
      ))}
      <Sheet visible={sheet !== null} onClose={() => setSheet(null)} title={sheet === 'edit' ? 'Edit bookmark' : 'New bookmark'} footer={<Button title="Save bookmark" loading={saving} onPress={() => void save()} />}>
        <Input label="URL" value={url} onChangeText={setUrl} placeholder="https://example.com/article" autoCapitalize="none" keyboardType="url" required autoFocus />
        <Input label="Title" value={title} onChangeText={setTitle} placeholder="A short, recognisable name" required maxLength={200} />
        <Input label="Tags (comma separated)" value={tagText} onChangeText={setTagText} placeholder="design, reading" autoCapitalize="none" />
        <ErrorNote message={error} />
      </Sheet>
      <Row gap={spacing.sm}><Button title="Notes" variant="secondary" icon="document-text-outline" style={{ flex: 1 }} onPress={() => router.push('/notes')} /><Button title="Snippets" variant="secondary" icon="code-slash-outline" style={{ flex: 1 }} onPress={() => router.push('/snippets')} /></Row>
    </Screen>
  );
}

export function SnippetsScreen() {
  const router = useRouter(); const { c } = useTheme(); const qc = useQueryClient();
  const [search, setSearch] = useState(''); const [sheet, setSheet] = useState<'new' | 'edit' | null>(null); const [editing, setEditing] = useState<any>(null); const [title, setTitle] = useState(''); const [language, setLanguage] = useState('text'); const [code, setCode] = useState(''); const [tagText, setTagText] = useState(''); const [error, setError] = useState<string | null>(null); const [saving, setSaving] = useState(false); const [copied, setCopied] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['snippets'], queryFn: () => api.get<{ data: any[] }>('/snippets?limit=100') });
  const rows = (q.data?.data ?? []).filter((s) => !search || `${s.title} ${s.language} ${s.code} ${(s.tags ?? []).join(' ')}`.toLowerCase().includes(search.toLowerCase()));
  const invalidate = () => void qc.invalidateQueries({ queryKey: ['snippets'] });
  const openNew = () => { setEditing(null); setTitle(''); setLanguage('text'); setCode(''); setTagText(''); setError(null); setSheet('new'); };
  const openEdit = (s: any) => { setEditing(s); setTitle(s.title); setLanguage(s.language); setCode(s.code); setTagText((s.tags ?? []).join(', ')); setError(null); setSheet('edit'); };
  const save = async () => {
    if (!title.trim() || !code.trim()) { setError('Add a title and the code you want to keep.'); return; }
    setSaving(true); setError(null);
    try { const payload = { title: title.trim(), language: language.trim() || 'text', code, tags: parseTags(tagText) }; if (sheet === 'edit' && editing) await api.patch(`/snippets/${editing.id}`, { ...payload, expectedVersion: editing.version }); else await api.post('/snippets', payload); setSheet(null); invalidate(); } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); }
  };
  const remove = (s: any) => { Alert.alert('Delete snippet?', s.title, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: async () => { try { await api.delete(`/snippets/${s.id}`); invalidate(); } catch (e) { Alert.alert('Could not delete', errorMessage(e)); } } }]); };
  const copy = async (s: any) => { await Clipboard.setStringAsync(s.code); setCopied(s.id); setTimeout(() => setCopied(null), 1800); };
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={c.ink} />}>
      <PageHeader title="Snippets" subtitle="Reusable bits of code & text" fallback="/notes" />
      <SearchBar value={search} onChange={setSearch} placeholder="Search snippets…" />
      <Button title="Add snippet" icon="add" onPress={openNew} />
      {q.isLoading ? <LoadingView /> : q.isError ? <ErrorView message={errorMessage(q.error)} onRetry={() => void q.refetch()} /> : rows.length === 0 ? <EmptyState icon="code-slash-outline" title="No snippets saved" message="Keep handy commands, templates and code fragments one copy away." actionLabel="Add snippet" onAction={openNew} accent="blue" /> : rows.map((s) => (
        <Card key={s.id} accent="blue" style={{ gap: spacing.sm }}>
          <Row justify="space-between" gap={spacing.sm} align="flex-start"><View style={{ flex: 1 }}><T weight="bold" size={17}>{s.title}</T><Row gap={6} style={{ marginTop: 4 }}><Badge label={String(s.language).toUpperCase()} tone="blue" />{(s.tags ?? []).slice(0, 3).map((t: string) => <Badge key={t} label={`#${t}`} tone="cyan" />)}</Row></View><Row gap={6}><Pressable onPress={() => openEdit(s)} accessibilityLabel={`Edit ${s.title}`} hitSlop={6} style={{ width: 38, height: 38, borderRadius: 9, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="create-outline" size={17} color={c.ink} /></Pressable><Pressable onPress={() => remove(s)} accessibilityLabel={`Delete ${s.title}`} hitSlop={6} style={{ width: 38, height: 38, borderRadius: 9, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="trash-outline" size={17} color={c.coral} /></Pressable></Row></Row>
          <View style={{ backgroundColor: c.ink, borderRadius: radii.button, padding: spacing.md, borderWidth: 2, borderColor: c.line }}><T variant="mono" color={c.primary} numberOfLines={6}>{s.code}</T></View>
          <Button title={copied === s.id ? 'Copied!' : 'Copy to clipboard'} icon={copied === s.id ? 'checkmark' : 'copy-outline'} variant={copied === s.id ? 'green' : 'secondary'} size="sm" full={false} onPress={() => void copy(s)} />
        </Card>
      ))}
      <Sheet visible={sheet !== null} onClose={() => setSheet(null)} title={sheet === 'edit' ? 'Edit snippet' : 'New snippet'} footer={<Button title="Save snippet" loading={saving} onPress={() => void save()} />}>
        <Input label="Title" value={title} onChangeText={setTitle} placeholder="e.g. Reverse a string in JS" required maxLength={200} />
        <Input label="Language" value={language} onChangeText={setLanguage} placeholder="typescript, bash, sql…" autoCapitalize="none" maxLength={40} />
        <Input label="Code / text" value={code} onChangeText={setCode} placeholder="Paste your snippet here" multiline inputStyle={{ minHeight: 170, fontFamily: 'monospace' }} autoCapitalize="none" autoCorrect={false} required />
        <Input label="Tags (comma separated)" value={tagText} onChangeText={setTagText} placeholder="utils, react" autoCapitalize="none" />
        <ErrorNote message={error} />
      </Sheet>
      <Row gap={spacing.sm}><Button title="Notes" variant="secondary" icon="document-text-outline" style={{ flex: 1 }} onPress={() => router.push('/notes')} /><Button title="Bookmarks" variant="secondary" icon="bookmark-outline" style={{ flex: 1 }} onPress={() => router.push('/bookmarks')} /></Row>
    </Screen>
  );
}
