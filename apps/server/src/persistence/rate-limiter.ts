import { TokenBucket } from '../limiter';

/** Порт лимитера: сколько запрошенного можно принять сейчас. */
export interface RateLimiter {
  take(key: string, requested: number, now: number): Promise<number>;
}

/** Адаптер порта над существующим in-memory TokenBucket (тапы: 20/с и т.п.). */
export function createTokenBucketRateLimiter(ratePerSecond: number): RateLimiter {
  const bucket = new TokenBucket(ratePerSecond);
  return {
    async take(key, requested, now) {
      return bucket.take(key, requested, now);
    }
  };
}

const PRUNE_THRESHOLD = 1_000;

/**
 * Лимитер на фиксированном окне: например 20 запросов за 60 секунд на ключ.
 * Используется для /api/auth; в T2.3 получит Postgres-адаптер за тем же портом.
 */
export class WindowRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, { count: number; windowStart: number }>();
  private prunedAt = 0;

  constructor(
    private readonly limit: number,
    private readonly windowMs: number
  ) {}

  async take(key: string, requested: number, now: number): Promise<number> {
    this.prune(now);
    const current = this.buckets.get(key);
    if (!current || now - current.windowStart >= this.windowMs) {
      const accepted = Math.min(requested, this.limit);
      this.buckets.set(key, { count: accepted, windowStart: now });
      return accepted;
    }
    const available = Math.max(0, this.limit - current.count);
    if (requested > available) return available;
    current.count += requested;
    return requested;
  }

  private prune(now: number): void {
    if (this.buckets.size < PRUNE_THRESHOLD || now - this.prunedAt < this.windowMs) return;
    this.prunedAt = now;
    for (const [key, bucket] of this.buckets) {
      if (now - bucket.windowStart >= this.windowMs) this.buckets.delete(key);
    }
  }
}
