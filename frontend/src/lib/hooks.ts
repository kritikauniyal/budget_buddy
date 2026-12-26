import { useEffect, useSyncExternalStore } from 'react';
import { StatusBar, Style } from '@capacitor/status-bar';
import { isCapacitorNative } from './appConfig';

export type Theme = 'light' | 'dark';

const read = (): Theme => {
  try {
    const legacy = localStorage.getItem('budget_buddy_theme');
    if (legacy === 'dark' || legacy === 'light') return legacy;
    return localStorage.getItem('fm-theme') === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
};

export function applyTheme(mode: Theme) {
  document.documentElement.dataset.theme = mode;
  document.body.classList.toggle('dark-mode', mode === 'dark');
  const statusHex = mode === 'dark' ? '#0A0F1E' : '#172554';
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', statusHex);
  if (isCapacitorNative()) {
    void StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
    void StatusBar.setBackgroundColor({ color: statusHex }).catch(() => {});
    void StatusBar.setOverlaysWebView({ overlay: false }).catch(() => {});
  }
}

let current: Theme | null = null;
const listeners = new Set<() => void>();
const theme = () => (current ??= read());
const watch = (cb: () => void) => {
  const onLegacy = () => {
    current = read();
    cb();
  };
  listeners.add(cb);
  window.addEventListener('finmate-theme-change', onLegacy);
  return () => {
    listeners.delete(cb);
    window.removeEventListener('finmate-theme-change', onLegacy);
  };
};

const setTheme = (t: Theme) => {
  try {
    localStorage.setItem('fm-theme', t);
    localStorage.setItem('budget_buddy_theme', t);
  } catch {
    void 0;
  }
  current = t;
  applyTheme(t);
  window.dispatchEvent(new CustomEvent('finmate-theme-change', { detail: { theme: t } }));
  listeners.forEach((cb) => cb());
};

export const useTheme = () => [useSyncExternalStore(watch, theme), setTheme] as const;
export function useApplyTheme() {
  const [t] = useTheme();
  useEffect(() => applyTheme(t), [t]);
}

const subscribe = (cb: () => void) => {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
};
export const useRoute = () =>
  useSyncExternalStore(subscribe, () => window.location.hash.replace(/^#\/?/, '') || 'home').split('/');

export const go = (route: string) => {
  window.location.hash = `/${route}`;
  window.scrollTo(0, 0);
};

const wideQuery = () => window.matchMedia('(min-width: 48rem)');
export const useWide = () =>
  useSyncExternalStore(
    (cb) => {
      const mq = wideQuery();
      mq.addEventListener('change', cb);
      return () => mq.removeEventListener('change', cb);
    },
    () => wideQuery().matches
  );
