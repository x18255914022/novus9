import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OFFLINE_TAP_BACKLOG, TAP_RATE_LIMIT, createPlayerState, storageUsed } from '@novus/shared';

interface FakeServer {
  fetch: ReturnType<typeof vi.fn>;
  accepted: number[];
  /** Тела запросов /api/mine: по ним видно, как тапы разложены по жилам. */
  bodies: any[];
  offline: boolean;
  /** Сколько токенов остаётся перед каждым запросом (конкурент забрал остальное). */
  competitorTokens: number | null;
}

/** Сервер как в /api/mine: пачка больше доступных токенов отклоняется целиком с 429. */
function fakeServer(): FakeServer {
  const server: FakeServer = { fetch: vi.fn(), accepted: [], bodies: [], offline: false, competitorTokens: null };
  let tokens = TAP_RATE_LIMIT;
  let at = Date.now();
  server.fetch.mockImplementation(async (_url: string, init?: RequestInit) => {
    if (server.offline) throw new TypeError('network');
    const body = JSON.parse(String(init?.body)) as { taps: number };
    server.bodies.push(body);
    const { taps } = body;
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
  store.setPlayer({
    ...createPlayerState('p1', 'Тест', 'crystal', Date.now()),
    veins: [{ spot: 0, tapsLeft: 1000, maxTaps: 1000 }]
  });
  return store;
}

describe('очередь тапов', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('тап возвращает выпавшее, чтобы показать «+N» в точке тапа', async () => {
    const server = fakeServer();
    vi.stubGlobal('fetch', server.fetch);
    const store = await freshStore();
    const first = store.tap(false, 0);
    expect(first.drops.length).toBeGreaterThan(0);
    expect(first.drops[0].amount).toBeGreaterThan(0);
    expect(first.drops[0].color).toBeTruthy();
    expect(first.mega).toBe(false);
    expect(first.missed).toBe(false);
  });

  it('пачка больше лимита осушается за несколько запросов по TAP_RATE_LIMIT', async () => {
    const server = fakeServer();
    vi.stubGlobal('fetch', server.fetch);
    const store = await freshStore();
    for (let i = 0; i < 60; i++) store.tap(false, 0);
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
        store.tap(false, 0);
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
    for (let i = 0; i < 20; i++) store.tap(false, 0);
    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(2000);
    await vi.advanceTimersByTimeAsync(2000);
    await vi.advanceTimersByTimeAsync(2000);
    expect(server.accepted).toEqual([5, 5]);
  });
});
describe('мега-жила в клиенте', () => {
  // Суббота 26.12.2026 — нейтральный день недели для проверки базовой добычи.
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 11, 26, 12, 0, 0));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function veinState(store: any) {
    store.setPlayer({
      ...store.player!,
      drill: 1,
      megaVein: { id: 'm1', spot: 0, spawnAt: Date.now(), expiresAt: Date.now() + 60_000, tapsLeft: 5, maxTaps: 5, hp: 5, maxHp: 5 }
    });
  }

  it('удар по мега-жиле даёт четыре цвета и тратит тап', async () => {
    const server = fakeServer();
    vi.stubGlobal('fetch', server.fetch);
    const store = await freshStore();
    veinState(store);
    const outcome = store.tap(true);
    expect(outcome.mega).toBe(true);
    expect(outcome.drops).toHaveLength(4);
    expect(outcome.drops.every((d) => d.amount === 2)).toBe(true);
    expect(store.player!.megaVein!.tapsLeft).toBe(4);
  });

  it('тап мимо мега-жилы отнимает HP', async () => {
    const server = fakeServer();
    vi.stubGlobal('fetch', server.fetch);
    const store = await freshStore();
    veinState(store);
    const outcome = store.tap(false, 0);
    expect(outcome.missed).toBe(true);
    expect(outcome.drops.every((d) => d.amount === 1)).toBe(true);
    expect(store.player!.megaVein!.hp).toBe(4);
  });

  it('при полном хранилище тап ничего не начисляет и помечается как заблокированный', async () => {
    const server = fakeServer();
    vi.stubGlobal('fetch', server.fetch);
    const store = await freshStore();
    store.setPlayer({ ...store.player!, stock: { '1:red': 500 } });
    const outcome = store.tap(false, 0);
    expect(outcome.drops).toEqual([]);
    expect(outcome.blocked).toBe(true);
  });

  it('пять промахов убирают жилу', async () => {
    const server = fakeServer();
    vi.stubGlobal('fetch', server.fetch);
    const store = await freshStore();
    veinState(store);
    for (let i = 0; i < 5; i++) store.tap(false, 0);
    expect(store.player!.megaVein).toBeNull();
  });

  it('истёкшая мега-жила не принимает удар на клиенте', async () => {
    const server = fakeServer();
    vi.stubGlobal('fetch', server.fetch);
    const store = await freshStore();
    store.setPlayer({
      ...store.player!,
      megaVein: { id: 'm1', spot: 0, spawnAt: 0, expiresAt: Date.now() - 1, tapsLeft: 5, maxTaps: 5, hp: 5, maxHp: 5 }
    });
    const outcome = store.tap(true);
    expect(outcome.drops).toEqual([]);
    expect(outcome.expired).toBe(true);
    expect(outcome.blocked).toBe(false);
    expect(outcome.overflow).toBe(false);
    expect(store.player!.megaVein!.tapsLeft).toBe(5);
    expect(store.idle).toBe(true);
  });
});
describe('жилы в клиенте', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('тап по жиле тратит её тап, пустое место не тапается', async () => {
    const server = fakeServer();
    vi.stubGlobal('fetch', server.fetch);
    const store = await freshStore();
    store.setPlayer({ ...store.player!, veins: [{ spot: 0, tapsLeft: 1, maxTaps: 1 }] });
    const hit = store.tap(false, 0);
    expect(hit.drops.length).toBeGreaterThan(0);
    expect(store.player!.veins).toEqual([]);
    // Жила кончилась: тап по тому же месту ничего не добывает.
    const total = storageUsed(store.player!);
    const empty = store.tap(false, 0);
    expect(empty.drops).toEqual([]);
    expect(empty.blocked).toBe(false);
    expect(storageUsed(store.player!)).toBe(total);
  });

  it('при полном хранилище тап не тратит жилу и не встаёт в очередь', async () => {
    const server = fakeServer();
    vi.stubGlobal('fetch', server.fetch);
    const store = await freshStore();
    store.setPlayer({ ...store.player!, stock: { '1:red': 500 } });
    const outcome = store.tap(false, 0);
    expect(outcome.blocked).toBe(true);
    expect(store.player!.veins[0].tapsLeft).toBe(1000);
    expect(store.idle).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(server.fetch).not.toHaveBeenCalled();
  });

  it('пачка уходит на сервер с раскладкой тапов по жилам', async () => {
    const server = fakeServer();
    vi.stubGlobal('fetch', server.fetch);
    const store = await freshStore();
    for (let i = 0; i < 3; i++) store.tap(false, 0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(server.bodies[0]).toMatchObject({ taps: 3, megaHits: 0, veinTaps: [{ spot: 0, count: 3 }] });
  });

  it('переполнение очереди не показывает успешный тап', async () => {
    const server = fakeServer();
    vi.stubGlobal('fetch', server.fetch);
    const store = await freshStore();
    store.setPlayer({ ...store.player!, veins: [{ spot: 0, tapsLeft: 1000, maxTaps: 1000 }] });
    for (let i = 0; i < OFFLINE_TAP_BACKLOG; i++) store.tap(false, 0);
    const outcome = store.tap(false, 0);
    expect(outcome.drops).toEqual([]);
    expect(outcome.overflow).toBe(true);
    expect(store.player!.veins[0].tapsLeft).toBe(1000 - OFFLINE_TAP_BACKLOG);
  });

  it('локальный бросок учитывает дневной лимит', async () => {
    const server = fakeServer();
    vi.stubGlobal('fetch', server.fetch);
    const store = await freshStore();
    (store as any).rng = { next: () => 0.065 };
    const base = store.player!;
    store.setPlayer({
      ...base,
      daily: { ...base.daily, taps: 100_000 },
      veins: [{ spot: 0, tapsLeft: 10, maxTaps: 10 }]
    });
    const outcome = store.tap(false, 0);
    expect(outcome.drops.filter((drop) => drop.color === 'rare')).toHaveLength(0);
  });
});
describe('синхронизация состояния', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('следующий запрос ждёт предыдущий и не откатывает состояние', async () => {
    const base = createPlayerState('p1', 'Тест', 'crystal', Date.now());
    const stale = { ...base, stock: { '1:red': 100 } };
    const fresh = { ...base, stock: { '1:red': 90 } };
    const calls: string[] = [];
    const deferred: Array<() => void> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        calls.push(url);
        if (url === '/api/state') {
          return new Promise<Response>((resolve) => {
            deferred.push(() => resolve(new Response(JSON.stringify({ player: stale }), { status: 200 })));
          });
        }
        return Promise.resolve(new Response(JSON.stringify({ player: fresh }), { status: 200 }));
      })
    );
    const store = await freshStore();
    const slow = store.refresh();
    const action = store.run('/api/process', { level: 1, color: 'red' });
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toEqual(['/api/state']);
    deferred.shift()!();
    await slow;
    await action;
    expect(calls).toEqual(['/api/state', '/api/process']);
    // Переработка выполнилась после опроса: на экране свежее состояние, а не запоздавший ответ.
    expect(store.player!.stock['1:red']).toBe(90);
  });

  it('опрос, отправленный до пачки, не откатывает тапы в полёте', async () => {
    // Тап в freshStore бьёт по жиле на месте 0: состояние сервера должно содержать её, иначе withPending не начислит тап.
    const base = {
      ...createPlayerState('p1', 'Тест', 'crystal', Date.now()),
      veins: [{ spot: 0, tapsLeft: 1000, maxTaps: 1000 }]
    };
    let resolveState!: (response: Response) => void;
    let resolveMine: ((response: Response) => void) | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url === '/api/state') return new Promise<Response>((resolve) => (resolveState = resolve));
        if (url === '/api/mine') return new Promise<Response>((resolve) => (resolveMine = resolve));
        return Promise.reject(new Error(`unexpected ${url}`));
      })
    );
    const store = await freshStore();
    const refresh = store.refresh();
    store.tap(false, 0);
    const optimistic = storageUsed(store.player!);
    await vi.advanceTimersByTimeAsync(1000);
    // /api/mine стоит в очереди за опросом и ещё не отправлен.
    expect(resolveMine).toBeUndefined();
    resolveState(new Response(JSON.stringify({ player: base }), { status: 200 }));
    await vi.advanceTimersByTimeAsync(0);
    // Ответ опроса применился, но неотправленный тап остался на экране.
    expect(storageUsed(store.player!)).toBe(optimistic);
    expect(typeof resolveMine).toBe('function');
    await refresh;
    resolveMine!(new Response(JSON.stringify({ player: store.player, drops: [] }), { status: 200 }));
    await vi.advanceTimersByTimeAsync(0);
    expect(storageUsed(store.player!)).toBe(optimistic);
  });

  it('действие сначала дожидается отправки накопленных тапов', async () => {
    const order: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        order.push(url);
        return new Response(
          JSON.stringify({ player: createPlayerState('p1', 'Тест', 'crystal', Date.now()), drops: [] }),
          { status: 200 }
        );
      })
    );
    const store = await freshStore();
    store.tap(false, 0);
    await store.run('/api/process', { level: 1, color: 'red' });
    expect(order).toEqual(['/api/mine', '/api/process']);
  });

  it('ответ на пачку тапов не откатывает тапы, которые ещё стоят в очереди', async () => {
    const deferred: Array<(response: Response) => void> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url === '/api/mine') {
          return new Promise<Response>((resolve) => deferred.push(resolve));
        }
        return Promise.resolve(new Response(JSON.stringify({ player: createPlayerState('p1', 'Тест', 'crystal', Date.now()), drops: [] }), { status: 200 }));
      })
    );
    const store = await freshStore();
    store.tap(false, 0);
    // Снимок после первого тапа: таким его подтвердит сервер.
    const confirmed = JSON.stringify(store.player);
    await vi.advanceTimersByTimeAsync(1000);
    expect(deferred).toHaveLength(1);
    for (let i = 0; i < 3; i++) store.tap(false, 0);
    const optimistic = storageUsed(store.player!);
    deferred.shift()!(new Response(JSON.stringify({ player: JSON.parse(confirmed), drops: [] }), { status: 200 }));
    await vi.advanceTimersByTimeAsync(0);
    // Три тапа из очереди остались на экране, хотя ответ сервера пришёл только на первый.
    expect(storageUsed(store.player!)).toBe(optimistic);
  });

  it('тап по цветной жиле сразу показывает руду её цвета и уровня бур + 1', async () => {
    const server = fakeServer();
    vi.stubGlobal('fetch', server.fetch);
    const store = await freshStore();
    store.setPlayer({
      ...store.player!,
      drill: 1,
      veins: [{ spot: 0, tapsLeft: 2, maxTaps: 2, color: 'green' }]
    });
    const outcome = store.tap(false, 0);
    expect(outcome.drops.some((drop) => drop.color === 'green' && drop.level === 2)).toBe(true);
    expect(store.player!.veins[0]).toMatchObject({ spot: 0, tapsLeft: 1, color: 'green' });
  });

  it('слушатели узнают источник обновления', async () => {
    const base = { ...createPlayerState('p1', 'Тест', 'crystal', Date.now()), veins: [{ spot: 0, tapsLeft: 100, maxTaps: 100 }] };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ player: base, drops: [] }), { status: 200 }))
    );
    const store = await freshStore();
    const sources: string[] = [];
    store.subscribe((_player, source) => sources.push(source));
    await store.refresh();
    await store.run('/api/autotap', { on: true });
    store.tap(false, 0);
    expect(sources).toEqual(['refresh', 'action', 'tap']);
  });

  it('ответ сервера синхронизирует часы клиента', async () => {
    const clientNow = Date.now();
    const serverTime = clientNow + 4000;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({ player: createPlayerState('p1', 'Тест', 'crystal', 0), serverTime }),
          { status: 200 }
        )
      )
    );
    const store = await freshStore();
    const { serverNow } = await import('../src/clock');
    await store.refresh();
    expect(serverNow()).toBe(serverTime);
  });
});
describe('недельный бонус локального тапа', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 11, 24, 12, 0, 0)); // четверг — красный цветной день
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('тап по красной жиле в четверг даёт ×2 руды', async () => {
    vi.stubGlobal('fetch', fakeServer().fetch);
    const store = await freshStore();
    (store as any).rng = { next: () => 0.99 };
    store.setPlayer({ ...store.player!, veins: [{ spot: 0, tapsLeft: 10, maxTaps: 10, color: 'red' }] });
    const outcome = store.tap(false, 0);
    expect(outcome.drops).toEqual([{ level: 1, color: 'red', amount: 2 }]);
  });
});
