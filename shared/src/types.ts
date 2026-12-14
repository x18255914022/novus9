export type BaseColor = 'red' | 'blue' | 'green' | 'black';
export type OreColor = BaseColor | 'rare';
export type OreLevel = 1 | 2 | 3 | 4 | 5;
export type StructureId = 'storage' | 'reactor' | 'comm' | 'teleport';
export type EnhancerType = 'might' | 'precision' | 'flow' | 'resonance';
export type FactionId = 'crystal' | 'vortex' | 'shadow';
export type CommandKind = 'mine' | 'mineRare' | 'process' | 'deposit';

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
  enhancers: Enhancer[];
  commands: Command[];
  contribution: number;
  processed: number;
  deposited: number;
  weapons: string[];
  autoTap: boolean;
}
