import { afterEach, describe, expect, it, vi } from 'vitest';
import { reloadOnce } from './build-guard.ts';

function stubPage(onLine: boolean) {
  const store = new Map<string, string>();
  const reload = vi.fn();
  vi.stubGlobal('navigator', { onLine });
  vi.stubGlobal('location', { reload });
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
  });
  return { store, reload };
}

afterEach(() => vi.unstubAllGlobals());

describe('reloadOnce', () => {
  // 2026-12-07: tapping an HLS cam offline failed the hls.js chunk, and the guard reloaded into the error page.
  it('never reloads while the browser is offline', () => {
    const { store, reload } = stubPage(false);
    expect(reloadOnce()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(store.has('utahsnow.reloadAt')).toBe(false);
  });

  it('online it reloads once, then not again within 10 min', () => {
    const { reload } = stubPage(true);
    expect(reloadOnce()).toBe(true);
    expect(reloadOnce()).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
