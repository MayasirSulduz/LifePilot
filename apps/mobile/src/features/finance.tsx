import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, Share, View } from 'react-native';
import { Alert } from '../lib/alert';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { Badge, Button, Card, Chips, DateField, EmptyState, ErrorNote, ErrorView, Fab, Input, LoadingView, PageHeader, ProgressBar, Row, Screen, SearchBar, SectionHeader, Sheet, T } from '../components/ui';
import { useTheme, radii, spacing } from '../lib/theme';
import { api, buildQuery, errorMessage } from '../lib/api';
import { formatDate, inr, monthKey, today as todayStr } from '../lib/format';

const PALETTE_KEYS = ['coral', 'cyan', 'green', 'blue', 'primary'] as const;
const PAYMENT_METHODS = [{ label: 'UPI', value: 'upi' }, { label: 'Cash', value: 'cash' }, { label: 'Card', value: 'card' }, { label: 'Bank', value: 'bank' }, { label: 'Wallet', value: 'wallet' }, { label: 'Other', value: 'other' }];
const CYCLES = [{ label: 'Weekly', value: 'weekly' }, { label: 'Monthly', value: 'monthly' }, { label: 'Quarterly', value: 'quarterly' }, { label: 'Half-yearly', value: 'half_yearly' }, { label: 'Yearly', value: 'yearly' }];

function shiftMonth(month: string, delta: number) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y!, m! - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
function monthLabel(month: string) {
  return new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}
function useMoneyInvalidate() {
  const qc = useQueryClient();
  return () => { ['finance-summary', 'transactions', 'budgets', 'categories', 'savings', 'subscriptions', 'dashboard', 'finance-report'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); };
}

export function MoneyScreen() {
  const router = useRouter();
  const { c, shadowSm } = useTheme();
  const [month, setMonth] = useState(monthKey());
  const summary = useQuery({ queryKey: ['finance-summary', month], queryFn: () => api.get<{ data: any }>(`/finance/summary${buildQuery({ month })}`) });
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => api.get<{ data: any[] }>('/categories') });
  const savings = useQuery({ queryKey: ['savings'], queryFn: () => api.get<{ data: any[] }>('/savings-goals') });
  const catMap = useMemo(() => new Map((cats.data?.data ?? []).map((x) => [x.id, x.name])), [cats.data]);
  const d = summary.data?.data;
  const totalSavings = (savings.data?.data ?? []).reduce((sum, g) => sum + Number(g.currentAmount ?? 0), 0);
  const thisMonth = month === monthKey();
  const actions = [
    { label: 'Expense', icon: 'arrow-up-circle-outline' as const, href: '/transactions/expense', accent: c.coral, fg: c.white },
    { label: 'Income', icon: 'arrow-down-circle-outline' as const, href: '/transactions/income', accent: c.green, fg: c.ink },
    { label: 'Budgets', icon: 'pie-chart-outline' as const, href: '/budgets', accent: c.primary, fg: c.ink },
    { label: 'Savings', icon: 'cash-outline' as const, href: '/savings', accent: c.blue, fg: c.white },
    { label: 'Subscriptions', icon: 'repeat-outline' as const, href: '/subscriptions', accent: c.cyan, fg: c.ink },
    { label: 'Categories', icon: 'pricetags-outline' as const, href: '/categories', accent: c.cream, fg: c.ink },
    { label: 'Report', icon: 'bar-chart-outline' as const, href: '/reports/finance', accent: c.cream, fg: c.ink },
    { label: 'All activity', icon: 'list-outline' as const, href: '/transactions', accent: c.cream, fg: c.ink },
  ];
  const expenseCats = (d?.categoryTotals ?? []).filter((x: any) => x.type === 'expense').sort((a: any, b: any) => b.total - a.total);
  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <Screen density="compact" refreshControl={<RefreshControl refreshing={summary.isRefetching} onRefresh={() => { void summary.refetch(); void savings.refetch(); }} tintColor={c.ink} />} contentStyle={{ paddingBottom: 130 }}>
        <Row justify="space-between" align="flex-end" style={{ paddingTop: spacing.sm }}>
          <View><T variant="title">Money</T><T variant="small" color={c.inkMuted}>All amounts in Indian Rupees (₹)</T></View>
          <Badge label="INR only" tone="green" icon="cash-outline" />
        </Row>
        <Row justify="space-between" style={{ backgroundColor: c.cream, borderWidth: 2, borderColor: c.line, borderRadius: radii.button, padding: 4 }}>
          <Pressable onPress={() => setMonth(shiftMonth(month, -1))} accessibilityLabel="Previous month" style={{ width: 44, height: 40, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="chevron-back" size={20} color={c.ink} /></Pressable>
          <Pressable onPress={() => setMonth(monthKey())} style={{ minHeight: 40, justifyContent: 'center' }}><T weight="bold">{monthLabel(month)}</T></Pressable>
          <Pressable onPress={() => setMonth(shiftMonth(month, 1))} accessibilityLabel="Next month" style={{ width: 44, height: 40, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="chevron-forward" size={20} color={c.ink} /></Pressable>
        </Row>
        {summary.isLoading ? <LoadingView label="Counting your rupees…" /> : summary.isError ? <ErrorView message={errorMessage(summary.error)} onRetry={() => void summary.refetch()} /> : d ? (
          <>
            <Card accent="primary" style={{ backgroundColor: c.cream, gap: spacing.md, paddingVertical: spacing.md }}>
              <View>
                <T variant="label" color={c.inkSoft}>{thisMonth ? 'BALANCE THIS MONTH' : `BALANCE · ${monthLabel(month).toUpperCase()}`}</T>
                <T weight="bold" size={32} style={{ fontVariant: ['tabular-nums'] }}>{inr(d.balance)}</T>
                <T variant="caption" color={c.inkSoft}>Income minus expenses for the month</T>
              </View>
              <View style={{ height: 1.5, backgroundColor: c.line, opacity: 0.14 }} />
              <Row gap={spacing.sm}>
                <View style={{ flex: 1 }}>
                  <Row gap={5}><Ionicons name="arrow-down-circle" size={16} color={c.green} /><T variant="caption" weight="bold" color={c.inkSoft}>INCOME</T></Row>
                  <T weight="bold" size={18} style={{ marginTop: 2 }}>{inr(d.income)}</T>
                </View>
                <View style={{ flex: 1 }}>
                  <Row gap={5}><Ionicons name="arrow-up-circle" size={16} color={c.coral} /><T variant="caption" weight="bold" color={c.inkSoft}>EXPENSES</T></Row>
                  <T weight="bold" size={18} style={{ marginTop: 2 }}>{inr(d.expenses)}</T>
                </View>
              </Row>
            </Card>

            <Row gap={spacing.sm}>
              <Button title="Add expense" icon="remove-circle-outline" style={{ flex: 1 }} onPress={() => router.push('/transactions/expense')} />
              <Button title="Add income" icon="add-circle-outline" variant="secondary" style={{ flex: 1 }} onPress={() => router.push('/transactions/income')} />
            </Row>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
              {actions.map((a) => (
                <Pressable key={a.label} onPress={() => router.push(a.href as never)} accessibilityRole="button" style={({ pressed }) => [{ flexBasis: '22%', flexGrow: 1, minHeight: 78, borderRadius: radii.card, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignItems: 'center', justifyContent: 'center', gap: 4, ...shadowSm(pressed ? 1 : 3) }, pressed && { transform: [{ translateY: 2 }] }]}>
                  <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: a.accent, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={a.icon} size={17} color={a.fg} /></View>
                  <T variant="caption" weight="bold">{a.label}</T>
                </Pressable>
              ))}
            </View>

            <SectionHeader title="Budgets" subtitle={d.budgets.length ? `${d.budgets.filter((b: any) => b.overspent).length} over limit` : 'No budgets for this month'} actionLabel="Manage" onAction={() => router.push('/budgets')} />
            {d.budgets.length === 0 ? (
              <Card flat onPress={() => router.push('/budgets')}><Row justify="space-between"><View style={{ flex: 1 }}><T weight="semi">Give every rupee a job</T><T variant="caption" color={c.inkMuted}>Set monthly limits by category and get gentle alerts.</T></View><Ionicons name="add-circle" size={28} color={c.ink} /></Row></Card>
            ) : d.budgets.slice(0, 4).map((b: any) => {
              const pct = b.limitAmount > 0 ? (b.spent / b.limitAmount) * 100 : 0;
              return (
                <Card key={b.id} accent={b.overspent ? 'coral' : pct > 80 ? 'yellow' : 'green'} style={{ gap: spacing.sm, paddingVertical: spacing.md }}>
                  <Row justify="space-between"><T weight="semi">{catMap.get(b.categoryId) ?? 'Category'}</T><Badge label={b.overspent ? `Over by ${inr(Math.abs(b.remaining))}` : `${inr(b.remaining)} left`} tone={b.overspent ? 'coral' : 'green'} /></Row>
                  <ProgressBar value={pct} color={b.overspent ? c.coral : pct > 80 ? c.primary : c.green} />
                  <T variant="caption" color={c.inkMuted}>{inr(b.spent)} spent of {inr(b.limitAmount)}</T>
                </Card>
              );
            })}

            {expenseCats.length > 0 ? (
              <>
                <SectionHeader title="Where it went" subtitle="Spending by category" />
                <Card style={{ gap: spacing.md }}>
                  {expenseCats.slice(0, 5).map((cat: any, i: number) => {
                    const pct = d.expenses > 0 ? (cat.total / d.expenses) * 100 : 0;
                    const col = c[PALETTE_KEYS[i % PALETTE_KEYS.length]!];
                    return (
                      <View key={`${cat.categoryId}-${cat.type}`} style={{ gap: 5 }}>
                        <Row justify="space-between"><T variant="small" weight="semi">{cat.categoryName}</T><T variant="small" weight="bold">{inr(cat.total)} <T variant="caption" color={c.inkMuted}>· {Math.round(pct)}%</T></T></Row>
                        <ProgressBar value={pct} color={col} height={10} />
                      </View>
                    );
                  })}
                </Card>
              </>
            ) : null}

            <Card accent="blue" onPress={() => router.push('/savings')}>
              <Row justify="space-between"><View><T variant="label" color={c.inkMuted}>SAVINGS GOALS</T><T variant="section">{inr(totalSavings)}</T><T variant="caption" color={c.inkMuted}>Kept separate from expenses</T></View><View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: c.primary, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="trending-up" size={22} color={c.ink} /></View></Row>
            </Card>

            <SectionHeader title="Recent activity" actionLabel="See all" onAction={() => router.push('/transactions')} />
            {d.recentTransactions.length === 0 ? <Card flat><Row gap={spacing.sm}><Ionicons name="receipt-outline" size={22} color={c.inkMuted} /><T variant="small" color={c.inkMuted} style={{ flex: 1 }}>No transactions yet in {monthLabel(month)}. Add your first expense or income above.</T></Row></Card> : (
              <Card padded={false} style={{ paddingHorizontal: spacing.md }}>
                {d.recentTransactions.map((t: any, i: number) => (
                  <Pressable key={t.id} onPress={() => router.push(`/transactions/${t.id}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md, minHeight: 58, borderBottomWidth: i === d.recentTransactions.length - 1 ? 0 : 1.5, borderBottomColor: c.line + '18' }}>
                    <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: t.type === 'income' ? c.green : c.coral, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={t.type === 'income' ? 'arrow-down' : 'arrow-up'} size={18} color={t.type === 'income' ? c.ink : c.white} /></View>
                    <View style={{ flex: 1 }}><T weight="semi" numberOfLines={1}>{t.note || t.category?.name || 'Transaction'}</T><T variant="caption" color={c.inkMuted}>{formatDate(t.occurredOn)} · {t.category?.name}</T></View>
                    <T weight="bold" color={t.type === 'income' ? c.green : c.ink}>{t.type === 'income' ? '+' : '−'}{inr(t.amount)}</T>
                  </Pressable>
                ))}
              </Card>
            )}
          </>
        ) : null}
      </Screen>
      <Fab label="Expense" icon="add" onPress={() => router.push('/transactions/expense')} bottom={22} accent="coral" />
    </View>
  );
}

export function TransactionsScreen() {
  const router = useRouter();
  const { c, shadowSm } = useTheme();
  const [type, setType] = useState<'all' | 'expense' | 'income'>('all');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [month, setMonth] = useState('');
  useEffect(() => { const t = setTimeout(() => setQ(search.trim()), 280); return () => clearTimeout(t); }, [search]);
  const from = month ? `${month}-01` : undefined;
  const to = month ? `${month}-${new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate()}` : undefined;
  const tx = useQuery({ queryKey: ['transactions', type, q, month], queryFn: () => api.get<{ data: any[] }>(`/transactions${buildQuery({ type: type === 'all' ? undefined : type, q: q || undefined, from, to, limit: 100 })}`) });
  const rows = tx.data?.data ?? [];
  const income = rows.filter((t) => t.type === 'income').reduce((s, t) => s + Number(t.amount), 0);
  const expense = rows.filter((t) => t.type === 'expense').reduce((s, t) => s + Number(t.amount), 0);
  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <Screen refreshControl={<RefreshControl refreshing={tx.isRefetching} onRefresh={() => void tx.refetch()} tintColor={c.ink} />} contentStyle={{ paddingBottom: 120 }}>
        <PageHeader title="Transactions" subtitle="Every rupee in and out" fallback="/money" right={<Pressable onPress={() => router.push('/reports/finance')} accessibilityLabel="Finance report" style={{ width: 46, height: 46, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.cyan, alignItems: 'center', justifyContent: 'center', ...shadowSm(3) }}><Ionicons name="bar-chart-outline" size={21} color={c.ink} /></Pressable>} />
        <SearchBar value={search} onChange={setSearch} placeholder="Search notes or categories…" />
        <Chips options={[{ label: 'All', value: 'all' }, { label: 'Expense', value: 'expense' }, { label: 'Income', value: 'income' }]} value={type} onChange={(v) => setType(v as typeof type)} accent="cyan" />
        <Row justify="space-between" style={{ backgroundColor: c.cream, borderWidth: 2, borderColor: c.line, borderRadius: radii.button, padding: 4 }}>
          <Pressable onPress={() => setMonth(month ? shiftMonth(month, -1) : shiftMonth(monthKey(), -1))} style={{ width: 44, height: 40, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="chevron-back" size={20} color={c.ink} /></Pressable>
          <Pressable onPress={() => setMonth(month ? '' : monthKey())} style={{ minHeight: 40, justifyContent: 'center' }}><T variant="small" weight="bold">{month ? monthLabel(month) : 'All time (tap for a month)'}</T></Pressable>
          <Pressable onPress={() => setMonth(month ? shiftMonth(month, 1) : monthKey())} style={{ width: 44, height: 40, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="chevron-forward" size={20} color={c.ink} /></Pressable>
        </Row>
        <Row gap={spacing.sm}>
          <Card style={{ flex: 1, padding: spacing.md }} accent="green"><T variant="caption" color={c.inkMuted}>INCOME</T><T weight="bold" size={18}>{inr(income, { compact: true })}</T></Card>
          <Card style={{ flex: 1, padding: spacing.md }} accent="coral"><T variant="caption" color={c.inkMuted}>EXPENSES</T><T weight="bold" size={18}>{inr(expense, { compact: true })}</T></Card>
          <Card style={{ flex: 1, padding: spacing.md }} accent="yellow"><T variant="caption" color={c.inkMuted}>NET</T><T weight="bold" size={18}>{inr(income - expense, { compact: true })}</T></Card>
        </Row>
        {tx.isLoading ? <LoadingView /> : tx.isError ? <ErrorView message={errorMessage(tx.error)} onRetry={() => void tx.refetch()} /> : rows.length === 0 ? (
          <EmptyState icon="receipt-outline" title="No transactions here" message="Add an expense or income to start seeing where your money goes." actionLabel="Add expense" onAction={() => router.push('/transactions/expense')} accent="coral" />
        ) : (
          <View style={{ gap: spacing.sm }}>
            {rows.map((t) => (
              <Card key={t.id} padded={false} style={{ padding: spacing.md }} onPress={() => router.push(`/transactions/${t.id}`)} accent={t.type === 'income' ? 'green' : 'coral'}>
                <Row gap={spacing.md}>
                  <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: t.type === 'income' ? c.green : c.coral, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={t.type === 'income' ? 'arrow-down' : 'arrow-up'} size={20} color={t.type === 'income' ? c.ink : c.white} /></View>
                  <View style={{ flex: 1 }}>
                    <T weight="semi" numberOfLines={1}>{t.note || t.category?.name || 'Transaction'}</T>
                    <T variant="caption" color={c.inkMuted}>{t.category?.name} · {formatDate(t.occurredOn)}{t.paymentMethod ? ` · ${String(t.paymentMethod).toUpperCase()}` : ''}</T>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}><T weight="bold" color={t.type === 'income' ? c.green : c.ink}>{t.type === 'income' ? '+' : '−'}{inr(t.amount)}</T><Ionicons name="chevron-forward" size={14} color={c.inkMuted} /></View>
                </Row>
              </Card>
            ))}
          </View>
        )}
      </Screen>
      <Fab label="Add" onPress={() => router.push('/transactions/expense')} bottom={22} accent="coral" />
    </View>
  );
}

export function TransactionFormScreen({ defaultType = 'expense', edit = false }: { defaultType?: 'expense' | 'income'; edit?: boolean }) {
  const router = useRouter();
  const { c } = useTheme();
  const params = useLocalSearchParams<{ id?: string }>();
  const qc = useQueryClient();
  const invalidate = useMoneyInvalidate();
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => api.get<{ data: any[] }>('/categories') });
  const existing = useQuery({ queryKey: ['transaction', params.id], queryFn: () => api.get<{ data: any }>(`/transactions/${params.id}`), enabled: edit && Boolean(params.id) });
  const [type, setType] = useState<'expense' | 'income'>(defaultType);
  const [amount, setAmount] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [date, setDate] = useState(todayStr());
  const [note, setNote] = useState('');
  const [method, setMethod] = useState<string>('upi');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => {
    if (existing.data?.data && !loaded) {
      const t = existing.data.data;
      setType(t.type); setAmount(String(Number(t.amount))); setCategoryId(t.categoryId); setDate(String(t.occurredOn).slice(0, 10)); setNote(t.note ?? ''); setMethod(t.paymentMethod ?? 'upi'); setLoaded(true);
    }
  }, [existing.data, loaded]);
  const options = (cats.data?.data ?? []).filter((x) => x.type === type && !x.archivedAt);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (options.length && (!categoryId || !options.some((o) => o.id === categoryId))) setCategoryId(options[0].id); }, [options, categoryId]);

  const save = async () => {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) { setError('Enter an amount greater than zero.'); return; }
    if (!categoryId) { setError('Choose a category.'); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { setError('Date must use YYYY-MM-DD.'); return; }
    setSaving(true); setError(null);
    const payload = { type, amount: value, categoryId, occurredOn: date, note: note.trim() || null, paymentMethod: method || null };
    try {
      if (edit && params.id) {
        await api.patch(`/transactions/${params.id}`, { ...payload, expectedVersion: existing.data?.data?.version ?? 1 });
        await qc.invalidateQueries({ queryKey: ['transaction', params.id] });
        invalidate();
        router.back();
      } else {
        const res = await api.post<{ data: { id: string } }>('/transactions', payload);
        invalidate();
        router.replace(`/transactions/${res.data.id}`);
      }
    } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); }
  };
  const remove = () => {
    if (!params.id) return;
    Alert.alert('Delete transaction?', 'This will be removed from your totals and budgets.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: async () => { try { await api.delete(`/transactions/${params.id}`); invalidate(); void qc.removeQueries({ queryKey: ['transaction', params.id] }); router.replace('/transactions'); } catch (e) { Alert.alert('Could not delete', errorMessage(e)); } } }]);
  };
  if (edit && existing.isLoading) return <Screen scroll={false}><LoadingView /></Screen>;
  return (
    <Screen>
      <PageHeader title={edit ? 'Edit transaction' : type === 'expense' ? 'Add expense' : 'Add income'} subtitle={type === 'expense' ? 'Where did it go?' : 'What came in?'} fallback="/money" />
      <Card style={{ gap: spacing.md }}>
        <View style={{ gap: spacing.sm }}><T variant="label" color={c.inkSoft}>TYPE</T><Chips options={[{ label: 'Expense −', value: 'expense' }, { label: 'Income +', value: 'income' }]} value={type} onChange={(v) => { setType(v as 'expense' | 'income'); setCategoryId(null); }} accent={type === 'expense' ? 'coral' : 'green'} /></View>
        <Input label="Amount (₹)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0.00" icon="cash-outline" required />
        <View style={{ gap: spacing.sm }}><T variant="label" color={c.inkSoft}>CATEGORY</T><Chips options={options.map((o) => ({ label: o.name, value: o.id }))} value={categoryId} onChange={(v) => setCategoryId(String(v))} accent={type === 'expense' ? 'coral' : 'green'} /><Pressable onPress={() => router.push('/categories')} style={{ minHeight: 36, justifyContent: 'center', alignSelf: 'flex-start' }}><T variant="caption" weight="bold" style={{ textDecorationLine: 'underline' }}>Manage categories</T></Pressable></View>
        <DateField label="Date" value={date} onChange={setDate} required />
        <Input label="Note (optional)" value={note} onChangeText={setNote} placeholder={type === 'expense' ? 'e.g. Lunch with the team' : 'e.g. December salary'} maxLength={500} />
        <View style={{ gap: spacing.sm }}><T variant="label" color={c.inkSoft}>PAYMENT METHOD</T><Chips options={PAYMENT_METHODS} value={method} onChange={(v) => setMethod(String(v))} accent="cyan" /></View>
        <View style={{ backgroundColor: c.cyan + '26', borderWidth: 2, borderColor: c.line, borderRadius: radii.button, padding: spacing.md }}><T variant="caption" color={c.inkSoft}>Savings contributions are tracked in the Savings section and never count as expenses.</T></View>
        <ErrorNote message={error} />
        <Button title={edit ? 'Save changes' : `Add ${type}`} icon="checkmark-circle-outline" loading={saving} onPress={save} size="lg" />
        {edit ? <Button title="Delete transaction" variant="secondary" icon="trash-outline" onPress={remove} /> : null}
      </Card>
    </Screen>
  );
}

export function TransactionDetailScreen() {
  const router = useRouter();
  const { c, shadowSm } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  const invalidate = useMoneyInvalidate();
  const q = useQuery({ queryKey: ['transaction', id], queryFn: () => api.get<{ data: any }>(`/transactions/${id}`), enabled: Boolean(id) });
  const remove = () => {
    Alert.alert('Delete transaction?', 'This will be removed from your totals and budgets.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: async () => { try { await api.delete(`/transactions/${id}`); invalidate(); router.replace('/transactions'); } catch (e) { Alert.alert('Could not delete', errorMessage(e)); } } }]);
  };
  if (q.isLoading) return <Screen scroll={false}><LoadingView /></Screen>;
  if (q.isError) return <Screen><PageHeader title="Transaction" fallback="/transactions" /><ErrorView message={errorMessage(q.error)} onRetry={() => void q.refetch()} /></Screen>;
  const t = q.data!.data;
  const income = t.type === 'income';
  void qc;
  return (
    <Screen>
      <PageHeader title="Transaction" fallback="/transactions" right={<Pressable onPress={() => router.push(`/transactions/${id}/edit`)} accessibilityLabel="Edit transaction" style={{ width: 46, height: 46, borderRadius: 10, borderWidth: 2, borderColor: c.line, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center', ...shadowSm(3) }}><Ionicons name="create-outline" size={21} color={c.ink} /></Pressable>} />
      <Card accent={income ? 'green' : 'coral'} style={{ alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xl }}>
        <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: income ? c.green : c.coral, borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center', ...shadowSm(3) }}><Ionicons name={income ? 'arrow-down' : 'arrow-up'} size={32} color={income ? c.ink : c.white} /></View>
        <Badge label={income ? 'INCOME' : 'EXPENSE'} tone={income ? 'green' : 'coral'} />
        <T weight="bold" size={40}>{income ? '+' : '−'}{inr(t.amount)}</T>
        <T variant="section" style={{ textAlign: 'center' }}>{t.note || t.category?.name || 'Transaction'}</T>
      </Card>
      <Card style={{ gap: spacing.md }}>
        {[
          { label: 'Category', value: t.category?.name ?? '—', icon: 'pricetag-outline' as const },
          { label: 'Date', value: formatDate(t.occurredOn, 'long'), icon: 'calendar-outline' as const },
          { label: 'Payment method', value: t.paymentMethod ? String(t.paymentMethod).toUpperCase() : 'Not set', icon: 'card-outline' as const },
          { label: 'Recorded', value: formatDate(t.createdAt, 'long'), icon: 'time-outline' as const },
        ].map((row) => <Row key={row.label} justify="space-between"><Row gap={spacing.sm}><Ionicons name={row.icon} size={18} color={c.inkMuted} /><T variant="small" color={c.inkMuted}>{row.label}</T></Row><T variant="small" weight="semi">{row.value}</T></Row>)}
      </Card>
      {t.note ? <Card><T variant="label" color={c.inkMuted}>NOTE</T><T style={{ marginTop: 4 }}>{t.note}</T></Card> : null}
      <Row gap={spacing.sm}><Button title="Edit" icon="create-outline" variant="secondary" style={{ flex: 1 }} onPress={() => router.push(`/transactions/${id}/edit`)} /><Button title="Delete" icon="trash-outline" variant="secondary" style={{ flex: 1 }} onPress={remove} /></Row>
      <Card accent="cyan" onPress={() => router.push('/money')}><Row justify="space-between"><T weight="semi">Back to Money</T><Ionicons name="chevron-forward" size={18} color={c.inkMuted} /></Row></Card>
    </Screen>
  );
}

export function BudgetsScreen() {
  const router = useRouter();
  const { c } = useTheme();
  const qc = useQueryClient();
  const invalidate = useMoneyInvalidate();
  const [month, setMonth] = useState(monthKey());
  const q = useQuery({ queryKey: ['budgets', month], queryFn: () => api.get<{ data: any[] }>(`/budgets${buildQuery({ month })}`) });
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => api.get<{ data: any[] }>('/categories?type=expense') });
  const [sheet, setSheet] = useState<'new' | 'edit' | null>(null);
  const [editing, setEditing] = useState<any>(null);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [limit, setLimit] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const expenseCats = cats.data?.data ?? [];
  const rows = q.data?.data ?? [];
  const totalLimit = rows.reduce((s, b) => s + Number(b.limitAmount), 0);
  const totalSpent = rows.reduce((s, b) => s + Number(b.spent), 0);
  const openNew = () => { setEditing(null); setCategoryId(null); setLimit(''); setError(null); setSheet('new'); };
  const openEdit = (b: any) => { setEditing(b); setCategoryId(b.categoryId); setLimit(String(Number(b.limitAmount))); setError(null); setSheet('edit'); };
  const save = async () => {
    const value = Number(limit);
    if (!(value >= 0) || !limit.trim()) { setError('Enter a valid monthly limit.'); return; }
    if (!categoryId) { setError('Pick an expense category.'); return; }
    if (sheet === 'new' && rows.some((b) => b.categoryId === categoryId)) { setError('This category already has a budget for the month. Edit it instead.'); return; }
    setSaving(true); setError(null);
    try {
      if (sheet === 'edit' && editing) await api.patch(`/budgets/${editing.id}`, { limitAmount: value, expectedVersion: editing.version });
      else await api.post('/budgets', { categoryId, month, limitAmount: value });
      setSheet(null); invalidate();
    } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); }
  };
  const remove = (b: any) => {
    Alert.alert('Remove budget?', `${b.category?.name ?? 'This budget'} for ${monthLabel(month)}.`, [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: async () => { try { await api.delete(`/budgets/${b.id}`); invalidate(); } catch (e) { Alert.alert('Could not remove', errorMessage(e)); } } }]);
  };
  void qc;
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={c.ink} />}>
      <PageHeader title="Budgets" subtitle="Monthly limits by category" fallback="/money" />
      <Row justify="space-between" style={{ backgroundColor: c.cream, borderWidth: 2, borderColor: c.line, borderRadius: radii.button, padding: 4 }}>
        <Pressable onPress={() => setMonth(shiftMonth(month, -1))} style={{ width: 44, height: 40, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="chevron-back" size={20} color={c.ink} /></Pressable>
        <T weight="bold">{monthLabel(month)}</T>
        <Pressable onPress={() => setMonth(shiftMonth(month, 1))} style={{ width: 44, height: 40, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="chevron-forward" size={20} color={c.ink} /></Pressable>
      </Row>
      <Card accent="primary" style={{ gap: spacing.sm }}>
        <Row justify="space-between"><View><T variant="label" color={c.inkMuted}>TOTAL BUDGETED</T><T variant="section">{inr(totalSpent)} <T variant="small" color={c.inkSoft}>of {inr(totalLimit)}</T></T></View><Badge label={`${totalLimit > 0 ? Math.round((totalSpent / totalLimit) * 100) : 0}% used`} tone={totalSpent > totalLimit ? 'coral' : 'yellow'} /></Row>
        <ProgressBar value={totalLimit > 0 ? (totalSpent / totalLimit) * 100 : 0} color={totalSpent > totalLimit ? c.coral : totalSpent / (totalLimit || 1) > 0.8 ? c.primary : c.green} />
        <T variant="caption" color={c.inkSoft}>Budgets only apply to expense categories and reset each month.</T>
      </Card>
      <Button title="Add budget for this month" icon="add" onPress={openNew} />
      {q.isLoading ? <LoadingView /> : q.isError ? <ErrorView message={errorMessage(q.error)} onRetry={() => void q.refetch()} /> : rows.length === 0 ? (
        <EmptyState icon="pie-chart-outline" title="No budgets yet" message={`Set limits for ${monthLabel(month)} to see how spending tracks against your plan.`} actionLabel="Create a budget" onAction={openNew} accent="green" />
      ) : rows.map((b) => {
        const pct = Number(b.limitAmount) > 0 ? (Number(b.spent) / Number(b.limitAmount)) * 100 : 0;
        return (
          <Card key={b.id} accent={b.overspent ? 'coral' : pct > 80 ? 'yellow' : 'green'} style={{ gap: spacing.sm }}>
            <Row justify="space-between" gap={spacing.sm}>
              <View style={{ flex: 1 }}><T variant="section">{b.category?.name ?? 'Category'}</T><T variant="caption" color={c.inkMuted}>{inr(b.spent)} spent · {inr(b.limitAmount)} limit</T></View>
              <Row gap={spacing.sm}><Pressable onPress={() => openEdit(b)} accessibilityLabel="Edit budget" style={{ width: 40, height: 40, borderRadius: 9, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="create-outline" size={18} color={c.ink} /></Pressable><Pressable onPress={() => remove(b)} accessibilityLabel="Delete budget" style={{ width: 40, height: 40, borderRadius: 9, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="trash-outline" size={18} color={c.coral} /></Pressable></Row>
            </Row>
            <ProgressBar value={pct} color={b.overspent ? c.coral : pct > 80 ? c.primary : c.green} height={14} />
            <Row justify="space-between">
              <T variant="small" weight="bold" color={b.overspent ? c.coral : c.inkSoft}>{b.overspent ? `Over budget by ${inr(Math.abs(b.remaining))}` : `${inr(b.remaining)} remaining`}</T>
              <T variant="small" weight="bold">{Math.round(pct)}%</T>
            </Row>
            {b.overspent ? <T variant="caption" color={c.coral}>You’ve crossed this limit. Consider a small pause on {b.category?.name ?? 'this category'}.</T> : null}
          </Card>
        );
      })}
      <Sheet visible={sheet !== null} onClose={() => setSheet(null)} title={sheet === 'edit' ? 'Edit budget' : 'New budget'} footer={<Button title={sheet === 'edit' ? 'Save budget' : 'Create budget'} loading={saving} onPress={save} icon="checkmark-circle-outline" />}>
        {sheet === 'new' ? (
          <View style={{ gap: spacing.sm }}><T variant="label" color={c.inkSoft}>EXPENSE CATEGORY · {monthLabel(month)}</T><Chips options={expenseCats.map((x) => ({ label: x.name, value: x.id }))} value={categoryId} onChange={(v) => setCategoryId(String(v))} accent="primary" /></View>
        ) : <T variant="small" color={c.inkMuted}>{editing?.category?.name} · {monthLabel(month)}</T>}
        <Input label="Monthly limit (₹)" value={limit} onChangeText={setLimit} keyboardType="decimal-pad" placeholder="e.g. 5000" icon="cash-outline" required />
        <T variant="caption" color={c.inkMuted}>Spending for this category in this month counts against the limit.</T>
        <ErrorNote message={error} />
      </Sheet>
    </Screen>
  );
}

export function CategoriesScreen() {
  const router = useRouter();
  const { c } = useTheme();
  const invalidate = useMoneyInvalidate();
  const [type, setType] = useState<'expense' | 'income'>('expense');
  const [sheet, setSheet] = useState<'new' | 'edit' | null>(null);
  const [editing, setEditing] = useState<any>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const q = useQuery({ queryKey: ['categories', 'all'], queryFn: () => api.get<{ data: any[] }>('/categories?includeArchived=true') });
  const rows = (q.data?.data ?? []).filter((x) => x.type === type);
  const openNew = () => { setEditing(null); setName(''); setError(null); setSheet('new'); };
  const openEdit = (cat: any) => { setEditing(cat); setName(cat.name); setError(null); setSheet('edit'); };
  const save = async () => {
    if (!name.trim()) { setError('Give the category a name.'); return; }
    setSaving(true); setError(null);
    try {
      if (sheet === 'edit' && editing) await api.patch(`/categories/${editing.id}`, { name: name.trim(), expectedVersion: editing.version });
      else await api.post('/categories', { name: name.trim(), type });
      setSheet(null); invalidate();
    } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); }
  };
  const toggleArchive = async (cat: any) => {
    try { await api.patch(`/categories/${cat.id}`, { archived: !cat.archivedAt, expectedVersion: cat.version }); invalidate(); } catch (e) { Alert.alert('Could not update category', errorMessage(e)); }
  };
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={c.ink} />}>
      <PageHeader title="Categories" subtitle="Organise where your money moves" fallback="/money" />
      <Chips options={[{ label: 'Expense categories', value: 'expense' }, { label: 'Income categories', value: 'income' }]} value={type} onChange={(v) => setType(v as typeof type)} accent="cyan" />
      <Button title={`New ${type} category`} icon="add" onPress={openNew} />
      {q.isLoading ? <LoadingView /> : q.isError ? <ErrorView message={errorMessage(q.error)} onRetry={() => void q.refetch()} /> : rows.length === 0 ? <EmptyState icon="pricetags-outline" title="No categories yet" message="Create a category to start organising transactions." actionLabel="New category" onAction={openNew} accent="cyan" /> : (
        <Card padded={false} style={{ paddingHorizontal: spacing.md }}>
          {rows.map((cat, i) => (
            <Row key={cat.id} gap={spacing.md} style={{ paddingVertical: spacing.md, minHeight: 58, borderBottomWidth: i === rows.length - 1 ? 0 : 1.5, borderBottomColor: c.line + '18', opacity: cat.archivedAt ? 0.55 : 1 }}>
              <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: cat.type === 'income' ? c.green : c.coral, borderWidth: 1.5, borderColor: c.line }} />
              <Pressable style={{ flex: 1 }} onPress={() => openEdit(cat)}><T weight="semi" style={cat.archivedAt ? { textDecorationLine: 'line-through' } : undefined}>{cat.name}</T><T variant="caption" color={c.inkMuted}>{cat.archivedAt ? 'Archived · hidden from new transactions' : cat.type === 'income' ? 'Income' : 'Expense'}{cat.isDefault ? ' · Default' : ''}</T></Pressable>
              <Pressable onPress={() => openEdit(cat)} accessibilityLabel={`Rename ${cat.name}`} hitSlop={8} style={{ width: 38, height: 38, borderRadius: 9, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="create-outline" size={17} color={c.ink} /></Pressable>
              <Pressable onPress={() => void toggleArchive(cat)} accessibilityLabel={cat.archivedAt ? `Restore ${cat.name}` : `Archive ${cat.name}`} hitSlop={8} style={{ width: 38, height: 38, borderRadius: 9, borderWidth: 2, borderColor: c.line, backgroundColor: cat.archivedAt ? c.green : c.cream, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={cat.archivedAt ? 'arrow-undo-outline' : 'archive-outline'} size={17} color={c.ink} /></Pressable>
            </Row>
          ))}
        </Card>
      )}
      <T variant="caption" color={c.inkMuted} center>Categories with existing transactions are archived, never deleted, so your history stays accurate.</T>
      <Sheet visible={sheet !== null} onClose={() => setSheet(null)} title={sheet === 'edit' ? 'Rename category' : `New ${type} category`} footer={<Button title="Save category" loading={saving} onPress={save} />}>
        <Input label="Category name" value={name} onChangeText={setName} placeholder={type === 'expense' ? 'e.g. Pets' : 'e.g. Freelance'} required maxLength={60} autoFocus />
        <ErrorNote message={error} />
      </Sheet>
    </Screen>
  );
}

export function SavingsScreen() {
  const router = useRouter();
  const { c } = useTheme();
  const invalidate = useMoneyInvalidate();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [goalSheet, setGoalSheet] = useState(false);
  const [contribSheet, setContribSheet] = useState(false);
  const [title, setTitle] = useState('');
  const [target, setTarget] = useState('');
  const [deadline, setDeadline] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayStr());
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const goals = useQuery({ queryKey: ['savings'], queryFn: () => api.get<{ data: any[] }>('/savings-goals?includeArchived=true') });
  const active = (goals.data?.data ?? []).filter((g) => !g.deletedAt);
  const selected = active.find((g) => g.id === selectedId) ?? active[0] ?? null;
  const contributions = useQuery({ queryKey: ['savings-contribs', selected?.id], queryFn: () => api.get<{ data: any[] }>(`/savings-goals/${selected.id}/contributions`), enabled: Boolean(selected?.id) });
  const total = active.reduce((s, g) => s + Number(g.currentAmount ?? 0), 0);
  const targetTotal = active.reduce((s, g) => s + Number(g.targetAmount ?? 0), 0);

  const createGoal = async () => {
    const t = Number(target);
    if (!title.trim() || !(t > 0)) { setError('Add a title and a target above zero.'); return; }
    setSaving(true); setError(null);
    try { const res = await api.post<{ data: { id: string } }>('/savings-goals', { title: title.trim(), targetAmount: t, deadline: deadline || null }); setGoalSheet(false); setTitle(''); setTarget(''); setDeadline(''); setSelectedId(res.data.id); invalidate(); } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); }
  };
  const contribute = async () => {
    const value = Number(amount);
    if (!selected || !Number.isFinite(value) || value === 0) { setError('Enter a non-zero contribution amount.'); return; }
    setSaving(true); setError(null);
    try { await api.post(`/savings-goals/${selected.id}/contributions`, { amount: value, occurredOn: date, note: note.trim() || null }); setContribSheet(false); setAmount(''); setNote(''); invalidate(); void contributions.refetch(); } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); }
  };
  const archive = (g: any) => {
    Alert.alert('Archive savings goal?', g.title, [{ text: 'Cancel', style: 'cancel' }, { text: 'Archive', style: 'destructive', onPress: async () => { try { await api.delete(`/savings-goals/${g.id}`); invalidate(); if (selectedId === g.id) setSelectedId(null); } catch (e) { Alert.alert('Could not archive', errorMessage(e)); } } }]);
  };
  return (
    <Screen refreshControl={<RefreshControl refreshing={goals.isRefetching} onRefresh={() => { void goals.refetch(); void contributions.refetch(); }} tintColor={c.ink} />}>
      <PageHeader title="Savings goals" subtitle="Put money aside, separately from spending" fallback="/money" />
      <Card accent="blue" style={{ backgroundColor: c.blue, gap: spacing.sm }}>
        <T variant="label" color={c.white} style={{ opacity: 0.85 }}>TOTAL SAVED</T>
        <T variant="display" color={c.white}>{inr(total)}</T>
        <T variant="small" color={c.white} style={{ opacity: 0.9 }}>Across {active.length} {active.length === 1 ? 'goal' : 'goals'} · target {inr(targetTotal)}</T>
        <ProgressBar value={targetTotal > 0 ? (total / targetTotal) * 100 : 0} color={c.primary} height={14} />
      </Card>
      <Button title="New savings goal" icon="add" onPress={() => { setError(null); setGoalSheet(true); }} />
      {goals.isLoading ? <LoadingView /> : goals.isError ? <ErrorView message={errorMessage(goals.error)} onRetry={() => void goals.refetch()} /> : active.length === 0 ? (
        <EmptyState icon="cash-outline" title="Start a savings goal" message="Emergency fund, a trip, a new laptop — give your savings a name and watch it grow." actionLabel="New savings goal" onAction={() => { setError(null); setGoalSheet(true); }} accent="green" />
      ) : (
        <>
          <SectionHeader title="Your goals" subtitle="Tap a goal to see contributions" />
          {active.map((g) => {
            const isSel = selected?.id === g.id;
            return (
              <Card key={g.id} accent={isSel ? 'primary' : g.status === 'completed' ? 'green' : 'blue'} onPress={() => setSelectedId(g.id)} style={{ gap: spacing.sm }}>
                <Row justify="space-between" gap={spacing.sm}>
                  <View style={{ flex: 1 }}><Row gap={6}><T weight="bold" size={18} numberOfLines={1} style={{ flexShrink: 1 }}>{g.title}</T>{g.status === 'completed' ? <Badge label="Reached" tone="green" /> : null}</Row><T variant="caption" color={c.inkMuted}>{g.deadline ? `Target date ${formatDate(g.deadline)}` : 'No deadline'}</T></View>
                  <T weight="bold">{g.progressPercent}%</T>
                </Row>
                <ProgressBar value={Number(g.progressPercent)} color={Number(g.progressPercent) >= 100 ? c.green : c.blue} height={12} />
                <Row justify="space-between"><T variant="small" weight="bold">{inr(g.currentAmount)} saved</T><T variant="caption" color={c.inkMuted}>of {inr(g.targetAmount)} · {inr(g.remainingAmount)} to go</T></Row>
              </Card>
            );
          })}
          {selected ? (
            <>
              <SectionHeader title={`Contributions · ${selected.title}`} subtitle={`${contributions.data?.data.length ?? 0} recorded`} actionLabel="Archive goal" onAction={() => archive(selected)} />
              <Button title={`Add money to ${selected.title}`} icon="add-circle-outline" variant="blue" onPress={() => { setAmount(''); setNote(''); setDate(todayStr()); setError(null); setContribSheet(true); }} />
              {contributions.isLoading ? <LoadingView compact /> : (contributions.data?.data.length ?? 0) === 0 ? <Card flat><T variant="small" color={c.inkMuted}>No contributions yet. Add the first deposit to get going.</T></Card> : (
                <Card padded={false} style={{ paddingHorizontal: spacing.md }}>
                  {contributions.data!.data.map((row, i, arr) => (
                    <Row key={row.id} justify="space-between" style={{ paddingVertical: spacing.md, minHeight: 52, borderBottomWidth: i === arr.length - 1 ? 0 : 1.5, borderBottomColor: c.line + '18' }}>
                      <View style={{ flex: 1 }}><T weight="semi">{row.note || (Number(row.amount) >= 0 ? 'Contribution' : 'Withdrawal')}</T><T variant="caption" color={c.inkMuted}>{formatDate(row.occurredOn)}</T></View>
                      <T weight="bold" color={Number(row.amount) >= 0 ? c.green : c.coral}>{Number(row.amount) >= 0 ? '+' : '−'}{inr(Math.abs(Number(row.amount)))}</T>
                    </Row>
                  ))}
                </Card>
              )}
            </>
          ) : null}
          <Card accent="cyan"><T variant="caption" color={c.inkSoft}>Savings contributions are not expenses. Your monthly balance only reflects income minus expenses, so moving money into savings never makes you look “over budget”.</T></Card>
        </>
      )}
      <Sheet visible={goalSheet} onClose={() => setGoalSheet(false)} title="New savings goal" footer={<Button title="Create goal" loading={saving} onPress={createGoal} icon="checkmark-circle-outline" />}>
        <Input label="Goal name" value={title} onChangeText={setTitle} placeholder="e.g. Emergency fund" required maxLength={120} autoFocus />
        <Input label="Target amount (₹)" value={target} onChangeText={setTarget} keyboardType="decimal-pad" placeholder="e.g. 100000" icon="cash-outline" required />
        <DateField label="Target date (optional)" value={deadline} onChange={setDeadline} />
        <ErrorNote message={error} />
      </Sheet>
      <Sheet visible={contribSheet} onClose={() => setContribSheet(false)} title={`Add to ${selected?.title ?? 'savings'}`} footer={<Button title="Add contribution" loading={saving} onPress={contribute} icon="add-circle-outline" />}>
        <Input label="Amount (₹)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="e.g. 2000" icon="cash-outline" required hint="Use a negative amount to record a withdrawal." autoFocus />
        <DateField label="Date" value={date} onChange={setDate} />
        <Input label="Note (optional)" value={note} onChangeText={setNote} placeholder="e.g. February deposit" />
        <ErrorNote message={error} />
      </Sheet>
      <Button title="Back to Money" variant="secondary" icon="arrow-back" onPress={() => router.replace('/money')} />
    </Screen>
  );
}

export function SubscriptionsScreen() {
  const router = useRouter();
  const { c } = useTheme();
  const invalidate = useMoneyInvalidate();
  const q = useQuery({ queryKey: ['subscriptions'], queryFn: () => api.get<{ data: any[] }>('/subscriptions') });
  const [sheet, setSheet] = useState<'new' | 'edit' | null>(null);
  const [editing, setEditing] = useState<any>(null);
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [cycle, setCycle] = useState('monthly');
  const [nextRenewal, setNextRenewal] = useState(todayStr());
  const [reminderDays, setReminderDays] = useState('1');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const rows = q.data?.data ?? [];
  const monthly = rows.filter((r) => r.enabled).reduce((sum, r) => {
    const amt = Number(r.amount);
    const factor = r.cycle === 'weekly' ? 52 / 12 : r.cycle === 'monthly' ? 1 : r.cycle === 'quarterly' ? 1 / 3 : r.cycle === 'half_yearly' ? 1 / 6 : 1 / 12;
    return sum + amt * factor;
  }, 0);
  const openNew = () => { setEditing(null); setName(''); setAmount(''); setCycle('monthly'); setNextRenewal(todayStr()); setReminderDays('1'); setError(null); setSheet('new'); };
  const openEdit = (s: any) => { setEditing(s); setName(s.name); setAmount(String(Number(s.amount))); setCycle(s.cycle); setNextRenewal(String(s.nextRenewal).slice(0, 10)); setReminderDays(String(s.reminderDaysBefore ?? 1)); setError(null); setSheet('edit'); };
  const save = async () => {
    const value = Number(amount);
    if (!name.trim() || !(value > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(nextRenewal)) { setError('Add a name, an amount above zero and a valid next renewal date.'); return; }
    setSaving(true); setError(null);
    const payload = { name: name.trim(), amount: value, cycle, nextRenewal, reminderDaysBefore: Math.max(0, Math.min(30, Number(reminderDays) || 0)) };
    try {
      if (sheet === 'edit' && editing) await api.patch(`/subscriptions/${editing.id}`, { ...payload, expectedVersion: editing.version });
      else await api.post('/subscriptions', { ...payload, enabled: true });
      setSheet(null); invalidate();
    } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); }
  };
  const toggle = async (s: any) => { try { await api.patch(`/subscriptions/${s.id}`, { enabled: !s.enabled, expectedVersion: s.version }); invalidate(); } catch (e) { Alert.alert('Could not update subscription', errorMessage(e)); } };
  const remove = (s: any) => { Alert.alert('Remove subscription?', `${s.name} will be archived.`, [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: async () => { try { await api.delete(`/subscriptions/${s.id}`); invalidate(); } catch (e) { Alert.alert('Could not remove', errorMessage(e)); } } }]); };
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={c.ink} />}>
      <PageHeader title="Subscriptions" subtitle="Track recurring payments — you pay them yourself" fallback="/money" />
      <Card accent="cyan" style={{ gap: spacing.sm }}>
        <Row justify="space-between"><View><T variant="label" color={c.inkMuted}>ESTIMATED MONTHLY COST</T><T variant="section">{inr(monthly)}</T></View><Ionicons name="repeat" size={28} color={c.ink} /></Row>
        <T variant="caption" color={c.inkSoft}>LifePilot never charges or auto-pays these. It’s a simple reminder ledger for bills you already have.</T>
      </Card>
      <Button title="Add subscription" icon="add" onPress={openNew} />
      {q.isLoading ? <LoadingView /> : q.isError ? <ErrorView message={errorMessage(q.error)} onRetry={() => void q.refetch()} /> : rows.length === 0 ? (
        <EmptyState icon="repeat-outline" title="No subscriptions tracked" message="Add music apps, cloud storage or memberships so renewal dates never sneak up on you." actionLabel="Add subscription" onAction={openNew} accent="cyan" />
      ) : rows.map((s) => {
        const daysLeft = Math.ceil((new Date(`${String(s.nextRenewal).slice(0, 10)}T12:00:00`).getTime() - Date.now()) / 86400000);
        return (
          <Card key={s.id} accent={s.enabled ? 'cyan' : undefined} style={{ gap: spacing.sm, opacity: s.enabled ? 1 : 0.6 }}>
            <Row justify="space-between" gap={spacing.sm}>
              <View style={{ flex: 1 }}><T weight="bold" size={18}>{s.name}</T><T variant="caption" color={c.inkMuted}>{inr(s.amount)} · {String(s.cycle).replace('_', '-')} · renews {formatDate(s.nextRenewal)}{s.enabled ? daysLeft <= (s.reminderDaysBefore ?? 1) && daysLeft >= 0 ? ' · due soon' : '' : ' · paused'}</T></View>
              <View style={{ alignItems: 'flex-end' }}><Badge label={s.enabled ? 'Active' : 'Paused'} tone={s.enabled ? 'green' : 'neutral'} /><T variant="caption" color={c.inkMuted} style={{ marginTop: 4 }}>{daysLeft < 0 ? `${Math.abs(daysLeft)}d ago` : daysLeft === 0 ? 'Today' : `in ${daysLeft}d`}</T></View>
            </Row>
            <Row gap={spacing.sm} wrap>
              <Pressable onPress={() => openEdit(s)} style={{ minHeight: 40, paddingHorizontal: 12, borderRadius: 8, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, flexDirection: 'row', alignItems: 'center', gap: 5 }}><Ionicons name="create-outline" size={16} color={c.ink} /><T variant="small" weight="bold">Edit</T></Pressable>
              <Pressable onPress={() => void toggle(s)} style={{ minHeight: 40, paddingHorizontal: 12, borderRadius: 8, borderWidth: 2, borderColor: c.line, backgroundColor: s.enabled ? c.cream : c.green, flexDirection: 'row', alignItems: 'center', gap: 5 }}><Ionicons name={s.enabled ? 'pause-outline' : 'play-outline'} size={16} color={c.ink} /><T variant="small" weight="bold">{s.enabled ? 'Pause' : 'Resume'}</T></Pressable>
              <Pressable onPress={() => remove(s)} style={{ minHeight: 40, paddingHorizontal: 12, borderRadius: 8, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, flexDirection: 'row', alignItems: 'center', gap: 5 }}><Ionicons name="trash-outline" size={16} color={c.coral} /><T variant="small" weight="bold">Remove</T></Pressable>
            </Row>
          </Card>
        );
      })}
      <Sheet visible={sheet !== null} onClose={() => setSheet(null)} title={sheet === 'edit' ? 'Edit subscription' : 'New subscription'} footer={<Button title="Save subscription" loading={saving} onPress={save} icon="checkmark-circle-outline" />}>
        <Input label="Name" value={name} onChangeText={setName} placeholder="e.g. Music streaming" required autoFocus />
        <Input label="Amount (₹)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="e.g. 199" icon="cash-outline" required />
        <View style={{ gap: spacing.sm }}><T variant="label" color={c.inkSoft}>BILLING CYCLE</T><Chips options={CYCLES} value={cycle} onChange={(v) => setCycle(String(v))} accent="cyan" /></View>
        <DateField label="Next renewal" value={nextRenewal} onChange={setNextRenewal} required />
        <Input label="Remind me before (days)" value={reminderDays} onChangeText={setReminderDays} keyboardType="numeric" icon="alarm-outline" hint="0–30 days before renewal." />
        <ErrorNote message={error} />
      </Sheet>
      <Button title="Back to Money" variant="secondary" icon="arrow-back" onPress={() => router.replace('/money')} />
    </Screen>
  );
}

export function FinanceReportScreen() {
  const router = useRouter();
  const { c } = useTheme();
  const today = todayStr();
  const [from, setFrom] = useState(`${monthKey()}-01`);
  const [to, setTo] = useState(today);
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['finance-report', from, to], queryFn: () => api.get<{ data: any }>(`/finance/reports${buildQuery({ from, to })}`), enabled: /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) });
  const d = q.data?.data;
  const shareCsv = async () => {
    setSharing(true); setError(null);
    try {
      const csv = await api.get<string>(`/finance/reports${buildQuery({ from, to, format: 'csv' })}`, { headers: { Accept: 'text/csv' } });
      await Share.share({ title: `LifePilot finance ${from} to ${to}`, message: typeof csv === 'string' ? csv : JSON.stringify(csv) });
    } catch (e) { setError(errorMessage(e)); } finally { setSharing(false); }
  };
  const expCats = (d?.categoryTotals ?? []).filter((x: any) => x.type === 'expense');
  return (
    <Screen>
      <PageHeader title="Finance report" subtitle="Income, expenses and category breakdown" fallback="/money" />
      <Card style={{ gap: spacing.md }}>
        <DateField label="From" value={from} onChange={setFrom} />
        <DateField label="To" value={to} onChange={setTo} />
        <Row gap={spacing.sm} wrap>
          <Pressable onPress={() => { setFrom(`${monthKey()}-01`); setTo(today); }} style={{ minHeight: 38, paddingHorizontal: 12, borderRadius: 19, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, justifyContent: 'center' }}><T variant="caption" weight="bold">This month</T></Pressable>
          <Pressable onPress={() => { const prev = shiftMonth(monthKey(), -1); setFrom(`${prev}-01`); setTo(`${prev}-${new Date(Number(prev.slice(0, 4)), Number(prev.slice(5, 7)), 0).getDate()}`); }} style={{ minHeight: 38, paddingHorizontal: 12, borderRadius: 19, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, justifyContent: 'center' }}><T variant="caption" weight="bold">Last month</T></Pressable>
          <Pressable onPress={() => { const y = new Date().getFullYear(); setFrom(`${y}-01-01`); setTo(`${y}-12-31`); }} style={{ minHeight: 38, paddingHorizontal: 12, borderRadius: 19, borderWidth: 2, borderColor: c.line, backgroundColor: c.cream, justifyContent: 'center' }}><T variant="caption" weight="bold">This year</T></Pressable>
        </Row>
      </Card>
      {from > to ? <ErrorNote message="The start date must be on or before the end date." /> : q.isLoading ? <LoadingView label="Crunching numbers…" /> : q.isError ? <ErrorView message={errorMessage(q.error)} onRetry={() => void q.refetch()} /> : d ? (
        <>
          <Row gap={spacing.sm} align="stretch">
            <Card accent="green" style={{ flex: 1 }}><T variant="caption" color={c.inkMuted}>INCOME</T><T weight="bold" size={19} color={c.green}>{inr(d.income)}</T></Card>
            <Card accent="coral" style={{ flex: 1 }}><T variant="caption" color={c.inkMuted}>EXPENSES</T><T weight="bold" size={19}>{inr(d.expenses)}</T></Card>
          </Row>
          <Card accent="primary" style={{ backgroundColor: c.primary }}><T variant="label" color={c.inkSoft}>NET BALANCE · {d.transactionCount} TRANSACTIONS</T><T weight="bold" size={30}>{inr(d.balance)}</T><T variant="caption" color={c.inkSoft}>{formatDate(d.period.from)} to {formatDate(d.period.to)}</T></Card>
          <SectionHeader title="Expense breakdown" subtitle="All categories in range" />
          {expCats.length === 0 ? <Card flat><T variant="small" color={c.inkMuted}>No expenses recorded in this period.</T></Card> : (
            <Card style={{ gap: spacing.md }}>
              {expCats.map((cat: any, i: number) => { const pct = d.expenses > 0 ? (cat.total / d.expenses) * 100 : 0; return (
                <View key={`${cat.categoryId}-${cat.type}`} style={{ gap: 5 }}>
                  <Row justify="space-between"><T variant="small" weight="semi">{cat.categoryName}</T><T variant="small" weight="bold">{inr(cat.total)}</T></Row>
                  <ProgressBar value={pct} color={c[PALETTE_KEYS[i % PALETTE_KEYS.length]!]} height={10} />
                  <T variant="caption" color={c.inkMuted}>{Math.round(pct)}% of expenses</T>
                </View>
              ); })}
            </Card>
          )}
          <SectionHeader title="Share a CSV" subtitle="For your own spreadsheet or records" />
          <ErrorNote message={error} />
          <Button title="Export / share CSV" icon="download-outline" loading={sharing} onPress={() => void shareCsv()} />
          <Button title="Generate full export in Data & exports" variant="secondary" icon="document-text-outline" onPress={() => router.push('/settings/data')} />
        </>
      ) : null}
    </Screen>
  );
}
