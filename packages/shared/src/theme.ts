export const colors = {
  paper: '#FCEFE3',
  paperDeep: '#F4DFCF',
  cream: '#FFF8F0',
  primary: '#FFDF00',
  ink: '#181510',
  inkSoft: '#4B443B',
  inkMuted: '#7A7166',
  coral: '#FF5158',
  cyan: '#73CAD6',
  green: '#75BD45',
  blue: '#7585F5',
  white: '#FFFFFF',
  danger: '#D92D36',
  line: '#181510',
  overlay: 'rgba(24,21,16,0.45)',
} as const;

export type ThemeMode = 'light' | 'dark' | 'system';

export const darkColors = {
  ...colors,
  paper: '#17140F',
  paperDeep: '#221D16',
  cream: '#2B251D',
  ink: '#FFF6E8',
  inkSoft: '#E6DAC8',
  inkMuted: '#B9AD9C',
  line: '#FFF6E8',
  overlay: 'rgba(0,0,0,0.6)',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const radii = {
  card: 10,
  button: 8,
  pill: 999,
} as const;

export const typography = {
  title: 28,
  section: 20,
  body: 16,
  caption: 12,
  family: 'JosefinSans_400Regular',
  familyMedium: 'JosefinSans_500Medium',
  familySemiBold: 'JosefinSans_600SemiBold',
  familyBold: 'JosefinSans_700Bold',
} as const;

export const shadows = {
  card: {
    shadowColor: colors.ink,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 1,
    shadowRadius: 0,
    elevation: 4,
  },
  button: {
    shadowColor: colors.ink,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 1,
    shadowRadius: 0,
    elevation: 4,
  },
} as const;

export const borders = {
  width: 2,
  thin: 1.5,
  radius: radii.card,
  buttonRadius: radii.button,
  shadowOffset: 4,
} as const;

export const touchTarget = 48;
