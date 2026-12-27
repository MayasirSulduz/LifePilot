import React, { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, Chips, ErrorNote, Input, MemphisDots, Row, Screen, T } from '../components/ui';
import { useTheme, radii, spacing } from '../lib/theme';
import { useAuthStore, devLogin, signInWithEmail, signUpWithEmail, sendPasswordReset, verifyEmailCode, resendVerification, updatePassword, supabaseConfigured, signInWithGoogle } from '../lib/auth';
import { api, errorMessage } from '../lib/api';

function AuthHero({ compact = false }: { compact?: boolean }) {
  const { c, shadow } = useTheme();
  return (
    <View style={{ height: compact ? 120 : 210, alignItems: 'center', justifyContent: 'center', marginVertical: spacing.sm }}>
      <View style={{ position: 'absolute', width: compact ? 150 : 200, height: compact ? 150 : 200, borderRadius: 100, backgroundColor: c.primary, borderWidth: 2, borderColor: c.line, ...shadow(5), transform: [{ rotate: '-6deg' }] }} />
      <View style={{ position: 'absolute', width: 60, height: 60, borderRadius: 30, backgroundColor: c.coral, borderWidth: 2, borderColor: c.line, right: '14%', top: compact ? 0 : 12, ...shadow(3) }} />
      <View style={{ position: 'absolute', width: 54, height: 54, backgroundColor: c.cyan, borderWidth: 2, borderColor: c.line, left: '12%', bottom: compact ? 0 : 18, transform: [{ rotate: '14deg' }], ...shadow(3) }} />
      <View style={{ width: 112, height: 112, borderRadius: 26, backgroundColor: c.cream, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '4deg' }], ...shadow(4) }}>
        <Ionicons name="compass" size={compact ? 56 : 68} color={c.ink} />
      </View>
      <MemphisDots style={{ left: '8%', top: compact ? 10 : 30 }} />
      <View style={{ position: 'absolute', width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: c.line, right: '10%', bottom: compact ? 4 : 20 }} />
    </View>
  );
}

export function SplashScreen() {
  const router = useRouter();
  const token = useAuthStore((s) => s.token);
  const { c } = useTheme();
  const session = useQuery({
    queryKey: ['splash-session', token],
    queryFn: () => api.get<{ data: { profile: { onboardingCompletedAt?: string | null } } }>('/auth/session'),
    enabled: Boolean(token),
    retry: 0,
  });
  useEffect(() => {
    if (!token) { const t = setTimeout(() => router.replace('/welcome'), 650); return () => clearTimeout(t); }
    if (session.data) {
      const done = Boolean(session.data.data.profile.onboardingCompletedAt);
      const t = setTimeout(() => router.replace(done ? '/home' : '/personalize'), 300);
      return () => clearTimeout(t);
    }
    if (session.isError) { const t = setTimeout(() => router.replace('/home'), 300); return () => clearTimeout(t); }
  }, [token, session.data, session.isError, router]);
  return (
    <View style={{ flex: 1, backgroundColor: c.paper, alignItems: 'center', justifyContent: 'center', gap: spacing.md }}>
      <AuthHero compact />
      <T variant="display" style={{ letterSpacing: 0.5 }}>LifePilot</T>
      <T variant="small" color={c.inkSoft}>Your life, on autopilot.</T>
    </View>
  );
}

export function WelcomeScreen() {
  const router = useRouter();
  const { c, shadow } = useTheme();
  const features = [
    { icon: 'checkbox-outline' as const, title: 'Plan & focus', text: 'Tasks, calendar and deep-focus sessions.' },
    { icon: 'wallet-outline' as const, title: 'Money in INR', text: 'Expenses, budgets and savings goals.' },
    { icon: 'people-outline' as const, title: 'Better together', text: 'Shared goals and habits with your people.' },
  ];
  return (
    <Screen scroll contentStyle={{ flexGrow: 1, paddingTop: spacing.xxl }}>
      <AuthHero />
      <View style={{ gap: 6 }}>
        <T variant="label" color={c.coral}>WELCOME TO</T>
        <T variant="display" style={{ lineHeight: 40 }}>LifePilot</T>
        <T color={c.inkSoft}>One calm, colourful home for your tasks, money, habits and big plans. Private by design — your vault never goes to AI.</T>
      </View>
      <View style={{ gap: spacing.sm }}>
        {features.map((f, i) => (
          <Row key={f.title} style={{ backgroundColor: c.cream, borderWidth: 2, borderColor: c.line, borderRadius: radii.card, padding: spacing.md, ...shadow(3) }}>
            <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: [c.cyan, c.green, c.coral][i], borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name={f.icon} size={20} color={i === 2 ? c.white : c.ink} />
            </View>
            <View style={{ flex: 1 }}>
              <T weight="bold">{f.title}</T>
              <T variant="caption" color={c.inkMuted}>{f.text}</T>
            </View>
          </Row>
        ))}
      </View>
      <View style={{ gap: spacing.sm, marginTop: 'auto' }}>
        <Button title="Get started" icon="arrow-forward" onPress={() => router.push('/register')} size="lg" />
        <Button title="I already have an account" variant="secondary" onPress={() => router.push('/login')} />
        <Pressable onPress={() => router.push('/legal/privacy')} accessibilityRole="link" style={{ minHeight: 48, alignItems: 'center', justifyContent: 'center' }}>
          <T variant="small" color={c.inkSoft} style={{ textDecorationLine: 'underline' }}>How we protect your privacy</T>
        </Pressable>
      </View>
    </Screen>
  );
}

const SLIDES = [
  { icon: 'sunny-outline' as const, color: 'primary' as const, title: 'Start your day clear', text: 'A daily briefing pulls together what matters: tasks, habits, spending and reminders — without the noise.' },
  { icon: 'wallet-outline' as const, color: 'green' as const, title: 'Know where your money goes', text: 'Track expenses in rupees, set monthly budgets and grow savings goals. No forex, no clutter.' },
  { icon: 'people-outline' as const, color: 'cyan' as const, title: 'Grow with your people', text: 'Invite friends to a private space for shared goals, habits and reminders. You stay in control of what you share.' },
];

export function OnboardingScreen() {
  const router = useRouter();
  const { c, shadow } = useTheme();
  const [page, setPage] = useState(0);
  const slide = SLIDES[page]!;
  const bg = slide.color === 'primary' ? c.primary : slide.color === 'green' ? c.green : c.cyan;
  return (
    <Screen scroll={false} contentStyle={{ padding: spacing.lg, paddingTop: spacing.xxl, gap: spacing.lg }}>
      <Row justify="space-between">
        <T variant="section">LifePilot</T>
        <Pressable onPress={() => router.push('/welcome')} accessibilityRole="button" style={{ minHeight: 48, justifyContent: 'center' }}><T weight="semi" color={c.inkSoft}>Skip</T></Pressable>
      </Row>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.xl }}>
        <View style={{ width: 220, height: 220, borderRadius: 110, backgroundColor: bg, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center', ...shadow(6), transform: [{ rotate: page % 2 === 0 ? '-4deg' : '4deg' }] }}>
          <Ionicons name={slide.icon} size={100} color={slide.color === 'primary' ? c.ink : c.white} />
        </View>
        <View style={{ gap: spacing.sm, alignItems: 'center' }}>
          <T variant="title" center>{slide.title}</T>
          <T color={c.inkSoft} center>{slide.text}</T>
        </View>
        <Row gap={8}>
          {SLIDES.map((_, i) => <View key={i} style={{ width: i === page ? 28 : 10, height: 10, borderRadius: 5, backgroundColor: i === page ? c.ink : c.line + '44' }} />)}
        </Row>
      </View>
      <View style={{ gap: spacing.sm }}>
        <Button title={page === SLIDES.length - 1 ? 'Make it mine' : 'Next'} icon="arrow-forward" onPress={() => (page < SLIDES.length - 1 ? setPage(page + 1) : router.push('/register'))} />
        <Button title="Back" variant="ghost" onPress={() => (page > 0 ? setPage(page - 1) : router.push('/welcome'))} />
      </View>
    </Screen>
  );
}

const TIMEZONES = [
  { label: 'India (IST)', value: 'Asia/Kolkata' },
  { label: 'UTC', value: 'UTC' },
  { label: 'London', value: 'Europe/London' },
  { label: 'New York', value: 'America/New_York' },
  { label: 'Singapore', value: 'Asia/Singapore' },
  { label: 'Dubai', value: 'Asia/Dubai' },
];
const FOCUS_AREAS = [
  { label: 'Tasks', value: 'tasks', icon: 'checkbox-outline' as const },
  { label: 'Money', value: 'finance', icon: 'wallet-outline' as const },
  { label: 'Habits', value: 'habits', icon: 'flame-outline' as const },
  { label: 'Goals', value: 'goals', icon: 'trophy-outline' as const },
  { label: 'Learning', value: 'learning', icon: 'book-outline' as const },
  { label: 'Notes', value: 'notes', icon: 'document-text-outline' as const },
];

export function PersonalizeScreen() {
  const router = useRouter();
  const { c } = useTheme();
  const token = useAuthStore((s) => s.token);
  const storedName = useAuthStore((s) => s.name);
  const [name, setName] = useState(storedName ?? '');
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [areas, setAreas] = useState<string[]>(['tasks', 'finance', 'habits', 'goals']);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (storedName && !name) setName(storedName); }, [storedName, name]);

  const finish = async () => {
    if (!token) { router.push('/register'); return; }
    if (!name.trim()) { setError('Please tell us what to call you.'); return; }
    setSaving(true); setError(null);
    try {
      await api.post('/onboarding', { displayName: name.trim(), timezone, currency: 'INR', focusAreas: areas });
      router.replace('/home');
    } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); }
  };
  return (
    <Screen>
      <View style={{ paddingTop: spacing.xl, gap: 4 }}>
        <T variant="label" color={c.coral}>LET'S SET THE STAGE</T>
        <T variant="title">Make LifePilot yours</T>
        <T color={c.inkSoft}>A couple of quick choices. You can change any of them later in Settings.</T>
      </View>
      <Card style={{ gap: spacing.md }}>
        <Input label="What should we call you?" value={name} onChangeText={setName} placeholder="e.g. Asha" icon="person-outline" required maxLength={80} />
        <View style={{ gap: spacing.sm }}>
          <T variant="label" color={c.inkSoft}>TIMEZONE</T>
          <Chips options={TIMEZONES} value={timezone} onChange={(v) => setTimezone(String(v))} accent="cyan" />
          <T variant="caption" color={c.inkMuted}>Dates, habits and reminders follow this local timezone.</T>
        </View>
        <View style={{ gap: spacing.sm }}>
          <T variant="label" color={c.inkSoft}>WHAT DO YOU WANT TO FOCUS ON?</T>
          <Chips options={FOCUS_AREAS} value={areas} onChange={(v) => setAreas(v as string[])} multiple accent="primary" />
        </View>
        <View style={{ backgroundColor: c.cyan + '33', borderRadius: radii.button, padding: spacing.md, borderWidth: 2, borderColor: c.line }}>
          <Row><Ionicons name="cash-outline" size={18} color={c.ink} /><T variant="small" weight="semi">Currency: Indian Rupee (₹)</T></Row>
          <T variant="caption" color={c.inkSoft}>LifePilot tracks money in INR. No currency switching or conversion fees.</T>
        </View>
      </Card>
      <ErrorNote message={error} />
      <Button title={token ? 'Enter LifePilot' : 'Create my space'} icon="arrow-forward" loading={saving} onPress={finish} size="lg" />
      {!token ? <Button title="Back to welcome" variant="ghost" onPress={() => router.push('/welcome')} /> : null}
    </Screen>
  );
}

export function LoginScreen() {
  const router = useRouter();
  const { c } = useTheme();
  const setSession = useAuthStore((s) => s.setSession);
  const callbackError = useAuthStore((s) => s.callbackError);
  const setCallbackError = useAuthStore((s) => s.setCallbackError);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => () => setCallbackError(null), [setCallbackError]);

  const submit = async () => {
    if (!email.trim()) { setError(supabaseConfigured ? 'Enter your email address.' : 'Enter a name to continue in local mode.'); return; }
    if (supabaseConfigured && !password) { setError('Enter your password.'); return; }
    setLoading(true); setError(null); setCallbackError(null);
    try {
      if (supabaseConfigured) await signInWithEmail(email.trim(), password);
      else { const session = await devLogin({ name: email.trim(), email: email.includes('@') ? email.trim() : undefined }); await setSession(session); }
      router.replace('/home');
    } catch (e) { setError(errorMessage(e)); } finally { setLoading(false); }
  };
  const google = async () => {
    setGoogleLoading(true); setError(null); setCallbackError(null);
    try { await signInWithGoogle(); router.replace('/home'); } catch (e) { setError(errorMessage(e)); } finally { setGoogleLoading(false); }
  };
  return (
    <Screen>
      <View style={{ paddingTop: spacing.lg }}><Pressable onPress={() => router.canGoBack() ? router.back() : router.replace('/welcome')} accessibilityRole="button" style={{ width: 48, height: 48, justifyContent: 'center' }}><Ionicons name="arrow-back" size={24} color={c.ink} /></Pressable></View>
      <AuthHero compact />
      <View style={{ gap: 4 }}>
        <T variant="title">Welcome back</T>
        <T color={c.inkSoft}>{supabaseConfigured ? 'Sign in to pick up where you left off.' : 'Local development mode: enter your name (or email) and we’ll create your private dev session.'}</T>
      </View>
      <Card style={{ gap: spacing.md }}>
        <Input label={supabaseConfigured ? 'Email' : 'Name or email'} value={email} onChangeText={setEmail} placeholder={supabaseConfigured ? 'you@example.com' : 'Asha'} icon="mail-outline" autoCapitalize="none" keyboardType={supabaseConfigured ? 'email-address' : 'default'} required />
        {supabaseConfigured ? (
          <Input label="Password" value={password} onChangeText={setPassword} placeholder="Your password" icon="lock-closed-outline" secureTextEntry={!show} required right={<Pressable onPress={() => setShow(!show)} hitSlop={10} accessibilityLabel="Toggle password visibility"><Ionicons name={show ? 'eye-off-outline' : 'eye-outline'} size={20} color={c.inkMuted} /></Pressable>} />
        ) : null}
        {supabaseConfigured ? <Pressable onPress={() => router.push('/forgot')} style={{ alignSelf: 'flex-end', minHeight: 40, justifyContent: 'center' }}><T variant="small" weight="semi">Forgot password?</T></Pressable> : null}
        <ErrorNote message={error ?? callbackError} />
        <Button title={supabaseConfigured ? 'Sign in' : 'Continue'} icon="log-in-outline" loading={loading} onPress={submit} />
        <Button title="Continue with Google" variant="secondary" icon="logo-google" loading={googleLoading} onPress={google} />
      </Card>
      <Row justify="center" gap={6}>
        <T variant="small" color={c.inkSoft}>New here?</T>
        <Pressable onPress={() => router.push('/register')} hitSlop={8} style={{ minHeight: 40, justifyContent: 'center' }}><T variant="small" weight="bold" style={{ textDecorationLine: 'underline' }}>Create an account</T></Pressable>
      </Row>
    </Screen>
  );
}

export function RegisterScreen() {
  const router = useRouter();
  const { c } = useTheme();
  const setSession = useAuthStore((s) => s.setSession);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [agree, setAgree] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!name.trim()) { setError('Please enter your name.'); return; }
    if (supabaseConfigured) {
      if (!email.includes('@')) { setError('Enter a valid email address.'); return; }
      if (password.length < 8) { setError('Use at least 8 characters for your password.'); return; }
    }
    if (!agree) { setError('Please accept the Terms and Privacy Policy to continue.'); return; }
    setLoading(true); setError(null);
    try {
      if (supabaseConfigured) {
        const result = await signUpWithEmail(name.trim(), email.trim(), password);
        if (result.needsVerification) { router.push({ pathname: '/verify', params: { email: email.trim() } }); return; }
        if (result.session) await setSession(result.session);
      } else {
        const session = await devLogin({ name: name.trim(), email: email.trim() || undefined });
        await setSession(session);
      }
      router.replace('/personalize');
    } catch (e) { setError(errorMessage(e)); } finally { setLoading(false); }
  };
  const google = async () => {
    if (!agree) { setError('Please accept the Terms and Privacy Policy to continue.'); return; }
    setGoogleLoading(true); setError(null);
    try { await signInWithGoogle(); router.replace('/home'); } catch (e) { setError(errorMessage(e)); } finally { setGoogleLoading(false); }
  };
  return (
    <Screen>
      <View style={{ paddingTop: spacing.lg }}><Pressable onPress={() => router.canGoBack() ? router.back() : router.replace('/welcome')} accessibilityRole="button" style={{ width: 48, height: 48, justifyContent: 'center' }}><Ionicons name="arrow-back" size={24} color={c.ink} /></Pressable></View>
      <View style={{ gap: 4 }}>
        <T variant="label" color={c.coral}>JOIN LIFEPILOT</T>
        <T variant="title">Create your account</T>
        <T color={c.inkSoft}>{supabaseConfigured ? 'A few details and you’re in.' : 'Local development mode: your account stays on this dev server. Add Supabase keys for real auth.'}</T>
      </View>
      <Card style={{ gap: spacing.md }}>
        <Input label="Your name" value={name} onChangeText={setName} placeholder="Asha Sharma" icon="person-outline" required maxLength={80} />
        <Input label={supabaseConfigured ? 'Email' : 'Email (optional)'} value={email} onChangeText={setEmail} placeholder="you@example.com" icon="mail-outline" autoCapitalize="none" keyboardType="email-address" required={supabaseConfigured} />
        {supabaseConfigured ? <Input label="Password" value={password} onChangeText={setPassword} placeholder="At least 8 characters" icon="lock-closed-outline" secureTextEntry={!show} required hint="Use 8+ characters with a mix of letters and numbers." right={<Pressable onPress={() => setShow(!show)} hitSlop={10} accessibilityLabel="Toggle password visibility"><Ionicons name={show ? 'eye-off-outline' : 'eye-outline'} size={20} color={c.inkMuted} /></Pressable>} /> : null}
        <Pressable onPress={() => setAgree(!agree)} accessibilityRole="checkbox" accessibilityState={{ checked: agree }} style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start', minHeight: 44 }}>
          <View style={{ width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: c.line, backgroundColor: agree ? c.primary : c.white, alignItems: 'center', justifyContent: 'center' }}>{agree ? <Ionicons name="checkmark" size={16} color={c.ink} /> : null}</View>
          <T variant="small" style={{ flex: 1 }}>I agree to the <T variant="small" weight="bold" onPress={() => router.push('/legal/terms')} style={{ textDecorationLine: 'underline' }}>Terms of Service</T> and <T variant="small" weight="bold" onPress={() => router.push('/legal/privacy')} style={{ textDecorationLine: 'underline' }}>Privacy Policy</T>.</T>
        </Pressable>
        <ErrorNote message={error} />
        <Button title="Create account" icon="arrow-forward" loading={loading} onPress={submit} />
        {supabaseConfigured ? <Button title="Continue with Google" variant="secondary" icon="logo-google" loading={googleLoading} onPress={google} /> : null}
      </Card>
      <Row justify="center" gap={6}>
        <T variant="small" color={c.inkSoft}>Already have an account?</T>
        <Pressable onPress={() => router.push('/login')} style={{ minHeight: 40, justifyContent: 'center' }}><T variant="small" weight="bold" style={{ textDecorationLine: 'underline' }}>Sign in</T></Pressable>
      </Row>
    </Screen>
  );
}

export function ForgotScreen() {
  const router = useRouter();
  const { c } = useTheme();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    if (!email.includes('@')) { setError('Enter the email linked to your account.'); return; }
    setLoading(true); setError(null);
    try { await sendPasswordReset(email.trim()); setSent(true); } catch (e) { setError(errorMessage(e)); } finally { setLoading(false); }
  };
  return (
    <Screen>
      <View style={{ paddingTop: spacing.lg }}><Pressable onPress={() => router.back()} style={{ width: 48, height: 48, justifyContent: 'center' }}><Ionicons name="arrow-back" size={24} color={c.ink} /></Pressable></View>
      <AuthHero compact />
      <T variant="title">Forgot password?</T>
      <T color={c.inkSoft}>Enter your email and we’ll send a secure link to reset your password.</T>
      {sent ? (
        <Card accent="green" style={{ gap: spacing.md }}>
          <T variant="section">Check your inbox</T>
          <T color={c.inkSoft}>{supabaseConfigured ? `If an account exists for ${email}, a reset link is on its way.` : 'Local development mode doesn’t send emails. You can sign in with your email directly.'}</T>
          <Button title="Back to sign in" onPress={() => router.replace('/login')} />
        </Card>
      ) : (
        <Card style={{ gap: spacing.md }}>
          <Input label="Email" value={email} onChangeText={setEmail} placeholder="you@example.com" icon="mail-outline" autoCapitalize="none" keyboardType="email-address" required />
          <ErrorNote message={error} />
          <Button title="Send reset link" icon="paper-plane-outline" loading={loading} onPress={submit} />
          <Button title="I have a reset link" variant="ghost" onPress={() => router.push('/reset')} />
        </Card>
      )}
    </Screen>
  );
}

export function VerifyScreen() {
  const router = useRouter();
  const { c } = useTheme();
  const params = useLocalSearchParams<{ email?: string }>();
  const setSession = useAuthStore((s) => s.setSession);
  const [email, setEmail] = useState(params.email ?? '');
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [resent, setResent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const verify = async () => {
    if (!email.includes('@') || code.trim().length < 4) { setError('Enter your email and the verification code.'); return; }
    setLoading(true); setError(null);
    try { const session = await verifyEmailCode(email.trim(), code.trim()); await setSession(session); router.replace('/personalize'); } catch (e) { setError(errorMessage(e)); } finally { setLoading(false); }
  };
  const resend = async () => { setError(null); try { await resendVerification(email.trim()); setResent(true); } catch (e) { setError(errorMessage(e)); } };
  return (
    <Screen>
      <View style={{ paddingTop: spacing.lg }}><Pressable onPress={() => router.back()} style={{ width: 48, height: 48, justifyContent: 'center' }}><Ionicons name="arrow-back" size={24} color={c.ink} /></Pressable></View>
      <AuthHero compact />
      <T variant="title">Verify your email</T>
      <T color={c.inkSoft}>Open the confirmation link in your email, then return here to sign in. If your email contains a code, enter it below.</T>
      <Card style={{ gap: spacing.md }}>
        <Input label="Email" value={email} onChangeText={setEmail} placeholder="you@example.com" icon="mail-outline" autoCapitalize="none" keyboardType="email-address" />
        <Input label="Verification code" value={code} onChangeText={setCode} placeholder="6-digit code" icon="key-outline" keyboardType="number-pad" maxLength={10} />
        {resent ? <T variant="caption" color={c.green}>A new confirmation email is on its way.</T> : null}
        <ErrorNote message={error} />
        <Button title="Verify code" loading={loading} onPress={verify} />
        <Button title="Resend confirmation email" variant="ghost" onPress={resend} />
        <Button title="I confirmed my email — sign in" variant="secondary" icon="log-in-outline" onPress={() => router.replace('/login')} />
      </Card>
    </Screen>
  );
}

export function ResetScreen() {
  const router = useRouter();
  const { c } = useTheme();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const submit = async () => {
    if (password.length < 8) { setError('Use at least 8 characters.'); return; }
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    setLoading(true); setError(null);
    try { await updatePassword(password); setDone(true); } catch (e) { setError(errorMessage(e)); } finally { setLoading(false); }
  };
  return (
    <Screen>
      <View style={{ paddingTop: spacing.lg }}><Pressable onPress={() => router.back()} style={{ width: 48, height: 48, justifyContent: 'center' }}><Ionicons name="arrow-back" size={24} color={c.ink} /></Pressable></View>
      <AuthHero compact />
      <T variant="title">Set a new password</T>
      <T color={c.inkSoft}>Choose something strong that you don’t use elsewhere.</T>
      {done ? (
        <Card accent="green" style={{ gap: spacing.md }}>
          <T variant="section">Password updated</T>
          <T color={c.inkSoft}>{supabaseConfigured ? 'You can now sign in with your new password.' : 'Local development mode is active, so no password is needed. Head back to sign in.'}</T>
          <Button title="Go to sign in" onPress={() => router.replace('/login')} />
        </Card>
      ) : (
        <Card style={{ gap: spacing.md }}>
          <Input label="New password" value={password} onChangeText={setPassword} secureTextEntry icon="lock-closed-outline" placeholder="At least 8 characters" />
          <Input label="Confirm new password" value={confirm} onChangeText={setConfirm} secureTextEntry icon="lock-closed-outline" placeholder="Repeat password" />
          <ErrorNote message={error} />
          <Button title="Update password" loading={loading} onPress={submit} />
        </Card>
      )}
    </Screen>
  );
}
