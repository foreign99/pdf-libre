export interface FontBundle {
  unicode: Uint8Array;
  signature: Uint8Array;
}

let cachedBundle: Promise<FontBundle> | null = null;

/**
 * Loads self-hosted OFL TTF fonts from /fonts/ (same-origin GET, CSP connect-src 'self' safe).
 * Cached in memory for the lifetime of the worker/tab.
 */
export function loadBrowserFonts(baseUrl = ''): Promise<FontBundle> {
  if (!cachedBundle) {
    cachedBundle = (async () => {
      const [unicodeRes, sigRes] = await Promise.all([
        fetch(`${baseUrl}/fonts/Inter-Regular.ttf`),
        fetch(`${baseUrl}/fonts/Caveat-SemiBold.ttf`),
      ]);
      if (!unicodeRes.ok || !sigRes.ok) {
        throw new Error('Failed to load bundled local fonts.');
      }
      const [unicodeBuf, sigBuf] = await Promise.all([
        unicodeRes.arrayBuffer(),
        sigRes.arrayBuffer(),
      ]);
      return {
        unicode: new Uint8Array(unicodeBuf),
        signature: new Uint8Array(sigBuf),
      };
    })().catch((err) => {
      cachedBundle = null;
      throw err;
    });
  }
  return cachedBundle;
}
