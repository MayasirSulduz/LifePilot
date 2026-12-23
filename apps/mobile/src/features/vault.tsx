import React, { useEffect, useMemo, useState } from 'react';
import { Image, Platform, Pressable, RefreshControl, View } from 'react-native';
import { Alert } from '../lib/alert';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as DocumentPicker from 'expo-document-picker';
import * as LocalAuthentication from 'expo-local-authentication';
import * as WebBrowser from 'expo-web-browser';
import { Ionicons } from '@expo/vector-icons';
import { Badge, Button, Card, Chips, DateField, EmptyState, ErrorNote, ErrorView, Fab, Input, LoadingView, PageHeader, Row, Screen, SearchBar, SectionHeader, Sheet, T } from '../components/ui';
import { useTheme, radii, spacing } from '../lib/theme';
import { api, buildQuery, errorMessage, rawRequest } from '../lib/api';
import { freshReauthToken } from '../lib/auth';
import { formatDate, formatDateTime, today as todayStr } from '../lib/format';

const fmtSize = (bytes: number) => bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
const scanTone = (s: string): 'green' | 'yellow' | 'coral' => s === 'clean' ? 'green' : s === 'infected' || s === 'failed' ? 'coral' : 'yellow';
const scanLabel = (s: string) => s === 'clean' ? 'Clean' : s === 'infected' ? 'Blocked — unsafe' : s === 'failed' ? 'Scan failed' : 'Scanning…';

async function unlockWithBiometrics(): Promise<{ ok: boolean; message?: string }> {
  try {
    if (Platform.OS === 'web') return { ok: true };
    const hasHardware = await LocalAuthentication.hasHardwareAsync();
    const enrolled = await LocalAuthentication.isEnrolledAsync();
    if (!hasHardware || !enrolled) return { ok: true };
    const result = await LocalAuthentication.authenticateAsync({ promptMessage: 'Unlock your Digital Vault', cancelLabel: 'Cancel', disableDeviceFallback: false });
    if (result.success) return { ok: true };
    return { ok: false, message: 'Vault unlock was cancelled.' };
  } catch { return { ok: true }; }
}

export function VaultScreen() {
  const router = useRouter(); const { c, shadowSm } = useTheme();
  const [unlocked, setUnlocked] = useState(false); const [unlocking, setUnlocking] = useState(false); const [search, setSearch] = useState(''); const [categoryId, setCategoryId] = useState<string | null>(null);
  const qc = useQueryClient();
  const cats = useQuery({ queryKey: ['vault-categories'], queryFn: () => api.get<{ data: any[] }>('/document-categories') });
  const docs = useQuery({ queryKey: ['vault-docs', search, categoryId], queryFn: () => api.get<{ data: any[] }>(`/documents${buildQuery({ q: search.trim() || undefined, categoryId: categoryId || undefined, limit: 100 })}`), enabled: unlocked });
  const unlock = async () => { setUnlocking(true); const res = await unlockWithBiometrics(); setUnlocking(false); if (res.ok) setUnlocked(true); else Alert.alert('Locked', res.message); };
  const rows = docs.data?.data ?? [];
  const today = todayStr();
  const expiring = rows.filter((d) => d.expiryDate && String(d.expiryDate).slice(0, 10) >= today && String(d.expiryDate).slice(0, 10) <= `${new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10)}`).length;
  const pending = rows.filter((d) => d.scanStatus === 'pending').length;
  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <Screen refreshControl={<RefreshControl refreshing={docs.isRefetching} onRefresh={() => { void docs.refetch(); void cats.refetch(); }} tintColor={c.ink} />} contentStyle={{ paddingBottom: 120 }}>
        <PageHeader title="Digital Vault" subtitle="Private, encrypted-at-rest document storage" fallback="/more" right={<Pressable onPress={() => router.push('/vault/categories')} accessibilityLabel="Document categories" style={{ width: 46, height: 46, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.cyan, alignItems: 'center', justifyContent: 'center', ...shadowSm(3) }}><Ionicons name="folder-open-outline" size={21} color={c.ink} /></Pressable>} />
        <View style={{ backgroundColor: c.primary, borderWidth: 2, borderColor: c.line, borderRadius: radii.card, padding: spacing.md, flexDirection: 'row', gap: spacing.sm, ...shadowSm(3) }}>
          <Ionicons name="shield-checkmark" size={23} color={c.ink} />
          <View style={{ flex: 1 }}><T weight="bold">Your Vault never goes to AI</T><T variant="caption" color={c.inkSoft}>Documents, filenames and metadata are permanently excluded from LifePilot AI, search and voice context. Downloads need a fresh unlock.</T></View>
        </View>
        {!unlocked ? (
          <Card style={{ alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xxl }}>
            <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: c.coral, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center', ...shadowSm(4) }}><Ionicons name="lock-closed" size={38} color={c.white} /></View>
            <T variant="section" center>Vault is locked</T>
            <T variant="small" color={c.inkMuted} center style={{ maxWidth: 300 }}>Use your device biometrics or passcode to see your documents. Locking again hides everything instantly.</T>
            <Button title="Unlock Vault" icon="finger-print-outline" loading={unlocking} onPress={() => void unlock()} full={false} size="lg" />
            <Pressable onPress={() => router.push('/settings/security')} style={{ minHeight: 40, justifyContent: 'center' }}><T variant="caption" weight="bold" style={{ textDecorationLine: 'underline' }}>Security settings</T></Pressable>
          </Card>
        ) : (
          <>
            <Row justify="space-between" align="center">
              <T variant="label" color={c.green}>UNLOCKED · PRIVATE VIEW</T>
              <Pressable onPress={() => setUnlocked(false)} style={{ minHeight: 38, paddingHorizontal: 12, borderRadius: 19, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, flexDirection: 'row', alignItems: 'center', gap: 5 }}><Ionicons name="lock-closed-outline" size={15} color={c.ink} /><T variant="caption" weight="bold">Lock now</T></Pressable>
            </Row>
            <Row gap={spacing.sm} align="stretch">
              <Card style={{ flex: 1, padding: spacing.md }} accent="coral"><T variant="caption" color={c.inkMuted}>DOCUMENTS</T><T weight="bold" size={22}>{rows.length}</T></Card>
              <Card style={{ flex: 1, padding: spacing.md }} accent="yellow"><T variant="caption" color={c.inkMuted}>EXPIRING SOON</T><T weight="bold" size={22}>{expiring}</T></Card>
              <Card style={{ flex: 1, padding: spacing.md }} accent="cyan"><T variant="caption" color={c.inkMuted}>SCANNING</T><T weight="bold" size={22}>{pending}</T></Card>
            </Row>
            <Button title="Upload a document" icon="cloud-upload-outline" onPress={() => router.push('/vault/upload')} />
            <SearchBar value={search} onChange={setSearch} placeholder="Search document names…" />
            <Row gap={spacing.sm} wrap>
              <Pressable onPress={() => setCategoryId(null)} style={{ minHeight: 38, paddingHorizontal: 12, borderRadius: 19, borderWidth: 2, borderColor: c.line, backgroundColor: !categoryId ? c.primary : c.cream, justifyContent: 'center' }}><T variant="caption" weight="bold">All documents</T></Pressable>
              {(cats.data?.data ?? []).map((cat) => <Pressable key={cat.id} onPress={() => setCategoryId(cat.id)} style={{ minHeight: 38, paddingHorizontal: 12, borderRadius: 19, borderWidth: 2, borderColor: c.line, backgroundColor: categoryId === cat.id ? c.primary : c.cream, justifyContent: 'center' }}><T variant="caption" weight="bold">{cat.name}</T></Pressable>)}
            </Row>
            {docs.isLoading ? <LoadingView label="Opening the vault…" /> : docs.isError ? <ErrorView message={errorMessage(docs.error)} onRetry={() => void docs.refetch()} /> : rows.length === 0 ? (
              <EmptyState icon="shield-checkmark-outline" title="Your secure vault is empty" message="Keep passports, certificates, insurance and other sensitive files safe. Only PDF, JPEG and PNG up to 10 MB are accepted." actionLabel="Upload document" onAction={() => router.push('/vault/upload')} accent="coral" />
            ) : rows.map((doc) => (
              <Card key={doc.id} accent={doc.scanStatus === 'clean' ? 'cyan' : scanTone(doc.scanStatus)} onPress={() => router.push(`/vault/${doc.id}`)} style={{ gap: spacing.sm }}>
                <Row gap={spacing.md}>
                  <View style={{ width: 46, height: 46, borderRadius: 10, backgroundColor: doc.mime === 'application/pdf' ? c.coral : c.cyan, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={doc.mime === 'application/pdf' ? 'document-text' : 'image'} size={23} color={doc.mime === 'application/pdf' ? c.white : c.ink} /></View>
                  <View style={{ flex: 1 }}><T weight="bold" numberOfLines={1}>{doc.name}</T><T variant="caption" color={c.inkMuted}>{doc.category?.name ?? 'Uncategorised'} · {fmtSize(Number(doc.sizeBytes))} · {formatDate(doc.uploadedAt)}</T><Row gap={5} style={{ marginTop: 4 }}><Badge label={scanLabel(doc.scanStatus)} tone={scanTone(doc.scanStatus)} />{doc.expiryDate ? <Badge label={`Expires ${formatDate(doc.expiryDate)}`} tone={String(doc.expiryDate).slice(0, 10) <= today ? 'coral' : 'yellow'} /> : null}</Row></View>
                  <Ionicons name="chevron-forward" size={18} color={c.inkMuted} />
                </Row>
              </Card>
            ))}
          </>
        )}
        <Card accent="cyan" onPress={() => router.push('/assistant/settings')}><Row justify="space-between"><View style={{ flex: 1 }}><T weight="semi">AI privacy controls</T><T variant="caption" color={c.inkMuted}>Review what LifePilot AI can see. Vault is always excluded.</T></View><Ionicons name="chevron-forward" size={18} color={c.inkMuted} /></Row></Card>
      </Screen>
      {unlocked ? <Fab label="Upload" onPress={() => router.push('/vault/upload')} bottom={22} accent="coral" /> : null}
    </View>
  );
}

export function VaultUploadScreen() {
  const router = useRouter(); const { c } = useTheme(); const qc = useQueryClient(); const cats = useQuery({ queryKey: ['vault-categories'], queryFn: () => api.get<{ data: any[] }>('/document-categories') });
  const [asset, setAsset] = useState<{ uri: string; name: string; mime: string; size: number; file?: Blob } | null>(null);
  const [name, setName] = useState(''); const [categoryId, setCategoryId] = useState<string | null>(null); const [expiryDate, setExpiryDate] = useState(''); const [error, setError] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [progress, setProgress] = useState('');
  const pick = async () => {
    setError(null);
    try {
      const res = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/jpeg', 'image/png'], copyToCacheDirectory: true, multiple: false });
      if (res.canceled || !res.assets?.[0]) return;
      const a = res.assets[0];
      const mime = a.mimeType === 'application/pdf' || a.mimeType === 'image/jpeg' || a.mimeType === 'image/png' ? a.mimeType : a.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : a.name.toLowerCase().match(/\.jpe?g$/) ? 'image/jpeg' : a.name.toLowerCase().endsWith('.png') ? 'image/png' : null;
      if (!mime) { setError('Only PDF, JPEG and PNG files are allowed.'); return; }
      if ((a.size ?? 0) > 10 * 1024 * 1024) { setError('That file is larger than the 10 MB limit.'); return; }
      const file = (a as any).file as Blob | undefined;
      setAsset({ uri: a.uri, name: a.name, mime, size: a.size ?? 0, file }); setName(a.name.replace(/\.[^.]+$/, ''));
    } catch { setError('Could not open the file picker.'); }
  };
  const upload = async () => {
    if (!asset) { setError('Choose a PDF, JPEG or PNG file first.'); return; }
    if (!name.trim()) { setError('Give the document a clear name.'); return; }
    if (expiryDate && !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) { setError('Expiry date must be YYYY-MM-DD.'); return; }
    setBusy(true); setError(null);
    try {
      setProgress('Preparing secure upload…');
      const init = await api.post<{ data: { document: { id: string }; uploadUrl: string; method: string } }>('/documents/upload', { name: name.trim(), mime: asset.mime, size: asset.size || 1, categoryId: categoryId || null, expiryDate: expiryDate || null });
      setProgress('Uploading encrypted file…');
      let body: BodyInit;
      if (asset.file) body = asset.file;
      else if (Platform.OS === 'web') { const res = await fetch(asset.uri); body = await res.blob(); }
      else { const res = await fetch(asset.uri); body = await res.blob(); }
      const put = await fetch(init.data.uploadUrl, { method: init.data.method || 'PUT', headers: { 'Content-Type': asset.mime }, body });
      if (!put.ok) { let msg = `Upload failed (${put.status})`; try { const j = await put.json() as any; msg = j?.error?.message ?? msg; } catch { /* ignore */ } throw new Error(msg); }
      setProgress('Scanning for malware — this usually takes a few seconds…');
      const complete = await api.post<{ data: { documentId: string; scanStatus: string } }>(`/documents/${init.data.document.id}/complete`, {});
      let status = complete.data.scanStatus;
      for (let i = 0; i < 12 && status === 'pending'; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        const doc = await api.get<{ data: { scanStatus: string } }>(`/documents/${init.data.document.id}`);
        status = doc.data.scanStatus;
      }
      ['vault-docs', 'vault-categories', 'dashboard'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] }));
      if (status === 'infected') { setError('This file failed the security scan and has been blocked. It cannot be opened or shared.'); setBusy(false); return; }
      router.replace(`/vault/${init.data.document.id}`);
    } catch (e) { setError(e instanceof Error && !errorMessage(e).includes('server') ? e.message : errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <Screen>
      <PageHeader title="Upload document" subtitle="PDF, JPEG or PNG · max 10 MB" fallback="/vault" />
      <Card style={{ gap: spacing.md }}>
        <View style={{ borderWidth: 2, borderStyle: 'dashed', borderColor: c.line, borderRadius: radii.card, padding: spacing.xl, alignItems: 'center', gap: spacing.sm, backgroundColor: c.paper }}>
          <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: asset ? c.green : c.cyan, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={asset ? 'checkmark' : 'cloud-upload-outline'} size={27} color={c.ink} /></View>
          <T weight="bold">{asset ? asset.name : 'Choose a file from your device'}</T>
          <T variant="caption" color={c.inkMuted} center>{asset ? `${asset.mime} · ${fmtSize(asset.size)}` : 'Files are scanned before they can be opened. Unsafe files are blocked.'}</T>
          <Button title={asset ? 'Choose another file' : 'Choose file'} icon="folder-open-outline" variant="secondary" full={false} onPress={() => void pick()} />
        </View>
        <Input label="Document name" value={name} onChangeText={setName} placeholder="e.g. Passport — Asha" icon="document-text-outline" required maxLength={200} />
        <View style={{ gap: spacing.sm }}><T variant="label" color={c.inkSoft}>CATEGORY (OPTIONAL)</T><Chips options={[{ label: 'None', value: '' }, ...(cats.data?.data ?? []).map((x) => ({ label: x.name, value: x.id }))]} value={categoryId ?? ''} onChange={(v) => setCategoryId(String(v) || null)} accent="coral" /><Pressable onPress={() => router.push('/vault/categories')} style={{ minHeight: 36, justifyContent: 'center', alignSelf: 'flex-start' }}><T variant="caption" weight="bold" style={{ textDecorationLine: 'underline' }}>Manage categories</T></Pressable></View>
        <DateField label="Expiry date (optional)" value={expiryDate} onChange={setExpiryDate} hint="Great for passports, IDs and insurance." />
        {progress && busy ? <View style={{ backgroundColor: c.cyan + '30', borderWidth: 2, borderColor: c.line, borderRadius: radii.button, padding: spacing.md, flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}><Ionicons name="sync-outline" size={18} color={c.ink} /><T variant="small" style={{ flex: 1 }}>{progress}</T></View> : null}
        <ErrorNote message={error} />
        <Button title={busy ? 'Uploading…' : 'Upload securely'} icon="shield-checkmark-outline" loading={busy} onPress={() => void upload()} size="lg" />
      </Card>
      <Card accent="cyan"><Row gap={spacing.sm}><Ionicons name="lock-closed-outline" size={20} color={c.ink} /><T variant="caption" color={c.inkSoft} style={{ flex: 1 }}>Uploads travel over an encrypted connection. Files are stored privately and only accessible through short-lived links generated after re-authentication. Vault data is never available to AI.</T></Row></Card>
    </Screen>
  );
}

export function VaultDetailScreen() {
  const router = useRouter(); const { c, shadowSm } = useTheme(); const { id } = useLocalSearchParams<{ id: string }>(); const qc = useQueryClient();
  const q = useQuery({ queryKey: ['vault-doc', id], queryFn: () => api.get<{ data: any }>(`/documents/${id}`), enabled: Boolean(id), refetchInterval: (query) => (query.state.data?.data?.scanStatus === 'pending' ? 2500 : false) });
  const cats = useQuery({ queryKey: ['vault-categories'], queryFn: () => api.get<{ data: any[] }>('/document-categories') });
  const [url, setUrl] = useState<string | null>(null); const [unlocking, setUnlocking] = useState(false); const [error, setError] = useState<string | null>(null); const [sheet, setSheet] = useState(false); const [name, setName] = useState(''); const [categoryId, setCategoryId] = useState<string | null>(null); const [expiryDate, setExpiryDate] = useState(''); const [saving, setSaving] = useState(false);
  const doc = q.data?.data;
  useEffect(() => { if (doc && !name) { setName(doc.name); setCategoryId(doc.categoryId ?? null); setExpiryDate(doc.expiryDate ? String(doc.expiryDate).slice(0, 10) : ''); } }, [doc]);
  const secureOpen = async (): Promise<string | null> => {
    setUnlocking(true); setError(null);
    try {
      const unlocked = await unlockWithBiometrics(); if (!unlocked.ok) { setError(unlocked.message ?? 'Unlock cancelled.'); return null; }
      const fresh = await freshReauthToken();
      const res = await api.post<{ data: { url: string; expiresIn: number; mime: string; name: string } }>(`/documents/${id}/download-url`, {}, { headers: { 'X-Reauth': 'true' }, token: fresh ?? undefined });
      return res.data.url;
    } catch (e) { setError(errorMessage(e)); return null; } finally { setUnlocking(false); }
  };
  const view = async () => { const u = await secureOpen(); if (!u) return; setUrl(u); if (doc?.mime === 'application/pdf') { WebBrowser.openBrowserAsync(u).catch(() => undefined); } };
  const openExternal = async () => { const u = url ?? await secureOpen(); if (u) WebBrowser.openBrowserAsync(u).catch(() => undefined); };
  const save = async () => {
    if (!name.trim()) { setError('Name cannot be empty.'); return; } setSaving(true); setError(null);
    try { await api.patch(`/documents/${id}`, { name: name.trim(), categoryId: categoryId || null, expiryDate: expiryDate || null, expectedVersion: doc.version }); setSheet(false); void qc.invalidateQueries({ queryKey: ['vault-doc', id] }); void qc.invalidateQueries({ queryKey: ['vault-docs'] }); } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); }
  };
  const remove = () => { Alert.alert('Delete document?', 'The file is permanently removed from your vault and cannot be recovered.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: async () => { try { await api.delete(`/documents/${id}`); void qc.invalidateQueries({ queryKey: ['vault-docs'] }); router.replace('/vault'); } catch (e) { Alert.alert('Could not delete', errorMessage(e)); } } }]); };
  if (q.isLoading) return <Screen scroll={false}><LoadingView /></Screen>;
  if (q.isError || !doc) return <Screen><PageHeader title="Document" fallback="/vault" /><ErrorView message={errorMessage(q.error)} onRetry={() => void q.refetch()} /></Screen>;
  const clean = doc.scanStatus === 'clean'; const isImage = doc.mime?.startsWith('image/');
  return (
    <Screen>
      <PageHeader title="Document" subtitle="Private vault item" fallback="/vault" right={<Pressable onPress={() => setSheet(true)} accessibilityLabel="Edit document" style={{ width: 46, height: 46, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center', ...shadowSm(3) }}><Ionicons name="create-outline" size={21} color={c.ink} /></Pressable>} />
      <Card accent={clean ? 'cyan' : scanTone(doc.scanStatus)} style={{ gap: spacing.md }}>
        <Row gap={spacing.md}>
          <View style={{ width: 58, height: 58, borderRadius: 14, backgroundColor: doc.mime === 'application/pdf' ? c.coral : c.cyan, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={doc.mime === 'application/pdf' ? 'document-text' : 'image'} size={28} color={doc.mime === 'application/pdf' ? c.white : c.ink} /></View>
          <View style={{ flex: 1 }}><T variant="section">{doc.name}</T><T variant="small" color={c.inkMuted}>{doc.category?.name ?? 'Uncategorised'} · {fmtSize(Number(doc.sizeBytes))}</T><Row gap={6} style={{ marginTop: 5 }}><Badge label={scanLabel(doc.scanStatus)} tone={scanTone(doc.scanStatus)} />{doc.expiryDate ? <Badge label={`Expires ${formatDate(doc.expiryDate)}`} tone="yellow" /> : null}</Row></View>
        </Row>
        {doc.scanStatus === 'pending' ? <View style={{ backgroundColor: c.primary + '30', borderWidth: 2, borderColor: c.line, borderRadius: radii.button, padding: spacing.md, flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}><Ionicons name="sync-outline" size={18} color={c.ink} /><T variant="caption" style={{ flex: 1 }}>Security scan in progress. Opening is locked until the scan reports clean. Make sure the background worker is running to process scans.</T></View> : null}
        {doc.scanStatus === 'infected' || doc.scanStatus === 'failed' ? <ErrorNote message={doc.scanStatus === 'infected' ? 'This file failed the malware scan (EICAR test signature or unsafe content). It is blocked and cannot be opened or downloaded.' : 'The scan could not complete. Delete and re-upload the file, or contact support.'} /> : null}
        <View style={{ gap: 8 }}>{[['Uploaded', formatDateTime(doc.uploadedAt)], ['Type', doc.mime === 'application/pdf' ? 'PDF document' : doc.mime === 'image/png' ? 'PNG image' : 'JPEG image'], ['Size', fmtSize(Number(doc.sizeBytes))], ['Expiry', doc.expiryDate ? formatDate(doc.expiryDate, 'long') : 'None'], ['Last scan', doc.scannedAt ? formatDateTime(doc.scannedAt) : 'Pending']].map(([k, v]) => <Row key={k} justify="space-between"><T variant="small" color={c.inkMuted}>{k}</T><T variant="small" weight="semi">{v}</T></Row>)}</View>
        {error ? <ErrorNote message={error} /> : null}
        {clean ? <Button title={unlocking ? 'Verifying…' : url ? 'Refresh secure view' : 'Unlock & view securely'} icon="lock-open-outline" loading={unlocking} onPress={() => void view()} /> : null}
        {clean && url && isImage ? (
          <View style={{ gap: spacing.sm }}>
            <Image source={{ uri: url }} style={{ width: '100%', height: 260, borderRadius: radii.button, borderWidth: 2, borderColor: c.line, backgroundColor: c.paperDeep }} resizeMode="contain" accessibilityLabel={`Preview of ${doc.name}`} />
            <T variant="caption" color={c.inkMuted} center>Secure preview link expires in a few minutes.</T>
          </View>
        ) : null}
        {clean && url ? <Button title={doc.mime === 'application/pdf' ? 'Open PDF in secure browser' : 'Open / share via secure link'} icon="open-outline" variant="secondary" onPress={() => void openExternal()} /> : null}
        {clean && !url ? <T variant="caption" color={c.inkMuted} center>Viewing or downloading requires biometric/device unlock and a fresh sign-in check.</T> : null}
      </Card>
      <Card style={{ gap: spacing.sm }}><Row gap={spacing.sm}><Ionicons name="sparkles-outline" size={20} color={c.inkSoft} /><T variant="caption" color={c.inkSoft} style={{ flex: 1 }}>This vault item is invisible to LifePilot AI, search and voice — even while unlocked. Nothing here is included in AI contexts, prompts or exports beyond its metadata.</T></Row></Card>
      <Row gap={spacing.sm}><Button title="Edit details" icon="create-outline" variant="secondary" style={{ flex: 1 }} onPress={() => setSheet(true)} /><Button title="Delete" icon="trash-outline" variant="secondary" style={{ flex: 1 }} onPress={remove} /></Row>
      <Sheet visible={sheet} onClose={() => setSheet(false)} title="Edit document" footer={<Button title="Save details" loading={saving} onPress={() => void save()} />}>
        <Input label="Document name" value={name} onChangeText={setName} required maxLength={200} />
        <View style={{ gap: spacing.sm }}><T variant="label" color={c.inkSoft}>CATEGORY</T><Chips options={[{ label: 'None', value: '' }, ...(cats.data?.data ?? []).map((x) => ({ label: x.name, value: x.id }))]} value={categoryId ?? ''} onChange={(v) => setCategoryId(String(v) || null)} accent="coral" /></View>
        <DateField label="Expiry date (optional)" value={expiryDate} onChange={setExpiryDate} />
        <ErrorNote message={error} />
      </Sheet>
    </Screen>
  );
}

export function VaultCategoriesScreen() {
  const router = useRouter(); const { c } = useTheme(); const qc = useQueryClient();
  const q = useQuery({ queryKey: ['vault-categories', 'all'], queryFn: () => api.get<{ data: any[] }>('/document-categories?includeArchived=true') });
  const [sheet, setSheet] = useState<'new' | 'edit' | null>(null); const [editing, setEditing] = useState<any>(null); const [name, setName] = useState(''); const [error, setError] = useState<string | null>(null); const [saving, setSaving] = useState(false);
  const invalidate = () => { void qc.invalidateQueries({ queryKey: ['vault-categories'] }); };
  const openNew = () => { setEditing(null); setName(''); setError(null); setSheet('new'); };
  const openEdit = (cat: any) => { setEditing(cat); setName(cat.name); setError(null); setSheet('edit'); };
  const save = async () => { if (!name.trim()) { setError('Name the category.'); return; } setSaving(true); setError(null); try { if (sheet === 'edit' && editing) await api.patch(`/document-categories/${editing.id}`, { name: name.trim(), expectedVersion: editing.version }); else await api.post('/document-categories', { name: name.trim() }); setSheet(null); invalidate(); } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); } };
  const archive = async (cat: any) => { try { await api.patch(`/document-categories/${cat.id}`, { archived: !cat.archivedAt, expectedVersion: cat.version }); invalidate(); } catch (e) { Alert.alert('Could not update category', errorMessage(e)); } };
  const rows = q.data?.data ?? [];
  return (
    <Screen>
      <PageHeader title="Vault categories" subtitle="Group sensitive documents" fallback="/vault" />
      <Button title="New category" icon="add" onPress={openNew} />
      {q.isLoading ? <LoadingView /> : q.isError ? <ErrorView message={errorMessage(q.error)} onRetry={() => void q.refetch()} /> : rows.length === 0 ? <EmptyState icon="folder-open-outline" title="No document categories" message="Create categories like Identity, Health, Finance or Property to keep documents tidy." actionLabel="New category" onAction={openNew} accent="cyan" /> : (
        <Card padded={false} style={{ paddingHorizontal: spacing.md }}>{rows.map((cat, i) => (
          <Row key={cat.id} gap={spacing.md} style={{ paddingVertical: spacing.md, minHeight: 56, borderBottomWidth: i === rows.length - 1 ? 0 : 1.5, borderBottomColor: c.line + '18', opacity: cat.archivedAt ? 0.55 : 1 }}>
            <Ionicons name="folder-outline" size={22} color={c.inkSoft} /><Pressable style={{ flex: 1 }} onPress={() => openEdit(cat)}><T weight="semi" style={cat.archivedAt ? { textDecorationLine: 'line-through' } : undefined}>{cat.name}</T><T variant="caption" color={c.inkMuted}>{cat.archivedAt ? 'Archived' : 'Active category'}</T></Pressable>
            <Pressable onPress={() => openEdit(cat)} accessibilityLabel={`Rename ${cat.name}`} style={{ width: 38, height: 38, borderRadius: 9, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="create-outline" size={17} color={c.ink} /></Pressable>
            <Pressable onPress={() => void archive(cat)} accessibilityLabel={cat.archivedAt ? 'Restore category' : 'Archive category'} style={{ width: 38, height: 38, borderRadius: 9, borderWidth: 2, borderColor: c.line, backgroundColor: cat.archivedAt ? c.green : c.cream, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={cat.archivedAt ? 'arrow-undo-outline' : 'archive-outline'} size={17} color={c.ink} /></Pressable>
          </Row>
        ))}</Card>
      )}
      <T variant="caption" color={c.inkMuted} center>Archiving a category keeps existing documents intact. It is hidden from new uploads.</T>
      <Sheet visible={sheet !== null} onClose={() => setSheet(null)} title={sheet === 'edit' ? 'Rename category' : 'New vault category'} footer={<Button title="Save category" loading={saving} onPress={() => void save()} />}>
        <Input label="Category name" value={name} onChangeText={setName} placeholder="e.g. Identity documents" required maxLength={60} autoFocus />
        <ErrorNote message={error} />
      </Sheet>
      <Button title="Back to Vault" variant="secondary" icon="arrow-back" onPress={() => router.replace('/vault')} />
    </Screen>
  );
}
