import { test, expect, openSample } from './fixtures';

test('find highlights a match and Next advances', async ({ page }) => {
  await openSample(page);
  await page.keyboard.press('Control+f');
  await page.getByPlaceholder('Find in document…').fill('Student');

  const status = page.locator('[aria-label="Find text in document"]');
  await expect(status).toContainText(/1\s*\/\s*\d+/);
  await expect(page.locator('[data-active-search-match="true"]').first()).toBeVisible();

  const total = Number(/\/\s*(\d+)/.exec((await status.textContent()) ?? '')?.[1]);
  expect(total).toBeGreaterThan(1);
  await page.getByRole('button', { name: 'Next match' }).click();
  await expect(status).toContainText(/2\s*\/\s*\d+/);
  await page.getByRole('button', { name: 'Close find bar' }).click();
  await expect(page.getByPlaceholder('Find in document…')).toHaveCount(0);
});
