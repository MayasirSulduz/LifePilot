import { create } from 'zustand';
import type { ThemeMode } from '@lifepilot/shared';

interface QuietHours { enabled: boolean; start: string; end: string }

interface AppState {
  theme: ThemeMode;
  systemScheme: 'light' | 'dark';
  locale: 'en-IN' | 'ta-IN' | 'te-IN' | 'hi-IN';
  voiceEnabled: boolean;
  readAloud: boolean;
  speechRate: number;
  simplifiedMode: boolean;
  textScale: number;
  biometricLock: boolean;
  quietHours: QuietHours | null;
  notificationPrefs: Record<string, boolean>;
  setSystemScheme: (scheme: 'light' | 'dark') => void;
  patch: (value: Partial<AppState>) => void;
  setFromPreferences: (prefs: Record<string, unknown>) => void;
  reset: () => void;
}

const initial = {
  theme: 'light' as ThemeMode,
  systemScheme: 'light' as 'light' | 'dark',
  locale: 'en-IN' as const,
  voiceEnabled: false,
  readAloud: true,
  speechRate: 1,
  simplifiedMode: false,
  textScale: 1,
  biometricLock: true,
  quietHours: null as QuietHours | null,
  notificationPrefs: { reminders: true, habits: true, finance: true, together: true, achievements: true } as Record<string, boolean>,
};

export const useAppStore = create<AppState>((set) => ({
  ...initial,
  setSystemScheme: (systemScheme) => set({ systemScheme }),
  patch: (value) => set(value as Partial<AppState>),
  setFromPreferences: (prefs) =>
    set((state) => ({
      theme: (['light', 'dark', 'system'].includes(String(prefs.theme)) ? prefs.theme : state.theme) as ThemeMode,
      locale: (prefs.locale as AppState['locale']) ?? state.locale,
      voiceEnabled: typeof prefs.voiceEnabled === 'boolean' ? prefs.voiceEnabled : state.voiceEnabled,
      readAloud: typeof prefs.readAloud === 'boolean' ? prefs.readAloud : state.readAloud,
      speechRate: typeof prefs.speechRate === 'number' ? prefs.speechRate : state.speechRate,
      simplifiedMode: typeof prefs.simplifiedMode === 'boolean' ? prefs.simplifiedMode : state.simplifiedMode,
      textScale: typeof prefs.textScale === 'number' ? prefs.textScale : state.textScale,
      quietHours: (prefs.quietHours as QuietHours | null | undefined) ?? state.quietHours,
      notificationPrefs: (prefs.notificationPrefs as Record<string, boolean> | undefined) ?? state.notificationPrefs,
    })),
  reset: () => set({ ...initial }),
}));
