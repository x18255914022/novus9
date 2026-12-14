import { CHIPWAR_HOUR_UTC, CHIPWAR_MINUTE_UTC, DEPOSIT_WINDOW_MS } from '@novus/shared';

/** Момент ближайшей ЧВ после `from`. */
export function nextChipWarAt(from: number): number {
  const date = new Date(from);
  const candidate = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), CHIPWAR_HOUR_UTC, CHIPWAR_MINUTE_UTC, 0, 0);
  return candidate > from ? candidate : candidate + 24 * 3600 * 1000;
}

/** Окно сдачи открыто за 3 часа до ЧВ. */
export function isDepositWindow(now: number): boolean {
  const next = nextChipWarAt(now);
  return now >= next - DEPOSIT_WINDOW_MS && now < next;
}
