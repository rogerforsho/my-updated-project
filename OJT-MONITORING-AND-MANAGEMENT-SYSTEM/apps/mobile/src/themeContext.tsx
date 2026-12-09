import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Appearance, useColorScheme } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as SystemUI from 'expo-system-ui';
import { supabase } from './lib/supabase';

export type Department = 'ICS' | 'IBE';
export type ThemePreference = 'system' | 'light' | 'dark';

export interface Theme {
  isDark: boolean;
  department: Department | null;
  bg: string;        // page background
  surface: string;   // cards, tab bar, headers
  line: string;      // borders and dividers
  text: string;      // body text
  ink: string;       // headings, strong numbers
  muted: string;     // secondary text
  accent: string;    // buttons, links, active tab, avatar
  onAccent: string;  // text/icons on top of accent
  tint: string;      // soft accent fill (active tab pill, chips)
  danger: string;
  // Status colors: fills with their readable text/border color, in both modes.
  okBg: string; okFg: string; warnBg: string; warnFg: string; dangerBg: string;
}

// Dark accents are mid-tones so white text on a button stays readable and the accent still reads on dark surfaces.
const NEUTRAL = { light: { accent: '#0A3824', tint: '#EDF2EB' }, dark: { accent: '#2F9E68', tint: '#1F2E25' } };
const ACCENT = {
  // ICS orange and IBE black-and-gold (the Student Council seal), matching the web portal.
  ICS: { light: { accent: '#B8540F', tint: '#FBE9DC' }, dark: { accent: '#E07B2E', tint: '#3A261A' } },
  IBE: { light: { accent: '#171717', tint: '#FFF6C2' }, dark: { accent: '#FFD60A', tint: '#2A2410', onAccent: '#111111' } },
};

const BASE = {
  light: { bg: '#F5F3EE', surface: '#FFFFFF', line: '#E4E0D6', text: '#1B2A22', ink: '#10261C', muted: '#5F6B63', onAccent: '#FFFFFF', danger: '#B91C1C', okBg: '#DCEFE3', okFg: '#14633A', warnBg: '#FEF3C7', warnFg: '#92400E', dangerBg: '#FEE2E2' },
  dark: { bg: '#111513', surface: '#1B211E', line: '#2C3530', text: '#E7ECE8', ink: '#F5F7F5', muted: '#9BA7A0', onAccent: '#FFFFFF', danger: '#F87171', okBg: '#17301F', okFg: '#6EE7A0', warnBg: '#3A2E12', warnFg: '#FBBF24', dangerBg: '#3B1A1A' },
};

const IBE_BASE = {
  light: { bg: '#F3F3F1', line: '#DADAD6', muted: '#5E5F5B' },
  dark: { bg: '#121212', surface: '#1C1C1B', line: '#3A3A38', muted: '#B0B0AB' },
};

export function buildTheme(isDark: boolean, department: Department | null): Theme {
  const mode = isDark ? 'dark' : 'light';
  const a = department ? ACCENT[department][mode] : NEUTRAL[mode];
  // IBE uses cool stone-gray surfaces instead of the warm default.
  const base = department === 'IBE' ? { ...BASE[mode], ...IBE_BASE[mode] } : BASE[mode];
  return { isDark, department, ...base, ...a };
}

interface ThemeContextValue {
  theme: Theme;
  preference: ThemePreference;
  setPreference: (p: ThemePreference) => void;
  setDepartment: (d: Department | null) => void;
  /** The student screens turn this on while mounted; sign-in, PIN and password screens are light-only, so they stay light. */
  setThemed: (on: boolean) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: buildTheme(false, null), preference: 'light', setPreference: () => {}, setDepartment: () => {}, setThemed: () => {},
});

const PREF_KEY = 'cdm_ojt_theme_pref_v1';
const DEPT_KEY = 'cdm_ojt_theme_dept_v1';

export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [preference, setPref] = useState<ThemePreference>('light');
  const [department, setDept] = useState<Department | null>(null);
  const [themed, setThemed] = useState(false);

  // Restore the saved choice and the last known department, so the first frame already has the right color (also offline).
  useEffect(() => {
    void (async () => {
      const [p, d] = await Promise.all([SecureStore.getItemAsync(PREF_KEY), SecureStore.getItemAsync(DEPT_KEY)]).catch(() => [null, null]);
      if (p === 'light' || p === 'dark' || p === 'system') setPref(p);
      if (d === 'ICS' || d === 'IBE') setDept(d);
    })();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') { setDept(null); void SecureStore.deleteItemAsync(DEPT_KEY).catch(() => {}); }
    });
    return () => subscription.unsubscribe();
  }, []);

  // Also flips native pieces (alerts, keyboard, pickers) to match the app, not only the phone setting.
  useEffect(() => { Appearance.setColorScheme(!themed ? 'light' : preference === 'system' ? 'unspecified' : preference); }, [preference, themed]);

  const value = useMemo<ThemeContextValue>(() => {
    const isDark = themed && (preference === 'system' ? system === 'dark' : preference === 'dark');
    return {
      theme: buildTheme(isDark, department),
      setThemed,
      preference,
      setPreference: (p) => { setPref(p); void SecureStore.setItemAsync(PREF_KEY, p).catch(() => {}); },
      setDepartment: (d) => {
        setDept(d);
        void (d ? SecureStore.setItemAsync(DEPT_KEY, d) : SecureStore.deleteItemAsync(DEPT_KEY)).catch(() => {});
      },
    };
  }, [preference, system, department, themed]);

  // Android root/window background, so there is no white flash behind screens in dark mode.
  useEffect(() => { void SystemUI.setBackgroundColorAsync(value.theme.bg).catch(() => {}); }, [value.theme.bg]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext).theme;
export const useThemeControls = () => {
  const { preference, setPreference, setDepartment, setThemed } = useContext(ThemeContext);
  return { preference, setPreference, setDepartment, setThemed };
};
