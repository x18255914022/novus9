import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TAP_RATE_LIMIT, createPlayerState } from '@novus/shared';

interface FakeServer {
  fetch: ReturnType<typeof vi.fn>;
  accepted: number[];
  offline: boolean;
  /** Сколько токенов остаётся перед каждым запросом (конкурент забрал остальное). */
  competitorTokens: number | null;
}

/** Сервер как в /api/mine: пачка больше доступных токенов отклоняется целиком с 429. */
function fakeServer(): FakeServer {
  const server: FakeServer = { fetch: vi.fn(), accepted: [], offline: false, competitorTokens: null };
  let tokens = TAP_RATE_LIMIT;
  let at = Date.now();
  server.fetch.mockImplementation(async (_url: string, init?: RequestInit) => {
    if (server.offline) throw new TypeError('network');
    const { taps } = JSON.parse(String(init?.body)) as { taps: number };
    const now = Date.now();
    tokens = Math.min(TAP_RATE_LIMIT, tokens + ((now - at) / 1000) * TAP_RATE_LIMIT);
    at = now;
    if (server.competitorTokens !== null) tokens = Math.min(tokens, server.competitorTokens);
    const available = Math.floor(tokens);
    if (taps > available) {
      return new Response(JSON.stringify({ error: 'rate limit', allowed: available }), { status: 429 });
    }
    tokens -= taps;
    server.accepted.push(taps);
    return new Response(JSON.stringify({ player: createPlayerState('p1', 'Тест', 'crystal', now), drops: [] }), { status: 200 });
  });
  return server;
}

async function freshStore() {
  vi.resetModules();
  (globalThis as any).window = globalThis;
  const { setToken } = await import('../src/api');
  const { store } = await import('../src/store');
  setToken('token');
  store.setPlayer(createPlayerState('p1', 'Тест', 'crystal', Date.now()));
  return store;
}

describe('очередь тапов', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('пачка больше лимита осушается за несколько запросов по TAP_RATE_LIMIT', async () => {
    const server = fakeServer();
    vi.stubGlobal('fetch', server.fetch);
    const store = await freshStore();
    for (let i = 0; i < 60; i++) store.tap();
    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(2000);
    await vi.advanceTimersByTimeAsync(2000);
    expect(server.accepted).toEqual([TAP_RATE_LIMIT, TAP_RATE_LIMIT, TAP_RATE_LIMIT]);
  });

  it('после обрыва связи накопленные тапы досылаются', async () => {
    const server = fakeServer();
    vi.stubGlobal('fetch', server.fetch);
    const store = await freshStore();
    server.offline = true;
    let tapped = 0;
    for (let second = 0; second < 5; second++) {
      for (let i = 0; i < 8; i++) {
        store.tap();
        tapped++;
      }
      await vi.advanceTimersByTimeAsync(1000);
    }
    server.offline = false;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(server.accepted.reduce((sum, n) => sum + n, 0)).toBe(tapped);
  });

  it('при 429 следующая пачка уменьшается до allowed', async () => {
    const server = fakeServer();
    vi.stubGlobal('fetch', server.fetch);
    const store = await freshStore();
    server.competitorTokens = 5;
    for (let i = 0; i < 20; i++) store.tap();
    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(2000);
    await vi.advanceTimersByTimeAsync(2000);
    await vi.advanceTimersByTimeAsync(2000);
    expect(server.accepted).toEqual([5, 5]);
  });
});
