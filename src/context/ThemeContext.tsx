import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type Theme = 'light' | 'dark';
/** What the person picked in Settings → Appearance. 'system' follows the phone's or computer's own setting. */
export type ThemeChoice = Theme | 'system';

const STORAGE_KEY = 'tm.theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';

/** Nothing saved yet (a first visit) also means: match the device. index.html does the same before the first paint. */
function savedChoice(): ThemeChoice {
  const saved = localStorage.getItem(STORAGE_KEY);
  return saved === 'light' || saved === 'dark' ? saved : 'system';
}

const deviceTheme = (): Theme => (matchMedia(DARK_QUERY).matches ? 'dark' : 'light');
const resolve = (choice: ThemeChoice): Theme => (choice === 'system' ? deviceTheme() : choice);

interface ThemeContextValue {
  /** The colours on screen now. */
  theme: Theme;
  /** What was picked: light, dark, or match the device. */
  choice: ThemeChoice;
  /** The light/dark button: the other one of the two (this stops matching the device). */
  toggleTheme: () => void;
  /** Settings → Appearance. */
  setChoice: (choice: ThemeChoice) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [choice, setChoiceState] = useState<ThemeChoice>(savedChoice);
  const [theme, setTheme] = useState<Theme>(() => resolve(savedChoice()));

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, choice);
    if (choice !== 'system') return;
    // Matching the device: follow it when it changes by itself (e.g. dark mode at sunset).
    const media = matchMedia(DARK_QUERY);
    const follow = () => setTheme(deviceTheme());
    follow();
    media.addEventListener('change', follow);
    return () => media.removeEventListener('change', follow);
  }, [choice]);

  // Both switch the page colours immediately (not after React's next render),
  // so the circle-reveal animation can capture the new look right away.
  const setChoice = useCallback((next: ThemeChoice) => {
    const nextTheme = resolve(next);
    document.documentElement.dataset.theme = nextTheme;
    setChoiceState(next);
    setTheme(nextTheme);
  }, []);
  const toggleTheme = useCallback(() => {
    setChoice(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  }, [setChoice]);

  const value = useMemo(() => ({ theme, choice, toggleTheme, setChoice }), [theme, choice, toggleTheme, setChoice]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside <ThemeProvider>');
  return ctx;
}
