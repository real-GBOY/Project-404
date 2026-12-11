import { useSyncExternalStore } from 'react';

/*
 * Colour theme: dark (the brand default) or light. Until someone chooses, it follows the device setting, live. The
 * choice is kept in this browser and applied as <html data-theme>; index.html applies it before first paint so the
 * page never flashes the wrong theme.
 */
export type Theme = 'dark' | 'light';
const KEY = 'auric-workspace-theme';
const listeners = new Set<() => void>();
const media = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: light)') : null;

function saved(): Theme | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
}
const resolve = (): Theme => saved() ?? (media?.matches ? 'light' : 'dark');
let current: Theme = resolve();

function apply() {
  const html = document.documentElement;
  html.dataset.theme = current;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', current === 'light' ? '#F6F4EE' : '#0A0A0B');
}
const emit = () => listeners.forEach((l) => l());

export const getTheme = () => current;

export function setTheme(next: Theme) {
  current = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* private mode: lasts for this tab */
  }
  apply();
  emit();
}

export function useTheme(): Theme {
  return useSyncExternalStore((fn) => (listeners.add(fn), () => void listeners.delete(fn)), getTheme, getTheme);
}

if (typeof window !== 'undefined') {
  apply();
  // No saved choice: follow the device when it switches.
  media?.addEventListener('change', () => {
    if (saved()) return;
    current = resolve();
    apply();
    emit();
  });
  // Another tab changed it.
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    current = resolve();
    apply();
    emit();
  });
}
