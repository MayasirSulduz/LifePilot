import { colors, darkColors, radii, spacing, typography, type ThemeMode } from '@lifepilot/shared';
import { useAppStore } from '../state/app';

export type Palette = { [K in keyof typeof colors]: string };
export { radii, spacing, typography };

export function useTheme() {
  const themeMode = useAppStore((s) => s.theme);
  const system = useAppStore((s) => s.systemScheme);
  const dark = themeMode === 'dark' || (themeMode === 'system' && system === 'dark');
  const c = (dark ? darkColors : colors) as Palette;
  const shadow = (lift = 4) => ({
    shadowColor: dark ? '#000000' : colors.ink,
    shadowOffset: { width: 0, height: lift },
    shadowOpacity: 1,
    shadowRadius: 0,
    elevation: lift,
    boxShadow: `0px ${lift}px 0px ${dark ? '#000000' : colors.ink}`,
  });
  const shadowSm = (lift = 2) => ({
    shadowColor: dark ? '#000000' : colors.ink,
    shadowOffset: { width: 0, height: lift },
    shadowOpacity: 1,
    shadowRadius: 0,
    elevation: lift,
    boxShadow: `0px ${lift}px 0px ${dark ? '#000000' : colors.ink}`,
  });
  return { c, dark, mode: themeMode as ThemeMode, shadow, shadowSm };
}

export const accentFor = (c: Palette, accent?: 'coral' | 'cyan' | 'green' | 'blue' | 'yellow' | 'primary') => {
  switch (accent) {
    case 'coral': return c.coral;
    case 'cyan': return c.cyan;
    case 'green': return c.green;
    case 'blue': return c.blue;
    case 'yellow':
    case 'primary': return c.primary;
    default: return c.primary;
  }
};

export const fonts = {
  regular: typography.family,
  medium: typography.familyMedium,
  semi: typography.familySemiBold,
  bold: typography.familyBold,
};
