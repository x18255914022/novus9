import { afterEach, describe, expect, it, vi } from 'vitest';
import { hideSplash, splashWaitMs, SPLASH_FADE_MS, SPLASH_MIN_MS } from '../src/splash';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('splashWaitMs', () => {
  it('на быстром старте ждёт до минимальной длительности', () => {
    expect(splashWaitMs(1000, 1000)).toBe(SPLASH_MIN_MS);
    expect(splashWaitMs(1000, 1250)).toBe(SPLASH_MIN_MS - 250);
  });

  it('после минимальной длительности не ждёт', () => {
    expect(splashWaitMs(1000, 1000 + SPLASH_MIN_MS)).toBe(0);
    expect(splashWaitMs(1000, 1000 + SPLASH_MIN_MS + 500)).toBe(0);
  });
});

describe('hideSplash', () => {
  const setUp = () => {
    const timers: { fn: () => void; ms: number }[] = [];
    vi.stubGlobal('window', {
      setTimeout: (fn: () => void, ms: number) => {
        timers.push({ fn, ms });
        return timers.length;
      }
    });
    const splash = {
      dataset: {} as Record<string, string | undefined>,
      removed: false,
      remove() {
        this.removed = true;
      }
    };
    return { timers, splash };
  };

  it('выдерживает паузу, гасит и удаляет элемент; повторный вызов игнорируется', () => {
    const { timers, splash } = setUp();
    hideSplash(splash, 1000, 1200);
    expect(splash.dataset.state).toBe('waiting');
    expect(timers).toHaveLength(1);
    expect(timers[0].ms).toBe(SPLASH_MIN_MS - 200);

    hideSplash(splash, 1000, 1300);
    expect(timers).toHaveLength(1);
    expect(splash.removed).toBe(false);

    timers[0].fn();
    expect(splash.dataset.state).toBe('closing');
    expect(timers).toHaveLength(2);
    expect(timers[1].ms).toBe(SPLASH_FADE_MS);

    timers[1].fn();
    expect(splash.removed).toBe(true);
  });

  it('не падает, если сплэша в разметке нет', () => {
    setUp();
    expect(() => hideSplash(null, 0, 0)).not.toThrow();
  });
});
