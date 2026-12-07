import { test, expect, openSample } from './fixtures';

test('keyboard nudge commits one undo step; Delete removes', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'keyboard-focused desktop test');
  await openSample(page);

  await page.getByRole('button', { name: 'Text', exact: true }).click();
  const box = await page.locator('main [data-page-key]').first().boundingBox();
  if (!box) throw new Error('first page has no bounding box');
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.65);
  await page.keyboard.type('Nudge me');
  await page.keyboard.press('Escape');

  const frame = page.getByRole('group', { name: /^Text: / });
  await expect(frame).toBeVisible();
  await frame.focus();
  const before = await frame.boundingBox();
  if (!before) throw new Error('overlay has no bounding box');

  const steps = 5;
  for (let i = 0; i < steps; i++) await page.keyboard.down('ArrowRight');
  await page.keyboard.up('ArrowRight');

  // One PDF point is `scale` CSS pixels; the page is 612 points wide for the sample.
  const pageWidth = (await page.locator('main [data-page-key] canvas').first().boundingBox())?.width ?? box.width;
  const scale = pageWidth / 612;
  await expect
    .poll(async () => ((await frame.boundingBox())?.x ?? 0) - before.x)
    .toBeCloseTo(steps * scale, 0);

  await page.keyboard.press('Control+z');
  await expect(frame).toBeVisible();
  await expect
    .poll(async () => ((await frame.boundingBox())?.x ?? 0) - before.x)
    .toBeCloseTo(0, 0);

  await frame.focus();
  await page.keyboard.press('Delete');
  await expect(page.getByRole('group', { name: /^Text: / })).toHaveCount(0);
});
