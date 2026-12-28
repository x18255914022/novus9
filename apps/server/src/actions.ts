import {
  COMMAND_TTL_MS,
  applyAutoTaps,
  autoScanVeins,
  commandIntervalMs,
  commandSlots,
  completeTimers,
  expireCommands,
  generateCommand,
  rolloverDaily,
  runAutoProcess,
  settleMegaVein,
  syncPendingDrill,
  trackProgress,
  type PlayerState,
  type Rng
} from '@novus/shared';

export interface SettleOptions {
  /** Не запускать авто-скан радара: ручному скану нужно успеть потратить энергию первым. */
  autoScan?: boolean;
}

/**
 * Приводит состояние к текущему моменту: мега-жила, таймеры построек и бура, смена дня,
 * энергия, авто-тапы, авто-переработка, авто-скан радара, истёкшие приказы, ожидающий бур.
 * Здесь же выдаётся новый приказ: экран «Связь» читает приказы из состояния,
 * поэтому без этого механика приказов недоступна — раньше она жила только в отдельном маршруте.
 */
export function settle(state: PlayerState, now: number, rng: Rng, newId: () => string, options: SettleOptions = {}): PlayerState {
  const ready = rolloverDaily(completeTimers(settleMegaVein(state, now), now), now);
  const auto = applyAutoTaps(ready, now, rng);
  const processed = runAutoProcess(auto.state, now, rng, newId);
  const scanned = options.autoScan === false ? processed : autoScanVeins(processed, rng);
  const expired = expireCommands(scanned, now);
  const tracked = syncPendingDrill(trackProgress(state, expired));
  const slots = commandSlots(tracked);
  if (tracked.commands.length >= slots) return tracked;
  const interval = commandIntervalMs(tracked);
  if (now - tracked.lastCommandAt < interval) return tracked;
  let next = tracked;
  let dueAt = next.lastCommandAt + interval;
  // Приказы, выданные раньше now - TTL, уже истекли: пропускаем их пачкой, не занимая слоты.
  // Остаток TTL первого догоняющего приказа не больше интервала — это намеренный анти-абуз:
  // офлайн не должен приносить полные 12 часов жизни приказов.
  if (dueAt + COMMAND_TTL_MS <= now) {
    const missed = Math.floor((now - COMMAND_TTL_MS - dueAt) / interval) + 1;
    dueAt += missed * interval;
    next = { ...next, lastCommandAt: dueAt - interval };
  }
  while (next.commands.length < slots && dueAt <= now) {
    next = {
      ...next,
      lastCommandAt: dueAt,
      commands: [...next.commands, generateCommand(next, rng, dueAt, newId)]
    };
    dueAt += interval;
  }
  return next;
}
