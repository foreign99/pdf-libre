# PDF Libre

**[Try PDF Libre now](https://foreign99.github.io/pdf-libre/)** (runs in your browser, no account or uploads).

A fast, open-source, **100% in-browser** PDF workbench for filling forms, signing, permanently redacting sensitive information, encrypting with AES-256 passwords, searching text, converting images, compressing for upload limits, and organizing pages—with zero paywalls, zero accounts, and zero server uploads.

## What You Can Do

- **Fill Forms & Type Anywhere** — Fill interactive AcroForms (text, multiline, checkboxes, radio buttons, dropdowns) with full Unicode support (`Inter` embedded via `@cantoo/fontkit`), or click anywhere on flat/scanned PDFs to type text and stamp crisp vector checkmarks (`✓`), crosses (`✗`), and dots (`•`).
- **Select, Copy & Search Text (`Ctrl+F`)** — Native `pdf.js` `TextLayer` text selection and copy alongside an instant in-document Find bar with highlighted matches and keyboard navigation (`Enter` / `Shift+Enter`).
- **True Permanent Redaction** — Drag redaction boxes over SSNs, account numbers, or addresses. On export, redacted pages are selectively burned into 220 DPI raster pages inside a brand-new PDF document with all metadata purged so hidden text is irreversibly destroyed, while unredacted pages remain crisp lossless vector.
- **AES-256 Password Protection & Unlock** — Encrypt exported PDFs locally with ISO 32000-2 **AES-256** passwords and granular print/copy permissions, or open a password-protected PDF and export an unlocked copy without ever uploading your file or password.
- **Sign Documents** — Draw a signature (mouse, trackpad, or touch), type one in `Caveat` script, or upload a PNG/JPEG (magic-byte validated, EXIF-stripped via offscreen canvas, SVG blocked). Optional device-only save in `IndexedDB` with one-click wipe.
- **Convert Images ↔ PDF** — Drop PNG or JPEG images straight into the studio to combine them into a PDF, or export selected/all PDF pages back to PNG or JPG (downloaded individually for single pages, or bundled into a `.zip` for multi-page documents).
- **Compress PDF** — Choose **Standard** (crisp selectable text + object-stream optimization), **Balanced** (`150 DPI` compressed JPEG for large scans), or **Compact** (`110 DPI` for strict upload size limits).
- **Merge & Organize Pages** — Combine multiple PDFs and images, drag thumbnails to reorder, rotate, delete, or extract selected pages.
- **Safe Export & Owner-Restricted Forms** — Flattens form answers by default so portals never drop your entries, supports keeping single-source unredacted PDFs fillable, strips document metadata, and unlocks common owner-restricted forms automatically.

## Honest Scope

- **Not a word processor:** Does not reflow existing embedded body paragraphs.
- **Visual electronic signatures:** Covers everyday forms, waivers, and leases rather than paid CA hardware cryptographic ("green checkmark") AATL signatures.
- **Dynamic Adobe LiveCycle XFA forms:** Detected clearly; you can still place text, marks, redactions, and signatures on top.

## Privacy & Security Architecture

- **Runs in your browser tab:** Zero backend, zero accounts, and zero file uploads—PDF parsing, encryption, and compilation run inside a dedicated Web Worker (`@cantoo/pdf-lib` and `@cantoo/fontkit` never enter the main-thread bundle).
- **Strict Content Security Policy:** Emitted as `dist/_headers` at build time from the same constants as the meta-tag CSP in `vite.config.ts` (`connect-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'none'`, and `form-action 'none'`).
- **Hardened PDF.js:** pdf.js 6 has no `eval` or `new Function` path; PostScript functions and image decoders use WebAssembly, which the CSP allows through `'wasm-unsafe-eval'`. XFA and scripting stay disabled, no annotation layer is mounted, and CMaps, standard fonts and wasm are self-hosted.

## Hosting & SEO (Cloudflare Pages)

Cloudflare Pages reads the generated `dist/_headers` natively and serves static assets with unmetered bandwidth and DDoS protection:

- **Build command:** `npm run build`
- **Build output directory:** `dist`
- **Environment variable:** set `VITE_SITE_URL` (for example `https://pdflibre.org`) to emit `<link rel="canonical">`, `og:url`, `SoftwareApplication` JSON-LD, `dist/sitemap.xml`, and `Sitemap:` in `dist/robots.txt`. See [`.env.example`](./.env.example).

Hosts that ignore `_headers` still get the CSP through the `<meta>` tag in `index.html`, but lose `frame-ancestors` (ignored in meta tags), HSTS and the other headers. Configure these by hand on such hosts (see `dist/_headers` for the exact CSP string):

- `Content-Security-Policy` (including `frame-ancestors 'none'`)
- `Strict-Transport-Security: max-age=31536000`
- `Cross-Origin-Opener-Policy: same-origin`
- `Cross-Origin-Resource-Policy: same-origin`
- `Referrer-Policy: no-referrer`
- `X-Content-Type-Options: nosniff`
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`

The service worker cache name is stamped at build time (`pdf-libre-<hash>` in `dist/sw.js`) from the content of every built file, so any change to the app or to a `public/` file replaces previously cached assets. The pdf.js worker, CMaps, standard fonts and wasm live under a versioned path (`/pdfjs/v<pdfjs-dist version>/`), so a new bundle can never be served a cached worker from an older pdf.js. The precache list is generated from the build output, so the app works offline from the first visit; a new version's service worker takes over once all tabs of the app are closed, and open tabs keep working on the version they loaded; only the pdf.js character maps (needed for some CJK PDFs) are cached on first use. HSTS is emitted without `includeSubDomains`; owners of a custom apex domain can add it knowingly once every subdomain is HTTPS-only.

### GitHub Pages

The CI workflow publishes `main` to GitHub Pages once lint, unit tests and both browser test runs pass. A project page is served from a sub-path (`https://<user>.github.io/pdf-libre/`), so the deploy job builds with `BASE_PATH` set to that path. `BASE_PATH` defaults to `/`; set it yourself only when hosting under a sub-path:

```bash
BASE_PATH=/pdf-libre/ npm run build
```

To turn it on for a fork, set **Settings > Pages > Source** to **GitHub Actions**.

GitHub Pages cannot send custom headers, so `dist/_headers` has no effect there. The CSP and the referrer policy still apply through `<meta>` tags. `frame-ancestors`, COOP, CORP and `Permissions-Policy` are not applied. All project pages of one account also share a single origin (`<user>.github.io`), so they share browser storage with each other. Use a custom domain or a host that reads `_headers` if you need the full set.

## Local Development

```bash
npm install
npm run dev
```

Run the unit and geometry property test suite:

```bash
npm test
```

## License

MIT — see [LICENSE](./LICENSE).
