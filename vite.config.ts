import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/** The built page may only talk to its own site, so the figures typed in cannot be sent elsewhere. */
const contentPolicy: Plugin = {
  name: 'content-policy',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: {
        'http-equiv': 'Content-Security-Policy',
        content: "default-src 'self'; base-uri 'none'; form-action 'none'",
      },
      injectTo: 'head-prepend',
    },
  ],
};

/** Names the files that are loaded only when needed, so that the service worker can keep them. */
const laterFiles: Plugin = {
  name: 'later-files',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler: (html, { bundle = {} }) => {
      const later = Object.keys(bundle).filter(
        (file) => file.startsWith('assets/') && !html.includes(file),
      );
      const content = later.map((file) => `./${file}`).join(' ');
      return [{ tag: 'meta', attrs: { name: 'later', content }, injectTo: 'head' }];
    },
  },
};

export default defineConfig({
  // Relative asset paths let the build run from any folder, including GitHub Pages.
  base: './',
  plugins: [react(), contentPolicy, laterFiles],
  build: {
    // The part that reads PDFs is large, and is only loaded when someone opens one.
    chunkSizeWarningLimit: 600,
    // The licences of the libraries ask to be passed on with them.
    license: { fileName: 'licenses.txt' },
  },
  test: {
    include: ['tests/**/*.test.{ts,tsx}'],
    coverage: {
      include: ['src/engine/**', 'src/files/**', 'src/state/**'],
      // Browser storage, addresses and PDFs are covered by the Playwright tests instead.
      exclude: ['src/state/usePlanner.ts', 'src/state/useTool.ts', 'src/files/pdf.ts'],
      thresholds: { lines: 95, branches: 90 },
    },
  },
});
