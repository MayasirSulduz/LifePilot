import React, { createContext, useContext, type ReactNode } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  type TextInputProps,
  type TextProps,
  View,
  type ViewStyle,
  type StyleProp,
  type TextStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useTheme, fonts, radii, spacing, accentFor } from '../lib/theme';
import { useAppStore } from '../state/app';

type IoniconName = keyof typeof Ionicons.glyphMap;
const ScreenDensityContext = createContext<'comfortable' | 'compact'>('comfortable');

// ─── Text ────────────────────────────────────────────────────────────────
export function T({
  variant = 'body', color, weight, size, style, center, children, ...rest
}: TextProps & {
  variant?: 'display' | 'title' | 'section' | 'subtitle' | 'body' | 'small' | 'caption' | 'label' | 'mono';
  color?: string; weight?: 'regular' | 'medium' | 'semi' | 'bold'; size?: number; center?: boolean;
}) {
  const { c } = useTheme();
  const scale = useScale();
  const variantSize: Record<string, number> = { display: 34, title: 28, section: 20, subtitle: 18, body: 16, small: 14, caption: 12, label: 12, mono: 13 };
  const family = weight ? fonts[weight] : variant === 'title' || variant === 'display' || variant === 'section' ? fonts.bold : variant === 'label' ? fonts.bold : fonts.regular;
  return (
    <Text
      {...rest}
      style={[
        {
          color: color ?? c.ink,
          fontFamily: family,
          fontSize: (size ?? variantSize[variant] ?? 16) * scale,
          lineHeight: (size ?? variantSize[variant] ?? 16) * 1.32 * scale,
          textAlign: center ? 'center' : undefined,
          letterSpacing: variant === 'label' ? 0.7 : 0,
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

function useScale() {
  const scale = useAppStore((s) => s.textScale);
  return typeof scale === 'number' && scale > 0 ? scale : 1;
}

// ─── Screen ──────────────────────────────────────────────────────────────
export function Screen({
  children, scroll = true, padded = true, bg, refreshControl, contentStyle, footer, keyboard = true, density = 'comfortable',
}: {
  children: ReactNode; scroll?: boolean; padded?: boolean; bg?: string; refreshControl?: React.ReactElement<any>;
  contentStyle?: StyleProp<ViewStyle>; footer?: ReactNode; keyboard?: boolean; density?: 'comfortable' | 'compact';
}) {
  const { c } = useTheme();
  const { width } = useWindowDimensions();
  const horizontalPadding = density === 'compact' || width < 360 ? spacing.md : spacing.lg;
  const contentGap = density === 'compact' ? spacing.md : spacing.lg;
  const responsiveContent: ViewStyle = {
    width: '100%',
    maxWidth: 960,
    alignSelf: 'center',
    paddingHorizontal: padded ? horizontalPadding : 0,
  };
  const inner = scroll ? (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={[responsiveContent, { paddingTop: padded ? spacing.lg : 0, paddingBottom: 120, gap: contentGap }, contentStyle]}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      refreshControl={refreshControl}
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[{ flex: 1 }, responsiveContent, { paddingVertical: padded ? spacing.lg : 0 }, contentStyle]}>{children}</View>
  );
  const body = keyboard && Platform.OS === 'ios' ? <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">{inner}</KeyboardAvoidingView> : inner;
  return (
    <ScreenDensityContext.Provider value={density}>
      <SafeAreaView style={{ flex: 1, backgroundColor: bg ?? c.paper }}>
        {body}
        {footer}
      </SafeAreaView>
    </ScreenDensityContext.Provider>
  );
}

export function PageHeader({ title, subtitle, back = true, right, fallback = '/home' }: {
  title: string; subtitle?: string; back?: boolean; right?: ReactNode; fallback?: string;
}) {
  const router = useRouter();
  const { c, shadowSm } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.xs }}>
      {back ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={() => (router.canGoBack() ? router.back() : router.replace(fallback as never))}
          style={({ pressed }) => [{ width: 48, height: 48, borderWidth: 2, borderColor: c.line, borderRadius: radii.button, backgroundColor: c.cream, alignItems: 'center', justifyContent: 'center', ...shadowSm(3) }, pressed && { transform: [{ translateY: 2 }], shadowOpacity: 0, elevation: 0 }]}
        >
          <Ionicons name="arrow-back" size={22} color={c.ink} />
        </Pressable>
      ) : null}
      <View style={{ flex: 1 }}>
        <T variant="title" numberOfLines={2}>{title}</T>
        {subtitle ? <T variant="small" color={c.inkMuted} style={{ marginTop: 2 }}>{subtitle}</T> : null}
      </View>
      {right}
    </View>
  );
}

// ─── Card ────────────────────────────────────────────────────────────────
export function Card({ children, style, onPress, accent, padded = true, flat = false }: {
  children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; accent?: 'coral' | 'cyan' | 'green' | 'blue' | 'yellow' | 'primary'; padded?: boolean; flat?: boolean;
}) {
  const { c, shadow, shadowSm } = useTheme();
  const density = useContext(ScreenDensityContext);
  const base: ViewStyle = {
    backgroundColor: c.cream, borderRadius: radii.card, borderWidth: 2, borderColor: c.line,
    padding: padded ? density === 'compact' ? spacing.md : spacing.lg : 0, ...(flat ? shadowSm(2) : shadow(density === 'compact' ? 3 : 4)),
    overflow: 'visible',
  };
  const accentBar = accent ? <View style={{ position: 'absolute', top: 0, left: 0, bottom: 0, width: 6, backgroundColor: accentFor(c, accent), borderTopLeftRadius: 8, borderBottomLeftRadius: 8 }} /> : null;
  if (onPress) {
    return (
      <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [base, accent ? { paddingLeft: spacing.xl + 2 } : null, style, pressed && { transform: [{ translateY: 2 }], shadowOpacity: 1, elevation: 2, boxShadow: undefined }]}>
        {accentBar}
        {children}
      </Pressable>
    );
  }
  return <View style={[base, accent ? { paddingLeft: spacing.xl + 2 } : null, style]}>{accentBar}{children}</View>;
}

// ─── Button ──────────────────────────────────────────────────────────────
export function Button({
  title, onPress, variant = 'primary', icon, loading = false, disabled = false, full = true, size = 'md', style, testID,
}: {
  title: string; onPress?: () => void; variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'coral' | 'cyan' | 'green' | 'blue'; icon?: IoniconName;
  loading?: boolean; disabled?: boolean; full?: boolean; size?: 'sm' | 'md' | 'lg'; style?: StyleProp<ViewStyle>; testID?: string;
}) {
  const { c, shadowSm, dark } = useTheme();
  const bg = variant === 'primary' ? c.primary : variant === 'secondary' ? c.cream : variant === 'ghost' ? 'transparent' : variant === 'coral' ? c.coral : variant === 'cyan' ? c.cyan : variant === 'green' ? c.green : variant === 'blue' ? c.blue : c.coral;
  const fg = variant === 'primary' || variant === 'cyan' || variant === 'green' ? c.ink : variant === 'ghost' ? c.ink : dark && variant === 'secondary' ? c.ink : variant === 'secondary' ? c.ink : c.white;
  const height = size === 'lg' ? 56 : size === 'sm' ? 42 : 50;
  const isDisabled = disabled || loading;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => [
        {
          minHeight: height, paddingHorizontal: spacing.lg, borderRadius: radii.button,
          borderWidth: variant === 'ghost' ? 0 : 2, borderColor: c.line, backgroundColor: bg,
          alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: spacing.sm,
          alignSelf: full ? 'stretch' : 'flex-start',
          ...(variant === 'ghost' ? {} : shadowSm(pressed ? 1 : 3)),
          opacity: isDisabled ? 0.55 : 1,
        },
        pressed && { transform: [{ translateY: 2 }] },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : icon ? <Ionicons name={icon} size={size === 'sm' ? 17 : 20} color={fg} /> : null}
      <T weight="bold" size={size === 'sm' ? 14 : 16} color={fg} style={{ letterSpacing: 0.2 }}>{title}</T>
    </Pressable>
  );
}

export function IconButton({ icon, onPress, label, variant = 'secondary', disabled, size = 48, color, testID }: {
  icon: IoniconName; onPress?: () => void; label: string; variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'cyan' | 'coral'; disabled?: boolean; size?: number; color?: string; testID?: string;
}) {
  const { c, shadowSm } = useTheme();
  const bg = variant === 'primary' ? c.primary : variant === 'cyan' ? c.cyan : variant === 'coral' || variant === 'danger' ? c.coral : variant === 'ghost' ? 'transparent' : c.cream;
  const fg = color ?? (variant === 'coral' || variant === 'danger' ? c.white : c.ink);
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [{
        width: size, height: size, borderRadius: radii.button, backgroundColor: bg, alignItems: 'center', justifyContent: 'center',
        borderWidth: variant === 'ghost' ? 0 : 2, borderColor: c.line, ...(variant === 'ghost' ? {} : shadowSm(pressed ? 1 : 3)), opacity: disabled ? 0.5 : 1,
      }, pressed && { transform: [{ translateY: 2 }] }]}
    >
      <Ionicons name={icon} size={size > 44 ? 22 : 20} color={fg} />
    </Pressable>
  );
}

// ─── Form fields ─────────────────────────────────────────────────────────
export function FieldLabel({ children, required }: { children: ReactNode; required?: boolean }) {
  const { c } = useTheme();
  return (
    <T variant="label" color={c.inkSoft} style={{ marginBottom: 6 }}>
      {children}{required ? <T variant="label" color={c.coral}> *</T> : null}
    </T>
  );
}

export function Input({ label, error, hint, icon, right, required, inputStyle, ...rest }: TextInputProps & {
  label?: string; error?: string | null; hint?: string; icon?: IoniconName; right?: ReactNode; required?: boolean; inputStyle?: StyleProp<TextStyle>;
}) {
  const { c } = useTheme();
  const [focused, setFocused] = React.useState(false);
  return (
    <View style={{ gap: 2 }}>
      {label ? <FieldLabel required={required}>{label}</FieldLabel> : null}
      <View style={{
        flexDirection: 'row', alignItems: rest.multiline ? 'flex-start' : 'center', gap: spacing.sm,
        backgroundColor: c.white, borderWidth: 2, borderColor: error ? c.coral : focused ? c.ink : c.line, borderRadius: radii.button,
        paddingHorizontal: spacing.md, minHeight: 50,
      }}>
        {icon ? <Ionicons name={icon} size={19} color={c.inkMuted} style={{ marginTop: rest.multiline ? 12 : 0 }} /> : null}
        <TextInput
          {...rest}
          placeholderTextColor={c.inkMuted}
          onFocus={(e) => { setFocused(true); rest.onFocus?.(e); }}
          onBlur={(e) => { setFocused(false); rest.onBlur?.(e); }}
          style={[{ flex: 1, color: c.ink, fontFamily: fonts.regular, fontSize: 16, paddingVertical: rest.multiline ? 12 : 10, minHeight: rest.multiline ? 104 : 46, textAlignVertical: rest.multiline ? 'top' : 'center' }, inputStyle]}
        />
        {right}
      </View>
      {error ? <T variant="caption" color={c.danger} style={{ marginTop: 4 }}>{error}</T> : hint ? <T variant="caption" color={c.inkMuted} style={{ marginTop: 4 }}>{hint}</T> : null}
    </View>
  );
}

export function Chip({ label, selected, onPress, accent = 'primary', icon, small }: {
  label: string; selected?: boolean; onPress?: () => void; accent?: 'coral' | 'cyan' | 'green' | 'blue' | 'yellow' | 'primary'; icon?: IoniconName; small?: boolean;
}) {
  const { c } = useTheme();
  const activeBg = accentFor(c, accent);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [{
        minHeight: small ? 36 : 42, paddingHorizontal: small ? 12 : 14, borderRadius: radii.pill, borderWidth: 2, borderColor: c.line,
        backgroundColor: selected ? activeBg : c.cream, flexDirection: 'row', alignItems: 'center', gap: 6,
      }, pressed && { opacity: 0.8 }]}
    >
      {icon ? <Ionicons name={icon} size={14} color={c.ink} /> : null}
      <T weight={selected ? 'bold' : 'medium'} size={small ? 12 : 14}>{label}</T>
    </Pressable>
  );
}

export function Chips({ options, value, onChange, multiple, accent }: {
  options: { label: string; value: string; icon?: IoniconName }[]; value: string | string[] | null | undefined;
  onChange: (value: string | string[]) => void; multiple?: boolean; accent?: 'coral' | 'cyan' | 'green' | 'blue' | 'yellow' | 'primary';
}) {
  const selectedValues = Array.isArray(value) ? value : value ? [value] : [];
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
      {options.map((opt) => {
        const selected = selectedValues.includes(opt.value);
        return (
          <Chip
            key={opt.value}
            label={opt.label}
            icon={opt.icon}
            accent={accent}
            selected={selected}
            onPress={() => {
              if (multiple) onChange(selected ? selectedValues.filter((v) => v !== opt.value) : [...selectedValues, opt.value]);
              else onChange(opt.value);
            }}
          />
        );
      })}
    </View>
  );
}

export function Segmented({ options, value, onChange }: {
  options: { label: string; value: string }[]; value: string; onChange: (value: string) => void;
}) {
  const { c, shadowSm } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <Pressable key={opt.value} onPress={() => onChange(opt.value)} accessibilityRole="button" accessibilityState={{ selected: active }}
            style={{ minHeight: 42, paddingHorizontal: 14, borderRadius: radii.pill, borderWidth: 2, borderColor: c.line, backgroundColor: active ? c.primary : c.cream, justifyContent: 'center', ...(active ? shadowSm(2) : {}) }}>
            <T weight="bold" size={14}>{opt.label}</T>
          </Pressable>
        );
      })}
    </View>
  );
}

export function DateField({ label, value, onChange, required, hint, error }: { label: string; value: string; onChange: (value: string) => void; required?: boolean; hint?: string; error?: string | null }) {
  const { c } = useTheme();
  // eslint-disable-next-line react-hooks/purity
  const todayStr = React.useMemo(() => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10), []);
  // eslint-disable-next-line react-hooks/purity
  const tomorrow = React.useMemo(() => new Date(Date.now() + 86400000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10), []);
  return (
    <View>
      <Input label={label} value={value} onChangeText={onChange} placeholder="YYYY-MM-DD" icon="calendar-outline" required={required} error={error} hint={hint} keyboardType="numbers-and-punctuation" autoCapitalize="none" />
      <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: 6 }}>
        <Chip small label="Today" selected={value === todayStr} onPress={() => onChange(todayStr)} />
        <Chip small label="Tomorrow" selected={value === tomorrow} onPress={() => onChange(tomorrow)} />
        {value ? <Chip small label="Clear" onPress={() => onChange('')} /> : null}
      </View>
    </View>
  );
}

export function ErrorNote({ message }: { message?: string | null }) {
  const { c } = useTheme();
  if (!message) return null;
  return (
    <View style={{ backgroundColor: c.coral + '22', borderWidth: 2, borderColor: c.coral, borderRadius: radii.button, padding: spacing.md, flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' }}>
      <Ionicons name="alert-circle" size={18} color={c.coral} style={{ marginTop: 1 }} />
      <T variant="small" color={c.ink} style={{ flex: 1 }}>{message}</T>
    </View>
  );
}

// ─── Feedback / layout ───────────────────────────────────────────────────
export function Badge({ label, tone = 'yellow', icon }: { label: string; tone?: 'yellow' | 'coral' | 'cyan' | 'green' | 'blue' | 'neutral'; icon?: IoniconName }) {
  const { c } = useTheme();
  const bg = tone === 'yellow' ? c.primary : tone === 'coral' ? c.coral : tone === 'cyan' ? c.cyan : tone === 'green' ? c.green : tone === 'blue' ? c.blue : c.paperDeep;
  const fg = tone === 'coral' || tone === 'blue' ? c.white : c.ink;
  return (
    <View style={{ backgroundColor: bg, borderWidth: 2, borderColor: c.line, borderRadius: radii.pill, paddingHorizontal: 9, paddingVertical: 3, flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' }}>
      {icon ? <Ionicons name={icon} size={11} color={fg} /> : null}
      <T variant="label" size={11} color={fg} style={{ letterSpacing: 0.4 }}>{label}</T>
    </View>
  );
}

export function ProgressBar({ value, color, height = 12, showLabel = false }: { value: number; color?: string; height?: number; showLabel?: boolean }) {
  const { c } = useTheme();
  const pct = Math.max(0, Math.min(100, value));
  return (
    <View style={{ gap: 4 }}>
      <View style={{ height, borderRadius: height, borderWidth: 2, borderColor: c.line, backgroundColor: c.paperDeep, overflow: 'hidden' }}>
        <View style={{ width: `${pct}%`, height: '100%', backgroundColor: color ?? c.green }} />
      </View>
      {showLabel ? <T variant="caption" color={c.inkMuted}>{Math.round(pct)}%</T> : null}
    </View>
  );
}

export function SectionHeader({ title, subtitle, actionLabel, onAction }: { title: string; subtitle?: string; actionLabel?: string; onAction?: () => void }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: spacing.sm, marginTop: spacing.xs }}>
      <View style={{ flex: 1 }}>
        <T variant="section">{title}</T>
        {subtitle ? <T variant="caption" color={c.inkMuted}>{subtitle}</T> : null}
      </View>
      {actionLabel && onAction ? (
        <Pressable onPress={onAction} hitSlop={10} accessibilityRole="button" style={{ minHeight: 36, justifyContent: 'center' }}>
          <T variant="small" weight="bold" style={{ textDecorationLine: 'underline' }}>{actionLabel}</T>
        </Pressable>
      ) : null}
    </View>
  );
}

export function Row({ children, gap = spacing.sm, align = 'center', justify = 'flex-start', wrap = false, style }: {
  children: ReactNode; gap?: number; align?: ViewStyle['alignItems']; justify?: ViewStyle['justifyContent']; wrap?: boolean; style?: StyleProp<ViewStyle>;
}) {
  return <View style={[{ flexDirection: 'row', alignItems: align, justifyContent: justify, gap, flexWrap: wrap ? 'wrap' : 'nowrap' }, style]}>{children}</View>;
}

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  return <View style={[{ height: 2, backgroundColor: c.line, opacity: 0.12, borderRadius: 2 }, style]} />;
}

export function EmptyState({ icon = 'sparkles-outline', title, message, actionLabel, onAction, accent = 'cyan' }: {
  icon?: IoniconName; title: string; message?: string; actionLabel?: string; onAction?: () => void; accent?: 'coral' | 'cyan' | 'green' | 'blue' | 'yellow' | 'primary';
}) {
  const { c, shadowSm } = useTheme();
  return (
    <View style={{ alignItems: 'center', paddingVertical: spacing.xxxl, paddingHorizontal: spacing.lg, gap: spacing.md }}>
      <View style={{ width: 76, height: 76, borderRadius: 38, borderWidth: 2, borderColor: c.line, backgroundColor: accentFor(c, accent), alignItems: 'center', justifyContent: 'center', ...shadowSm(4), transform: [{ rotate: '-4deg' }] }}>
        <Ionicons name={icon} size={34} color={c.ink} />
      </View>
      <T variant="section" center>{title}</T>
      {message ? <T variant="small" color={c.inkMuted} center style={{ maxWidth: 300 }}>{message}</T> : null}
      {actionLabel && onAction ? <Button title={actionLabel} onPress={onAction} icon="add" full={false} /> : null}
    </View>
  );
}

export function LoadingView({ label = 'Loading…', compact = false }: { label?: string; compact?: boolean }) {
  const { c } = useTheme();
  return (
    <View style={{ alignItems: 'center', justifyContent: 'center', paddingVertical: compact ? spacing.xl : 64, gap: spacing.sm, flex: compact ? undefined : 1 }}>
      <ActivityIndicator color={c.ink} size="large" />
      <T variant="small" color={c.inkMuted}>{label}</T>
    </View>
  );
}

export function ErrorView({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View style={{ padding: spacing.lg, gap: spacing.md }}>
      <EmptyState icon="cloud-offline-outline" title="Couldn't load this" message={message} actionLabel={onRetry ? 'Try again' : undefined} onAction={onRetry} accent="coral" />
    </View>
  );
}

export function Fab({ icon = 'add', label, onPress, bottom = 24, accent = 'primary' }: { icon?: IoniconName; label?: string; onPress: () => void; bottom?: number; accent?: 'primary' | 'coral' | 'cyan' | 'green' | 'blue' }) {
  const { c, shadow } = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label ?? 'Add'} style={({ pressed }) => [{
      position: 'absolute', right: spacing.lg, bottom, minHeight: 54, paddingHorizontal: label ? spacing.xl : 0, width: label ? undefined : 54, borderRadius: label ? 27 : 27,
      backgroundColor: accentFor(c, accent), borderWidth: 2, borderColor: c.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, ...shadow(4),
      transform: [{ rotate: pressed ? '0deg' : '-2deg' }, { translateY: pressed ? 3 : 0 }],
    }]}>
      <Ionicons name={icon} size={26} color={c.ink} />
      {label ? <T weight="bold">{label}</T> : null}
    </Pressable>
  );
}

export function StatTile({ label, value, icon, accent = 'primary', hint, onPress }: { label: string; value: string; icon?: IoniconName; accent?: 'coral' | 'cyan' | 'green' | 'blue' | 'yellow' | 'primary'; hint?: string; onPress?: () => void }) {
  const { c } = useTheme();
  return (
    <Card onPress={onPress} accent={accent} style={{ flex: 1, minWidth: 140 }}>
      <Row justify="space-between">
        <T variant="label" color={c.inkMuted}>{label}</T>
        {icon ? <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: accentFor(c, accent), borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={icon} size={15} color={c.ink} /></View> : null}
      </Row>
      <T variant="section" size={24} style={{ marginTop: 4 }}>{value}</T>
      {hint ? <T variant="caption" color={c.inkMuted}>{hint}</T> : null}
    </Card>
  );
}

export function SearchBar({ value, onChange, placeholder = 'Search…' }: { value: string; onChange: (text: string) => void; placeholder?: string }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: c.cream, borderWidth: 2, borderColor: c.line, borderRadius: radii.button, paddingHorizontal: spacing.md, minHeight: 48 }}>
      <Ionicons name="search" size={19} color={c.inkMuted} />
      <TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={c.inkMuted} style={{ flex: 1, color: c.ink, fontFamily: fonts.regular, fontSize: 16, paddingVertical: 8 }} accessibilityLabel={placeholder} />
      {value ? <Pressable onPress={() => onChange('')} hitSlop={10} accessibilityLabel="Clear search"><Ionicons name="close-circle" size={20} color={c.inkMuted} /></Pressable> : null}
    </View>
  );
}

export function Sheet({ visible, onClose, title, children, footer }: { visible: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  const { c, shadow } = useTheme();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: c.overlay, justifyContent: 'flex-end' }}>
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Close sheet" />
        <View style={{ backgroundColor: c.paper, borderTopLeftRadius: 20, borderTopRightRadius: 20, borderWidth: 2, borderBottomWidth: 0, borderColor: c.line, padding: spacing.lg, paddingBottom: Platform.OS === 'ios' ? 34 : spacing.lg, gap: spacing.md, maxHeight: '88%', ...shadow(0) }}>
          <Row justify="space-between">
            <T variant="section" style={{ flex: 1 }}>{title}</T>
            <IconButton icon="close" label="Close" onPress={onClose} variant="ghost" size={40} />
          </Row>
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <View style={{ gap: spacing.md, paddingBottom: spacing.sm }}>{children}</View>
          </ScrollView>
          {footer ? <View style={{ gap: spacing.sm }}>{footer}</View> : null}
        </View>
      </View>
    </Modal>
  );
}

export function ListRow({ icon, title, subtitle, right, onPress, accent = 'cyan', last }: {
  icon?: IoniconName; title: string; subtitle?: string; right?: ReactNode; onPress?: () => void; accent?: 'coral' | 'cyan' | 'green' | 'blue' | 'yellow' | 'primary'; last?: boolean;
}) {
  const { c } = useTheme();
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md, minHeight: 52, borderBottomWidth: last ? 0 : 1.5, borderBottomColor: c.line + '18' }, pressed && { opacity: 0.65 }]}>
      {icon ? <View style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: accentFor(c, accent), borderWidth: 2, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={icon} size={20} color={c.ink} /></View> : null}
      <View style={{ flex: 1, gap: 1 }}>
        <T weight="semi" size={16} numberOfLines={2}>{title}</T>
        {subtitle ? <T variant="caption" color={c.inkMuted}>{subtitle}</T> : null}
      </View>
      {right ?? (onPress ? <Ionicons name="chevron-forward" size={20} color={c.inkMuted} /> : null)}
    </Pressable>
  );
}

export function ChipRow({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[{ flexDirection: 'row', gap: spacing.sm, paddingVertical: 2, paddingRight: spacing.lg }, style]}>{children}</ScrollView>;
}

export function MemphisDots({ style }: { style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  return (
    <View pointerEvents="none" style={[{ position: 'absolute', flexDirection: 'row', gap: 5 }, style]}>
      {[0, 1, 2, 3].map((i) => <View key={i} style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.ink, opacity: 0.25 }} />)}
    </View>
  );
}

export const ui = StyleSheet;
export { spacing, radii, fonts };
