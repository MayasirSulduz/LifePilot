import React, { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, TextInput, View } from 'react-native';
import { Alert } from '../lib/alert';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { Badge, Button, Card, Chips, EmptyState, ErrorNote, ErrorView, Input, LoadingView, PageHeader, Row, Screen, SearchBar, SectionHeader, T } from '../components/ui';
import { useTheme, fonts, radii, spacing } from '../lib/theme';
import { API_BASE_URL, api, buildQuery, errorMessage, getAuthToken } from '../lib/api';
import { formatDateTime, formatTime } from '../lib/format';

const SCOPES = [
  { label: 'Tasks', value: 'tasks' }, { label: 'Habits', value: 'habits' }, { label: 'Finance', value: 'finance' }, { label: 'Goals', value: 'goals' },
  { label: 'Learning', value: 'learning' }, { label: 'Notes', value: 'notes' }, { label: 'Reminders', value: 'reminders' },
];
const SCOPE_ICONS: Record<string, string> = { tasks: 'checkbox-outline', habits: 'flame-outline', finance: 'wallet-outline', goals: 'trophy-outline', learning: 'book-outline', notes: 'document-text-outline', reminders: 'alarm-outline' };
const DEFAULT_SCOPES = ['tasks', 'habits', 'goals', 'reminders'];

function actionSummary(action: any): string {
  const p = action?.payload ?? {};
  switch (action?.type) {
    case 'create_task': return `Create task “${p.title ?? 'Untitled'}”${p.dueOn ? ` due ${p.dueOn}` : ''}`;
    case 'complete_task': return `Mark task ${p.taskId ? String(p.taskId).slice(0, 8) + '…' : ''} complete`;
    case 'reopen_task': return `Reopen task ${p.taskId ? String(p.taskId).slice(0, 8) + '…' : ''}`;
    case 'create_transaction': return `Add ${p.type ?? 'expense'} of ₹${p.amount ?? 0}${p.note ? ` — ${p.note}` : ''}`;
    case 'log_habit': return `Log habit${p.value != null ? ` (${p.value})` : ''}`;
    case 'create_reminder': return `Create reminder “${p.title ?? 'Reminder'}”`;
    default: return String(action?.type ?? 'Action').replace(/_/g, ' ');
  }
}
function actionTone(status: string): 'yellow' | 'green' | 'coral' | undefined { return status === 'executed' ? 'green' : status === 'proposed' ? 'yellow' : status === 'cancelled' || status === 'expired' || status === 'failed' ? 'coral' : undefined; }

async function sendAiMessage(conversationId: string, message: string, scopes: string[] | undefined, onEvent: (event: string, data: any) => void): Promise<void> {
  const token = getAuthToken();
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/ai/conversations/${conversationId}/messages`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ message, ...(scopes ? { scopes } : {}) }),
    });
  } catch { throw new Error('Could not reach LifePilot AI. Check your connection and try again.'); }
  if (!response.ok) {
    let msg = `LifePilot AI request failed (${response.status}).`;
    try { const json = await response.json() as any; msg = json?.error?.message ?? msg; } catch { /* ignore */ }
    throw new Error(msg);
  }
  const handleBlock = (block: string) => {
    let event = 'message'; const dataLines: string[] = [];
    for (const line of block.split(/\r?\n/)) { if (line.startsWith('event:')) event = line.slice(6).trim(); else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim()); }
    if (!dataLines.length) return;
    try { onEvent(event, JSON.parse(dataLines.join('\n'))); } catch { /* ignore malformed */ }
  };
  const reader = (response.body as any)?.getReader?.();
  if (reader) {
    const decoder = new TextDecoder(); let buffer = '';
    for (;;) { const { value, done } = await reader.read(); if (done) break; buffer += decoder.decode(value, { stream: true }); let idx; while ((idx = buffer.indexOf('\n\n')) !== -1) { const block = buffer.slice(0, idx); buffer = buffer.slice(idx + 2); if (block.trim()) handleBlock(block); } }
    if (buffer.trim()) handleBlock(buffer);
  } else {
    const text = await response.text();
    for (const block of text.split(/\n\n/)) if (block.trim()) handleBlock(block);
  }
}

function ActionCard({ action, onConfirm, onCancel, busy }: { action: any; onConfirm: () => void; onCancel: () => void; busy: boolean }) {
  const { c } = useTheme();
  const proposed = action.status === 'proposed';
  return (
    <Card accent={actionTone(action.status)} style={{ gap: spacing.sm, paddingVertical: spacing.md }}>
      <Row justify="space-between" gap={spacing.sm} align="flex-start">
        <Row gap={spacing.sm} style={{ flex: 1 }}><Ionicons name={proposed ? 'flash-outline' : action.status === 'executed' ? 'checkmark-circle' : 'close-circle-outline'} size={20} color={c.ink} /><View style={{ flex: 1 }}><T variant="label" color={c.inkMuted}>PROPOSED ACTION</T><T weight="semi">{actionSummary(action)}</T></View></Row>
        <Badge label={String(action.status).toUpperCase()} tone={actionTone(action.status)} />
      </Row>
      <T variant="caption" color={c.inkMuted}>Nothing changes until you confirm. AI write actions always ask first.{proposed && action.expiresAt ? ` Expires ${formatTime(action.expiresAt)}.` : ''}</T>
      {proposed ? <Row gap={spacing.sm}><Button title="Confirm" icon="checkmark" variant="green" size="sm" style={{ flex: 1 }} loading={busy} onPress={onConfirm} /><Button title="Cancel" icon="close" variant="secondary" size="sm" style={{ flex: 1 }} onPress={onCancel} /></Row> : null}
    </Card>
  );
}

export function AssistantScreen() {
  const router = useRouter(); const { c, shadowSm } = useTheme(); const qc = useQueryClient();
  const prefs = useQuery({ queryKey: ['ai-prefs'], queryFn: () => api.get<{ data: any }>('/ai/preferences') });
  const convos = useQuery({ queryKey: ['ai-conversations'], queryFn: () => api.get<{ data: any[] }>('/ai/conversations?limit=8'), enabled: Boolean(prefs.data?.data?.consent) });
  const [prompt, setPrompt] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const p = prefs.data?.data;
  const enable = async () => {
    if (!p) return; setBusy(true); setError(null);
    try { await api.patch('/ai/preferences', { consent: true, scopes: p.scopes?.length ? p.scopes : DEFAULT_SCOPES, expectedVersion: p.version }); void qc.invalidateQueries({ queryKey: ['ai-prefs'] }); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  const start = async (text?: string) => {
    setBusy(true); setError(null);
    try {
      const res = await api.post<{ data: { id: string } }>('/ai/conversations', {});
      void qc.invalidateQueries({ queryKey: ['ai-conversations'] });
      const message = (text ?? prompt).trim();
      router.push({ pathname: '/assistant/[id]', params: { id: res.data.id, ...(message ? { prompt: message } : {}) } });
      setPrompt('');
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  const prompts = ['Plan my day', 'What’s overdue?', 'How is my budget this month?', 'Suggest one tiny habit'];
  return (
    <Screen refreshControl={<RefreshControl refreshing={prefs.isRefetching} onRefresh={() => { void prefs.refetch(); void convos.refetch(); }} tintColor={c.ink} />}>
      <PageHeader title="LifePilot AI" subtitle="Opt-in, scoped and always under your control" fallback="/more" right={<Row gap={spacing.sm}><Pressable onPress={() => router.push('/assistant/history')} accessibilityLabel="Chat history" style={{ width: 46, height: 46, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignItems: 'center', justifyContent: 'center', ...shadowSm(2) }}><Ionicons name="time-outline" size={21} color={c.ink} /></Pressable><Pressable onPress={() => router.push('/assistant/settings')} accessibilityLabel="AI settings" style={{ width: 46, height: 46, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignItems: 'center', justifyContent: 'center', ...shadowSm(2) }}><Ionicons name="settings-outline" size={21} color={c.ink} /></Pressable></Row>} />
      {prefs.isLoading ? <LoadingView label="Checking AI preferences…" /> : prefs.isError ? <ErrorView message={errorMessage(prefs.error)} onRetry={() => void prefs.refetch()} /> : p ? (
        <>
          <Card accent="blue" style={{ backgroundColor: c.blue, gap: spacing.sm }}>
            <Row gap={spacing.sm}><View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.primary, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="sparkles" size={22} color={c.ink} /></View><View style={{ flex: 1 }}><T variant="section" color={c.white}>A helper that knows your context</T><T variant="caption" color={c.white} style={{ opacity: 0.9 }}>Only what you allow. Never your vault.</T></View></Row>
            <View style={{ backgroundColor: c.cream, borderWidth: 2, borderColor: c.line, borderRadius: radii.button, padding: spacing.md, gap: 6 }}>
              <Row gap={spacing.sm}><Ionicons name="shield-checkmark" size={18} color={c.green} /><T variant="small" weight="bold">Vault is permanently excluded</T></Row>
              <T variant="caption" color={c.inkSoft}>Your Digital Vault documents, filenames and metadata are never sent to AI, even when the Vault is unlocked.</T>
            </View>
          </Card>
          {!p.consent ? (
            <Card accent="yellow" style={{ gap: spacing.md }}>
              <T variant="section">Turn on LifePilot AI?</T>
              <T color={c.inkSoft}>AI is off by default. When you enable it, LifePilot can read only the scopes you choose to answer questions and propose actions:</T>
              <View style={{ gap: spacing.sm }}>{p.availableScopes.map((s: string) => <Row key={s} gap={spacing.sm}><Ionicons name={(SCOPE_ICONS[s] ?? 'ellipse-outline') as any} size={18} color={c.inkSoft} /><T variant="small" style={{ flex: 1 }}>{SCOPES.find((x) => x.value === s)?.label ?? s}</T><Badge label="Optional" tone="neutral" /></Row>)}</View>
              <T variant="caption" color={c.inkMuted}>AI write actions only ever propose a change — you confirm each one. You can change scopes or turn AI off at any time.</T>
              <ErrorNote message={error} />
              <Button title="Enable LifePilot AI" icon="sparkles-outline" loading={busy} onPress={() => void enable()} size="lg" />
              <Button title="Review AI privacy settings" variant="secondary" icon="settings-outline" onPress={() => router.push('/assistant/settings')} />
            </Card>
          ) : (
            <>
              <Card style={{ gap: spacing.md }}>
                <T variant="label" color={c.inkSoft}>START A CONVERSATION</T>
                <Input value={prompt} onChangeText={setPrompt} placeholder="Ask about your tasks, money, habits or goals…" multiline inputStyle={{ minHeight: 76 }} maxLength={4000} />
                <Row gap={spacing.sm} wrap>{prompts.map((pr) => <Pressable key={pr} onPress={() => void start(pr)} disabled={busy} style={{ minHeight: 38, paddingHorizontal: 12, borderRadius: 19, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, justifyContent: 'center' }}><T variant="caption" weight="bold">{pr}</T></Pressable>)}</Row>
                <ErrorNote message={error} />
                <Button title="Start new conversation" icon="chatbubble-ellipses-outline" loading={busy} onPress={() => void start()} />
              </Card>
              <Card accent="cyan" onPress={() => router.push('/assistant/settings')}>
                <Row justify="space-between" gap={spacing.sm}><View style={{ flex: 1 }}><T variant="label" color={c.inkMuted}>ACTIVE SCOPES</T><Row gap={5} wrap style={{ marginTop: 5 }}>{(p.scopes ?? []).length ? p.scopes.map((s: string) => <Badge key={s} label={SCOPES.find((x) => x.value === s)?.label ?? s} tone="cyan" />) : <Badge label="No data scopes shared" tone="coral" />}</Row></View><Ionicons name="options-outline" size={22} color={c.ink} /></Row>
              </Card>
              <SectionHeader title="Recent conversations" actionLabel="See all" onAction={() => router.push('/assistant/history')} />
              {convos.isLoading ? <LoadingView compact /> : (convos.data?.data.length ?? 0) === 0 ? <Card flat><Row gap={spacing.sm}><Ionicons name="chatbubbles-outline" size={22} color={c.inkMuted} /><T variant="small" color={c.inkMuted} style={{ flex: 1 }}>No conversations yet. Ask a question or try a suggestion above.</T></Row></Card> : convos.data!.data.map((conv) => (
                <Card key={conv.id} onPress={() => router.push(`/assistant/${conv.id}`)} accent="cyan" style={{ paddingVertical: spacing.md }}>
                  <Row gap={spacing.md}><View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: c.blue, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="sparkles" size={18} color={c.white} /></View><View style={{ flex: 1 }}><T weight="semi" numberOfLines={1}>{conv.title}</T><T variant="caption" color={c.inkMuted}>{conv._count?.messages ?? 0} messages · {conv.lastMessageAt ? formatDateTime(conv.lastMessageAt) : 'new'}</T></View><Ionicons name="chevron-forward" size={18} color={c.inkMuted} /></Row>
                </Card>
              ))}
            </>
          )}
          <Button title="AI preferences & privacy" variant="secondary" icon="shield-checkmark-outline" onPress={() => router.push('/assistant/settings')} />
        </>
      ) : null}
    </Screen>
  );
}

export function ChatScreen() {
  const router = useRouter(); const { c, shadowSm } = useTheme(); const { id, prompt: firstPrompt } = useLocalSearchParams<{ id: string; prompt?: string }>(); const qc = useQueryClient();
  const prefs = useQuery({ queryKey: ['ai-prefs'], queryFn: () => api.get<{ data: any }>('/ai/preferences') });
  const conv = useQuery({ queryKey: ['ai-conversation', id], queryFn: () => api.get<{ data: any }>(`/ai/conversations/${id}`), enabled: Boolean(id) });
  const [messages, setMessages] = useState<any[]>([]); const [streamText, setStreamText] = useState(''); const [input, setInput] = useState(''); const [sending, setSending] = useState(false); const [error, setError] = useState<string | null>(null); const [busyAction, setBusyAction] = useState<string | null>(null);
  const scrollRef = useRef<ScrollView>(null); const sentFirst = useRef(false);
  const messagesInitialized = useRef(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (conv.data?.data && !messagesInitialized.current) { messagesInitialized.current = true; setMessages(conv.data.data.messages ?? []); } }, [conv.data]);
  const actions: any[] = useMemo(() => (conv.data?.data?.actions ?? []).slice().sort((a: any, b: any) => String(a.createdAt).localeCompare(String(b.createdAt))), [conv.data]);
  const pendingByMessage = (messageId: string) => actions.filter((a) => a.messageId === messageId || (!a.messageId && messageId === 'latest'));
  const scrollDown = () => setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
  const send = async (text: string) => {
    const message = text.trim(); if (!message || sending) return;
    if (!prefs.data?.data?.consent) { setError('Enable LifePilot AI first in AI preferences.'); return; }
    setInput(''); setError(null); setSending(true); setStreamText('');
    const optimistic = { id: `local-${Date.now()}`, role: 'user', content: message, createdAt: new Date().toISOString() };
    setMessages((prev) => [...prev, optimistic]); scrollDown();
    let assistantId = '';
    try {
      await sendAiMessage(String(id), message, prefs.data?.data?.scopes, (event, data) => {
        if (event === 'meta') { assistantId = data.assistantMessageId; conv.refetch(); }
        else if (event === 'delta') { setStreamText((prev) => prev + (data.text ?? '')); scrollDown(); }
        else if (event === 'done') { setStreamText(''); conv.refetch(); ['dashboard', 'tasks', 'habits', 'finance-summary', 'goals', 'reminders', 'ai-conversations'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); }
      });
      if (assistantId) await conv.refetch();
    } catch (e) { setError(e instanceof Error ? e.message : errorMessage(e)); setMessages((prev) => prev.filter((m) => m.id !== optimistic.id)); setInput(message); } finally { setSending(false); setStreamText(''); scrollDown(); }
  };
  useEffect(() => {
    if (firstPrompt && !sentFirst.current && prefs.data?.data?.consent) { sentFirst.current = true; void send(String(firstPrompt)); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstPrompt, prefs.data]);
  const confirm = async (action: any) => {
    setBusyAction(action.id);
    try {
      await api.post(`/ai/actions/${action.id}/confirm`, { expectedVersion: action.version });
      ['tasks', 'habits', 'finance-summary', 'transactions', 'reminders', 'dashboard', 'goals', 'ai-conversation'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] }));
      await conv.refetch();
      Alert.alert('Done', 'The confirmed action was applied.');
    } catch (e) { Alert.alert('Could not confirm action', errorMessage(e)); await conv.refetch(); } finally { setBusyAction(null); }
  };
  const cancel = async (action: any) => { setBusyAction(action.id); try { await api.post(`/ai/actions/${action.id}/cancel`, {}); await conv.refetch(); } catch (e) { Alert.alert('Could not cancel action', errorMessage(e)); } finally { setBusyAction(null); } };
  const rename = () => {
    if (!conv.data?.data) return;
    Alert.prompt?.('Rename conversation', 'Give this chat a short title', async (text) => { if (text?.trim()) { try { await api.patch(`/ai/conversations/${id}`, { title: text.trim() }); await conv.refetch(); } catch (e) { Alert.alert('Could not rename', errorMessage(e)); } } }, conv.data.data.title);
    if (!Alert.prompt) Alert.alert('Rename conversation', 'Conversation titles are set from your first message automatically.');
  };
  const remove = () => { Alert.alert('Delete conversation?', 'Messages and proposed actions in this chat will be removed.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: async () => { try { await api.delete(`/ai/conversations/${id}`); void qc.invalidateQueries({ queryKey: ['ai-conversations'] }); router.replace('/assistant'); } catch (e) { Alert.alert('Could not delete', errorMessage(e)); } } }]); };
  if (conv.isLoading || prefs.isLoading) return <Screen scroll={false}><LoadingView label="Opening conversation…" /></Screen>;
  if (conv.isError) return <Screen><PageHeader title="AI chat" fallback="/assistant" /><ErrorView message={errorMessage(conv.error)} onRetry={() => void conv.refetch()} /></Screen>;
  const sources: any[] = conv.data?.data?.sources ?? [];
  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <Screen scroll={false} padded={false} keyboard={false} footer={null}>
        <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.sm }}>
          <PageHeader title={conv.data?.data?.title ?? 'AI chat'} subtitle="Every write action needs your confirmation" back={false} right={<Row gap={spacing.sm}><Pressable onPress={rename} accessibilityLabel="Rename conversation" style={{ width: 42, height: 42, borderRadius: 9, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="pencil-outline" size={19} color={c.ink} /></Pressable><Pressable onPress={() => router.replace('/assistant')} accessibilityLabel="Back to AI home" style={{ width: 42, height: 42, borderRadius: 9, borderWidth: 2, borderColor: c.line, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="close" size={21} color={c.ink} /></Pressable></Row>} />
        </View>
        <ScrollView ref={scrollRef} style={{ flex: 1 }} contentContainerStyle={{ padding: spacing.lg, paddingTop: spacing.sm, gap: spacing.md, paddingBottom: spacing.lg }} keyboardShouldPersistTaps="handled" onContentSizeChange={scrollDown}>
          <View style={{ backgroundColor: c.cyan + '28', borderWidth: 2, borderColor: c.line, borderRadius: radii.button, padding: spacing.sm, flexDirection: 'row', gap: spacing.sm }}><Ionicons name="shield-checkmark-outline" size={17} color={c.ink} /><T variant="caption" color={c.inkSoft} style={{ flex: 1 }}>AI sees only your allowed scopes. Your Vault is permanently excluded. Proposed actions wait for your confirmation.</T></View>
          {messages.length === 0 && !sending ? (
            <View style={{ gap: spacing.md, paddingVertical: spacing.xl }}>
              <EmptyState icon="sparkles-outline" title="Ask me anything about your day" message="Try “Plan my afternoon”, “What did I spend on food?” or “Create a reminder to call Amma at 6pm”." accent="blue" />
              <Row gap={spacing.sm} wrap justify="center">{['Plan my day', 'What’s overdue?', 'How is my budget?', 'Create a task to pay rent tomorrow'].map((s) => <Pressable key={s} onPress={() => void send(s)} style={{ minHeight: 40, paddingHorizontal: 13, borderRadius: 20, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, justifyContent: 'center' }}><T variant="small" weight="semi">{s}</T></Pressable>)}</Row>
            </View>
          ) : null}
          {messages.map((m) => {
            const mine = m.role === 'user';
            const linked = actions.filter((a) => a.messageId === m.id);
            return (
              <View key={m.id} style={{ gap: spacing.sm }}>
                <View style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '88%', backgroundColor: mine ? c.primary : c.cream, borderWidth: 2, borderColor: c.line, borderRadius: radii.card, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, ...shadowSm(2) }}>
                  <T style={{ lineHeight: 22 }}>{m.content}</T>
                  <T variant="caption" color={mine ? c.inkSoft : c.inkMuted} style={{ marginTop: 4 }}>{mine ? 'You' : 'LifePilot AI'} · {formatTime(m.createdAt ?? new Date().toISOString())}</T>
                </View>
                {!mine && linked.length > 0 ? linked.map((a) => <ActionCard key={a.id} action={a} busy={busyAction === a.id} onConfirm={() => void confirm(a)} onCancel={() => void cancel(a)} />) : null}
              </View>
            );
          })}
          {sending ? (
            <View style={{ alignSelf: 'flex-start', maxWidth: '88%', backgroundColor: c.cream, borderWidth: 2, borderColor: c.line, borderRadius: radii.card, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, ...shadowSm(2) }}>
              <T style={{ lineHeight: 22 }}>{streamText || 'Thinking…'}</T>
              <T variant="caption" color={c.inkMuted} style={{ marginTop: 4 }}>LifePilot AI</T>
            </View>
          ) : null}
          {sources.length > 0 ? <View style={{ gap: 4 }}><T variant="caption" color={c.inkMuted}>SOURCES USED</T><Row gap={6} wrap>{sources.map((s, i) => <Badge key={i} label={s.label ?? s.type ?? 'Your data'} tone="cyan" />)}</Row></View> : null}
          {error ? <ErrorNote message={error} /> : null}
        </ScrollView>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={8}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderTopWidth: 2, borderTopColor: c.line, backgroundColor: c.cream }}>
            <TextInput value={input} onChangeText={setInput} placeholder="Message LifePilot AI…" placeholderTextColor={c.inkMuted} multiline maxLength={4000} style={{ flex: 1, minHeight: 48, maxHeight: 120, borderWidth: 2, borderColor: c.line, borderRadius: radii.button, paddingHorizontal: spacing.md, paddingVertical: 10, backgroundColor: c.white, color: c.ink, fontFamily: fonts.regular, fontSize: 16 }} accessibilityLabel="Message LifePilot AI" />
            <Pressable onPress={() => void send(input)} disabled={sending || !input.trim()} accessibilityRole="button" accessibilityLabel="Send message" style={{ width: 50, height: 50, borderRadius: 25, borderWidth: 2, borderColor: c.line, backgroundColor: sending || !input.trim() ? c.paperDeep : c.primary, alignItems: 'center', justifyContent: 'center', ...shadowSm(2) }}><Ionicons name="arrow-up" size={23} color={c.ink} /></Pressable>
          </View>
        </KeyboardAvoidingView>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: spacing.lg, paddingBottom: 6, backgroundColor: c.cream }}>
          <Pressable onPress={() => router.push('/assistant/settings')} style={{ minHeight: 36, justifyContent: 'center' }}><T variant="caption" weight="bold" color={c.inkSoft}>Scopes & privacy</T></Pressable>
          <Pressable onPress={remove} style={{ minHeight: 36, justifyContent: 'center' }}><T variant="caption" weight="bold" color={c.coral}>Delete chat</T></Pressable>
        </View>
      </Screen>
    </View>
  );
}

export function AssistantHistoryScreen() {
  const router = useRouter(); const { c } = useTheme(); const qc = useQueryClient();
  const [search, setSearch] = useState(''); const [q, setQ] = useState('');
  useEffect(() => { const t = setTimeout(() => setQ(search.trim()), 280); return () => clearTimeout(t); }, [search]);
  const convos = useQuery({ queryKey: ['ai-conversations', q], queryFn: () => api.get<{ data: any[] }>(`/ai/conversations${buildQuery({ q: q || undefined, limit: 100 })}`) });
  const rows = convos.data?.data ?? [];
  const newChat = async () => { try { const res = await api.post<{ data: { id: string } }>('/ai/conversations', {}); void qc.invalidateQueries({ queryKey: ['ai-conversations'] }); router.push(`/assistant/${res.data.id}`); } catch (e) { Alert.alert('Could not start chat', errorMessage(e)); } };
  const remove = (conv: any) => { Alert.alert('Delete conversation?', conv.title, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: async () => { try { await api.delete(`/ai/conversations/${conv.id}`); void qc.invalidateQueries({ queryKey: ['ai-conversations'] }); } catch (e) { Alert.alert('Could not delete', errorMessage(e)); } } }]); };
  return (
    <Screen refreshControl={<RefreshControl refreshing={convos.isRefetching} onRefresh={() => void convos.refetch()} tintColor={c.ink} />}>
      <PageHeader title="Chat history" subtitle="Your past conversations with AI" fallback="/assistant" right={<Pressable onPress={() => void newChat()} accessibilityLabel="New chat" style={{ width: 46, height: 46, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="add" size={23} color={c.ink} /></Pressable>} />
      <SearchBar value={search} onChange={setSearch} placeholder="Search conversations…" />
      <Button title="New conversation" icon="add" onPress={() => void newChat()} />
      {convos.isLoading ? <LoadingView /> : convos.isError ? <ErrorView message={errorMessage(convos.error)} onRetry={() => void convos.refetch()} /> : rows.length === 0 ? <EmptyState icon="chatbubbles-outline" title={q ? `No conversations match “${q}”` : 'No conversations yet'} message="Start a chat with LifePilot AI and it will be saved here according to your retention setting." actionLabel="Start a chat" onAction={() => void newChat()} accent="blue" /> : rows.map((conv) => (
        <Card key={conv.id} accent="blue" onPress={() => router.push(`/assistant/${conv.id}`)} style={{ gap: spacing.sm }}>
          <Row justify="space-between" gap={spacing.sm} align="flex-start"><View style={{ flex: 1 }}><T weight="bold" size={17}>{conv.title}</T><T variant="caption" color={c.inkMuted}>{conv._count?.messages ?? 0} messages · {conv.lastMessageAt ? formatDateTime(conv.lastMessageAt) : formatDateTime(conv.createdAt)}</T></View><Pressable onPress={() => remove(conv)} accessibilityLabel={`Delete ${conv.title}`} hitSlop={8} style={{ width: 38, height: 38, borderRadius: 9, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="trash-outline" size={17} color={c.coral} /></Pressable></Row>
        </Card>
      ))}
      {(convos.data as any)?.nextCursor ? <T variant="caption" color={c.inkMuted} center>Showing the most recent conversations. Search to narrow results.</T> : null}
    </Screen>
  );
}

export function AiSettingsScreen() {
  const router = useRouter(); const { c } = useTheme(); const qc = useQueryClient();
  const prefs = useQuery({ queryKey: ['ai-prefs'], queryFn: () => api.get<{ data: any }>('/ai/preferences') });
  const [scopes, setScopes] = useState<string[]>([]); const [consent, setConsent] = useState(false); const [retention, setRetention] = useState(30); const [loaded, setLoaded] = useState(false); const [saving, setSaving] = useState(false); const [error, setError] = useState<string | null>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (prefs.data?.data && !loaded) { const p = prefs.data.data; setScopes(p.scopes ?? []); setConsent(Boolean(p.consent)); setRetention(p.historyRetentionDays ?? 30); setLoaded(true); } }, [prefs.data, loaded]);
  const p = prefs.data?.data;
  const save = async () => {
    if (!p) return; setSaving(true); setError(null);
    try {
      await api.patch('/ai/preferences', { consent, scopes, historyRetentionDays: retention, expectedVersion: p.version });
      void qc.invalidateQueries({ queryKey: ['ai-prefs'] });
      Alert.alert('Saved', consent ? 'AI preferences updated.' : 'LifePilot AI is now turned off.');
      router.back();
    } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); }
  };
  if (prefs.isLoading) return <Screen scroll={false}><LoadingView /></Screen>;
  if (prefs.isError || !p) return <Screen><PageHeader title="AI preferences" fallback="/assistant" /><ErrorView message={errorMessage(prefs.error)} onRetry={() => void prefs.refetch()} /></Screen>;
  return (
    <Screen>
      <PageHeader title="AI preferences" subtitle="You decide what LifePilot AI can see and do" fallback="/assistant" />
      <Card accent={consent ? 'green' : 'coral'} style={{ gap: spacing.md }}>
        <Row justify="space-between" gap={spacing.sm}><View style={{ flex: 1 }}><T variant="section">Enable LifePilot AI</T><T variant="small" color={c.inkMuted}>Opt-in. Off by default. You can turn it off any time.</T></View><Pressable onPress={() => setConsent(!consent)} accessibilityRole="switch" accessibilityState={{ checked: consent }} accessibilityLabel="Enable AI consent" style={{ width: 64, height: 36, borderRadius: 18, borderWidth: 2, borderColor: c.line, backgroundColor: consent ? c.green : c.paperDeep, padding: 3, justifyContent: 'center' }}><View style={{ width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: c.line, backgroundColor: consent ? c.cream : c.inkMuted, alignSelf: consent ? 'flex-end' : 'flex-start' }} /></Pressable></Row>
        {!consent ? <T variant="caption" color={c.coral} weight="semi">AI is currently off. Your scopes below are remembered but no AI requests can run until enabled.</T> : null}
      </Card>
      <Card style={{ gap: spacing.md, opacity: consent ? 1 : 0.7 }}>
        <T variant="label" color={c.inkSoft}>DATA AI MAY READ</T>
        <T variant="caption" color={c.inkMuted}>Only checked modules can be used as context. Leave them all unchecked to chat with no personal data.</T>
        <Chips options={SCOPES} value={scopes} onChange={(v) => setScopes(v as string[])} multiple accent="blue" />
        <Row justify="space-between"><T variant="caption" color={c.inkMuted}>{scopes.length} of {SCOPES.length} scopes shared</T><Pressable onPress={() => setScopes(scopes.length === SCOPES.length ? [] : SCOPES.map((s) => s.value))} style={{ minHeight: 34, justifyContent: 'center' }}><T variant="caption" weight="bold" style={{ textDecorationLine: 'underline' }}>{scopes.length === SCOPES.length ? 'Clear all' : 'Select all'}</T></Pressable></Row>
      </Card>
      <Card style={{ gap: spacing.md }}>
        <T variant="label" color={c.inkSoft}>CHAT HISTORY RETENTION</T>
        <Chips options={[{ label: '7 days', value: '7' }, { label: '30 days', value: '30' }, { label: '90 days', value: '90' }]} value={String(retention)} onChange={(v) => setRetention(Number(v))} accent="cyan" />
        <T variant="caption" color={c.inkMuted}>Older conversations are automatically purged by the background worker. Deleting a conversation removes it immediately.</T>
      </Card>
      <Card accent="yellow" style={{ gap: spacing.sm }}>
        <Row gap={spacing.sm}><Ionicons name="lock-closed" size={20} color={c.ink} /><T weight="bold" style={{ flex: 1 }}>Vault: permanently excluded</T></Row>
        <T variant="small" color={c.inkSoft}>The Digital Vault is not a scope and can never be enabled for AI. Vault documents, file names and metadata are blocked from every AI prompt and context builder.</T>
      </Card>
      <Card style={{ gap: spacing.sm }}>
        <T variant="label" color={c.inkSoft}>AI WRITE ACTIONS (CONFIRMATION REQUIRED)</T>
        <T variant="caption" color={c.inkMuted}>AI can only propose these actions. Nothing is created or changed until you tap Confirm. Proposals expire after 15 minutes.</T>
        <Row gap={6} wrap>{(p.writeAllowlist ?? []).map((a: string) => <Badge key={a} label={a.replace(/_/g, ' ')} tone="cyan" />)}</Row>
      </Card>
      <Card style={{ gap: spacing.sm }}>
        <Row gap={spacing.sm}><Ionicons name="information-circle-outline" size={20} color={c.inkSoft} /><T variant="small" color={c.inkSoft} style={{ flex: 1 }}>AI responses can be wrong. Verify important financial, health or legal details. LifePilot never gives medical or legal advice.</T></Row>
      </Card>
      <ErrorNote message={error} />
      <Button title="Save AI preferences" icon="checkmark-circle-outline" loading={saving} onPress={() => void save()} size="lg" />
      <Button title="Back to AI assistant" variant="secondary" icon="arrow-back" onPress={() => router.replace('/assistant')} />
    </Screen>
  );
}
