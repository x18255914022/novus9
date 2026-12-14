import { applyAutoTaps, expireCommands, syncPendingDrill, trackProgress, type PlayerState, type Rng } from '@novus/shared';

/** Приводит состояние к текущему моменту: энергия, авто-тапы, истёкшие приказы, ожидающий бур. */
export function settle(state: PlayerState, now: number, rng: Rng): PlayerState {
  const auto = applyAutoTaps(state, now, rng);
  const expired = expireCommands(auto.state, now);
  return syncPendingDrill(trackProgress(state, expired));
}
