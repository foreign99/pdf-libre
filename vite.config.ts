import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type HtmlTagDescriptor, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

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
  "style-src 'self' 'unsafe-inline'",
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
  ['Strict-Transport-Security', 'max-age=31536000; includeSubDomains'],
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

function readPackageVersion(path: string): string {
  return (JSON.parse(readFileSync(resolve(path), 'utf-8')) as { version: string }).version;
}

function computeBuildId(fileNames: string[]): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        [...fileNames].sort(),
        readPackageVersion('node_modules/pdfjs-dist/package.json'),
        readPackageVersion('package.json'),
      ]),
    )
    .digest('hex')
    .slice(0, 12);
}

const serviceWorkerVersion = (): Plugin => {
  let outDir = 'dist';
  let emittedFiles: string[] = [];
  return {
    name: 'service-worker-version',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    generateBundle(_options, bundle) {
      emittedFiles = Object.keys(bundle);
    },
    closeBundle() {
      const swPath = resolve(outDir, 'sw.js');
      let source: string;
      try {
        source = readFileSync(swPath, 'utf-8');
      } catch {
        throw new Error(`service-worker-version: ${swPath} not found; cannot stamp cache name`);
      }
      if (!source.includes(BUILD_ID_TOKEN)) {
        throw new Error(`service-worker-version: ${BUILD_ID_TOKEN} placeholder missing in sw.js`);
      }
      const stamped = source.replaceAll(BUILD_ID_TOKEN, computeBuildId(emittedFiles));
      if (stamped.includes(BUILD_ID_TOKEN)) {
        throw new Error(`service-worker-version: ${BUILD_ID_TOKEN} left unreplaced in sw.js`);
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
