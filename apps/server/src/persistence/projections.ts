import { ALL_COLORS, ORE_LEVELS, oreKey, type PlayerState } from '@novus/shared';

/** Плоские колонки таблицы players, пересчитываемые из PlayerState при каждой записи. */
export interface PlayerProjections {
  lastActiveAt: number;
  drill: number;
  pendingDrill: number;
  radar: number;
  processorAuto: number;
  processorSmelt: number;
  storage: number;
  reactor: number;
  comm: number;
  teleport: number;
  contribution: number;
  processed: number;
  deposited: number;
  totalMined: number;
  totalStock: number;
  rareMined: number;
  minedByLevel: Record<string, number>;
  stockByLevel: Record<string, number>;
  dailyStreak: number;
  dailyDay: number;
  dailyTaps: number;
  dailyMined: number;
  dailyProcessed: number;
  dailyDeposited: number;
  dailyCommands: number;
  enhancerCount: number;
  enhancerPower: number;
  weapons: string[];
}

/**
 * Считает проекции тем же способом, которым раньше их считал SQL админки по
 * дочерним таблицам ore/enhancers/structures: уровни без добычи и запаса в карты
 * не попадают, редкая руда суммируется отдельно.
 */
export function stateToProjections(state: PlayerState): PlayerProjections {
  const minedByLevel: Record<string, number> = {};
  const stockByLevel: Record<string, number> = {};
  let totalMined = 0;
  let totalStock = 0;
  let rareMined = 0;
  for (const level of ORE_LEVELS) {
    let mined = 0;
    let stock = 0;
    for (const color of ALL_COLORS) {
      const key = oreKey(level, color);
      const minedAmount = state.mined[key] ?? 0;
      const stockAmount = state.stock[key] ?? 0;
      mined += minedAmount;
      stock += stockAmount;
      if (color === 'rare') rareMined += minedAmount;
    }
    totalMined += mined;
    totalStock += stock;
    if (mined !== 0) minedByLevel[String(level)] = mined;
    if (stock !== 0) stockByLevel[String(level)] = stock;
  }
  let enhancerPower = 0;
  for (const enhancer of state.enhancers) enhancerPower += enhancer.level;
  return {
    lastActiveAt: state.energyAt,
    drill: state.drill,
    pendingDrill: state.pendingDrill,
    radar: state.radar ?? 1,
    processorAuto: state.processor.auto,
    processorSmelt: state.processor.smelt,
    storage: state.structures.storage,
    reactor: state.structures.reactor,
    comm: state.structures.comm,
    teleport: state.structures.teleport,
    contribution: state.contribution,
    processed: state.processed,
    deposited: state.deposited,
    totalMined,
    totalStock,
    rareMined,
    minedByLevel,
    stockByLevel,
    dailyStreak: state.daily.streak,
    dailyDay: state.daily.day,
    dailyTaps: state.daily.taps,
    dailyMined: state.daily.mined,
    dailyProcessed: state.daily.processed,
    dailyDeposited: state.daily.deposited,
    dailyCommands: state.daily.commandsClaimed,
    enhancerCount: state.enhancers.length,
    enhancerPower,
    weapons: [...state.weapons]
  };
}
