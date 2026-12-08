import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { defineConfig, type HtmlTagDescriptor, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { resolveBasePath } from './build/base-path';
import { computeBuildId, precacheUrls } from './build/sw-manifest';

function resolveSiteUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    return null;
  }
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const CSP_DIRECTIVES = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self'",
  "style-src-attr 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  "worker-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
];

// frame-ancestors is ignored in meta tags, so it only goes in the header file.
const META_CSP = CSP_DIRECTIVES.join('; ');
const HEADER_CSP = [...CSP_DIRECTIVES, "frame-ancestors 'none'"].join('; ');

const SECURITY_HEADERS = [
  ['Content-Security-Policy', HEADER_CSP],
  ['Referrer-Policy', 'no-referrer'],
  ['X-Content-Type-Options', 'nosniff'],
  ['Permissions-Policy', 'camera=(), microphone=(), geolocation=()'],
  ['Strict-Transport-Security', 'max-age=31536000'],
  ['Cross-Origin-Opener-Policy', 'same-origin'],
  ['Cross-Origin-Resource-Policy', 'same-origin'],
];

const prodMetaCsp: Plugin = {
  name: 'prod-meta-csp',
  apply: 'build',
  transformIndexHtml() {
    return [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: META_CSP },
        injectTo: 'head-prepend',
      },
    ];
  },
};

const securityHeadersPlugin: Plugin = {
  name: 'security-headers',
  apply: 'build',
  generateBundle() {
    const body = SECURITY_HEADERS.map(([name, value]) => `  ${name}: ${value}`).join('\n');
    this.emitFile({ type: 'asset', fileName: '_headers', source: `/*\n${body}\n` });
  },
};

const BUILD_ID_TOKEN = '__BUILD_ID__';
const PRECACHE_TOKEN = '/*__PRECACHE_URLS__*/';

function readPackageVersion(path: string): string {
  return (JSON.parse(readFileSync(path, 'utf-8')) as { version: string }).version;
}

const serviceWorkerVersion = (): Plugin => {
  let outDir = resolve('dist');
  let root = process.cwd();
  return {
    name: 'service-worker-version',
    apply: 'build',
    configResolved(config) {
      root = config.root;
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const swPath = join(outDir, 'sw.js');
      let source: string;
      try {
        source = readFileSync(swPath, 'utf-8');
      } catch {
        throw new Error(`service-worker-version: ${swPath} not found; cannot stamp cache name`);
      }
      for (const token of [BUILD_ID_TOKEN, PRECACHE_TOKEN]) {
        if (!source.includes(token)) {
          throw new Error(`service-worker-version: ${token} placeholder missing in sw.js`);
        }
      }
      const pdfjsDir = resolve(root, 'node_modules/pdfjs-dist');
      const pdfjsVersion = readPackageVersion(join(pdfjsDir, 'package.json'));
      if (!existsSync(join(outDir, 'pdfjs', `v${pdfjsVersion}`, 'pdf.worker.min.mjs'))) {
        throw new Error(
          `service-worker-version: dist/pdfjs/v${pdfjsVersion}/pdf.worker.min.mjs missing; run prepare:assets`,
        );
      }
      // src/render/pdfjs.ts builds its URLs from the runtime pdfjs.version; it must match the copied directory.
      const runtimeVersion = /^const version = "([^"]+)";/m.exec(
        readFileSync(join(pdfjsDir, 'build/pdf.mjs'), 'utf-8'),
      )?.[1];
      if (runtimeVersion !== pdfjsVersion) {
        throw new Error(
          `service-worker-version: pdfjs.version (${runtimeVersion}) != package version (${pdfjsVersion})`,
        );
      }
      const id = computeBuildId(outDir, [pdfjsVersion, readPackageVersion(join(root, 'package.json'))]);
      const urls = precacheUrls(outDir);
      if (!urls.includes(`./pdfjs/v${pdfjsVersion}/pdf.worker.min.mjs`) || !urls.some((u) => u.startsWith('./assets/'))) {
        throw new Error('service-worker-version: precache list is missing the pdf.js worker or the app bundles');
      }
      const stamped = source
        .replaceAll(BUILD_ID_TOKEN, id)
        .replaceAll(PRECACHE_TOKEN, urls.map((u) => `, ${JSON.stringify(u)}`).join(''));
      if (stamped.includes(BUILD_ID_TOKEN) || stamped.includes(PRECACHE_TOKEN)) {
        throw new Error('service-worker-version: placeholder left unreplaced in sw.js');
      }
      writeFileSync(swPath, stamped);
    },
  };
};

const seoMetadataPlugin: Plugin = {
  name: 'seo-metadata',
  apply: 'build',
  transformIndexHtml() {
    const siteUrl = resolveSiteUrl(process.env.VITE_SITE_URL);
    if (!siteUrl) return [];

    const canonicalUrl = `${siteUrl}/`;
    const jsonLd = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: 'PDF Libre',
      url: canonicalUrl,
      applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'Any (Web Browser)',
      isAccessibleForFree: true,
      license: 'https://opensource.org/licenses/MIT',
      description:
        'Free, open-source, 100% in-browser PDF workbench for filling forms, signing, permanent redaction, AES-256 password protection, text search, image conversion, merging, and compression with zero server uploads.',
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'USD',
      },
    });

    const tags: HtmlTagDescriptor[] = [
      { tag: 'link', attrs: { rel: 'canonical', href: canonicalUrl }, injectTo: 'head' },
      { tag: 'meta', attrs: { property: 'og:url', content: canonicalUrl }, injectTo: 'head' },
      {
        tag: 'script',
        attrs: { type: 'application/ld+json' },
        children: jsonLd,
        injectTo: 'head',
      },
    ];
    return tags;
  },
  generateBundle() {
    const siteUrl = resolveSiteUrl(process.env.VITE_SITE_URL);
    if (!siteUrl) {
      this.emitFile({
        type: 'asset',
        fileName: 'robots.txt',
        source: 'User-agent: *\nAllow: /\n',
      });
      return;
    }

    const canonicalUrl = escapeXml(`${siteUrl}/`);
    const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${canonicalUrl}</loc>
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>
`;
    this.emitFile({
      type: 'asset',
      fileName: 'sitemap.xml',
      source: sitemapXml,
    });

    this.emitFile({
      type: 'asset',
      fileName: 'robots.txt',
      source: `User-agent: *\nAllow: /\n\nSitemap: ${siteUrl}/sitemap.xml\n`,
    });
  },
};

export default defineConfig({
  base: resolveBasePath(process.env.BASE_PATH),
  plugins: [
    react(),
    tailwindcss(),
    prodMetaCsp,
    securityHeadersPlugin,
    seoMetadataPlugin,
    serviceWorkerVersion(),
  ],
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
    sourcemap: false,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
