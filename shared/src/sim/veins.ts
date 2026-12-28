import {
  BASE_COLORS,
  BIG_VEIN_CHANCE,
  BIG_VEIN_TAPS_MAX,
  BIG_VEIN_TAPS_MIN,
  COLORED_VEIN_CHANCE,
  MAX_VEINS,
  RADAR_AUTO_SCAN_LEVEL,
  RADAR_MAX_LEVEL,
  RADAR_SCAN_COST,
  RADAR_UPGRADE,
  STARTING_VEIN_TAPS,
  VEIN_TAPS_MAX,
  VEIN_TAPS_MIN
} from '../config';
import { asteroidNodeCount, asteroidSeed, asteroidStartingNodes } from '../asteroid';
import type { Rng } from '../rng';
import type { BaseColor, OreColor, OreLevel, PlayerState, Vein } from '../types';
import { dailyYield } from './daily';
import { oreKey } from './mining';

/** Стартовые жилы нового игрока: два узла астероида и одинаковый запас тапов. */
export function startingVeins(seed: number): Vein[] {
  return asteroidStartingNodes(seed).map((spot) => ({ spot, tapsLeft: STARTING_VEIN_TAPS, maxTaps: STARTING_VEIN_TAPS }));
}

/** Найденная жила на этом месте астероида или null, если место пустое. */
export function veinAt(state: PlayerState, spot: number): Vein | null {
  return state.veins.find((vein) => vein.spot === spot) ?? null;
}

/**
 * Свободные узлы астероида: место не занято найденной жилой и мега-жилой,
 * чтобы радар не поставил жилу под мега-жилой.
 */
export function freeVeinSpots(state: PlayerState): number[] {
  const busy = new Set(state.veins.map((vein) => vein.spot));
  if (state.megaVein) busy.add(state.megaVein.spot);
  const count = asteroidNodeCount(asteroidSeed(state.id));
  return Array.from({ length: count }, (_, index) => index).filter((index) => !busy.has(index));
}

/** Почему радар не может работать: мало энергии, все жилы найдены или нет свободных мест. */
export type RadarBlock = 'energy' | 'limit' | 'spots';

/** Сколько энергии стоит скан на заданном уровне радара. */
export function radarScanCost(level: number): number {
  const index = Math.max(1, Math.min(level, RADAR_SCAN_COST.length)) - 1;
  return RADAR_SCAN_COST[index];
}

/** Стоимость скана для игрока: на 2 уровне радара дешевле. */
export function radarEnergyCost(state: PlayerState): number {
  return radarScanCost(state.radar ?? 1);
}

export function radarBlock(state: PlayerState): RadarBlock | null {
  // Лимит проверяем раньше энергии: когда жил уже максимум, ждать энергию бессмысленно —
  // сначала нужно отработать найденные жилы, и подсказка должна говорить именно об этом.
  if (state.veins.length >= MAX_VEINS) return 'limit';
  if (state.energy < radarEnergyCost(state)) return 'energy';
  if (freeVeinSpots(state).length === 0) return 'spots';
  return null;
}

/**
 * Запуск радара: списывает энергию и находит жилу на случайном свободном месте.
 * С малым шансом (BIG_VEIN_CHANCE) попадается большая жила с большим запасом тапов,
 * а с шансом COLORED_VEIN_CHANCE — цветная жила случайного цвета. Большая и цветная —
 * взаимоисключающие находки. yieldMul (дневной лимит) масштабирует оба шанса.
 * Возвращает null, если радар недоступен (см. radarBlock).
 */
export function scanVein(state: PlayerState, rng: Rng, yieldMul = 1): PlayerState | null {
  if (radarBlock(state) !== null) return null;
  const spots = freeVeinSpots(state);
  const spot = spots[Math.min(spots.length - 1, Math.floor(rng.next() * spots.length))];
  // Сначала решаем, большая ли жила, потом цветная ли, и только потом бросаем запас тапов.
  const big = rng.next() < BIG_VEIN_CHANCE * yieldMul;
  const color: BaseColor | undefined =
    !big && rng.next() < COLORED_VEIN_CHANCE * yieldMul
      ? BASE_COLORS[Math.min(BASE_COLORS.length - 1, Math.floor(rng.next() * BASE_COLORS.length))]
      : undefined;
  const min = big ? BIG_VEIN_TAPS_MIN : VEIN_TAPS_MIN;
  const span = (big ? BIG_VEIN_TAPS_MAX : VEIN_TAPS_MAX) - min + 1;
  const taps = min + Math.min(span - 1, Math.floor(rng.next() * span));
  return {
    ...state,
    energy: state.energy - radarEnergyCost(state),
    veins: [...state.veins, { spot, tapsLeft: taps, maxTaps: taps, ...(big ? { big: true } : {}), ...(color ? { color } : {}) }]
  };
}

/** Тап по жиле: минус один тап, исчерпанная жила исчезает. null — на этом месте жилы нет. */
export function consumeVein(state: PlayerState, spot: number): PlayerState | null {
  const vein = veinAt(state, spot);
  if (!vein) return null;
  const tapsLeft = vein.tapsLeft - 1;
  const veins =
    tapsLeft > 0
      ? state.veins.map((v) => (v.spot === spot ? { ...v, tapsLeft } : v))
      : state.veins.filter((v) => v.spot !== spot);
  return { ...state, veins };
}

/**
 * Расходует тап по первой жиле в списке: так работают авто-тап и старые клиенты,
 * которые не присылают номера жил.
 */
export function consumeAnyVein(state: PlayerState): { state: PlayerState; spot: number; vein: Vein } | null {
  const vein = state.veins[0];
  if (!vein) return null;
  const next = consumeVein(state, vein.spot);
  return next ? { state: next, spot: vein.spot, vein } : null;
}

/** Сколько тапов осталось во всех жилах. */
export function veinTapsLeft(state: PlayerState): number {
  return state.veins.reduce((sum, vein) => sum + vein.tapsLeft, 0);
}

/** Улучшение радара на «Базе»: сколько и какой руды нужно; null — максимальный уровень. */
export function radarUpgradeCost(state: PlayerState): { level: OreLevel; color: OreColor; amount: number } | null {
  if ((state.radar ?? 1) >= RADAR_MAX_LEVEL) return null;
  return { ...RADAR_UPGRADE };
}

/** Улучшает радар, списывая руду. null — не хватает руды или уже максимальный уровень. */
export function upgradeRadar(state: PlayerState): PlayerState | null {
  const cost = radarUpgradeCost(state);
  if (!cost) return null;
  const key = oreKey(cost.level, cost.color);
  if ((state.stock[key] ?? 0) < cost.amount) return null;
  return {
    ...state,
    stock: { ...state.stock, [key]: state.stock[key] - cost.amount },
    radar: (state.radar ?? 1) + 1
  };
}

/**
 * Авто-скан 2 уровня радара: сам запускает поиск, пока есть энергия и свободное место.
 * На 1 уровне ничего не делает; число сканов ограничено лимитом жил.
 */
export function autoScanVeins(state: PlayerState, rng: Rng): PlayerState {
  if (!state.autoScan) return state;
  if (!((state.radar ?? 1) >= RADAR_AUTO_SCAN_LEVEL)) return state;
  const yieldMul = dailyYield(state);
  let next = state;
  while (radarBlock(next) === null) {
    const scanned = scanVein(next, rng, yieldMul);
    if (!scanned) break;
    next = scanned;
  }
  return next;
}

/** Переключает авто-скан; доступно только со 2 уровня радара. */
export function setAutoScan(state: PlayerState, on: boolean): PlayerState | null {
  if (!((state.radar ?? 1) >= RADAR_AUTO_SCAN_LEVEL)) return null;
  return { ...state, autoScan: on };
}
