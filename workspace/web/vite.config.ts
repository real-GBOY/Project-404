import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

/**
 * Builds the service worker (sw.template.js -> dist/sw.js) with this build's version and the files to keep for
 * offline use: every emitted asset plus the app shell, icons and Latin fonts from public/. Production builds only;
 * the dev server never registers a service worker.
 */
function serviceWorker(): Plugin {
  const fromPublic = [
    '/',
    '/index.html',
    '/manifest.webmanifest',
    '/favicon.svg',
    '/icons/icon-192.png',
    '/icons/icon-512.png',
    '/icons/apple-touch-icon.png',
    '/icons/favicon-32.png',
    '/fonts/unbounded-latin.woff2',
    '/fonts/geist-latin.woff2',
    '/fonts/geist-mono-latin.woff2',
    '/fonts/press-start-2p-latin.woff2',
  ];
  return {
    name: 'auric-sw',
    apply: 'build',
    generateBundle(_options, bundle) {
      const built = Object.keys(bundle)
        .filter((f) => !f.endsWith('.map') && f !== 'index.html')
        .map((f) => `/${f}`)
        .sort();
      const files = [...fromPublic, ...built];
      const version = createHash('sha256').update(files.join('\n')).update(readFileSync('index.html')).update(readFileSync('sw.template.js')).digest('hex').slice(0, 12);
      const source = readFileSync('sw.template.js', 'utf8')
        .replace('__AURIC_VERSION__', version)
        .replace('__AURIC_PRECACHE__', JSON.stringify(files, null, 2));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig({
  plugins: [react(), serviceWorker()],
});
