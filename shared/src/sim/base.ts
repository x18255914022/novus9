import {
  ALL_COLORS,
  BASE_AUTOTAP_RATE,
  CONTRIBUTION_RATE,
  MIN_CONTRIBUTION_PER_SEND,
  OFFLINE_AUTOTAP_CAP_MS,
  ORE_LEVELS,
  REACTOR_CAPACITY,
  REACTOR_GEN_PER_HOUR,
  REACTOR_SESSION_SHARE,
  TELEPORT_ENERGY_PER_UNIT,
  TELEPORT_MAX_SEND
} from '../config';
import type { Rng } from '../rng';
import type { PlayerState } from '../types';
import { dailyYield } from './daily';
import { applyTapCredited, autoTapRate, oreKey, rollTap, storageCapacity, storageUsed } from './mining';
import { consumeAnyVein } from './veins';
import { contributionMultiplier } from './week';

export function energyCapacity(state: PlayerState): number {
  return REACTOR_CAPACITY[state.structures.reactor];
}

export function reactorGenPerSecond(state: PlayerState): number {
  return REACTOR_GEN_PER_HOUR[state.structures.reactor] / 3600;
}

export function sessionEnergy(state: PlayerState): number {
  return energyCapacity(state) / REACTOR_SESSION_SHARE;
}

export function accrueEnergy(state: PlayerState, now: number): PlayerState {
  const seconds = Math.max(0, (now - state.energyAt) / 1000);
  const gained = seconds * reactorGenPerSecond(state);
  // Ёмкость ограничивает только накопление: уже имеющаяся энергия (например, награда за приказ) не сгорает.
  const room = Math.max(0, energyCapacity(state) - state.energy);
  return { ...state, energy: state.energy + Math.min(gained, room), energyAt: now };
}

function deduct(state: PlayerState, amount: number): PlayerState | null {
  if (!(state.energy >= amount)) return null;
  return { ...state, energy: state.energy - amount };
}

export function contributionFor(units: number): number {
  if (units <= 0) return 0;
  return Math.max(MIN_CONTRIBUTION_PER_SEND, Math.floor(units * CONTRIBUTION_RATE));
}

/** Списывает руду из хранилища, начиная с младшего уровня. */
function takeFromStock(stock: Record<string, number>, units: number): Record<string, number> {
  const next = { ...stock };
  let left = units;
  for (const level of ORE_LEVELS) {
    for (const color of ALL_COLORS) {
      if (left <= 0) return next;
      const key = oreKey(level, color);
      const have = next[key] ?? 0;
      if (have === 0) continue;
      const taken = Math.min(have, left);
      next[key] = have - taken;
      left -= taken;
    }
  }
  return next;
}

/**
 * Сдача руды в котёл. В воскресенье фракция-победитель микросезона получает +25% к вкладу
 * за сдачу (isWinner); множитель применяется к накопленному вкладу от сдач, поэтому
 * дробление отправки на мелкие партии не увеличивает награду. Сданные единицы не множатся.
 */
export function sendOre(state: PlayerState, amount: number, now: number, isWinner = false): PlayerState | null {
  if (!Number.isFinite(amount)) return null;
  const settled = accrueEnergy(state, now);
  const units = Math.min(Math.floor(amount), TELEPORT_MAX_SEND[settled.structures.teleport], storageUsed(settled));
  if (units <= 0) return null;
  const cost = units * TELEPORT_ENERGY_PER_UNIT[settled.structures.teleport];
  const paid = deduct(settled, cost);
  if (!paid) return null;
  const contributionMul = contributionMultiplier(now, isWinner);
  const depositContribution = (deposited: number) => Math.floor(contributionFor(deposited) * contributionMul);
  return {
    ...paid,
    stock: takeFromStock(paid.stock, units),
    deposited: paid.deposited + units,
    contribution:
      paid.contribution + depositContribution(paid.deposited + units) - depositContribution(paid.deposited),
    daily: { ...paid.daily, deposited: paid.daily.deposited + units }
  };
}

export function setAutoTap(state: PlayerState, on: boolean): PlayerState {
  return { ...state, autoTap: on };
}

/**
 * Авто-тапы за прошедшее время. Тапы не тратят энергию — только жилы: базовая скорость
 * и ускорение «Потоком»/оружием работают, пока есть жилы, склад не полон и время
 * укладывается в офлайн-потолок. Энергия за прошедшее время только копится; ёмкость
 * ограничивает начисление, уже накопленное сверх ёмкости не сгорает. В дневные счётчики
 * пишутся число тапов и реально начисленная руда; шанс редкой зависит от ступени
 * дневного лимита.
 */
export function applyAutoTaps(state: PlayerState, now: number, rng: Rng): { state: PlayerState; taps: number } {
  const sinceTap = Math.max(0, now - state.autoTapAt);
  const elapsed = Math.min(sinceTap, OFFLINE_AUTOTAP_CAP_MS);
  const seconds = elapsed / 1000;
  const rate = state.autoTap ? autoTapRate(state) : 0;
  const wanted = Math.floor(seconds * rate);
  // Энергия копится за всё прошедшее время; ёмкость ограничивает только начисление.
  const energySeconds = Math.max(0, now - state.energyAt) / 1000;
  const generated = energySeconds * reactorGenPerSecond(state);
  const available = state.energy + generated;
  const energy = Math.max(state.energy, Math.min(energyCapacity(state), available));
  let next: PlayerState = { ...state, energy, energyAt: now };
  let taps = 0;
  let minedGain = 0;
  for (let i = 0; i < wanted; i++) {
    if (storageUsed(next) >= storageCapacity(next)) break;
    // Каждый авто-тап расходует жилу: без жил шахта стоит, пока не запустят радар.
    const tapped = consumeAnyVein(next);
    if (!tapped) break;
    // Ступень дневного лимита может смениться внутри пачки: считаем её по уже сделанным тапам.
    const yieldMul = dailyYield({ ...next, daily: { ...next.daily, taps: state.daily.taps + taps } });
    const applied = applyTapCredited(tapped.state, rollTap(tapped.state, rng, tapped.vein.color, yieldMul, now));
    next = applied.state;
    minedGain += applied.drops.reduce((sum, drop) => sum + drop.amount, 0);
    taps++;
  }
  const completedWindow =
    state.autoTap &&
    rate > 0 &&
    taps === wanted &&
    sinceTap <= OFFLINE_AUTOTAP_CAP_MS &&
    now >= state.autoTapAt;
  const nextAutoTapAt = completedWindow ? state.autoTapAt + (wanted / rate) * 1000 : now;
  return {
    state: {
      ...next,
      autoTapAt: nextAutoTapAt,
      daily: { ...next.daily, taps: next.daily.taps + taps, mined: next.daily.mined + minedGain }
    },
    taps
  };
}
