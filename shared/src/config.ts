import type { BaseColor, BuildTarget, EnhancerType, FactionId, OreColor, OreLevel, ProcessorBranch, StructureId, WeaponDef } from './types';

export const ORE_LEVELS: OreLevel[] = [1, 2, 3, 4, 5];
export const BASE_COLORS: BaseColor[] = ['red', 'blue', 'green', 'black'];
export const ALL_COLORS: OreColor[] = ['red', 'blue', 'green', 'black', 'rare'];

export const QUOTA_BY_LEVEL: Record<OreLevel, Record<OreColor, number>> = {
  1: { red: 100, blue: 100, green: 100, black: 100, rare: 50 },
  2: { red: 250, blue: 250, green: 250, black: 250, rare: 125 },
  3: { red: 600, blue: 600, green: 600, black: 600, rare: 300 },
  4: { red: 1400, blue: 1400, green: 1400, black: 1400, rare: 700 },
  5: { red: 2500, blue: 2500, green: 2500, black: 2500, rare: 1250 }
};
export function quotaFor(level: OreLevel, color: OreColor): number {
  return QUOTA_BY_LEVEL[level][color];
}

/** Базовый шанс руды уровня L за один тап (каскад сверху вниз). */
export const LEVEL_BASE_CHANCE: Record<OreLevel, number> = { 1: 1, 2: 0.25, 3: 0.1, 4: 0.04, 5: 0.015 };
export const DRILL_LEVEL_BONUS = 0.15;
export const RARE_BASE_CHANCE = 0.12;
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
/** Базовая скорость авто-тапа: шахта работает сама, даже без усилителей. */
export const BASE_AUTOTAP_RATE = 1;
export const ENHANCER_AUTOTAP_PER_LEVEL = 1;
/** Насколько резонанс повышает шанс руды следующего уровня: доля от базового шанса за уровень. */
export const ENHANCER_RESONANCE_PER_LEVEL = 0.25;
export const MAX_ENHANCER_LEVEL = 5;

/** Проценты из дробных констант баланса: 0.02 → «2%». */
function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

/**
 * Что делает усилитель: описание для интерфейса. Текст собирается из констант баланса,
 * поэтому числа в описании не могут разойтись с правилами.
 */
export const ENHANCER_DESCRIPTIONS: Record<EnhancerType, string> = {
  might: `Сила тапа +${ENHANCER_POWER_PER_LEVEL} за уровень: за касание выходит больше руды.`,
  precision: `Шанс редкой руды +${percent(ENHANCER_RARE_PER_LEVEL)} за уровень.`,
  flow: `Авто-тап +${ENHANCER_AUTOTAP_PER_LEVEL} в секунду за уровень: шахта тапает чаще, пока есть жилы.`,
  resonance: `Шанс руды верхнего открытого уровня бура +${percent(ENHANCER_RESONANCE_PER_LEVEL)} к базовому за уровень.`
};
/** Уровень бура, с которого открывается слот: индекс = номер слота. */
export const SLOT_UNLOCK_DRILL = [0, 3, 5];

export const STRUCTURES: StructureId[] = ['storage', 'reactor', 'comm', 'teleport'];
export const PROCESSOR_BRANCHES: ProcessorBranch[] = ['auto', 'smelt'];
export const STRUCTURE_COLOR: Record<BuildTarget, OreColor> = {
  storage: 'black',
  reactor: 'blue',
  comm: 'green',
  teleport: 'red',
  'processor-auto': 'rare',
  'processor-smelt': 'rare'
};
export const STRUCTURE_SECONDARY_COLOR: Record<BuildTarget, OreColor> = {
  storage: 'red',
  reactor: 'green',
  comm: 'black',
  teleport: 'blue',
  'processor-auto': 'red',
  'processor-smelt': 'red'
};
export const MAX_BUILD_LEVEL: Record<BuildTarget, number> = {
  storage: 5,
  reactor: 5,
  comm: 5,
  teleport: 5,
  'processor-auto': 5,
  'processor-smelt': 4
};
/** Индекс = текущий уровень − 1. Уровень руды равен текущему уровню здания. */
export const STRUCTURE_UPGRADE_COSTS = [
  { main: 100, secondary: 0 },
  { main: 200, secondary: 50 },
  { main: 400, secondary: 100 },
  { main: 600, secondary: 200 }
] as const;
export const STRUCTURE_BUILD_MS: Record<number, number> = {
  2: 15 * 60_000,
  3: 3_600_000,
  4: 4 * 3_600_000,
  5: 12 * 3_600_000
};
export const DRILL_BUILD_MS = [0, 15 * 60_000, 2 * 3_600_000, 8 * 3_600_000, 24 * 3_600_000, 36 * 3_600_000];
export const STARTING_ENERGY = 300;
export const STORAGE_CAPACITY = [0, 500, 1000, 2000, 4000, 8000];
/** Выработка энергии в час; в секунду переводит reactorGenPerSecond в sim/base.ts. */
export const REACTOR_GEN_PER_HOUR = [0, 240, 320, 400, 500, 600];
export const REACTOR_CAPACITY = [0, 6000, 8000, 10000, 12500, 15000];
/** Доля ёмкости реактора, равная бюджету одной сессии (5 часов выработки). */
export const REACTOR_SESSION_SHARE = 5;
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

export const OFFLINE_AUTOTAP_CAP_MS = 2 * 3600 * 1000;

export const PROCESS_BATCH = 10;
export const PROCESS_BASE_CHANCE = 0.12;
export const PROCESS_CHANCE_PER_LEVEL = 0.02;
export const PROCESS_RARE_CHANCE = 0.3;
/** Бонус станции переработки к шансу усилителя за каждый уровень сооружения. */
export const PROCESS_STATION_CHANCE_PER_LEVEL = 0.03;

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
  crystal: 'Империя Акретия',
  vortex: 'Федерация Беллато',
  shadow: 'Священный Альянс Кора'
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

/** Сколько жил у нового игрока сразу. */
export const STARTING_VEIN_COUNT = 2;

/** Шанс появления мега-жилы на один ручной тап (0.2% — примерно раз в 500 тапов). */
export const MEGA_VEIN_SPAWN_CHANCE = 0.002;
/** Сколько тапов по мега-жиле доступно: случайно из этого промежутка. */
export const MEGA_VEIN_MIN_TAPS = 5;
export const MEGA_VEIN_MAX_TAPS = 15;
/** Сколько промахов мимо жилы терпит мега-жила, прежде чем рассыпаться. */
export const MEGA_VEIN_HP = 5;
/** Сколько живёт мега-жила, если по ней не тапали. */
export const MEGA_VEIN_TTL_MS = 60_000;
/** Надбавка к добыче за удар по мега-жиле: 1 + уровень бура. */
export const MEGA_VEIN_TAP_BONUS = 1;

/** Сколько энергии тратит радар за один поиск жилы. */
export const RADAR_ENERGY_COST = 20;
/** Стоимость скана по уровням радара: индекс — уровень минус один. На 2 уровне скидка вдвое. */
export const RADAR_SCAN_COST = [RADAR_ENERGY_COST, 10] as const;
/** Максимальный уровень радара. */
export const RADAR_MAX_LEVEL = 2;
/** С этого уровня радар сканирует сам, как только есть энергия и свободное место. */
export const RADAR_AUTO_SCAN_LEVEL = 2;
/** Улучшение радара на «Базе»: редкая руда первого уровня, как у сооружений — за руду. */
export const RADAR_UPGRADE: { level: OreLevel; color: OreColor; amount: number } = { level: 1, color: 'rare', amount: 20 };
/** Сколько жил может быть найдено на астероиде одновременно. */
export const MAX_VEINS = 3;
/** Сколько тапов даёт найденная жила: случайно из этого промежутка. */
export const VEIN_TAPS_MIN = 6;
export const VEIN_TAPS_MAX = 14;
export const STARTING_VEIN_TAPS = 10;
/** Шанс, что радар найдёт большую жилу вместо обычной (10%). */
export const BIG_VEIN_CHANCE = 0.1;
/** Сколько тапов даёт большая жила: случайно из этого промежутка. */
export const BIG_VEIN_TAPS_MIN = 30;
export const BIG_VEIN_TAPS_MAX = 50;
/** Шанс, что радар найдёт цветную жилу вместо обычной (12%). */
export const COLORED_VEIN_CHANCE = 0.12;

export const DAY_MS = 86_400_000;
/** День недели 01.01.1970 (четверг) при нумерации с понедельника (Пн = 0). */
export const WEEKDAY_OFFSET = 3;
/** Цветные дни Пн..Чт: чёрная, синяя, зелёная, красная руда. */
export const COLOR_DAY_BY_WEEKDAY: BaseColor[] = ['black', 'blue', 'green', 'red'];
/** Множитель добычи базового цвета в его цветной день. */
export const COLOR_DAY_MULT = 2;
/** Множитель шанса редкой руды в пятницу. */
export const RARE_DAY_MULT = 1.5;
/** Множитель добычи базовой руды в воскресенье. */
export const SUNDAY_BASE_MULT = 1.25;
/** Множитель вклада за сдачу фракции-победителю микросезона в воскресенье. */
export const WINNER_CONTRIBUTION_MULT = 1.25;
/** Длина микросезона: неделя суточных ЧВ. */
export const WEEK_MS = 7 * DAY_MS;
/** Якорь нумерации микросезонов: суббота 03.01.1970 17:00 UTC — первая ЧВ от эпохи. */
export const MICROSEASON_ANCHOR_MS = 2 * DAY_MS + CHIPWAR_HOUR_UTC * 3_600_000;
/** 13 тапов жилы за 10 энергии на радаре 2-го уровня. */
export const SESSION_TAPS_PER_ENERGY = 1.3;
export const DAILY_FULL_SESSIONS = 2;
export const DAILY_HALF_SESSIONS = 3;
export const DAILY_CONTRACT_TARGETS = {
  mine: [500, 1200, 2000, 3000, 4000],
  process: [100, 150, 250, 350, 450],
  deposit: 300
} as const;
export const DAILY_REWARDS = {
  mine: { energy: 150, rare: 0, contribution: 0 },
  process: { energy: 0, rare: 15, contribution: 0 },
  deposit: { energy: 0, rare: 0, contribution: 10 }
} as const;
export const DAILY_ALL_ENERGY = 300;
export const DAILY_STREAK_DAYS = 7;
export const DAILY_STREAK_RARE = 30;
export const DAILY_STREAK_CONTRIBUTION = 30;
/** Интервал авто-переработки в минутах по уровням ветки auto (1..5). */
export const AUTO_PROCESS_INTERVAL_MIN = [0, 60, 45, 30, 15, 5];
export const AUTO_PROCESS_CATCHUP_MS = 24 * 3_600_000;
/** Сколько руды +N уходит на одну +N+1 при переплавке. */
export const SMELT_RATE = 10;
