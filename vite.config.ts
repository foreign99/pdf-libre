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

const prodMetaCsp: Plugin = {
  name: 'prod-meta-csp',
  apply: 'build',
  transformIndexHtml() {
    return [
      {
        tag: 'meta',
        attrs: {
          'http-equiv': 'Content-Security-Policy',
          content:
            "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; worker-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'",
        },
        injectTo: 'head-prepend',
      },
    ];
  },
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
  plugins: [react(), tailwindcss(), prodMetaCsp, seoMetadataPlugin],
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
