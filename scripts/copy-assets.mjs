import { cpSync, existsSync, mkdirSync, copyFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();
const nm = resolve(root, 'node_modules');
const pubPdfjs = resolve(root, 'public/pdfjs');
const pubFonts = resolve(root, 'public/fonts');

rmSync(pubPdfjs, { recursive: true, force: true });
rmSync(pubFonts, { recursive: true, force: true });
mkdirSync(resolve(pubPdfjs, 'cmaps'), { recursive: true });
mkdirSync(resolve(pubPdfjs, 'standard_fonts'), { recursive: true });
mkdirSync(resolve(pubPdfjs, 'wasm'), { recursive: true });
mkdirSync(pubFonts, { recursive: true });

// 1. Self-host pdfjs-dist worker, CMaps, standard fonts, and wasm
cpSync(resolve(nm, 'pdfjs-dist/cmaps'), resolve(pubPdfjs, 'cmaps'), { recursive: true });
cpSync(resolve(nm, 'pdfjs-dist/standard_fonts'), resolve(pubPdfjs, 'standard_fonts'), { recursive: true });
if (existsSync(resolve(nm, 'pdfjs-dist/wasm'))) {
  cpSync(resolve(nm, 'pdfjs-dist/wasm'), resolve(pubPdfjs, 'wasm'), { recursive: true });
}
copyFileSync(
  resolve(nm, 'pdfjs-dist/build/pdf.worker.min.mjs'),
  resolve(pubPdfjs, 'pdf.worker.min.mjs'),
);

// 2. Self-host open-source OFL TTF fonts (Inter, JetBrains Mono, Caveat)
const fontsToCopy = [
  [resolve(nm, '@expo-google-fonts/inter/300Light/Inter_300Light.ttf'), resolve(pubFonts, 'Inter-Light.ttf')],
  [resolve(nm, '@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf'), resolve(pubFonts, 'Inter-Regular.ttf')],
  [resolve(nm, '@expo-google-fonts/inter/500Medium/Inter_500Medium.ttf'), resolve(pubFonts, 'Inter-Medium.ttf')],
  [resolve(nm, '@expo-google-fonts/inter/600SemiBold/Inter_600SemiBold.ttf'), resolve(pubFonts, 'Inter-SemiBold.ttf')],
  [resolve(nm, '@expo-google-fonts/jetbrains-mono/400Regular/JetBrainsMono_400Regular.ttf'), resolve(pubFonts, 'JetBrainsMono-Regular.ttf')],
  [resolve(nm, '@expo-google-fonts/jetbrains-mono/500Medium/JetBrainsMono_500Medium.ttf'), resolve(pubFonts, 'JetBrainsMono-Medium.ttf')],
  [resolve(nm, '@expo-google-fonts/caveat/600SemiBold/Caveat_600SemiBold.ttf'), resolve(pubFonts, 'Caveat-SemiBold.ttf')],
];

for (const [src, dest] of fontsToCopy) {
  if (!existsSync(src)) {
    throw new Error(`Missing bundled font asset: ${src}`);
  }
  copyFileSync(src, dest);
}

console.log(`Copied self-hosted pdfjs and ${fontsToCopy.length} OFL font assets to public/.`);
