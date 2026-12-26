import { useEffect, useSyncExternalStore } from 'react';

export type Theme = 'light' | 'dark';
const read = (): Theme => { try { return localStorage.getItem('fm-theme') === 'dark' ? 'dark' : 'light'; } catch { return 'light'; } };

export function applyTheme(mode: Theme) {
  document.documentElement.dataset.theme = mode;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', mode === 'dark' ? '#0A0F1E' : '#F1F4F8');
}

let current: Theme | null = null;
const listeners = new Set<() => void>();
const theme = () => (current ??= read());
const watch = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
const setTheme = (t: Theme) => {
  try { localStorage.setItem('fm-theme', t); } catch { void 0; }
  current = t;
  listeners.forEach((cb) => cb());
};

export const useTheme = () => [useSyncExternalStore(watch, theme), setTheme] as const;
export function useApplyTheme() { const [t] = useTheme(); useEffect(() => applyTheme(t), [t]); }

const subscribe = (cb: () => void) => { window.addEventListener('hashchange', cb); return () => window.removeEventListener('hashchange', cb); };
export const useRoute = () => useSyncExternalStore(subscribe, () => window.location.hash.replace(/^#\/?/, '') || 'home').split('/');
export const go = (route: string) => { window.location.hash = `/${route}`; window.scrollTo(0, 0); };

const wideQuery = () => window.matchMedia('(min-width: 48rem)');
export const useWide = () => useSyncExternalStore((cb) => { const mq = wideQuery(); mq.addEventListener('change', cb); return () => mq.removeEventListener('change', cb); }, () => wideQuery().matches);
