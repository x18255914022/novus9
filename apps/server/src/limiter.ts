export class TokenBucket {
  private readonly buckets = new Map<string, { tokens: number; at: number }>();

  constructor(private readonly ratePerSecond: number) {}

  /** Сколько тапов можно принять сейчас. Если меньше запрошенного — запрос отклоняется. */
  take(key: string, requested: number, now: number): number {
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
}
