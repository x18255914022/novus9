const PRUNE_THRESHOLD = 1_000;
const IDLE_MS = 60_000;

export class TokenBucket {
  private readonly buckets = new Map<string, { tokens: number; at: number }>();
  private prunedAt = 0;

  constructor(private readonly ratePerSecond: number) {}

  /** Сколько тапов можно принять сейчас. Если меньше запрошенного — запрос отклоняется. */
  take(key: string, requested: number, now: number): number {
    this.prune(now);
    const current = this.buckets.get(key) ?? { tokens: this.ratePerSecond, at: now };
    const refilled = Math.min(this.ratePerSecond, current.tokens + ((now - current.at) / 1000) * this.ratePerSecond);
    const available = Math.floor(refilled);
    if (requested > available) {
      this.buckets.set(key, { tokens: refilled, at: now });
      return available;
    }
    this.buckets.set(key, { tokens: refilled - requested, at: now });
    return requested;
  }

  /** Удаляет давно неактивные бакеты, чтобы Map не рос вместе с числом игроков. */
  private prune(now: number): void {
    if (this.buckets.size < PRUNE_THRESHOLD || now - this.prunedAt < IDLE_MS) return;
    this.prunedAt = now;
    const idleBefore = now - IDLE_MS;
    for (const [key, bucket] of this.buckets) {
      if (bucket.at < idleBefore) this.buckets.delete(key);
    }
  }
}
