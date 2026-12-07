import type { RenderProxyLike } from './types';

export function safeDestroy(proxy: RenderProxyLike): void {
  try {
    void Promise.resolve(proxy.destroy()).catch(() => {});
  } catch {
    // Ignore synchronous teardown errors from already-closed proxies
  }
}

export function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}
