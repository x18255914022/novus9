import { describe, expect, it } from 'vitest';
import { TokenBucket } from '../src/limiter';

describe('TokenBucket', () => {
  it('чистит давно неактивные бакеты', () => {
    const limiter = new TokenBucket(20);
    for (let i = 0; i < 1_000; i++) limiter.take(`old-${i}`, 0, 0);
    limiter.take('fresh', 1, 120_000);
    const buckets = (limiter as unknown as { buckets: Map<string, unknown> }).buckets;
    expect(buckets.size).toBe(1);
    expect(buckets.has('fresh')).toBe(true);
  });
});
