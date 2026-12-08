import { statSync, readFileSync } from 'node:fs';
import { test, expect, openSample } from './fixtures';

test('smoke: fill, annotate, export', async ({ page }) => {
  await openSample(page);

  const field = page.locator('main input[type="text"]').first();
  await field.fill('Ada Lovelace');
  await expect(field).toHaveValue('Ada Lovelace');

  await page.getByRole('button', { name: 'Text', exact: true }).click();
  const box = await page.locator('main [data-page-key]').first().boundingBox();
  if (!box) throw new Error('first page has no bounding box');
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.65);
  await page.keyboard.type('Hello E2E');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('group', { name: 'Text: "Hello E2E"' })).toBeVisible();

  await page.getByRole('button', { name: /^Export/ }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Export document' });
  await expect(dialog).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.locator('button.btn-tactile-ink').click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.pdf$/i);
  const path = await download.path();
  expect(statSync(path).size).toBeGreaterThan(2_000);
  expect(readFileSync(path).subarray(0, 5).toString('latin1')).toBe('%PDF-');
});

test('mobile layout fits the viewport', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'mobile only');
  await openSample(page);
  const overflow = await page.evaluate(() => {
    const h = document.querySelector('header');
    const m = document.querySelector('main');
    return {
      header: h ? h.scrollWidth - h.clientWidth : 0,
      main: m ? m.scrollWidth - m.clientWidth : 0,
    };
  });
  expect(overflow.header).toBeLessThanOrEqual(0);
  expect(overflow.main).toBeLessThanOrEqual(0);
  await expect(page.getByRole('button', { name: /^Export/ }).first()).toBeInViewport();
  await expect(page.getByRole('button', { name: /^Pages/ })).toBeInViewport();
});
