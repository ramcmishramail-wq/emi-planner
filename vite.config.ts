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

export default defineConfig({
  // Relative asset paths let the build run from any folder, including GitHub Pages.
  base: './',
  plugins: [react(), contentPolicy],
  test: {
    include: ['tests/**/*.test.{ts,tsx}'],
    coverage: {
      include: ['src/engine/**', 'src/state/**'],
      // Browser storage and links are covered by the Playwright tests instead.
      exclude: ['src/state/usePlanner.ts'],
      thresholds: { lines: 95, branches: 90 },
    },
  },
});
