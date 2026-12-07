import { test, expect, openPdfFile, openSample, writeSizedPdf } from './fixtures';

test('overlay stays mounted, focused and editable across zoom', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'keyboard-focused desktop test');
  await openSample(page);

  await page.getByRole('button', { name: 'Text', exact: true }).click();
  const box = await page.locator('main [data-page-key]').first().boundingBox();
  if (!box) throw new Error('first page has no bounding box');
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.65);
  await page.keyboard.type('Zoom me');
  await page.keyboard.press('Escape');

  const frame = page.getByRole('group', { name: /^Text: / });
  await expect(frame).toBeVisible();
  await frame.focus();
  await page.evaluate(() => {
    const el = document.activeElement as HTMLElement & { __tag?: string };
    el.__tag = 'same-node';
  });
  const isTaggedAndFocused = () =>
    page.evaluate(() => {
      const el = document.activeElement as (HTMLElement & { __tag?: string }) | null;
      return el?.__tag === 'same-node' && el.getAttribute('aria-label')?.startsWith('Text: ') === true;
    });

  // A programmatic click keeps focus where it was, as a keyboard shortcut would.
  const zoomIn = () => page.evaluate(() => (document.querySelector('button[aria-label="Zoom in"]') as HTMLElement).click());
  const percent = page.getByRole('group', { name: 'Zoom' }).locator('span');
  const before = await frame.boundingBox();
  await zoomIn();
  await expect(percent).toHaveText('130%');
  expect(await isTaggedAndFocused(), 'same focused overlay node after zoom').toBe(true);

  const afterZoom = await frame.boundingBox();
  if (!before || !afterZoom) throw new Error('overlay has no bounding box');
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => ((await frame.boundingBox())?.x ?? 0) - afterZoom.x).toBeGreaterThan(0);

  // An open text editor survives zoom with its text.
  await page.keyboard.press('Enter');
  const editor = page.getByRole('textbox', { name: 'Overlay text' });
  await expect(editor).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type('!');
  await zoomIn();
  await expect(percent).toHaveText('145%');
  await expect(editor).toBeFocused();
  await expect(editor).toHaveValue('Zoom me!');
});

test('fit width does not change while scrolling mixed page sizes', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'desktop layout');
  const pdf = testInfo.outputPath('mixed.pdf');
  const cycle: Array<[number, number]> = [
    [612, 792],
    [842, 595],
    [960, 540],
  ];
  await writeSizedPdf(
    pdf,
    Array.from({ length: 10 }, (_, i) => cycle[i % cycle.length]),
  );
  await openPdfFile(page, pdf, 10);

  const fitButton = page.getByRole('button', { name: 'Fit width' });
  await fitButton.click();
  await expect(fitButton).toHaveAttribute('aria-pressed', 'true');
  const percent = page.getByRole('group', { name: 'Zoom' }).locator('span');
  const fitted = await percent.innerText();

  const main = page.locator('main');
  const height = await main.evaluate((el) => el.scrollHeight);
  for (let y = 0; y <= height; y += 300) {
    await main.evaluate((el, top) => el.scrollTo({ top, behavior: 'instant' }), y);
    await page.waitForTimeout(60);
    await expect(percent).toHaveText(fitted);
  }

  const sidebar = page.locator('aside[aria-label="Document pages"]');
  for (const n of [5, 9, 2, 7, 3]) {
    await sidebar.getByRole('button', { name: `Jump to page ${n}`, exact: true }).click();
    await page.waitForTimeout(400);
    await expect(percent).toHaveText(fitted);
  }
  await expect(fitButton).toHaveAttribute('aria-pressed', 'true');

  // Rotating the fit target (page 1) changes its width in points, so the view refits.
  await sidebar.getByRole('button', { name: 'Rotate page 1 clockwise' }).click();
  await expect(percent).not.toHaveText(fitted);
  await expect(fitButton).toHaveAttribute('aria-pressed', 'true');
});

test('landscape-only document opens fitted without sideways scrolling', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'sets its own viewport');
  // A container of about 790px: the 612pt placeholder would fit at the default zoom, the real 842pt page does not.
  await page.setViewportSize({ width: 1000, height: 800 });
  const pdf = testInfo.outputPath('landscape.pdf');
  await writeSizedPdf(pdf, Array.from({ length: 4 }, () => [842, 595] as [number, number]));
  await openPdfFile(page, pdf, 4);

  await expect(page.getByRole('button', { name: 'Fit width' })).toHaveAttribute('aria-pressed', 'true');
  await expect
    .poll(() => page.locator('main').evaluate((el) => el.scrollWidth <= el.clientWidth))
    .toBe(true);
});
