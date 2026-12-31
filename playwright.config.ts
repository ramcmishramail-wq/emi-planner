import { defineConfig, devices } from '@playwright/test';

const executablePath = process.env.CHROMIUM_PATH;
const chrome = { launchOptions: executablePath ? { executablePath } : {} };

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  use: {
    baseURL: 'http://localhost:4173',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], ...chrome } },
    { name: 'phone', use: { ...devices['Pixel 7'], ...chrome } },
    { name: 'safari', use: { ...devices['Desktop Safari'] } },
    { name: 'iphone', use: { ...devices['iPhone 15'] } },
    {
      name: 'firefox',
      use: {
        ...devices['Desktop Firefox'],
        // Without this, a page can't read what it has copied, as the tests do.
        launchOptions: { firefoxUserPrefs: { 'dom.events.testing.asyncClipboard': true } },
      },
    },
  ],
  webServer: {
    command: 'npm run build && npm run preview -- --port 4173 --strictPort',
    url: 'http://localhost:4173',
    // A server left running would serve an old build, and the tests would pass or fail on that.
    reuseExistingServer: false,
  },
});
