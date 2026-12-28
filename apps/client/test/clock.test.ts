import { afterEach, describe, expect, it, vi } from 'vitest';
import { serverNow, syncServerTime, syncServerTimeFromResponse } from '../src/clock';

describe('часы сервера', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('пересчитывает время по серверу и сохраняет расхождение', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    syncServerTime(5_000);
    expect(serverNow()).toBe(5_000);
    vi.setSystemTime(2_000);
    expect(serverNow()).toBe(6_000);
  });

  it('учитывает середину задержки ответа при синхронизации', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_200);
    syncServerTimeFromResponse(1_100, 1_000, 1_200);
    // serverTime снят сервером в середине RTT (1100), поэтому на момент получения часы сервера тоже 1200.
    expect(serverNow()).toBe(1_200);
  });

  it('request синхронизирует часы по середине задержки ответа', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        vi.setSystemTime(1_400);
        return new Response(JSON.stringify({ serverTime: 1_700 }), { status: 200 });
      })
    );
    const { request } = await import('../src/api');
    await request('GET', '/api/state');
    // sentAt=1000, receivedAt=1400, середина 1200; смещение 1700−1200=500; serverNow на 1400 = 1900.
    expect(serverNow()).toBe(1_900);
  });
});
