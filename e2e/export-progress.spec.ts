import { statSync } from 'node:fs';
import { test, expect, openPdfFile, writePdf } from './fixtures';

test('balanced export shows progress; a second run can be cancelled', async ({ page }, testInfo) => {
  const pdf = testInfo.outputPath('hundred.pdf');
  await writePdf(pdf, 100);
  await openPdfFile(page, pdf, 100);

  // Record progress text so a fast render cannot slip past polling.
  await page.evaluate(() => {
    const seen = new Set<string>();
    (window as unknown as { __progress: Set<string> }).__progress = seen;
    new MutationObserver(() => {
      const m = /Rendering page \d+ of \d+/.exec(document.body.innerText);
      if (m) seen.add(m[0]);
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });

  const openDialog = async () => {
    await page.getByRole('button', { name: /^Export/ }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Export document' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Balanced', exact: true }).click();
    return dialog;
  };

  const dialog = await openDialog();
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 120_000 }),
    dialog.locator('button.btn-tactile-ink').click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.pdf$/i);
  expect(statSync(await download.path()).size).toBeGreaterThan(1_000);
  const seen = await page.evaluate(() => [...(window as unknown as { __progress: Set<string> }).__progress]);
  expect(seen.length, 'progress text observed').toBeGreaterThan(0);

  // Second run: cancel mid-way.
  let downloaded = false;
  page.on('download', () => {
    downloaded = true;
  });
  const dialog2 = await openDialog();
  await dialog2.locator('button.btn-tactile-ink').click();
  await dialog2.getByRole('button', { name: 'Cancel export' }).click();
  await expect(page.getByText('Export cancelled').first()).toBeVisible();
  await page.waitForTimeout(500);
  expect(downloaded).toBe(false);
});
