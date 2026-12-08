import { test, expect, openPdfFile, writePdf, liveCanvasCount } from './fixtures';

test('only nearby pages hold canvases; jumping renders the target', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'uses the desktop page sidebar');
  const pdf = testInfo.outputPath('thirty.pdf');
  await writePdf(pdf, 30);
  await openPdfFile(page, pdf, 30);

  await expect.poll(() => liveCanvasCount(page)).toBeGreaterThan(0);
  expect(await liveCanvasCount(page)).toBeLessThan(10);

  await page.getByRole('button', { name: 'Jump to page 20' }).click();
  const target = page.locator('main [data-page-key]').nth(19);
  await expect(target).toBeInViewport();
  await expect
    .poll(() => target.locator('canvas').evaluateAll((cs) => cs.filter((c) => (c as HTMLCanvasElement).width > 0).length))
    .toBeGreaterThan(0);
  expect(await liveCanvasCount(page)).toBeLessThan(10);
});
