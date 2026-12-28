import { afterEach, describe, expect, it, vi } from 'vitest';
import { detect } from '../src/platform';

describe('платформа', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('detect не падает, если localStorage недоступен', () => {
    vi.stubGlobal('location', { search: '' });
    vi.stubGlobal('window', {});
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('SecurityError');
      }
    });
    const platform = detect();
    expect(platform.kind).toBe('dev');
    expect(platform.devUid).toMatch(/^dev-/);
  });

  it('detect сохраняет dev-uid в localStorage и переиспользует его', () => {
    vi.stubGlobal('location', { search: '' });
    vi.stubGlobal('window', {});
    const data = new Map<string, string>();
    const getItem = vi.fn((key: string) => data.get(key) ?? null);
    const setItem = vi.fn((key: string, value: string) => {
      data.set(key, value);
    });
    vi.stubGlobal('localStorage', { getItem, setItem });

    const first = detect().devUid;
    expect(first).toMatch(/^dev-/);
    expect(data.get('novus-dev-uid')).toBe(first);

    const second = detect().devUid;
    expect(second).toBe(first);
    expect(setItem).toHaveBeenCalledTimes(1);
  });
});
