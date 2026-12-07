import { cpSync, existsSync, mkdirSync, copyFileSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();
const nm = resolve(root, 'node_modules');
const pdfjsVersion = JSON.parse(
  readFileSync(resolve(nm, 'pdfjs-dist/package.json'), 'utf-8'),
).version;
const pubPdfjsRoot = resolve(root, 'public/pdfjs');
// Versioned so a new bundle can never be served an old cached worker/cmaps/wasm (see src/render/pdfjs.ts).
const pubPdfjs = resolve(pubPdfjsRoot, `v${pdfjsVersion}`);
const pubFonts = resolve(root, 'public/fonts');

rmSync(pubPdfjsRoot, { recursive: true, force: true });
rmSync(pubFonts, { recursive: true, force: true });
mkdirSync(resolve(pubPdfjs, 'cmaps'), { recursive: true });
mkdirSync(resolve(pubPdfjs, 'standard_fonts'), { recursive: true });
mkdirSync(resolve(pubPdfjs, 'wasm'), { recursive: true });
mkdirSync(pubFonts, { recursive: true });

// 1. Self-host pdfjs-dist worker, CMaps, standard fonts, and wasm
cpSync(resolve(nm, 'pdfjs-dist/cmaps'), resolve(pubPdfjs, 'cmaps'), { recursive: true });
cpSync(resolve(nm, 'pdfjs-dist/standard_fonts'), resolve(pubPdfjs, 'standard_fonts'), { recursive: true });
// quickjs-eval.* is the JS engine for pdf.sandbox (PDF scripting), which this app never loads; don't serve it.
if (existsSync(resolve(nm, 'pdfjs-dist/wasm'))) {
  cpSync(resolve(nm, 'pdfjs-dist/wasm'), resolve(pubPdfjs, 'wasm'), {
    recursive: true,
    filter: (src) => !/quickjs-eval\./.test(src),
  });
}
copyFileSync(
  resolve(nm, 'pdfjs-dist/build/pdf.worker.min.mjs'),
  resolve(pubPdfjs, 'pdf.worker.min.mjs'),
);

// 2. Self-host open-source OFL fonts:
//    - Worker PDF-embedding TTFs: Inter-Regular, Caveat-SemiBold
//    - UI WOFF2s: Instrument Serif (400/400i), Plus Jakarta Sans (400/500/600), IBM Plex Mono (400/500)
const fontsToCopy = [
  [resolve(nm, '@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf'), resolve(pubFonts, 'Inter-Regular.ttf')],
  [resolve(nm, '@expo-google-fonts/caveat/600SemiBold/Caveat_600SemiBold.ttf'), resolve(pubFonts, 'Caveat-SemiBold.ttf')],
  [resolve(nm, '@fontsource/instrument-serif/files/instrument-serif-latin-400-normal.woff2'), resolve(pubFonts, 'InstrumentSerif-Regular.woff2')],
  [resolve(nm, '@fontsource/instrument-serif/files/instrument-serif-latin-400-italic.woff2'), resolve(pubFonts, 'InstrumentSerif-Italic.woff2')],
  [resolve(nm, '@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-400-normal.woff2'), resolve(pubFonts, 'PlusJakartaSans-Regular.woff2')],
  [resolve(nm, '@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-500-normal.woff2'), resolve(pubFonts, 'PlusJakartaSans-Medium.woff2')],
  [resolve(nm, '@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-600-normal.woff2'), resolve(pubFonts, 'PlusJakartaSans-SemiBold.woff2')],
  [resolve(nm, '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2'), resolve(pubFonts, 'IBMPlexMono-Regular.woff2')],
  [resolve(nm, '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2'), resolve(pubFonts, 'IBMPlexMono-Medium.woff2')],
];

for (const [src, dest] of fontsToCopy) {
  if (!existsSync(src)) {
    throw new Error(`Missing bundled font asset: ${src}`);
  }
  copyFileSync(src, dest);
}

console.log(`Copied self-hosted pdfjs and ${fontsToCopy.length} OFL font assets to public/.`);
