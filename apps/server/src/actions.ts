import {
  applyAutoTaps,
  commandIntervalMs,
  commandSlots,
  expireCommands,
  generateCommand,
  syncPendingDrill,
  trackProgress,
  type PlayerState,
  type Rng
} from '@novus/shared';

/**
 * Приводит состояние к текущему моменту: энергия, авто-тапы, истёкшие приказы, ожидающий бур.
 * Здесь же выдаётся новый приказ: экран «Связь» читает приказы из состояния, поэтому без этого
 * механика приказов недоступна — раньше она жила только в отдельном маршруте.
 */
export function settle(state: PlayerState, now: number, rng: Rng, newId: () => string): PlayerState {
  const auto = applyAutoTaps(state, now, rng);
  const expired = expireCommands(auto.state, now);
  const tracked = syncPendingDrill(trackProgress(state, expired));
  if (tracked.commands.length >= commandSlots(tracked)) return tracked;
  if (now - tracked.lastCommandAt < commandIntervalMs(tracked)) return tracked;
  return { ...tracked, lastCommandAt: now, commands: [...tracked.commands, generateCommand(tracked, rng, now, newId)] };
}
