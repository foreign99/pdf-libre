import { test, expect, openSample } from './fixtures';

test('reorder pages without dragging, then undo', async ({ page }, testInfo) => {
  await openSample(page);
  const mobile = testInfo.project.name === 'mobile';
  const keys = () => page.locator('main [data-page-key]').evaluateAll((els) => els.map((e) => e.getAttribute('data-page-key')));
  const original = await keys();

  let scope = page.locator('aside[aria-label="Document pages"]');
  if (mobile) {
    await page.getByRole('button', { name: /^Pages/ }).click();
    scope = page.getByRole('dialog');
    await expect(scope).toBeVisible();
  }

  await scope.getByRole('button', { name: 'Move page 2 up' }).click();
  await expect(page.getByText('Page 2 moved to position 1').first()).toBeAttached();
  await expect.poll(keys).toEqual([original[1], original[0]]);

  if (mobile) {
    await page.getByRole('button', { name: /close/i }).first().click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(keys).toEqual(original);
});
