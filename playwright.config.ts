// End-to-end tests run against the production build served by `vite preview`.
//
//   Local (uses the installed Microsoft Edge, no browser download):
//     PW_CHANNEL=msedge npm run test:e2e
//   CI (ubuntu, bundled Chromium, PW_CHANNEL unset):
//     npx playwright install --with-deps chromium && npm run test:e2e
import { defineConfig, devices } from '@playwright/test';
import { resolveBasePath } from './build/base-path';

const channel = process.env.PW_CHANNEL || undefined;
const PORT = 4241;
// BASE_PATH=/pdf-libre/ runs the suite against a sub-path build, the way a GitHub project page serves it.
const BASE_URL = `http://localhost:${PORT}${resolveBasePath(process.env.BASE_PATH)}`;

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.spec.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: BASE_URL,
    channel,
    trace: 'retain-on-failure',
    acceptDownloads: true,
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], channel, viewport: { width: 1400, height: 900 } },
    },
    {
      name: 'mobile',
      use: {
        ...devices['Desktop Chrome'],
        channel,
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: {
    command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
