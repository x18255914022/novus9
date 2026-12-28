export type BaseColor = 'red' | 'blue' | 'green' | 'black';
export type OreColor = BaseColor | 'rare';
export type OreLevel = 1 | 2 | 3 | 4 | 5;
export type StructureId = 'storage' | 'reactor' | 'comm' | 'teleport';
export type ProcessorBranch = 'auto' | 'smelt';
export type BuildTarget = StructureId | `processor-${ProcessorBranch}`;
export type AutoProcessChoice = { level: OreLevel; color: OreColor } | { mode: 'auto' };
export type DailyContractKind = 'mine' | 'process' | 'deposit';
export type EnhancerType = 'might' | 'precision' | 'flow' | 'resonance';
export type FactionId = 'crystal' | 'vortex' | 'shadow';
export type CommandKind = 'mine' | 'mineRare' | 'process' | 'deposit';

export interface DailyContract {
  kind: DailyContractKind;
  target: number;
  claimed: boolean;
  rewardEnergy: number;
  rewardRare: number;
  rewardContribution: number;
}

export interface DailyState {
  day: number;
  taps: number;
  mined: number;
  processed: number;
  deposited: number;
  commandsClaimed: number;
  contracts: DailyContract[];
  streak: number;
  lastCompletedDay: number;
}

export interface Enhancer {
  id: string;
  type: EnhancerType;
  level: number;
  slot: number | null;
}

export interface Command {
  id: string;
  kind: CommandKind;
  color: OreColor | null;
  oreLevel: OreLevel | null;
  target: number;
  progress: number;
  rewardContribution: number;
  rewardEnergy: number;
  expiresAt: number;
  accepted: boolean;
}

export interface WeaponDef {
  id: string;
  faction: FactionId;
  name: string;
  cost: number;
  power: number;
  rare: number;
  auto: number;
}

export interface TapDrop {
  level: OreLevel;
  color: OreColor;
  amount: number;
}

export interface TapResult {
  base: TapDrop;
  rare: TapDrop | null;
}

/** Найденная радаром жила: место на астероиде и остаток тапов. */
export interface Vein {
  /** Номер узла астероида, на котором стоит жила. Узлы генерируются из сида игрока. */
  spot: number;
  tapsLeft: number;
  maxTaps: number;
  /** Большая жила: редкая находка радара с большим запасом тапов. */
  big?: boolean;
  /** Цветная жила: тапы дают руду строго этого цвета и максимального уровня бура. */
  color?: BaseColor;
}

/** Мега-жила: временная жила, которая всегда даёт гарантированную добычу. */
export interface MegaVein {
  id: string;
  /** Номер узла астероида, на котором появилась мега-жила. */
  spot: number;
  spawnAt: number;
  expiresAt: number;
  /** Сколько тапов по жиле ещё доступно. */
  tapsLeft: number;
  maxTaps: number;
  /** Сколько промахов мимо жилы ещё выдержит. */
  hp: number;
  maxHp: number;
}

export interface PlayerState {
  id: string;
  name: string;
  faction: FactionId;
  drill: number;
  pendingDrill: number;
  mined: Record<string, number>;
  stock: Record<string, number>;
  energy: number;
  energyAt: number;
  autoTapAt: number;
  lastCommandAt: number;
  structures: Record<StructureId, number>;
  processor: { auto: number; smelt: number };
  buildReadyAt: Partial<Record<BuildTarget, number>>;
  drillReadyAt: number;
  autoProcess: AutoProcessChoice | null;
  autoProcessAt: number;
  daily: DailyState;
  /** Уровень радара: 1 — обычный поиск, 2 — скидка на скан и авто-скан. */
  radar: number;
  enhancers: Enhancer[];
  commands: Command[];
  contribution: number;
  processed: number;
  deposited: number;
  weapons: string[];
  autoTap: boolean;
  /** Авто-скан жил: доступен со 2 уровня радара, игрок может выключить. */
  autoScan: boolean;
  veins: Vein[];
  megaVein: MegaVein | null;
}
