import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative asset paths let the build run from any folder, including GitHub Pages.
  base: './',
  plugins: [react()],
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
