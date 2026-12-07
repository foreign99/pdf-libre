# Browser Built-in PDF Viewers vs. PDF Libre: Competitive Analysis & Value Proposition Roadmap

**Date:** December 2026  
**Repository:** `c:\Projects\repos\pdf-libre`  
**Methodology:** Primary-source audit of `pdf-libre` source code and installed `node_modules` (`@cantoo/pdf-lib@2.11.1`, `pdfjs-dist@5.6.205`), cross-checked against official vendor documentation and release notes from Google Chrome/Chromium, Microsoft Edge/Learn, Mozilla Firefox/`pdf.js`, Apple Support, Adobe, Smallpdf, iLovePDF, MDN Web Docs, and upstream WASM library repositories.

---

## 1. Executive Summary & Core Positioning

### The 2025–2026 Reality Check: Browsers Are No Longer Read-Only
Historically, web PDF editors won simply by letting users fill forms, type on flat PDFs, or draw a signature. **That baseline has shifted substantially:**

- **Mozilla Firefox (`pdf.js`)** added freehand drawing and text overlays in **Firefox 106**, text highlighting in **Firefox 125.0.1**, image insertion with alt text, a **dedicated reusable Signature tool** (type, draw, or upload image + local save) in **Firefox 137** (April 2025), and **PDF comments with a dedicated sidebar** in **Firefox 145** (November 2025).
- **Google Chrome (PDFium)** now includes desktop markup tools (pen, highlighter, eraser, text boxes, basic signing), **automatic on-device OCR** that converts scanned PDFs into searchable/selectable text locally, and direct **Save to Google Drive**.
- **Microsoft Edge** permanently transitioned its built-in PDF viewer to the **Adobe Acrobat PDF rendering engine** (deprecating the legacy `NewPDFReaderEnabled` enterprise opt-out policy ahead of removal in Edge 156). Its free built-in tier includes high-fidelity rendering, Read Aloud, highlighting, inking, text boxes, comments, AcroForm filling, Microsoft Purview/IRM support, and optional "Ask Copilot" sidebar summarization.

### The Strategic Gap PDF Libre Owns
Even with those 2025–2026 upgrades, **every built-in browser PDF viewer remains a single-document viewer and light annotator.** None of Chrome, Edge (Free), or Firefox can perform **structural PDF assembly, batch conversion, compression, form flattening, deep metadata sanitization, password encryption, permanent redaction, cropping, or watermarking**.

Users who hit those everyday tasks face two painful options today:
1. **Paywall inside Edge:** Click Microsoft Edge's built-in Adobe upsell button (`ShowAcrobatSubscriptionButton`, enabled by default) and pay **~$14.99–$29.99/month** for Adobe Acrobat Standard/Pro (with annual early-termination penalties).
2. **Upload private documents to Cloud SaaS:** Upload tax returns, leases, medical bills, or IDs to **Smallpdf** (free tier limited to ~2 tasks/day; files sit on Swiss cloud servers for 1 hour), **iLovePDF** (file size/batch caps on free tier; files sit on EEA servers for up to 2 hours), or **Adobe Acrobat Online** (monthly caps + Adobe ID sign-in + Document Cloud upload).

> **Winning Positioning for PDF Libre:**  
> Do not pitch PDF Libre primarily as *"a form filler and signer"*—Firefox 137+ and Chrome are rapidly commoditizing basic form/annotation workflows. Position PDF Libre as **the zero-upload, MIT open-source Local PDF Workbench**: *everything Adobe paywalls inside Edge and everything Smallpdf/iLovePDF force you to upload to the cloud, running 100% inside your browser tab with zero accounts, zero limits, and zero telemetry.*

### Key Technical Discovery Inside This Repository
Auditing `node_modules` revealed that **several of the highest-value "Acrobat Pro" differentiators are already compiled into `pdf-libre`'s installed dependencies (`@cantoo/pdf-lib@2.11.1` and `pdfjs-dist@5.6.205`) with zero new packages required**, including:
- Native **AES-256 (`/V 5`, `/R 6`) password encryption & granular permission controls** (`PDFDocument.encrypt()`),
- Native **page cropping, scaling, and page-in-page imposition** (`setCropBox()`, `embedPage()`, `drawPage()`),
- Native **structural PDF/A conversion** (`convertToPDFA()`), **attachment inspection/removal** (`getAttachments()`/`detach()`), **PDF layer controls** (`getOptionalContentGroups()`), and **typed content extraction** (`page.extractContents()`),
- Native **`pdfjs-dist` `TextLayer` and `getOutline()`** (bookmarks/TOC) ready to close PDF Libre's biggest reading/search gaps.

---

## 2. Head-to-Head Capability Matrix

Every cell below reflects verified capabilities as of late 2026 from primary vendor docs and `pdf-libre`'s source tree.

| Capability | PDF Libre (Current) | Chrome (PDFium) | Edge (Free Built-in) | Edge (Adobe Paid) | Firefox (`pdf.js`) | Cloud SaaS (Smallpdf / iLovePDF / Acrobat Online) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Architecture, Cost & Privacy** | | | | | | |
| 100% local / zero server upload | **Yes** (`connect-src 'self'`) | Yes (unless Save to Drive) | Yes (unless Copilot invoked) | **No** (Adobe Cloud sync/tools) | Yes | **No** (cloud upload; 1–2 hr retention) |
| Price / paywall | **$0 (MIT OSS)** | $0 | $0 (with Acrobat upsell CTA) | ~$14.99–$29.99/mo | $0 (MPL/Apache OSS) | Limited free tier; ~$5–$30/mo paid |
| Account required | **No** | No (Drive save needs Google) | No (Copilot/Adobe need sign-in) | **Yes** (Adobe ID) | No | Usually (Acrobat ID / Pro limits) |
| Hardened parsing (JS & XFA eval off) | **Yes** (`pdfjs.ts`) | Sandboxed PDFium | Sandboxed Adobe engine | Sandboxed Adobe engine | Configurable `pdf.js` | Server-side processing |
| Works offline | **Yes** (PWA Service Worker) | Yes | Yes | Partial (cloud tools need web) | Yes | **No** (web tools require internet) |
| **Reading, Search & Navigation** | | | | | | |
| Text selection & copy | **No** *(gap)* | **Yes** | **Yes** | **Yes** | **Yes** | Yes |
| In-document search (`Ctrl+F`) | **No** *(gap)* | **Yes** | **Yes** | **Yes** | **Yes** | Yes |
| Bookmarks / Table of Contents | **No** *(gap)* | **Yes** | **Yes** | **Yes** | **Yes** | Partial |
| Two-page view / Fit-width / Print | Zoom ±15% only *(gap)* | **Yes** | **Yes** | **Yes** | **Yes** | Partial |
| On-device OCR (scanned PDFs) | **No** *(gap)* | **Yes** (auto local OCR) | No (viewing only) | **Yes** (Acrobat Pro) | No | Paid / limited (cloud OCR) |
| Read Aloud / AI Assistant | No | No built-in AI | **Yes** (Read Aloud + Copilot) | **Yes** (Acrobat Studio add-on) | No | Paid AI add-ons |
| **Forms, Signing & Annotations** | | | | | | |
| Fill interactive AcroForms | **Yes** (Unicode `Inter`) | **Yes** | **Yes** | **Yes** | **Yes** | Yes |
| Type text anywhere on flat PDFs | **Yes** | **Yes** | **Yes** | **Yes** | **Yes** | Yes |
| Crisp vector form marks (`✓`, `✗`, `•`) | **Yes** | No | No | Yes (Fill & Sign) | No | Partial |
| Dedicated saved signature pad (draw/type/upload) | **Yes** (IndexedDB + 1-click wipe) | Draw/pen only (no vault) | Draw/ink only (no vault) | **Yes** (Acrobat Fill & Sign) | **Yes** (FF 137+: draw/type/img + save) | Yes (often limited/paid) |
| Explicit form flattening on export | **Yes** (default on; optional fillable) | No (print-to-PDF workaround) | No (print-to-PDF workaround) | **Yes** | No (print-to-PDF workaround) | Paid / separate tool |
| Auto-unlock owner-restricted forms | **Yes** (`inspect.ts` / `compile.ts`) | Respects restrictions | Respects restrictions | Prompts / restricted | Partial | Separate "Unlock" tool |
| Highlight text | **No** *(gap)* | **Yes** | **Yes** | **Yes** | **Yes** (FF 125.0.1+) | Yes |
| Freehand pen / ink drawing | **No** *(gap)* | **Yes** (pen + eraser) | **Yes** (ink + eraser) | **Yes** | **Yes** (FF 106+) | Yes |
| Sticky-note comments & sidebar | **No** *(gap)* | No sidebar | **Yes** (notes) | **Yes** | **Yes** (FF 145+) | Yes |
| Insert arbitrary image onto page | **No** *(full page / sig only)* | No | No | **Yes** | **Yes** (with alt text) | Yes |
| **Structural Assembly & Conversion** | | | | | | |
| Merge multiple PDFs | **Yes** | **No** | **No** | **Yes** (paid) | **No** | Yes (upload + limits) |
| Reorder / delete / extract pages | **Yes** (drag thumbnails + select) | **No** | **No** | **Yes** (paid) | **No** | Yes (upload + limits) |
| Permanently rotate pages & save | **Yes** (per-page quarter-turns) | View-only rotate | View-only rotate | **Yes** (paid) | View-only rotate | Yes (upload + limits) |
| Images (PNG/JPG) → PDF (EXIF stripped) | **Yes** (multi-image combine) | **No** | **No** | **Yes** (paid) | **No** | Yes (upload + limits) |
| PDF → PNG / JPG (+ multi-page ZIP) | **Yes** (150 / 220 DPI + ZIP) | **No** | **No** | **Yes** (paid) | **No** | Yes (upload + limits) |
| Edit/reflow existing body text | No (explicit non-goal) | No | No | **Yes** (paid) | No | Paid only |
| **Compression, Hygiene & Security** | | | | | | |
| Compress PDF for upload limits | **Yes** (Standard / 150 / 110 DPI) | **No** | **No** | **Yes** (paid) | **No** | Yes (strong compression paid) |
| Deep metadata scrubbing (`/Info`, XMP, `/ID`, `/PieceInfo`, annot timestamps) | **Yes** (default on) | **No** | **No** | **Yes** (Pro "Sanitize") | **No** | Rarely / Pro-only |
| Password protect (AES-256) & permissions | **Not yet** *(ready in `@cantoo/pdf-lib`!)* | **No** | **No** | **Yes** (paid) | **No** | Yes (upload passworded file to cloud!) |
| Permanent true redaction | **Not yet** *(roadmap)* | **No** | **No** | **Yes** (Pro only) | **No** | Pro only |
| Watermarks / Page numbers / Bates | **Not yet** *(ready in `@cantoo/pdf-lib`!)* | **No** | **No** | **Yes** (Bates = Pro only) | **No** | Yes (often paid/limits) |
| Zero-friction double-click OS open | **Not yet** *(add PWA `file_handlers`)* | **Yes** (OS default) | **Yes** (Windows default) | **Yes** | **Yes** (OS default) | No (manual upload) |

### Secondary Baseline: Apple Safari & macOS Preview
- **Safari's inline PDF viewer** (Apple PDFKit) is strictly a lightweight viewer with zoom, download, and an **"Open in Preview"** handoff button—it has no native editing, signing, or page-organization tools inside the browser tab.
- **macOS Preview** *is* a strong local baseline for Mac users (supports form filling, signatures, merging/reordering/deleting pages, markup, and password protection). However, Preview is **OS-locked to Apple hardware** (unavailable to Windows, Linux, and ChromeOS users), does not offer multi-tier portal compression presets, lacks deep XMP/`/PieceInfo` metadata sanitization, lacks explicit AcroForm flattening toggles (Preview has a longstanding history of saving AcroForm values in ways that appear blank in some web portals/Adobe readers), and cannot be opened instantaneously from a shared URL on any device.

---

## 3. Where PDF Libre Already Wins Clearly

Auditing the current repository confirms five concrete workflow advantages that **no free browser viewer (Chrome, Edge Free, or Firefox) can replicate**:

1. **Multi-File Structural Assembly & Split/Extract (`src/compile/compile.ts`, `src/ui/ThumbnailSidebar.tsx`):**  
   Users can drop multiple PDFs plus PNG/JPEG scans together, drag-and-drop reorder pages across sources, permanently rotate crooked scanned pages (`ROTATE_PAGE`), delete unwanted cover/blank pages, or check specific pages to extract only a subset—all compiled inside a dedicated Web Worker (`src/compile/compile.worker.ts`). Browsers only view one PDF at a time and cannot mutate page structure.
2. **Bidirectional Image ↔ PDF Conversion with Privacy Sanitization (`src/compile/image-to-pdf.ts`, `src/render/raster-export.ts`):**  
   Images imported into PDF Libre are re-encoded through an offscreen canvas (`encodeImageFileToRaster`), automatically clamping dimensions, stripping camera EXIF/GPS metadata, and rejecting SVG uploads for security. Conversely, exporting PDF pages to 150 or 220 DPI PNG/JPG automatically packages multi-page outputs into a single `.zip` via `fflate` (`buildImageZip`). No browser viewer converts images ↔ PDF.
3. **Upload-Limit Compression (`src/ui/ExportModal.tsx`, `src/render/raster-export.ts`):**  
   Students, job applicants, and renters routinely hit strict 2 MB–5 MB portal upload limits. PDF Libre provides three explicit stops—**Standard** (lossless object-stream optimization via `useObjectStreams: true`), **Balanced** (150 DPI JPEG), and **Compact** (110 DPI JPEG)—plus live byte-savings feedback. Browsers offer no compression; Smallpdf paywalls "Strong Compression."
4. **Portal-Safe Form Flattening, Unicode Embedding & Owner-Restriction Unlocking (`src/compile/compile.ts`, `src/compile/inspect.ts`):**  
   - Flattens AcroForms by default (`srcDoc.getForm().flatten()`) so government/HR portals never render blank form fields, while still letting single-source, unmodified-order PDFs stay fillable when desired (`canKeepFillable`).
   - Embeds subsetted Unicode `Inter` (`@cantoo/fontkit`) for form appearances and free text (`applyFieldValues`) so accented/international text renders reliably.
   - Detects dynamic LiveCycle XFA clearly and strips redundant XFA streams from hybrid forms (`removeXfaStreams`), and unlocks common owner-restricted forms cleanly upon load.
5. **Verifiable Zero-Upload Security & Deep Metadata Hygiene (`public/_headers`, `src/render/pdfjs.ts`, `src/compile/compile.ts`, `public/sw.js`):**  
   - Ships with strict CSP (`connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`), `Referrer-Policy: no-referrer`, and `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
   - Hardens `pdfjs-dist` (`isEvalSupported: false`, `enableXfa: false`, self-hosted CMaps/fonts/WASM, no `AnnotationLayer` or PDF JavaScript runtime).
   - `stripDocMetadata()` (on by default) scrubs `/Info`, trailer `/ID`, catalog/page/resource XMP `/Metadata` and `/PieceInfo`, and non-widget annotation author/timestamps (`/T`, `/M`, `/CreationDate`)—a capability normally reserved for Adobe Acrobat **Pro's** "Sanitize Document" tool.
   - Avoids Microsoft Edge's persistent Adobe subscription upsells (`ShowAcrobatSubscriptionButton`) and cloud Copilot document-context leakage (`EdgeEntraCopilotPageContext`).
   - **Compound One-Shot Workflow:** A user can merge 2 PDFs + 3 phone photos → rotate/delete pages → fill AcroForm + stamp vector checkmarks & signature → flatten → strip metadata → compress under 5 MB → export, all in one offline-capable session. Accomplishing that with Chrome/Edge + cloud tools requires 4–5 separate uploads and triggers daily paywalls.

---

## 4. Honest Gaps Where Edge / Firefox / Chrome Currently Beat PDF Libre

To make PDF Libre the default everyday PDF tool rather than an occasional emergency utility, we must be candid about where built-in browsers currently feel strictly better:

1. **No Text Selection, Copy, or In-Document Search (`Ctrl+F`)** — *Verified in `src/render/PageCanvas.tsx` (lines 126–156):*  
   `PageCanvas` mounts only `<canvas>`, `<FieldInputs>`, and `<OverlayLayer>`. It does **not** mount `pdfjs-dist`'s `TextLayer`. As a result, users cannot highlight and copy a sentence/tracking number from a PDF, and pressing `Ctrl+F` finds nothing on the canvas (`Cmd+K` in `CommandPalette.tsx` only searches app commands). Every browser viewer supports instant text selection and search.
2. **No Reading / Review Annotation Tools** — *Verified in `src/state/doc-state.ts` (lines 112–118) & `src/ui/Toolbar.tsx`:*  
   `ToolMode` is limited to `select | text | check | cross | dot | signature`. There is **no text highlighter**, **no freehand ink/pen drawing**, **no sticky-note/comment tool**, **no shapes/arrows/whiteout**, and **no arbitrary image placement** onto an existing page (unlike Firefox's image-with-alt-text tool).
3. **Missing Reader Navigation & Print Ergonomics** — *Verified in `src/ui/Toolbar.tsx` & `src/App.tsx`:*  
   No document **Table of Contents / Bookmarks** panel (`pdfDoc.getOutline()` is unused), no direct **page-number jump input**, no **Fit Width / Fit Page / Two-Page Spread** view modes (only `±15%` zoom buttons capped at `50%–220%`), no **Print** button, and no `beforeunload` warning when closing a tab with unsaved edits.
4. **No On-Device OCR for Scanned PDFs:**  
   Google Chrome now automatically runs local on-device OCR on scanned PDFs so users can immediately search and copy text from scans. PDF Libre treats scanned PDFs strictly as flat pixels.
5. **Higher Friction to Open Local Files:**  
   Browser viewers win by default because double-clicking a `.pdf` opens straight in Chrome/Edge/Firefox. In `public/manifest.webmanifest` (lines 1–16), PDF Libre declares a basic PWA manifest **without `file_handlers` or `launch_handler`**, and `src/App.tsx` does not consume `window.launchQueue` or `window.showSaveFilePicker()`. Users must manually navigate to the site and drag-drop files every time.
6. **Heavy Compression Destroys Selectable Text** — *Verified in `src/render/raster-export.ts` (lines 119–133):*  
   Both `Balanced` (150 DPI) and `Compact` (110 DPI) rasterize every entire page to JPEG. For a 20-page contract containing two huge unoptimized embedded photos, rasterizing destroys text sharpness and selectability across all 20 pages instead of just downsampling the two embedded images.
7. **Signature Differentiation Has Narrowed:**  
   Firefox 137+ now ships draw/type/image signatures with local persistence right inside the default browser tab. While PDF Libre still adds one-click IndexedDB wipe, rotation-aware placement, and guaranteed flattening, signing alone is no longer a sufficient standalone reason to leave Firefox.

---

## 5. Prioritized Feature Roadmap to Maximize Value Proposition

Every recommendation below is **100% client-side / zero-upload feasible** and respects `pdf-libre`'s **MIT license** (`package.json`) and strict CSP (`public/_headers`).

### Audit of Unused Capabilities Already in `node_modules` (Zero Extra Deps!)

| Installed Package (License) | Verified Unused APIs in `node_modules` | Features Unlocked Immediately |
| :--- | :--- | :--- |
| `@cantoo/pdf-lib@2.11.1` (MIT) | `PDFDocument.encrypt(SecurityOptions)` (`PDFSecurity.d.ts`) | **AES-256 (`/V 5`, `/R 6`) password protection & permissions** (print/copy/modify/annotate/fill/assemble) using Web Crypto |
| `@cantoo/pdf-lib@2.11.1` (MIT) | `page.setCropBox()`, `embedPage(page, box)`, `drawPage()` (`PDFPage.d.ts`) | **Page cropping, margin trimming, Letter/A4 normalization, 2-up / 4-up N-up imposition** |
| `@cantoo/pdf-lib@2.11.1` (MIT) | `page.drawText({ opacity, rotate })`, `drawRectangle({ opacity })`, `drawSvgPath()` | **Vector watermarks, page numbers, Bates numbering, headers/footers, highlights, vector ink** |
| `@cantoo/pdf-lib@2.11.1` (MIT) | `doc.convertToPDFA()`, `getAttachments()` / `detach()`, `getOptionalContentGroups()`, `page.extractContents()` | **PDF/A archival export, hidden attachment/layer sanitization, image/text extraction** |
| `pdfjs-dist@5.6.205` (Apache-2.0) | `TextLayer`, `page.getTextContent()`, `pdfDoc.getOutline()`, `pdfDoc.getMetadata()` | **Text select/copy, `Ctrl+F` search, Bookmarks/TOC sidebar, metadata inspector** |

---

### Tier 1: High-Leverage Differentiators Browsers Don't Have (or Paywall)

#### 1.1 Password Encryption (AES-256), Permission Locks & One-Click Unlock
- **User Pain & Browser Gap:** Users sending tax returns, bank statements, or HR packets need to password-protect a PDF—or strip a known password from a monthly statement so it can be merged/printed. Chrome, Edge (Free), and Firefox **cannot encrypt PDFs** or re-save an unlocked copy; Edge paywalls this behind Adobe Acrobat, and uploading sensitive files + passwords to a cloud SaaS defeats the entire point of encryption.
- **Technical Feasibility:** Already built into `@cantoo/pdf-lib@2.11.1` (`node_modules/@cantoo/pdf-lib/cjs/core/security/PDFSecurity.d.ts`). Calling `outDoc.encrypt({ userPassword, ownerPassword, permissions, algorithm: 'AES-256' })` uses native Web Crypto `crypto.getRandomValues` (zero dependencies). Unlocking/removing a password already works implicitly when a user opens an encrypted PDF via `PasswordModal.tsx` and exports without re-encrypting—surfacing an explicit **"Unlock / Remove Password"** quick intent makes this immediately discoverable.
- **Effort / Bundle Impact:** **Small / Zero extra deps.**

#### 1.2 True Permanent Redaction (Selective Page Rasterization + Metadata Purge)
- **User Pain & Browser Gap:** People routinely draw black rectangles over SSNs, salaries, or addresses in Preview/Edge/draw tools without realizing the underlying PDF text remains copy-pasteable—a classic privacy breach. True redaction is **exclusive to Adobe Acrobat Pro ($19.99–$29.99/mo)**—not even in Acrobat Standard, and absent from every browser.
- **Technical Feasibility:** Achievable with **zero extra dependencies** and without AGPL libraries (see Tier 3 license warning):
  1. Let users draw redaction regions (or select text spans via `TextLayer` once added) with a clear "Preview Redacted" toggle.
  2. On export, **selectively rasterize ONLY the pages containing redactions** via `pdfjs-dist` → offscreen `<canvas>` at 220–300 DPI, paint solid opaque redaction rectangles directly onto the canvas pixels (completely destroying underlying PDF text operators, vector paths, form fields, and annotations on those pages), and re-embed those pages via `@cantoo/pdf-lib` while keeping all unredacted pages 100% crisp vector.
  3. Automatically enforce `stripDocMetadata()` + remove embedded attachments/XFA so redacted content cannot leak via metadata or incremental history.
  *(Note: `README.md` line 17 already explicitly reserved this exact architecture!)*
- **Effort / Bundle Impact:** **Medium / Zero extra deps.**

#### 1.3 Smart Structure-Preserving Compression (Image-Only Downsampling)
- **User Pain & Browser Gap:** Current `Balanced` / `Compact` presets rasterize entire pages (`src/render/raster-export.ts`), sacrificing crisp vector text and copyability. Browsers don't compress PDFs at all; Smallpdf/Adobe paywall strong compression.
- **Technical Feasibility:** Walk each page's `/Resources /XObject` dictionary in `@cantoo/pdf-lib`, locate large raster Image XObjects (`PDFRawStream` with `/Subtype /Image`), decode them via `createImageBitmap` / offscreen `<canvas>` (or `pdfjs-dist` image decode), downscale oversized images above target DPI (e.g., 150 DPI) and re-encode as JPEG (`embedJpg` / replace stream bytes + `/Filter /DCTDecode`, `/Width`, `/Height`, `/ColorSpace`), leaving all vector text, fonts, and line art untouched and selectable. Add a live **before/after size estimator** in `ExportModal.tsx`.
- **Effort / Bundle Impact:** **Medium / Zero extra deps.**

#### 1.4 Watermarks, Page Numbers, Headers/Footers & Bates Stamping
- **User Pain & Browser Gap:** Students, legal/paralegal staff, freelancers, and small businesses constantly need `"CONFIDENTIAL"` / `"DRAFT"` diagonal watermarks, `"Page 3 of 12"` footers, or sequential legal **Bates numbers** (`EXH-0001`). Browsers don't offer any of these; **Bates numbering is an Adobe Acrobat Pro-only feature**.
- **Technical Feasibility:** Directly supported in `src/compile/compile.ts` via `@cantoo/pdf-lib` `page.drawText(..., { opacity, rotate, font: unicodeFont })` using page dimensions (`getCropBox()`) and page-range filters (all, odd/even, skip cover page).
- **Effort / Bundle Impact:** **Small / Zero extra deps.**

#### 1.5 Page Cropping, Size Normalization (Letter/A4) & N-Up Booklet/Handout Imposition
- **User Pain & Browser Gap:** Merging phone photos, A4 European invoices, and US Letter forms produces wildly mismatched page widths when scrolling or printing; students/professors frequently need 2-up or 4-up slide handouts or trimmed scan margins. Browsers cannot crop, normalize page sizes, or compose N-up sheets.
- **Technical Feasibility:** `@cantoo/pdf-lib` already ships `page.setCropBox(x, y, w, h)` (non-destructive crop or hard clip via `embedPage(page, boundingBox)`), plus `outDoc.embedPage()` + `page.drawPage()` for **Normalize to Letter/A4** (centered aspect-fit) and **2-up / 4-up N-up layout**—all in the existing Web Worker.
- **Effort / Bundle Impact:** **Small–Medium / Zero extra deps.**

#### 1.6 OS-Native Desktop Integration: PWA `file_handlers` + `window.launchQueue` + Save-in-Place
- **User Pain & Browser Gap:** Built-in browser viewers win mindshare largely through **zero-click opening** (double-click `.pdf` in Explorer/Finder). Currently `public/manifest.webmanifest` lacks `file_handlers`, so installing PDF Libre as a PWA does not register it with the OS.
- **Technical Feasibility:**
  - Add `file_handlers` (`application/pdf`, `image/png`, `image/jpeg`) and `launch_handler: { client_mode: "focus-existing" }` to `public/manifest.webmanifest` (supported on Desktop Chrome 102+ and Edge 102+ across Windows, macOS, and ChromeOS per MDN).
  - Consume `window.launchQueue.setConsumer(...)` in `src/App.tsx` to load double-clicked local files immediately.
  - Add progressive enhancement with `window.showSaveFilePicker()` (MDN File System Access API) so Chromium users can save directly over or beside a local file instead of cluttering `Downloads/`.
- **Effort / Bundle Impact:** **Small / Zero extra deps.**

#### 1.7 Document Privacy Inspector & Sanitizer (Metadata + Attachments + Hidden Layers + PDF/A Export)
- **User Pain & Browser Gap:** Users don't know what hidden data lives inside a PDF before sharing it (author username, software version, GPS/EXIF inside embedded images, attached XML/source files, hidden layers, embedded JS). Adobe hides "Sanitize Document" and PDF/A conversion in **Acrobat Pro**.
- **Technical Feasibility:** Using `@cantoo/pdf-lib` v2.11.1 APIs already in `node_modules`:
  - Show a clean **"Privacy Audit"** panel in `ExportModal` / sidebar listing detected `/Info` fields, XMP metadata, embedded attachments (`doc.getAttachments()`), document JavaScript (`getDocumentJavaScripts()`), and optional content layers (`getOptionalContentGroups()`), with one-click stripping (`stripDocMetadata()`, `detach()`, removing `/JavaScript` names).
  - Offer optional **PDF/A-2B / 3B Archival Export** (`doc.convertToPDFA({ conformance: '2B' })`) for flattened documents (honestly noting conformance caveats per `@cantoo/pdf-lib`'s docs, and disabling encryption when PDF/A is selected since PDF/A forbids encryption).
- **Effort / Bundle Impact:** **Small / Zero extra deps.**

---

### Tier 2: Close Key Browser Parity Gaps

#### 2.1 Selectable Text Layer, Copy & In-Document Search (`Ctrl+F`)
- **User Pain & Browser Gap:** Biggest daily usability deficit vs. Chrome, Edge, and Firefox. Users expect to copy text from a PDF and search inside 50-page documents immediately.
- **Technical Feasibility:** `pdfjs-dist@5.6.205` already exports `TextLayer` (`node_modules/pdfjs-dist/types/src/pdf.d.ts` line 59) and `page.getTextContent()`. Mount a lightweight transparent `TextLayer` inside `PageCanvas.tsx` when `activeTool === 'select'` (layered cleanly under `FieldInputs`), and build a lazy background text index for an in-app `Ctrl+F` search bar with match count and highlighted bounding boxes.
- **Effort / Bundle Impact:** **Medium / Zero extra deps.**

#### 2.2 Review Markup Suite (Highlight, Vector Ink Pen, Whiteout/Shapes, Sticky Notes & Image Stamps)
- **User Pain & Browser Gap:** Students and reviewers expect highlighting, freehand pen markup, whiteout boxes (clearly labeled *visual cover-up, not redaction* to preserve our security honesty!), arrows/rectangles, sticky notes, and inserting arbitrary PNG/JPG images (e.g., pasting an ID scan or company logo onto a page—something Firefox already allows).
- **Technical Feasibility:**
  - **Highlights:** Snap to `TextLayer` rects or free-drag translucent rectangles compiled via `page.drawRectangle({ opacity: 0.35 })` (or proper PDF `/Highlight` annotations if keeping editable).
  - **Freehand Vector Ink:** Capture smoothed pointer paths → render SVG `<path>` in `OverlayLayer.tsx` → compile cleanly via `@cantoo/pdf-lib`'s `page.drawSvgPath()` (crisp at any zoom, tiny file size).
  - **Image Placement:** Reuse `encodeImageFileToRaster` (EXIF-stripped, SVG-blocked) + `OverlayLayer` resizable box (same geometry engine as PNG signatures!).
- **Effort / Bundle Impact:** **Medium / Zero extra deps.**

#### 2.3 Reader Ergonomics: Outline/Bookmarks (TOC), Page-Jump, Fit-Width/Two-Page View, Print & Unsaved Guard
- **User Pain & Browser Gap:** Reading long textbooks, specs, or leases without bookmarks, fit-to-width, or a print button pushes users back to Chrome/Edge.
- **Technical Feasibility:**
  - Add a **Bookmarks / Outline** tab alongside Thumbnails in `ThumbnailSidebar.tsx` powered by `pdfDoc.getOutline()` (already in `pdfjs-dist`).
  - Add Fit-to-Width, Fit-to-Page, Two-Page Spread toggle, and a `Page X / N` jump box in `Toolbar.tsx`.
  - Add a **Print** command (compile current edits → hidden same-origin Blob `<iframe>` → `contentWindow.print()`, keeping CSP `frame-src 'self' blob:` or dedicated print canvas route) and a `beforeunload` confirmation when dirty edits exist.
- **Effort / Bundle Impact:** **Small–Medium / Zero extra deps.**

#### 2.4 Power Form-Filling: One-Click Date Stamp, Initials & Local Reusable Form Kit
- **User Pain & Browser Gap:** Filling forms in browsers still requires manually re-typing today's date, initials on every page, and name/address/phone on flat non-AcroForm PDFs.
- **Technical Feasibility:** Add a **`Date`** tool (`YYYY-MM-DD` / localized format, one-click stamp), an **`Initials`** slot alongside full signatures in `SignatureModal.tsx`, and an optional device-only **Quick Text Snippets** tray (stored in IndexedDB alongside signatures, wiped by the same one-click wipe button).
- **Effort / Bundle Impact:** **Small / Zero extra deps.**

---

### Tier 3: Lazy-Loaded Power Features (Opt-In, License-Safe)

#### 3.1 Client-Side OCR → Permanently Searchable PDF (`tesseract.js`)
- **User Pain & Browser Gap:** Chrome runs local OCR on scanned PDFs, **but Chrome's OCR is view-time only**—it does not embed a searchable text layer when you share that scanned PDF with someone else! Smallpdf, iLovePDF, and Adobe Acrobat Pro all paywall OCR and require cloud uploads.
- **Technical Feasibility:** Lazy-load **`tesseract.js`** (**Apache-2.0**, MIT-compatible) strictly on demand inside a Web Worker. Crucially, to preserve `pdf-libre`'s strict CSP (`script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'` in `public/_headers`), self-host `tesseract-core.wasm` and optional language `.traineddata.gz` packs (or fetch from same-origin static assets and cache in IndexedDB/SW). Write recognized word bounding boxes into the output PDF via `@cantoo/pdf-lib` using invisible text rendering (`TextRenderingMode.Invisible`, PDF operator `3 Tr`) aligned behind the scan image—producing a **permanently searchable PDF** that works in every viewer everywhere.
- **Effort / Bundle Impact:** **Medium–High / Lazy-loaded WASM** (~1–2 MB core WASM + ~4–12 MB per language pack; zero impact on initial page load).

#### 3.2 Side-by-Side & Redline Visual PDF Diff ("Compare Documents")
- **User Pain & Browser Gap:** Comparing v1 vs. v2 of a contract, lease, or manuscript is one of **Adobe Acrobat Pro's signature $20–$30/mo features**—no browser viewer offers it, and legal/finance users refuse to upload contracts to online diff sites.
- **Technical Feasibility:** **Zero extra dependencies!** Render corresponding pages of PDF A and PDF B to offscreen canvases via `pdfjs-dist` → run a fast Web Worker pixel-diff (highlighting additions in emerald, deletions in vermilion) + word-level text diff via `page.getTextContent()` (Myers diff in ~80 lines of TS). Display synchronized side-by-side or overlay views with a diff summary sidebar.
- **Effort / Bundle Impact:** **Medium / Zero extra deps.**

#### 3.3 Lossless Structural Optimizer, Linearizer & Broken-PDF Repair (`qpdf-wasm`)
- **User Pain & Browser Gap:** Some real-world PDFs have corrupted cross-reference tables that `@cantoo/pdf-lib` refuses to parse, or need lossless stream recompression / Fast Web View linearization without re-encoding pixels.
- **Technical Feasibility:** Lazy-load a WebAssembly build of **`qpdf`** (**Apache-2.0** core C++ library; MIT/ISC JS wrappers such as `@neslinesli93/qpdf-wasm`) inside a Web Worker only when a user invokes "Repair PDF", "Lossless Deep Optimize", or "Linearize for Web."
- **Effort / Bundle Impact:** **Medium / Lazy-loaded WASM** (~1.5–2 MB WASM, zero initial load impact).

> **Important Licensing Guardrail (`mupdf.js`):**  
> Do **not** adopt `ArtifexSoftware/mupdf.js` unless you intend to relicense `pdf-libre` or purchase a commercial Artifex license. Upstream `mupdf.js` is licensed under **AGPL-3.0**, which is copyleft-incompatible with keeping `pdf-libre` permissively **MIT-licensed** (`package.json`). Between `@cantoo/pdf-lib` (MIT), `pdfjs-dist` (Apache-2.0), `fflate` (MIT), `tesseract.js` (Apache-2.0), and `qpdf` (Apache-2.0), every Tier 1–3 feature above stays 100% permissive and MIT-compatible.

---

### Recommended Build Order: "Quick Wins" vs. "Signature Differentiators"

| Phase | Feature | Category | Effort | Extra Deps | Strategic Payoff |
| :--- | :--- | :--- | :---: | :---: | :--- |
| **Phase 1: Quick Wins** *(high impact, lowest effort)* | 1. **AES-256 Password Protect + Permissions + Unlock Intent** | Tier 1 Differentiator | Small | **None** (`@cantoo/pdf-lib`) | Instant win over Chrome/Edge/Firefox & scary cloud-upload lock tools |
| | 2. **PWA `file_handlers` + `launchQueue` + `showSaveFilePicker`** | Tier 1 Ergonomics | Small | **None** (Web Platform) | Eliminates double-click friction on Windows/macOS/ChromeOS |
| | 3. **Watermarks, Page Numbers & Bates Stamping** | Tier 1 Differentiator | Small | **None** (`@cantoo/pdf-lib`) | Unlocks Acrobat Standard/Pro workflows in ~1 day |
| | 4. **Privacy Audit Inspector (Metadata + Attachments + Layers)** | Tier 1 Differentiator | Small | **None** (`@cantoo/pdf-lib`) | Makes PDF Libre's #1 privacy promise visually tangible |
| | 5. **One-Click Date Stamp, Initials & `beforeunload` Guard** | Tier 2 Quick Win | Small | **None** | Faster everyday form filling + prevents accidental tab-close loss |
| **Phase 2: Reader Parity** *(make it usable as a daily driver)* | 6. **Selectable `TextLayer`, Copy & In-Document `Ctrl+F` Search** | Tier 2 Parity | Medium | **None** (`pdfjs-dist`) | Removes the #1 reason users bounce back to Chrome/Edge |
| | 7. **Bookmarks/TOC, Fit-Width, Page-Jump & Print** | Tier 2 Parity | Small–Med | **None** (`pdfjs-dist`) | Closes remaining everyday reading/navigation gaps |
| | 8. **Highlight, Vector Ink Pen, Whiteout/Shapes & Image Overlay** | Tier 2 Parity | Medium | **None** (`@cantoo/pdf-lib`) | Matches Firefox 145+ / Edge markup while keeping assembly superpowers |
| **Phase 3: Signature Differentiators** *(Acrobat Pro killers)* | 9. **True Permanent Redaction (Selective Page Rasterization)** | Tier 1 Signature | Medium | **None** | Replaces $20–$30/mo Acrobat Pro's most sensitive workflow locally |
| | 10. **Smart Image-Only Lossless-Text Compression** | Tier 1 Signature | Medium | **None** | Huge quality leap over whole-page raster compression |
| | 11. **Page Crop, Letter/A4 Normalization & N-Up Imposition** | Tier 1 Signature | Small–Med | **None** (`@cantoo/pdf-lib`) | Solves ugly mixed-size merges & student/office printing |
| | 12. **Visual + Text PDF Diff ("Compare Two PDFs")** | Tier 3 Signature | Medium | **None** | High-value Acrobat Pro feature with zero bundle bloat |
| **Phase 4: Lazy WASM Power Tools** | 13. **Client-Side OCR → Permanently Searchable PDF (`tesseract.js`)** | Tier 3 Power | Med–High | Lazy WASM (Apache-2.0) | Beats Chrome's ephemeral view-only OCR; replaces paid SaaS OCR |
| | 14. **Lossless Optimize / Linearize / Repair (`qpdf-wasm`) + PDF/A** | Tier 3 Power | Medium | Lazy WASM (Apache-2.0) | Handles corrupt enterprise PDFs & archival workflows |

---

## 6. Primary Sources & Citations

### Official Browser & Vendor Documentation
- **Google Chrome Help Center (Built-in Chrome PDF Viewer — annotate, draw, sign, on-device OCR, Save to Drive, `chrome://settings/content/pdfDocuments`):** https://support.google.com/chrome/
- **Chromium PDFium Engine Repository:** https://pdfium.googlesource.com/pdfium
- **Chromium Built-in PDF Viewer WebUI Source:** https://chromium.googlesource.com/chromium/src/+/main/chrome/browser/resources/pdf
- **Microsoft Learn — Microsoft Edge PDF Reader (Adobe Acrobat PDF engine integration, free vs. paid features, rollout & Edge 156 deprecation of legacy opt-out):** https://learn.microsoft.com/en-us/deployedge/microsoft-edge-pdf
- **Microsoft Learn — Microsoft Edge Enterprise Policies (`NewPDFReaderEnabled`, `ShowAcrobatSubscriptionButton`, `EdgeEntraCopilotPageContext`):** https://learn.microsoft.com/en-us/deployedge/microsoft-edge-policies
- **Adobe HelpX — Adobe Acrobat in Microsoft Edge (free vs. Acrobat Standard/Pro capabilities):** https://helpx.adobe.com/acrobat/using/enable-microsoft-edge-extension.html
- **Mozilla Support — View and edit PDF files using Firefox's built-in viewer (highlight, draw, text, images, signatures, comments):** https://support.mozilla.org/en-US/kb/view-pdf-files-firefox-or-choose-another-viewer
- **Mozilla Firefox Release Notes:**
  - Firefox 125.0.1 (PDF text highlighting): https://www.mozilla.org/en-US/firefox/125.0.1/releasenotes/
  - Firefox 137.0 (PDF built-in saved signatures): https://www.mozilla.org/en-US/firefox/137.0/releasenotes/
  - Firefox 145.0 (PDF comments & comment sidebar): https://www.mozilla.org/en-US/firefox/145.0/releasenotes/
- **Mozilla `pdf.js` Source Repository (viewer-focused scope; no native merge/split/compress/encrypt/redact):** https://github.com/mozilla/pdf.js
- **Apple Support — macOS Preview PDF Guides (baseline comparison vs. Safari PDFKit):**
  - Fill out and sign PDF forms: https://support.apple.com/guide/preview/fill-out-and-sign-pdf-forms-prvw15a1334c/mac
  - Combine PDFs: https://support.apple.com/guide/preview/combine-pdfs-prvw43003/mac
  - Password-protect a PDF: https://support.apple.com/guide/preview/password-protect-a-pdf-prvw32384/mac

### Cloud PDF SaaS Official Pages
- **Smallpdf Pricing & Security (free tier limits, 1-hour cloud deletion, ISO 27001):** https://smallpdf.com/pricing and https://smallpdf.com/security
- **iLovePDF Pricing & Security (free tier file/batch limits, 2-hour cloud deletion, ISO 27001):** https://www.ilovepdf.com/pricing and https://www.ilovepdf.com/help/security
- **Adobe Acrobat Pricing & Online Tools (Standard vs. Pro feature split & Document Cloud):** https://www.adobe.com/acrobat/pricing.html and https://www.adobe.com/acrobat/online.html

### Web Platform Specs & Client-Side Libraries
- **MDN — Web App Manifest `file_handlers`:** https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/file_handlers
- **MDN — `Window.launchQueue` (Launch Handler / File Handling API):** https://developer.mozilla.org/en-US/docs/Web/API/Window/launchQueue
- **MDN — `Window.showSaveFilePicker()` (File System Access API):** https://developer.mozilla.org/en-US/docs/Web/API/Window/showSaveFilePicker
- **`@cantoo/pdf-lib` (MIT) — AES-256 encryption, PDF/A, `extractContents`:** https://github.com/cantoo-scribe/pdf-lib and https://www.npmjs.com/package/@cantoo/pdf-lib
- **`tesseract.js` (Apache-2.0) — Client-side WASM OCR:** https://github.com/naptha/tesseract.js
- **`qpdf` (Apache-2.0) — Lossless PDF structural optimizer/linearizer:** https://github.com/qpdf/qpdf
- **`mupdf.js` (AGPL-3.0 — noted as license-incompatible with MIT):** https://github.com/ArtifexSoftware/mupdf.js

### Verified Repository Files (`c:\Projects\repos\pdf-libre`)
- `README.md`, `package.json`, `public/manifest.webmanifest`, `public/_headers`, `public/sw.js`
- `src/App.tsx`, `src/compile/compile.ts`, `src/compile/inspect.ts`, `src/compile/image-to-pdf.ts`
- `src/render/pdfjs.ts`, `src/render/PageCanvas.tsx`, `src/render/OverlayLayer.tsx`, `src/render/FieldInputs.tsx`, `src/render/raster-export.ts`
- `src/state/doc-state.ts`, `src/ui/ExportModal.tsx`, `src/ui/SignatureModal.tsx`, `src/ui/ThumbnailSidebar.tsx`, `src/ui/Toolbar.tsx`, `src/ui/CommandPalette.tsx`
- `node_modules/@cantoo/pdf-lib/package.json`, `node_modules/@cantoo/pdf-lib/cjs/api/PDFDocument.d.ts`, `node_modules/@cantoo/pdf-lib/cjs/core/security/PDFSecurity.d.ts`, `node_modules/@cantoo/pdf-lib/cjs/api/PDFPage.d.ts`, `node_modules/@cantoo/pdf-lib/cjs/api/pdfa/index.d.ts`
- `node_modules/pdfjs-dist/package.json`, `node_modules/pdfjs-dist/types/src/pdf.d.ts`, `node_modules/pdfjs-dist/types/src/display/api.d.ts`
