# PDF Libre

A fast, open-source, **100% in-browser** PDF editor, signer, converter, and compressor. Built so everyday users and students can fill forms, sign paperwork, convert images, shrink files for upload limits, and organize pages right in their browser without hitting paywalls or uploading private documents to third-party servers.

## What You Can Do

- **Fill Forms & Type Anywhere** — Fill interactive AcroForms (text, multiline, checkboxes, radio buttons, dropdowns) with full Unicode support (`Inter` embedded via `@cantoo/fontkit`), or click anywhere on flat/scanned PDFs to type text and stamp crisp vector checkmarks (`✓`), crosses (`✗`), and dots (`•`).
- **Sign Documents** — Draw a signature (mouse, trackpad, or touch), type one in `Caveat` script, or upload a PNG/JPEG (sanitized through an offscreen canvas; SVG blocked). Optional device-only save in `IndexedDB` with one-click wipe.
- **Convert Images ↔ PDF** — Drop PNG or JPEG images straight into the studio to combine them into a PDF, or export selected/all PDF pages back to PNG or JPG (downloaded individually for single pages, or bundled into a clean `.zip` for multi-page documents).
- **Compress PDF** — Choose **Standard** (crisp selectable text + object-stream optimization), **Balanced** (`150 DPI` compressed JPEG for large scans), or **Compact** (`110 DPI` for strict upload size limits).
- **Merge & Organize Pages** — Combine multiple PDFs and images, drag thumbnails to reorder, rotate, delete, or extract selected pages.
- **Safe Export & Owner-Restricted Forms** — Flattens form answers by default so portals never drop your entries, supports keeping single-source PDFs fillable, strips document metadata, and unlocks common owner-restricted forms automatically.

## Honest Scope

- **Not a word processor:** Does not reflow existing embedded body paragraphs.
- **No fake cover-up redaction boxes:** Drawing an opaque box over text does not remove underlying PDF text data cleanly; true rasterized redaction is reserved for a dedicated pass.
- **Visual electronic signatures:** Covers everyday forms, waivers, and leases rather than paid CA hardware cryptographic ("green checkmark") AATL signatures.
- **Dynamic Adobe LiveCycle XFA forms:** Detected clearly; you can still place text, marks, and signatures on top.

## Privacy & Security Architecture

- **Runs in your browser tab:** Zero backend, zero accounts, and zero file uploads—PDF parsing and compilation run inside a dedicated Web Worker.
- **Strict Content Security Policy:** Ships with `connect-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'none'`, and `form-action 'none'`.
- **Hardened PDF.js:** `isEvalSupported: false`, `enableScripting: false`, `enableXfa: false`, with self-hosted CMaps, standard fonts, and wasm.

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
