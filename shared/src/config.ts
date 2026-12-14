import type { BaseColor, EnhancerType, FactionId, OreColor, OreLevel, StructureId, WeaponDef } from './types';

export const ORE_LEVELS: OreLevel[] = [1, 2, 3, 4, 5];
export const BASE_COLORS: BaseColor[] = ['red', 'blue', 'green', 'black'];
export const ALL_COLORS: OreColor[] = ['red', 'blue', 'green', 'black', 'rare'];

export const QUOTA: Record<OreColor, number> = { red: 100, blue: 100, green: 100, black: 100, rare: 50 };

/** Базовый шанс руды уровня L за один тап (каскад сверху вниз). */
export const LEVEL_BASE_CHANCE: Record<OreLevel, number> = { 1: 1, 2: 0.25, 3: 0.1, 4: 0.04, 5: 0.015 };
export const DRILL_LEVEL_BONUS = 0.15;
export const RARE_BASE_CHANCE = 0.1;
/** Базовая сила тапа без усилителей и оружия. */
export const BASE_TAP_POWER = 1;
/** Сколько единиц редкой руды даёт один редкий бросок. */
export const RARE_DROP_AMOUNT = 1;

export const ENHANCER_BY_COLOR: Record<BaseColor, EnhancerType> = {
  red: 'might',
  blue: 'precision',
  green: 'flow',
  black: 'resonance'
};
export const ENHANCER_POWER_PER_LEVEL = 1;
export const ENHANCER_RARE_PER_LEVEL = 0.02;
export const ENHANCER_AUTOTAP_PER_LEVEL = 1;
export const ENHANCER_RESONANCE_PER_LEVEL = 0.03;
export const MAX_ENHANCER_LEVEL = 5;
/** Уровень бура, с которого открывается слот: индекс = номер слота. */
export const SLOT_UNLOCK_DRILL = [0, 3, 5];

export const STRUCTURES: StructureId[] = ['storage', 'reactor', 'comm', 'teleport'];
export const STRUCTURE_COLOR: Record<StructureId, BaseColor> = {
  storage: 'black',
  reactor: 'blue',
  comm: 'green',
  teleport: 'red'
};
/** Индекс = текущий уровень сооружения. Руда требуется того же уровня, что и текущий. */
export const STRUCTURE_COST = [0, 100, 150, 200, 250];
export const STORAGE_CAPACITY = [0, 500, 1000, 2000, 4000, 8000];
export const REACTOR_GEN = [0, 1, 2, 4, 8, 16];
export const REACTOR_CAPACITY = [0, 100, 250, 600, 1500, 4000];
export const COMM_SLOTS = [0, 1, 2, 3, 4, 5];
export const COMM_INTERVAL_MIN = [0, 30, 20, 15, 10, 5];
export const COMMAND_ENERGY_COST = 20;
export const COMMAND_TTL_MS = 12 * 3600 * 1000;
export const COMMAND_REWARD_CONTRIBUTION_RATE = [0.1, 0.4];
export const COMMAND_REWARD_ENERGY = [50, 300];
export const COMMAND_TARGET_RANGE: Record<'mine' | 'mineRare' | 'process' | 'deposit', [number, number]> = {
  mine: [50, 300],
  mineRare: [5, 25],
  process: [50, 200],
  deposit: [100, 500]
};
export const MIN_COMMAND_REWARD_CONTRIBUTION = 1;

export const TELEPORT_MAX_SEND = [0, 100, 250, 500, 1000, 2500];
export const TELEPORT_ENERGY_PER_UNIT = [0, 2.0, 1.6, 1.2, 0.9, 0.6];
export const DRILL_RECEIVE_ENERGY = [0, 100, 200, 300, 400, 500];

export const AUTOTAP_ENERGY = 1;
export const OFFLINE_AUTOTAP_CAP_MS = 2 * 3600 * 1000;

export const PROCESS_BATCH = 10;
export const PROCESS_BASE_CHANCE = 0.12;
export const PROCESS_CHANCE_PER_LEVEL = 0.02;
export const PROCESS_RARE_CHANCE = 0.3;

export const WEAPONS: WeaponDef[] = [
  { id: 'crystal-cutter', faction: 'crystal', name: 'Плазма-резак', cost: 100, power: 1, rare: 0, auto: 0 },
  { id: 'crystal-carbine', faction: 'crystal', name: 'Термо-карабин', cost: 300, power: 0, rare: 0.05, auto: 0 },
  { id: 'crystal-rail', faction: 'crystal', name: 'Огненный рельсотрон', cost: 800, power: 0, rare: 0, auto: 2 },
  { id: 'vortex-blade', faction: 'vortex', name: 'Штормовой клинок', cost: 100, power: 1, rare: 0, auto: 0 },
  { id: 'vortex-rifle', faction: 'vortex', name: 'Импульсная винтовка', cost: 300, power: 0, rare: 0.05, auto: 0 },
  { id: 'vortex-rail', faction: 'vortex', name: 'Грозовой рельсотрон', cost: 800, power: 0, rare: 0, auto: 2 },
  { id: 'shadow-blade', faction: 'shadow', name: 'Клинок Пустоты', cost: 100, power: 1, rare: 0, auto: 0 },
  { id: 'shadow-needler', faction: 'shadow', name: 'Игломёт', cost: 300, power: 0, rare: 0.05, auto: 0 },
  { id: 'shadow-emitter', faction: 'shadow', name: 'Сумеречный излучатель', cost: 800, power: 0, rare: 0, auto: 2 }
];

export const FACTIONS: FactionId[] = ['crystal', 'vortex', 'shadow'];
export const FACTION_NAMES: Record<FactionId, string> = {
  crystal: 'Кристалл',
  vortex: 'Вихрь',
  shadow: 'Тень'
};

export const CONTRIBUTION_RATE = 0.1;
export const MIN_CONTRIBUTION_PER_SEND = 1;
export const PROCESS_RARE_LEVEL = 2;
export const CHIPWAR_HOUR_UTC = 17;
export const CHIPWAR_MINUTE_UTC = 0;
export const DEPOSIT_WINDOW_MS = 3 * 3600 * 1000;
/** Максимальный уровень бура: его достижение считается в сезонном пороге. */
export const MAX_DRILL_LEVEL = 5;
export const SEASON_DRILL5_TARGET = 500;
export const SEASON_MAX_DAYS = 60;
export const PLACE_MULTIPLIER = [1.5, 1.2, 1.0];

export const TAP_RATE_LIMIT = 20;
export const MAX_TAP_BATCH = 40;
export const OFFLINE_TAP_BACKLOG = 300;
