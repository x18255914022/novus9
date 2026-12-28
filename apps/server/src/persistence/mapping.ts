import {
  ALL_COLORS,
  FACTIONS,
  ORE_LEVELS,
  createPlayerState,
  generateContracts,
  type AutoProcessChoice,
  type BuildTarget,
  type Command,
  type DailyContract,
  type DailyState,
  type Enhancer,
  type FactionId,
  type MegaVein,
  type OreColor,
  type OreLevel,
  type PlayerState,
  type StructureId,
  type Vein
} from '@novus/shared';
import type { Platform, StoredPlayer } from './player-store';

/** Ошибка чтения состояния, которое невозможно нормализовать (например, не объект). */
export class CorruptedPlayerStateError extends Error {
  constructor(playerId: string, reason: string) {
    super(`повреждённое состояние игрока ${playerId}: ${reason}`);
    this.name = 'CorruptedPlayerStateError';
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isDailyContracts(value: unknown): value is DailyContract[] {
  return Array.isArray(value);
}

function isAutoProcessChoice(value: unknown): value is AutoProcessChoice | null {
  if (value === null) return true;
  if (!isRecord(value)) return false;
  if ('mode' in value) return value.mode === 'auto';
  const { level, color } = value;
  return (
    typeof level === 'number' &&
    ORE_LEVELS.includes(level as OreLevel) &&
    typeof color === 'string' &&
    ALL_COLORS.includes(color as OreColor)
  );
}

function numberRecord(value: unknown): Record<string, number> {
  if (!isRecord(value)) return {};
  const result: Record<string, number> = {};
  for (const [key, item] of Object.entries(value)) {
    if (isNumber(item)) result[key] = item;
  }
  return result;
}

function structureLevels(value: unknown): Record<StructureId, number> {
  const defaults: Record<StructureId, number> = { storage: 1, reactor: 1, comm: 1, teleport: 1 };
  if (!isRecord(value)) return defaults;
  for (const id of Object.keys(defaults) as StructureId[]) {
    if (isNumber(value[id])) defaults[id] = value[id] as number;
  }
  return defaults;
}

function processorLevels(value: unknown): { auto: number; smelt: number } {
  const result = { auto: 1, smelt: 1 };
  if (!isRecord(value)) return result;
  if (isNumber(value.auto)) result.auto = value.auto;
  if (isNumber(value.smelt)) result.smelt = value.smelt;
  return result;
}

function buildReadyMap(value: unknown): Partial<Record<BuildTarget, number>> {
  if (!isRecord(value)) return {};
  const result: Partial<Record<BuildTarget, number>> = {};
  for (const [key, item] of Object.entries(value)) {
    if (isNumber(item)) result[key as BuildTarget] = item;
  }
  return result;
}

function dailyState(value: unknown, drill: number): DailyState {
  const source = isRecord(value) ? value : {};
  return {
    day: isNumber(source.day) ? source.day : 0,
    taps: isNumber(source.taps) ? source.taps : 0,
    mined: isNumber(source.mined) ? source.mined : 0,
    processed: isNumber(source.processed) ? source.processed : 0,
    deposited: isNumber(source.deposited) ? source.deposited : 0,
    commandsClaimed: isNumber(source.commandsClaimed) ? source.commandsClaimed : 0,
    contracts: isDailyContracts(source.contracts) ? source.contracts : generateContracts(drill),
    streak: isNumber(source.streak) ? source.streak : 0,
    lastCompletedDay: isNumber(source.lastCompletedDay) ? source.lastCompletedDay : 0
  };
}

function enhancerList(value: unknown): Enhancer[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).map((item) => ({
    id: String(item.id ?? ''),
    type: item.type as Enhancer['type'],
    level: isNumber(item.level) ? item.level : 1,
    slot: isNumber(item.slot) ? item.slot : null
  }));
}

function commandList(value: unknown): Command[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).map((item) => ({
    id: String(item.id ?? ''),
    kind: item.kind as Command['kind'],
    color: (item.color as Command['color']) ?? null,
    oreLevel: (item.oreLevel as Command['oreLevel']) ?? null,
    target: isNumber(item.target) ? item.target : 0,
    progress: isNumber(item.progress) ? item.progress : 0,
    rewardContribution: isNumber(item.rewardContribution) ? item.rewardContribution : 0,
    rewardEnergy: isNumber(item.rewardEnergy) ? item.rewardEnergy : 0,
    expiresAt: isNumber(item.expiresAt) ? item.expiresAt : 0,
    accepted: Boolean(item.accepted)
  }));
}

function veinList(value: unknown): Vein[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).map((item) => ({
    spot: isNumber(item.spot) ? item.spot : 0,
    tapsLeft: isNumber(item.tapsLeft) ? item.tapsLeft : 0,
    maxTaps: isNumber(item.maxTaps) ? item.maxTaps : 0,
    ...(item.big ? { big: true } : {}),
    ...(typeof item.color === 'string' ? { color: item.color as Vein['color'] } : {})
  }));
}

function megaVein(value: unknown): MegaVein | null {
  if (!isRecord(value) || !isNumber(value.spot)) return null;
  return {
    id: String(value.id ?? ''),
    spot: value.spot,
    spawnAt: isNumber(value.spawnAt) ? value.spawnAt : 0,
    expiresAt: isNumber(value.expiresAt) ? value.expiresAt : 0,
    tapsLeft: isNumber(value.tapsLeft) ? value.tapsLeft : 0,
    maxTaps: isNumber(value.maxTaps) ? value.maxTaps : 0,
    hp: isNumber(value.hp) ? value.hp : 0,
    maxHp: isNumber(value.maxHp) ? value.maxHp : 0
  };
}

export interface PlayerStateFallback {
  id: string;
  name: string;
  faction: FactionId;
  drill?: number;
}

/**
 * Нормализует состояние из JSONB в стиле старого parseStored: отсутствующие и
 * невалидные поля заменяются безопасными значениями, как раньше делал load().
 * Если состояние вообще не объект — бросает понятную ошибку с id игрока.
 */
export function normalizePlayerState(raw: unknown, fallback: PlayerStateFallback): PlayerState {
  if (!isRecord(raw)) {
    throw new CorruptedPlayerStateError(fallback.id, 'ожидался объект состояния');
  }
  const base = createPlayerState(fallback.id, fallback.name, fallback.faction, 0);
  const drill = isNumber(raw.drill) ? raw.drill : (fallback.drill ?? base.drill);
  const faction = typeof raw.faction === 'string' && FACTIONS.includes(raw.faction as FactionId) ? (raw.faction as FactionId) : fallback.faction;
  return {
    id: fallback.id,
    name: typeof raw.name === 'string' ? raw.name : fallback.name,
    faction,
    drill,
    pendingDrill: isNumber(raw.pendingDrill) ? raw.pendingDrill : base.pendingDrill,
    mined: numberRecord(raw.mined),
    stock: numberRecord(raw.stock),
    energy: isNumber(raw.energy) ? raw.energy : base.energy,
    energyAt: isNumber(raw.energyAt) ? raw.energyAt : base.energyAt,
    autoTapAt: isNumber(raw.autoTapAt) ? raw.autoTapAt : base.autoTapAt,
    lastCommandAt: isNumber(raw.lastCommandAt) ? raw.lastCommandAt : base.lastCommandAt,
    structures: structureLevels(raw.structures),
    processor: processorLevels(raw.processor),
    buildReadyAt: buildReadyMap(raw.buildReadyAt),
    drillReadyAt: isNumber(raw.drillReadyAt) ? raw.drillReadyAt : 0,
    autoProcess: isAutoProcessChoice(raw.autoProcess) ? raw.autoProcess : null,
    autoProcessAt: isNumber(raw.autoProcessAt) ? raw.autoProcessAt : 0,
    daily: dailyState(raw.daily, drill),
    radar: isNumber(raw.radar) ? raw.radar : 1,
    enhancers: enhancerList(raw.enhancers),
    commands: commandList(raw.commands),
    contribution: isNumber(raw.contribution) ? raw.contribution : 0,
    processed: isNumber(raw.processed) ? raw.processed : 0,
    deposited: isNumber(raw.deposited) ? raw.deposited : 0,
    weapons: Array.isArray(raw.weapons) ? raw.weapons.filter((item): item is string => typeof item === 'string') : [],
    autoTap: typeof raw.autoTap === 'boolean' ? raw.autoTap : true,
    autoScan: typeof raw.autoScan === 'boolean' ? raw.autoScan : true,
    veins: veinList(raw.veins),
    megaVein: megaVein(raw.megaVein)
  };
}

/** Строка players (drizzle или совместимая форма) → StoredPlayer с нормализованным state. */
export interface PlayerRowLike {
  id: string;
  platform: string;
  platformUid: string;
  name: string;
  faction: string;
  state: unknown;
  version: number;
  createdAt: number;
  drill: number;
}

export function playerFromRow(row: PlayerRowLike): StoredPlayer {
  const faction = row.faction as FactionId;
  const state = normalizePlayerState(row.state, { id: row.id, name: row.name, faction, drill: row.drill });
  return {
    id: row.id,
    platform: row.platform as Platform,
    platformUid: row.platformUid,
    name: row.name,
    faction,
    state,
    version: Number(row.version),
    createdAt: Number(row.createdAt)
  };
}
