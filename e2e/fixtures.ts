import { test as base, expect, type Page } from '@playwright/test';
import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';
import { writeFile } from 'node:fs/promises';

const VIOLATION_PREFIX = 'CSP-VIOLATION ';

/** Records every securitypolicyviolation as a console error so it survives reloads. */
function installCspListener() {
  document.addEventListener('securitypolicyviolation', (e) => {
    console.error(
      'CSP-VIOLATION ' +
        JSON.stringify({
          violatedDirective: e.violatedDirective,
          blockedURI: e.blockedURI,
          sourceFile: e.sourceFile,
        }),
    );
  });
}

interface Fixtures {
  cspGuard: void;
}

/** Every test fails on console errors, uncaught page errors and CSP violations. */
export const test = base.extend<Fixtures>({
  cspGuard: [
    async ({ page }, use) => {
      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      const cspViolations: string[] = [];
      await page.addInitScript(installCspListener);
      page.on('console', (msg) => {
        const text = msg.text();
        if (text.startsWith(VIOLATION_PREFIX) || /Content Security Policy/i.test(text)) {
          cspViolations.push(text);
        } else if (msg.type() === 'error') {
          consoleErrors.push(text);
        }
      });
      page.on('pageerror', (err) => pageErrors.push(err.message));
      await use();
      expect(cspViolations, 'CSP violations').toEqual([]);
      expect(pageErrors, 'uncaught page errors').toEqual([]);
      expect(consoleErrors, 'console errors').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export async function openSample(page: Page) {
  await page.goto('./');
  await page.getByRole('button', { name: 'Try sample form' }).first().click();
  await expect(page.locator('main [data-page-key]')).toHaveCount(2);
  await expect(page.locator('main canvas').first()).toBeVisible();
}

export async function openPdfFile(page: Page, path: string, pages: number) {
  await page.goto('./');
  await page.locator('input[type="file"]').first().setInputFiles(path);
  await expect(page.locator('main [data-page-key]')).toHaveCount(pages);
  await expect(page.locator('main canvas').first()).toBeVisible();
}

/** Writes an n-page text PDF to `path`. */
export async function writePdf(path: string, pages: number) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i++) {
    const page = doc.addPage([612, 792]);
    page.drawText(`Page ${i} of ${pages}`, { x: 72, y: 700, size: 28, font });
    for (let line = 0; line < 30; line++) {
      page.drawText(`Line ${line + 1} on page ${i}: the quick brown fox jumps over the lazy dog.`, {
        x: 72,
        y: 650 - line * 18,
        size: 11,
        font,
      });
    }
  }
  await writeFile(path, await doc.save());
}

/** Number of main-area canvases that currently hold pixels. */
export function liveCanvasCount(page: Page) {
  return page.evaluate(
    () => [...document.querySelectorAll('main canvas')].filter((c) => (c as HTMLCanvasElement).width > 0).length,
  );
}

/** Writes a PDF whose pages have the given [width, height] sizes in points. */
export async function writeSizedPdf(path: string, sizes: Array<[number, number]>) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  sizes.forEach((size, i) => {
    const page = doc.addPage(size);
    page.drawText(`Page ${i + 1} (${size[0]} x ${size[1]})`, { x: 40, y: size[1] - 60, size: 24, font });
  });
  await writeFile(path, await doc.save());
}
