import { useSyncExternalStore } from 'react';

/*
 * The installable app (PWA): registers the service worker in production builds, and tracks three things screens
 * show: a new version waiting (offer a reload), whether the browser offers an install prompt, and whether we are
 * offline. The dev server never registers a service worker.
 */
type BeforeInstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };
type State = { updateReady: boolean; canInstall: boolean; installed: boolean; offline: boolean };

const listeners = new Set<() => void>();
let state: State = {
  updateReady: false,
  canInstall: false,
  installed: typeof window !== 'undefined' && (matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true),
  offline: typeof navigator !== 'undefined' && !navigator.onLine,
};
let waiting: ServiceWorker | null = null;
let deferred: BeforeInstallPrompt | null = null;

const set = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

export function usePwa(): State {
  return useSyncExternalStore((fn) => (listeners.add(fn), () => void listeners.delete(fn)), () => state, () => state);
}

/** Show the browser's install dialog (Chrome, Edge, Android). Resolves true when the person installs. */
export async function installApp(): Promise<boolean> {
  if (!deferred) return false;
  await deferred.prompt();
  const { outcome } = await deferred.userChoice;
  deferred = null;
  set({ canInstall: false });
  return outcome === 'accepted';
}

/** Switch to the waiting version; the page reloads once it takes over. */
export function applyUpdate() {
  if (!waiting) return window.location.reload();
  waiting.postMessage('SKIP_WAITING');
}

/** iPhone / iPad Safari has no install prompt: people add the app from the Share menu. */
export const isIos = () => typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios|edgios/i.test(navigator.userAgent);

export function installPwa() {
  if (typeof window === 'undefined') return;
  window.addEventListener('online', () => set({ offline: false }));
  window.addEventListener('offline', () => set({ offline: true }));
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as BeforeInstallPrompt;
    set({ canInstall: true });
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    set({ canInstall: false, installed: true });
  });

  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => {
        const track = (sw: ServiceWorker | null) => {
          if (!sw) return;
          const check = () => {
            // Installed while another version controls the page: a new version is ready.
            if (sw.state === 'installed' && navigator.serviceWorker.controller) {
              waiting = sw;
              set({ updateReady: true });
            }
          };
          check();
          sw.addEventListener('statechange', check);
        };
        track(reg.waiting);
        reg.addEventListener('updatefound', () => track(reg.installing));
        // Look for a new version when the person comes back to the app, and every 30 minutes.
        const look = () => void reg.update().catch(() => undefined);
        document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && look());
        setInterval(look, 30 * 60 * 1000);
      })
      .catch(() => undefined);
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading || !waiting) return;
      reloading = true;
      window.location.reload();
    });
  });
}
