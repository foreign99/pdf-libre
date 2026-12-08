// Hosts that serve the app from a sub-path (a GitHub project page lives at /<repo>/) set BASE_PATH at build
// time. Everything else is served from the root. The result always starts and ends with a slash.
export function resolveBasePath(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim().replace(/^\/+|\/+$/g, '');
  if (!trimmed) return '/';
  if (!/^[A-Za-z0-9._~-]+(\/[A-Za-z0-9._~-]+)*$/.test(trimmed)) {
    throw new Error(`BASE_PATH must be a plain URL path such as /pdf-libre/, got: ${raw}`);
  }
  return `/${trimmed}/`;
}
