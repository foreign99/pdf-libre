import type { BrowserContext, Page } from '@playwright/test';
import { test, expect } from './fixtures';

test.describe('dark system preference', () => {
  test.use({ colorScheme: 'dark' });

  test('first paint follows the system; a toggle persists across reload', async ({ page }) => {
    await page.goto('./', { waitUntil: 'domcontentloaded' });
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');

    const toggle = page.getByRole('button', { name: /theme/i }).first();
    if (!(await toggle.isVisible())) {
      await page.getByRole('button', { name: 'More actions' }).click();
    }
    await page.getByRole('button', { name: /theme/i }).first().click();
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe('light');

    await page.reload({ waitUntil: 'domcontentloaded' });
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('light');
  });
});

async function expectSampleOpensOffline(page: Page, context: BrowserContext) {
  await context.setOffline(true);
  await page.reload();
  const sample = page.getByRole('button', { name: 'Try sample form' }).first();
  await expect(sample).toBeVisible({ timeout: 8_000 });
  await sample.click();
  await expect(page.locator('main [data-page-key]')).toHaveCount(2, { timeout: 8_000 });
  await expect(page.locator('main canvas').first()).toBeVisible();
}

test('sample opens offline after a warm reload under the service worker', async ({ page, context }) => {
  await page.goto('./');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  // Reload under SW control and open the sample once, so every lazily loaded chunk gets cached.
  await page.reload();
  await page.getByRole('button', { name: 'Try sample form' }).first().click();
  await expect(page.locator('main [data-page-key]')).toHaveCount(2);
  await expectSampleOpensOffline(page, context);
});

// The service worker precaches the app bundles at install, so the very first visit already works offline.
test('sample opens offline right after first load', async ({ page, context }) => {
  await page.goto('./');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await expectSampleOpensOffline(page, context);
});
