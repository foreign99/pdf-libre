# PDF Libre

A fast, open-source, **100% client-side** PDF form filler, signature pad, and page organizer. Built so students and everyday users never hit a paywall or upload private documents to a remote server just to fill and sign a PDF.

## What It Does (v1)

- **Fill AcroForms** — Text fields, multiline areas, checkboxes, radio groups, and dropdowns, with full **Unicode** support (bundled OFL `Inter` font via `@cantoo/fontkit` so names with diacritics never corrupt).
- **Type & Mark Anywhere** — Click anywhere on flat or scanned PDFs to type text or place crisp vector checkmarks (`✓`), crosses (`✗`), and dots (`•`).
- **Signatures** — Draw (mouse/trackpad/touch), type in bundled `Caveat` script font, or upload a PNG/JPEG (sanitized through an offscreen `<canvas>`; SVG blocked). Optional local-only save in `IndexedDB` with a one-click wipe button.
- **Page Studio** — Merge multiple PDFs, drag thumbnails to reorder, rotate pages, delete pages, and split/extract selected pages.
- **Safe Export** — Flattens form answers by default (so school portals never lose filled fields), supports single-source fillable export, and strips document metadata.
- **Owner-Restricted PDFs** — Opens common school/government restricted forms automatically, and prompts locally for user-password-protected PDFs.

## Honest Boundaries (Not Planned for v1)

- **Not a Word processor:** Does not reflow existing embedded body paragraphs.
- **No fake redaction box:** Drawing a black box over text does *not* remove the underlying text from a PDF, so v1 ships no cover-up box. True rasterized redaction is planned for v1.1.
- **No paid-CA cryptographic ("green checkmark") signatures:** Visual/electronic signatures cover school forms, leases, and waivers; AATL cryptographic certificates require paid CAs.
- **No dynamic XFA forms:** Adobe LiveCycle dynamic XFA forms are detected and explained clearly.

## Security & Privacy Model

- **Zero backend / zero uploads:** All parsing and PDF compilation runs inside local Web Workers.
- **Strict CSP (`public/_headers`):** `connect-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`.
- **Hardened PDF.js:** `isEvalSupported: false`, `enableScripting: false`, `enableXfa: false`, with self-hosted CMaps, standard fonts, and wasm.
- **Offline verification:** Load the app, turn off Wi-Fi, and run a full fill → sign → merge → export flow.

## Local Development

```bash
npm install
npm run dev
```

Run the regression & geometry test suite:

```bash
npm test
```

## Hosting on Cloudflare Pages ($0/month)

1. Push this repo to GitHub.
2. In Cloudflare Pages, connect the repository:
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
3. Cloudflare automatically applies `public/_headers` for the strict CSP and security headers.

## License

MIT — see [LICENSE](./LICENSE).
