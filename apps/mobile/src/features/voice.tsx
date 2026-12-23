import React, { useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { Alert } from '../lib/alert';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Speech from 'expo-speech';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { Ionicons } from '@expo/vector-icons';
import { Badge, Button, Card, Chips, ErrorNote, ErrorView, Input, LoadingView, PageHeader, Row, Screen, SectionHeader, T } from '../components/ui';
import { useTheme, radii, spacing } from '../lib/theme';
import { api, errorMessage } from '../lib/api';
import { useAppStore } from '../state/app';
import { today as todayStr } from '../lib/format';

const LOCALES = [{ label: 'English', value: 'en-IN' }, { label: 'हिन्दी', value: 'hi-IN' }, { label: 'தமிழ்', value: 'ta-IN' }, { label: 'తెలుగు', value: 'te-IN' }];
const EXAMPLES = [
  { text: 'Add task Pay electricity bill tomorrow priority high', icon: 'checkbox-outline', label: 'Create a task' },
  { text: 'Spent 250 on lunch', icon: 'cash-outline', label: 'Log an expense' },
  { text: 'Complete task Pay electricity bill', icon: 'checkmark-done-outline', label: 'Complete a task' },
  { text: 'Log habit Drink water', icon: 'flame-outline', label: 'Log a habit' },
  { text: 'Add 2 km to goal Run a 10K', icon: 'trophy-outline', label: 'Update a goal' },
  { text: 'Remind me to call Amma at 18:30', icon: 'alarm-outline', label: 'Set a reminder' },
];
const TTS_WELCOME: Record<string, string> = { 'en-IN': 'Welcome to LifePilot. Tap the microphone, say what you need, review it, then confirm.', 'hi-IN': 'LifePilot में आपका स्वागत है। बोलिए क्या करना है, फिर पुष्टि कीजिए।', 'ta-IN': 'LifePilot-க்கு வரவேற்கிறோம். சொல்லுங்கள், பின்னர் உறுதிப்படுத்துங்கள்.', 'te-IN': 'LifePilot కి స్వాగతం. చెప్పండి, ఆపై నిర్ధారించండి.' };
const SPEECH_LOCALE: Record<string, string> = { 'en-IN': 'en-IN', 'hi-IN': 'hi-IN', 'ta-IN': 'ta-IN', 'te-IN': 'te-IN' };
const INTENT_LABEL: Record<string, string> = { create_task: 'Create a task', create_expense: 'Add a transaction', complete_task: 'Complete a task', log_habit: 'Log a habit', update_goal: 'Update a goal', create_reminder: 'Create a reminder', navigate: 'Open a screen', unknown: 'Not understood' };
const ROUTE_MAP: Record<string, string> = { '/home': '/home', '/tasks': '/tasks', '/habits': '/habits', '/finance': '/money', '/money': '/money', '/goals': '/goals', '/learning': '/learning', '/notes': '/notes', '/vault': '/vault', '/settings': '/settings', '/together': '/together/friends' };

function speak(text: string, locale: string, rate: number) {
  try { Speech.stop(); Speech.speak(text, { language: SPEECH_LOCALE[locale] ?? 'en-IN', rate }); } catch { /* ignore */ }
}

export function VoiceSetupScreen() {
  const router = useRouter(); const { c, shadowSm } = useTheme(); const qc = useQueryClient();
  const prefs = useQuery({ queryKey: ['preferences'], queryFn: () => api.get<{ data: any }>('/preferences') });
  const setting = useAppStore();
  const [locale, setLocale] = useState(setting.locale); const [voiceOn, setVoiceOn] = useState(setting.voiceEnabled); const [loaded, setLoaded] = useState(false); const [saving, setSaving] = useState(false); const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (prefs.data?.data && !loaded) { const p = prefs.data.data; setLocale(p.locale ?? 'en-IN'); setVoiceOn(Boolean(p.voiceEnabled)); setLoaded(true); } }, [prefs.data, loaded]);
  const save = async () => {
    if (!prefs.data?.data) return; setSaving(true); setError(null);
    try { const res = await api.patch<{ data: any }>('/preferences', { locale, voiceEnabled: voiceOn, expectedVersion: prefs.data.data.version }); useAppStore.getState().setFromPreferences(res.data); void qc.invalidateQueries({ queryKey: ['preferences'] }); void qc.invalidateQueries({ queryKey: ['session'] }); router.push('/voice/command'); } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); }
  };
  return (
    <Screen>
      <PageHeader title="Voice setup" subtitle="Hands-free, on your terms" fallback="/more" />
      <Card accent="primary" style={{ alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xl }}>
        <View style={{ width: 92, height: 92, borderRadius: 46, backgroundColor: c.primary, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center', ...shadowSm(5) }}><Ionicons name="mic" size={44} color={c.ink} /></View>
        <T variant="section" center>Say it. Review it. Confirm it.</T>
        <T variant="small" color={c.inkSoft} center style={{ maxWidth: 320 }}>Voice commands turn short spoken requests into tasks, expenses, habit logs, goal updates and reminders. Nothing is saved until you confirm — and your Vault is never part of voice.</T>
        <Button title="Hear a welcome message" icon="volume-high-outline" variant="secondary" size="sm" full={false} onPress={() => speak(TTS_WELCOME[locale] ?? TTS_WELCOME['en-IN'], locale, setting.speechRate)} />
      </Card>
      <Card style={{ gap: spacing.md }}>
        <T variant="section">How it works</T>
        {[{ n: '1', t: 'Turn on voice commands', d: 'Allow LifePilot to interpret commands you type or dictate.' }, { n: '2', t: 'Choose your language', d: 'English plus romanized Hindi, Tamil and Telugu commands are understood.' }, { n: '3', t: 'Review before anything changes', d: 'See the parsed command, fix details, then tap Apply. You can always cancel.' }].map((s) => (
          <Row key={s.n} gap={spacing.md} align="flex-start"><View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: c.cyan, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><T weight="bold">{s.n}</T></View><View style={{ flex: 1 }}><T weight="bold">{s.t}</T><T variant="caption" color={c.inkMuted}>{s.d}</T></View></Row>
        ))}
      </Card>
      <Card style={{ gap: spacing.md }}>
        <View style={{ gap: spacing.sm }}><T variant="label" color={c.inkSoft}>VOICE LANGUAGE</T><Chips options={LOCALES} value={locale} onChange={(v) => setLocale(String(v) as any)} accent="cyan" /></View>
        <Row justify="space-between" gap={spacing.md} style={{ borderTopWidth: 1.5, borderTopColor: c.line + '1C', paddingTop: spacing.md }}><View style={{ flex: 1 }}><T weight="semi">Enable voice commands</T><T variant="caption" color={c.inkMuted}>Off by default. You can turn this off any time.</T></View><Pressable onPress={() => setVoiceOn(!voiceOn)} accessibilityRole="switch" accessibilityLabel="Enable voice commands" accessibilityState={{ checked: voiceOn }} style={{ width: 58, height: 34, borderRadius: 17, borderWidth: 2, borderColor: c.line, backgroundColor: voiceOn ? c.green : c.paperDeep, padding: 2, justifyContent: 'center' }}><View style={{ width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignSelf: voiceOn ? 'flex-end' : 'flex-start' }} /></Pressable></Row>
        <ErrorNote message={error} />
        <Button title={voiceOn ? 'Save & open voice commands' : 'Save voice preferences'} icon="mic-outline" loading={saving} onPress={() => void save()} size="lg" />
        <Button title="Accessibility preferences" variant="secondary" icon="accessibility-outline" onPress={() => router.push('/voice/settings')} />
      </Card>
      <Card accent="cyan"><Row gap={spacing.sm}><Ionicons name="phone-portrait-outline" size={19} color={c.ink} /><T variant="caption" color={c.inkSoft} style={{ flex: 1 }}>{Platform.OS === 'web' ? 'On web, your browser’s speech recognition can capture speech when available. You can also type any command.' : 'For reliable speech capture on every device, use your keyboard’s built-in dictation in the command box. LifePilot speaks prompts with text-to-speech.'}</T></Row></Card>
      <Card accent="yellow" style={{ gap: spacing.sm }}><T weight="bold">Try saying</T>{EXAMPLES.slice(0, 3).map((ex) => <Pressable key={ex.text} onPress={() => router.push({ pathname: '/voice/command', params: { transcript: ex.text } })} style={{ minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}><Ionicons name={ex.icon as any} size={18} color={c.inkSoft} /><T variant="small" style={{ flex: 1 }}>“{ex.text}”</T><Ionicons name="arrow-forward" size={16} color={c.inkMuted} /></Pressable>)}</Card>
    </Screen>
  );
}

export function VoiceCommandScreen() {
  const router = useRouter(); const { c, shadowSm } = useTheme(); const qc = useQueryClient(); const params = useLocalSearchParams<{ transcript?: string }>();
  const prefs = useQuery({ queryKey: ['preferences'], queryFn: () => api.get<{ data: any }>('/preferences') });
  const setting = useAppStore();
  const [transcript, setTranscript] = useState(typeof params.transcript === 'string' ? params.transcript : ''); const [locale, setLocale] = useState(setting.locale);
  const [result, setResult] = useState<any>(null); const [interpreting, setInterpreting] = useState(false); const [applying, setApplying] = useState(false); const [error, setError] = useState<string | null>(null); const [listening, setListening] = useState(false); const [selected, setSelected] = useState<{ id: string; label: string } | null>(null); const [delta, setDelta] = useState(''); const [time, setTime] = useState(''); const [applied, setApplied] = useState<string | null>(null);
  const canListen = Platform.OS === 'web' && typeof (globalThis as any).webkitSpeechRecognition === 'function';
  const voiceOn = prefs.data?.data?.voiceEnabled ?? setting.voiceEnabled;
  useEffect(() => { if (prefs.data?.data && !loadedLocale.current) { loadedLocale.current = true; setLocale((prefs.data.data.locale as any) ?? setting.locale); } }, [prefs.data]);
  const loadedLocale = React.useRef(false);

  useSpeechRecognitionEvent('start', () => setListening(true));
  useSpeechRecognitionEvent('end', () => setListening(false));
  useSpeechRecognitionEvent('result', (event) => {
    const text = event.results?.[0]?.transcript?.trim();
    if (text) { setTranscript(text); setResult(null); setSelected(null); }
  });
  useSpeechRecognitionEvent('error', (event) => {
    setListening(false);
    setError(event.error === 'not-allowed' ? 'Microphone or speech recognition permission was denied. Enable it in Android settings or type the command.' : 'Could not capture speech. Check microphone permission or type your command.');
  });

  const listen = async () => {
    if (Platform.OS === 'web') {
      if (!canListen) {
        Alert.alert('Speech capture', 'Your browser does not support speech recognition. Type or use your keyboard dictation instead.');
        return;
      }
      try {
        const SR = (globalThis as any).webkitSpeechRecognition;
        const rec = new SR();
        rec.lang = SPEECH_LOCALE[locale] ?? 'en-IN';
        rec.interimResults = false;
        rec.maxAlternatives = 1;
        rec.onstart = () => setListening(true);
        rec.onend = () => setListening(false);
        rec.onerror = () => { setListening(false); setError('Could not capture speech. Check microphone permission or type your command.'); };
        rec.onresult = (ev: any) => {
          const text = ev.results?.[0]?.[0]?.transcript ?? '';
          if (text) { setTranscript(text); setResult(null); setSelected(null); }
        };
        rec.start();
      } catch {
        setError('Speech recognition is not available. Type your command instead.');
      }
      return;
    }

    try {
      if (listening) {
        ExpoSpeechRecognitionModule.stop();
        return;
      }
      const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Microphone permission denied', 'Enable microphone and speech recognition permissions in Android settings, or type the command instead.');
        return;
      }
      const available = await ExpoSpeechRecognitionModule.isRecognitionAvailable();
      if (!available) {
        Alert.alert('Speech recognition unavailable', 'This device does not provide speech recognition. Type the command instead.');
        return;
      }
      const nativeLocale = SPEECH_LOCALE[locale]?.replace('IN', 'IN') ?? 'en-IN';
      ExpoSpeechRecognitionModule.start({
        lang: nativeLocale === 'en-IN' ? 'en-US' : nativeLocale,
        interimResults: true,
        continuous: false,
        maxAlternatives: 1,
        requiresOnDeviceRecognition: false,
      });
    } catch {
      setError('Speech recognition is not available on this device. Type your command instead.');
    }
  };
  const interpret = async (text?: string) => {
    const t = (text ?? transcript).trim();
    if (!t) { setError('Say or type a command first.'); return; }
    if (!voiceOn) { setError('Voice commands are turned off. Enable them in Voice setup first.'); return; }
    setInterpreting(true); setError(null); setApplied(null); setSelected(null); setDelta('');
    try {
      const res = await api.post<{ data: any }>('/voice/interpret', { transcript: t, locale });
      setResult(res.data); setResult((prev: any) => ({ ...res.data, selected }));
      if (res.data.fields?.delta != null) setDelta(String(res.data.fields.delta));
      if (res.data.prompt) speak(res.data.promptLocalized ?? res.data.prompt, locale, setting.speechRate);
    } catch (e) { setError(errorMessage(e)); } finally { setInterpreting(false); }
  };
  useEffect(() => { if (typeof params.transcript === 'string' && params.transcript && prefs.data?.data) { const t = params.transcript; setTranscript(t); void interpret(t); } // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.transcript, prefs.data?.data?.voiceEnabled]);
  const apply = async () => {
    if (!result) return;
    const f = result.fields ?? {}; const mergedMatch = selected ?? (result.matches?.length === 1 ? result.matches[0] : null);
    setApplying(true); setError(null); setApplied(null);
    try {
      if (result.intent === 'navigate') {
        const target = ROUTE_MAP[String(f.route)] ?? '/home';
        router.push(target as never);
        return;
      }
      if (result.intent === 'create_task') {
        if (!f.title || f.needsTitle) throw new Error('Task title is missing. Add more detail and interpret again.');
        await api.post('/tasks', { title: f.title, ...(f.dueOn ? { dueOn: f.dueOn } : {}), ...(f.dueAt ? { dueAt: f.dueAt } : {}), priority: f.priority ?? 'medium' });
        setApplied(`Task “${f.title}” created.`);
      } else if (result.intent === 'create_expense') {
        if (!f.amount || Number(f.amount) <= 0) throw new Error('Amount is missing. Try “spent 250 on lunch”.');
        let categoryId = f.categoryId;
        if (!categoryId) {
          const cats = await api.get<{ data: any[] }>(`/categories?type=${f.type === 'income' ? 'income' : 'expense'}`);
          const match = cats.data.find((x) => x.name.toLowerCase() === String(f.categoryName ?? '').toLowerCase()) ?? cats.data.find((x) => x.name.toLowerCase() === 'other') ?? cats.data[0];
          categoryId = match?.id;
        }
        if (!categoryId) throw new Error('No category is available. Create one in Categories first.');
        await api.post('/transactions', { type: f.type === 'income' ? 'income' : 'expense', amount: Number(f.amount), categoryId, occurredOn: f.occurredOn ?? todayStr(), note: f.note ?? null });
        setApplied(`${f.type === 'income' ? 'Income' : 'Expense'} of ₹${Number(f.amount).toFixed(2)} saved under ${f.categoryName ?? 'category'}.`);
      } else if (result.intent === 'complete_task') {
        const taskId = selected?.id ?? f.taskId ?? (mergedMatch && !f.needsClarification ? mergedMatch.id : null);
        if (!taskId) throw new Error('Choose which task to complete from the matches below.');
        const task = await api.get<{ data: any }>(`/tasks/${taskId}`);
        await api.patch(`/tasks/${taskId}`, { status: 'completed', expectedVersion: task.data.version });
        setApplied(`Task “${selected?.label ?? f.title ?? task.data.title}” marked complete.`);
      } else if (result.intent === 'log_habit') {
        const habitId = selected?.id ?? f.habitId ?? (mergedMatch && !f.needsClarification ? mergedMatch.id : null);
        if (!habitId) throw new Error('Choose which habit to log from the matches below.');
        const habit = await api.get<{ data: any }>(`/habits/${habitId}`);
        const value = Number(f.value ?? habit.data.currentTarget ?? 1);
        await api.put(`/habit-logs/${habitId}/${f.date ?? todayStr()}`, { value });
        setApplied(`Habit “${selected?.label ?? f.name ?? habit.data.name}” logged for today.`);
      } else if (result.intent === 'update_goal') {
        const goalId = selected?.id ?? f.goalId ?? (mergedMatch && !f.needsClarification ? mergedMatch.id : null);
        const amount = Number(delta || f.delta);
        if (!goalId) throw new Error('Choose which goal to update from the matches below.');
        if (!Number.isFinite(amount) || amount === 0) throw new Error('Enter a non-zero amount to add to the goal.');
        await api.post(`/goals/${goalId}/logs`, { delta: amount, occurredOn: f.date ?? todayStr(), note: 'Added by voice command' });
        setApplied(`Added ${amount} to “${selected?.label ?? f.title ?? 'your goal'}”.`);
      } else if (result.intent === 'create_reminder') {
        if (!f.title) throw new Error('Reminder title is missing.');
        if (f.needsTime || !f.scheduledAt) throw new Error('Time is missing. Add a detail like “Remind me to call Amma at 18:30” and interpret again.');
        await api.post('/reminders', { title: f.title, scheduledAt: f.scheduledAt, timezone: f.timezone ?? 'Asia/Kolkata', recurrence: null, enabled: true });
        setApplied(`Reminder “${f.title}” set for ${f.date ?? ''} ${f.time ?? ''}.`);
      } else {
        throw new Error(result.prompt || 'That command was not understood. Try a different phrasing.');
      }
      ['dashboard', 'tasks', 'transactions', 'finance-summary', 'habits', 'goals', 'reminders', 'notifications'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] }));
      setResult(null); setTranscript('');
    } catch (e) { setError(e instanceof Error ? e.message : errorMessage(e)); } finally { setApplying(false); }
  };
  const f = result?.fields ?? {}; const matches: Array<{ id: string; label: string }> = result?.matches ?? [];
  const needsChoice = result && matches.length > 0 && (result.intent === 'complete_task' || result.intent === 'log_habit' || result.intent === 'update_goal');
  const tone = result?.intent === 'unknown' ? 'coral' : result?.destructive ? 'coral' : 'green';
  return (
    <Screen>
      <PageHeader title="Voice command" subtitle="Preview first — nothing saves without you" fallback="/more" right={<Pressable onPress={() => router.push('/voice/setup')} accessibilityLabel="Voice setup" style={{ width: 46, height: 46, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.cyan, alignItems: 'center', justifyContent: 'center', ...shadowSm(3) }}><Ionicons name="settings-outline" size={21} color={c.ink} /></Pressable>} />
      {prefs.isLoading ? <LoadingView label="Checking voice settings…" /> : prefs.isError ? <ErrorView message={errorMessage(prefs.error)} onRetry={() => void prefs.refetch()} /> : !voiceOn ? (
        <Card accent="cyan" style={{ gap: spacing.md, alignItems: 'center', paddingVertical: spacing.xl }}>
          <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: c.cyan, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="mic-off-outline" size={34} color={c.ink} /></View>
          <T variant="section" center>Voice commands are off</T>
          <T variant="small" color={c.inkSoft} center>Turn them on in Voice setup to add tasks, log spending, complete tasks and set reminders by speaking or typing a short command.</T>
          <Button title="Open Voice setup" icon="mic-outline" onPress={() => router.push('/voice/setup')} />
        </Card>
      ) : (
        <>
          <Card accent="primary" style={{ gap: spacing.md }}>
            <Row justify="space-between"><T variant="label" color={c.inkSoft}>WHAT DO YOU WANT TO DO?</T><Badge label={LOCALES.find((l) => l.value === locale)?.label ?? 'English'} tone="cyan" /></Row>
            <Row gap={spacing.sm} align="flex-end">
              <View style={{ flex: 1 }}><Input value={transcript} onChangeText={(t) => { setTranscript(t); setResult(null); setApplied(null); }} placeholder="e.g. Spent 250 on lunch" multiline inputStyle={{ minHeight: 74 }} maxLength={1000} accessibilityLabel="Voice command text" /></View>
              <Pressable onPress={listen} accessibilityRole="button" accessibilityLabel={listening ? 'Stop listening' : 'Start voice capture'} style={{ width: 56, height: 56, borderRadius: 28, borderWidth: 2, borderColor: c.line, backgroundColor: listening ? c.coral : c.primary, alignItems: 'center', justifyContent: 'center', ...shadowSm(3) }}><Ionicons name={listening ? 'stop' : 'mic'} size={25} color={listening ? c.white : c.ink} /></Pressable>
            </Row>
            <Chips options={LOCALES} value={locale} onChange={(v) => setLocale(String(v) as any)} accent="cyan" />
            <T variant="caption" color={c.inkMuted}>{Platform.OS === 'web' ? (canListen ? 'Tap the microphone to capture speech, or type your command.' : 'Type your command, or use your keyboard dictation.') : 'Tap the text box and use your keyboard’s microphone/dictation key, or type your command.'}</T>
            <Row gap={spacing.sm}><Button title={interpreting ? 'Understanding…' : 'Interpret command'} icon="sparkles-outline" loading={interpreting} onPress={() => void interpret()} style={{ flex: 1 }} /><Button title="Clear" variant="secondary" full={false} onPress={() => { setTranscript(''); setResult(null); setError(null); setApplied(null); setSelected(null); }} /></Row>
          </Card>
          <ErrorNote message={error} />
          {applied ? <Card accent="green" style={{ backgroundColor: c.green + '2C', gap: spacing.sm }}><Row gap={spacing.sm}><Ionicons name="checkmark-circle" size={24} color={c.ink} /><View style={{ flex: 1 }}><T weight="bold">Done — command applied</T><T variant="small" color={c.inkSoft}>{applied}</T></View></Row><Row gap={spacing.sm}><Button title="Repeat another" variant="secondary" size="sm" style={{ flex: 1 }} onPress={() => { setApplied(null); setTranscript(''); }} /><Button title="Go back" variant="secondary" size="sm" style={{ flex: 1 }} icon="arrow-back" onPress={() => router.back()} /></Row></Card> : null}
          {result ? (
            <Card accent={tone as any} style={{ gap: spacing.md }}>
              <Row justify="space-between" gap={spacing.sm}><View style={{ flex: 1 }}><T variant="label" color={c.inkSoft}>I HEARD</T><T variant="subtitle" weight="bold">“{result.transcript}”</T></View><Badge label={`${Math.round((result.confidence ?? 0) * 100)}% sure`} tone={tone as any} /></Row>
              <Row gap={spacing.sm} wrap><Badge label={INTENT_LABEL[result.intent] ?? result.intent} tone={tone as any} icon="flash-outline" /><Badge label="Preview only" tone="yellow" /></Row>
              <View style={{ backgroundColor: c.paper, borderWidth: 2, borderColor: c.line, borderRadius: radii.button, padding: spacing.md, gap: 6 }}>
                <T weight="semi">{result.prompt}</T>
                {result.promptLocalized && result.promptLocalized !== result.prompt ? <T variant="small" color={c.inkSoft}>{result.promptLocalized}</T> : null}
                <Button title="Read aloud" icon="volume-high-outline" variant="ghost" size="sm" full={false} onPress={() => speak(result.promptLocalized ?? result.prompt, locale, setting.speechRate)} />
              </View>
              {Object.keys(f).length > 0 && !f.needsTitle && !f.needsTime ? (
                <View style={{ gap: 4 }}>
                  <T variant="label" color={c.inkSoft}>PARSED DETAILS</T>
                  {Object.entries(f).filter(([k, v]) => v !== null && v !== undefined && v !== '' && !['needsTitle', 'needsClarification'].includes(k)).map(([k, v]) => <Row key={k} justify="space-between" gap={spacing.sm}><T variant="caption" color={c.inkMuted}>{k.replace(/([A-Z])/g, ' $1').replace(/^./, (x) => x.toUpperCase())}</T><T variant="small" weight="semi" style={{ flex: 1, textAlign: 'right' }} numberOfLines={2}>{String(v)}</T></Row>)}
                </View>
              ) : null}
              {needsChoice ? (
                <View style={{ gap: spacing.sm }}><T variant="label" color={c.inkSoft}>{f.needsClarification ? 'MATCHES — CHOOSE ONE' : 'MATCHED ITEM'}</T><View style={{ gap: 6 }}>{matches.map((m) => { const active = (selected?.id ?? f.taskId ?? f.habitId ?? f.goalId) === m.id; return (
                  <Pressable key={m.id} onPress={() => { setSelected(m); if (result.intent === 'update_goal' && !delta && f.amount) setDelta(String(f.amount)); }} accessibilityRole="radio" accessibilityState={{ selected: active }} style={{ minHeight: 44, paddingHorizontal: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: radii.button, borderWidth: 2, borderColor: c.line, backgroundColor: active ? c.primary : c.cream }}><Ionicons name={active ? 'radio-button-on' : 'radio-button-off'} size={19} color={c.ink} /><T variant="small" weight="semi" style={{ flex: 1 }}>{m.label}</T></Pressable>
                ); })}</View></View>
              ) : null}
              {result.intent === 'update_goal' ? <Input label="Amount to add to goal" value={delta} onChangeText={setDelta} keyboardType="numbers-and-punctuation" placeholder="e.g. 2" icon="add-circle-outline" hint={f.unit ? `Unit: ${f.unit}. Negative numbers correct a mistake.` : 'Use a negative number to correct a mistake.'} /> : null}
              {result.intent === 'unknown' || f.needsTitle || f.needsTime ? <Input label="Add more detail" value={time} onChangeText={setTime} placeholder={f.needsTime ? 'e.g. at 18:30' : 'e.g. Pay rent tomorrow'} hint="We’ll combine this with your command and interpret again." /> : null}
              {f.needsTitle || f.needsTime || result.intent === 'unknown' ? <Button title="Interpret with extra detail" icon="refresh-outline" variant="secondary" loading={interpreting} onPress={() => { const combined = [result.transcript, time.trim()].filter(Boolean).join(' '); setTranscript(combined); void interpret(combined); }} /> : null}
              {result.intent !== 'unknown' && !f.needsTitle && !f.needsTime ? <Button title={applying ? 'Applying…' : result.intent === 'navigate' ? 'Open screen' : 'Confirm & apply'} icon={result.intent === 'navigate' ? 'arrow-forward' : 'checkmark-circle-outline'} loading={applying} onPress={() => void apply()} size="lg" /> : null}
              <Button title="Cancel — nothing saved" variant="secondary" onPress={() => { setResult(null); setError(null); }} />
              <T variant="caption" color={c.inkMuted}>{result.note ?? 'Preview only. Nothing was saved. Confirm in the app to apply this command.'}</T>
            </Card>
          ) : null}
          {!result && !applied ? <><SectionHeader title="Try a command" subtitle="Tap an example to fill the box" /><View style={{ gap: spacing.sm }}>{EXAMPLES.map((ex) => <Card key={ex.text} onPress={() => { setTranscript(ex.text); setResult(null); setError(null); setApplied(null); setSelected(null); }} style={{ paddingVertical: spacing.md }}><Row gap={spacing.md}><View style={{ width: 38, height: 38, borderRadius: 10, backgroundColor: c.paper, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={ex.icon as any} size={18} color={c.ink} /></View><View style={{ flex: 1 }}><T variant="caption" color={c.inkMuted}>{ex.label}</T><T variant="small" weight="semi">“{ex.text}”</T></View><Ionicons name="arrow-forward" size={16} color={c.inkMuted} /></Row></Card>)}</View></> : null}
          <Card accent="cyan"><Row gap={spacing.sm}><Ionicons name="shield-checkmark-outline" size={19} color={c.ink} /><T variant="caption" color={c.inkSoft} style={{ flex: 1 }}>Voice interpretation only reads the modules needed to match a task, habit, goal or category. Your Digital Vault is never searched, read or modified by voice commands.</T></Row></Card>
        </>
      )}
    </Screen>
  );
}

export function VoiceSettingsScreen() {
  const router = useRouter(); const { c } = useTheme(); const qc = useQueryClient();
  const prefs = useQuery({ queryKey: ['preferences'], queryFn: () => api.get<{ data: any }>('/preferences') });
  const [locale, setLocale] = useState('en-IN'); const [readAloud, setReadAloud] = useState(true); const [speechRate, setSpeechRate] = useState(1); const [textScale, setTextScale] = useState(1); const [simplified, setSimplified] = useState(false); const [voiceOn, setVoiceOn] = useState(false); const [loaded, setLoaded] = useState(false); const [saving, setSaving] = useState(false); const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (prefs.data?.data && !loaded) { const p = prefs.data.data; setLocale(p.locale ?? 'en-IN'); setReadAloud(p.readAloud !== false); setSpeechRate(Number(p.speechRate ?? 1)); setTextScale(Number(p.textScale ?? 1)); setSimplified(Boolean(p.simplifiedMode)); setVoiceOn(Boolean(p.voiceEnabled)); setLoaded(true); } }, [prefs.data, loaded]);
  const patch = (value: Record<string, unknown>) => useAppStore.getState().setFromPreferences(value);
  const save = async () => {
    if (!prefs.data?.data) return; setSaving(true); setError(null);
    try { const res = await api.patch<{ data: any }>('/preferences', { locale, readAloud, speechRate, textScale, simplifiedMode: simplified, voiceEnabled: voiceOn, expectedVersion: prefs.data.data.version }); useAppStore.getState().setFromPreferences(res.data); void qc.invalidateQueries({ queryKey: ['preferences'] }); void qc.invalidateQueries({ queryKey: ['session'] }); Alert.alert('Saved', 'Accessibility preferences updated.'); router.back(); } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); }
  };
  return (
    <Screen>
      <PageHeader title="Accessibility" subtitle="Voice, reading and text comfort" fallback="/settings" />
      {prefs.isLoading ? <LoadingView /> : prefs.isError ? <ErrorView message={errorMessage(prefs.error)} onRetry={() => void prefs.refetch()} /> : (
        <>
          <Card accent="primary" style={{ gap: spacing.md }}>
            <T variant="section">Language</T>
            <Chips options={LOCALES} value={locale} onChange={(v) => { const next = String(v); setLocale(next); patch({ locale: next }); }} accent="cyan" />
            <T variant="caption" color={c.inkMuted}>Changes interface labels where translations are available and controls voice interpretation and read-aloud language.</T>
          </Card>
          <Card accent="blue" style={{ gap: spacing.xs }}>
            <T variant="section" style={{ marginBottom: 4 }}>Reading & voice</T>
            <Row justify="space-between" gap={spacing.md} style={{ paddingVertical: spacing.sm }}><View style={{ flex: 1 }}><T weight="semi">Read aloud buttons</T><T variant="caption" color={c.inkMuted}>Allow briefing and voice screens to speak prompts.</T></View><Pressable onPress={() => { const n = !readAloud; setReadAloud(n); patch({ readAloud: n }); }} accessibilityRole="switch" accessibilityLabel="Read aloud" accessibilityState={{ checked: readAloud }} style={{ width: 58, height: 34, borderRadius: 17, borderWidth: 2, borderColor: c.line, backgroundColor: readAloud ? c.green : c.paperDeep, padding: 2, justifyContent: 'center' }}><View style={{ width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignSelf: readAloud ? 'flex-end' : 'flex-start' }} /></Pressable></Row>
            <T variant="label" color={c.inkSoft}>SPEECH RATE</T>
            <Chips options={[{ label: 'Slow · 0.75×', value: '0.75' }, { label: 'Normal · 1×', value: '1' }, { label: 'Fast · 1.25×', value: '1.25' }, { label: 'Faster · 1.5×', value: '1.5' }]} value={String(speechRate)} onChange={(v) => { const n = Number(v); setSpeechRate(n); patch({ speechRate: n }); }} accent="blue" />
            <Button title="Test voice" icon="volume-high-outline" variant="secondary" size="sm" full={false} onPress={() => speak(TTS_WELCOME[locale] ?? TTS_WELCOME['en-IN'], locale, speechRate)} />
            <Row justify="space-between" gap={spacing.md} style={{ paddingVertical: spacing.sm, borderTopWidth: 1.5, borderTopColor: c.line + '1C' }}><View style={{ flex: 1 }}><T weight="semi">Voice commands</T><T variant="caption" color={c.inkMuted}>Enable spoken/typed commands preview.</T></View><Pressable onPress={() => { const n = !voiceOn; setVoiceOn(n); patch({ voiceEnabled: n }); }} accessibilityRole="switch" accessibilityLabel="Voice commands" accessibilityState={{ checked: voiceOn }} style={{ width: 58, height: 34, borderRadius: 17, borderWidth: 2, borderColor: c.line, backgroundColor: voiceOn ? c.green : c.paperDeep, padding: 2, justifyContent: 'center' }}><View style={{ width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignSelf: voiceOn ? 'flex-end' : 'flex-start' }} /></Pressable></Row>
          </Card>
          <Card accent="cyan" style={{ gap: spacing.md }}>
            <T variant="section">Text size</T>
            <T variant="caption" color={c.inkMuted}>Applies across the app immediately. Preview text below.</T>
            <Chips options={[{ label: 'Default', value: '1' }, { label: 'Large', value: '1.15' }, { label: 'Larger', value: '1.3' }, { label: 'Largest', value: '1.5' }]} value={String(textScale)} onChange={(v) => { const n = Number(v); setTextScale(n); patch({ textScale: n }); }} accent="cyan" />
            <View style={{ backgroundColor: c.paper, borderWidth: 2, borderColor: c.line, borderRadius: radii.button, padding: spacing.md }}><T style={{ fontSize: 16 * textScale, lineHeight: 22 * textScale }}>LifePilot helps you plan tasks, money, habits and goals calmly.</T></View>
            <Row justify="space-between" gap={spacing.md} style={{ borderTopWidth: 1.5, borderTopColor: c.line + '1C', paddingTop: spacing.md }}><View style={{ flex: 1 }}><T weight="semi">Simplified mode</T><T variant="caption" color={c.inkMuted}>Shorten helper text and reduce visual extras where available for easier focus.</T></View><Pressable onPress={() => { const n = !simplified; setSimplified(n); patch({ simplifiedMode: n }); }} accessibilityRole="switch" accessibilityLabel="Simplified mode" accessibilityState={{ checked: simplified }} style={{ width: 58, height: 34, borderRadius: 17, borderWidth: 2, borderColor: c.line, backgroundColor: simplified ? c.green : c.paperDeep, padding: 2, justifyContent: 'center' }}><View style={{ width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignSelf: simplified ? 'flex-end' : 'flex-start' }} /></Pressable></Row>
          </Card>
          <Card accent="yellow" style={{ gap: spacing.sm }}><Row gap={spacing.sm}><Ionicons name="accessibility-outline" size={22} color={c.ink} /><View style={{ flex: 1 }}><T weight="bold">Accessibility commitments</T><T variant="caption" color={c.inkMuted}>Every interactive control has a label, a minimum 48dp touch target where practical, strong ink contrast and text resizing up to 150%.</T></View></Row><T variant="small" color={c.inkSoft}>For the best experience, keep system screen reader and font settings enabled. LifePilot works with TalkBack and VoiceOver labels.</T></Card>
          <ErrorNote message={error} />
          <Button title="Save accessibility preferences" icon="checkmark-circle-outline" loading={saving} onPress={() => void save()} size="lg" />
          {locale !== 'en-IN' ? <T variant="caption" color={c.inkMuted} center>Some interface text is in English; localized voice prompts and supported language labels are shown.</T> : null}
        </>
      )}
    </Screen>
  );
}
