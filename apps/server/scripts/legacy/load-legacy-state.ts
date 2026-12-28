/**
 * Замороженная копия старого apps/server/src/repo.ts (SQLite).
 * Используется ТОЛЬКО скриптом миграции SQLite → PostgreSQL и тестом миграции:
 * читает старую базу в формате PlayerState. В игровом сервере не импортируется.
 */
import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import {
  ALL_COLORS,
  ORE_LEVELS,
  STRUCTURES,
  createPlayerState,
  generateContracts,
  oreKey,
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

export type LegacyDb = Database.Database;

/** Замороженная копия SESSION_TTL_MS из старого config.ts (30 дней). */
const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;

export function newId(): string {
  return randomUUID();
}

export function findPlayerId(db: LegacyDb, platform: string, platformUid: string): string | null {
  const row = db.prepare('SELECT id FROM players WHERE platform = ? AND platform_uid = ?').get(platform, platformUid) as { id: string } | undefined;
  return row?.id ?? null;
}

export function createPlayer(
  db: LegacyDb,
  id: string,
  platform: string,
  platformUid: string,
  name: string,
  faction: FactionId,
  now: number
): PlayerState {
  const state = createPlayerState(id, name, faction, now);
  db.transaction(() => {
    db.prepare(
      `INSERT INTO players (id, platform, platform_uid, name, faction, energy_at, auto_tap_at, last_command_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, platform, platformUid, name, faction, now, now, now, now);
    save(db, state);
  })();
  return state;
}

function isDailyContracts(value: unknown): value is DailyContract[] {
  return Array.isArray(value);
}

function isAutoProcessChoice(value: unknown): value is AutoProcessChoice | null {
  if (value === null) return true;
  if (typeof value !== 'object' || Array.isArray(value)) return false;
  if ('mode' in value) return (value as { mode?: unknown }).mode === 'auto';
  const { level, color } = value as { level?: unknown; color?: unknown };
  return (
    typeof level === 'number' &&
    ORE_LEVELS.includes(level as OreLevel) &&
    typeof color === 'string' &&
    ALL_COLORS.includes(color as OreColor)
  );
}

function parseStored<T>(raw: string | null | undefined, fallback: () => T, valid: (value: unknown) => value is T): T {
  if (!raw) return fallback();
  try {
    const parsed: unknown = JSON.parse(raw);
    return valid(parsed) ? parsed : fallback();
  } catch {
    return fallback();
  }
}

export function load(db: LegacyDb, id: string): PlayerState {
  const row = db.prepare('SELECT * FROM players WHERE id = ?').get(id) as any;
  if (!row) throw new Error(`player not found: ${id}`);
  const mined: Record<string, number> = {};
  const stock: Record<string, number> = {};
  for (const ore of db.prepare('SELECT level, color, mined, stock FROM ore WHERE player_id = ?').all(id) as any[]) {
    mined[oreKey(ore.level, ore.color)] = ore.mined;
    stock[oreKey(ore.level, ore.color)] = ore.stock;
  }
  const structures: Record<StructureId, number> = { storage: 1, reactor: 1, comm: 1, teleport: 1 };
  const buildReadyAt: Partial<Record<BuildTarget, number>> = {};
  for (const s of db.prepare('SELECT structure, level, ready_at FROM structures WHERE player_id = ?').all(id) as any[]) {
    if (s.structure in structures) structures[s.structure as StructureId] = s.level;
    if (s.ready_at > 0) buildReadyAt[s.structure as BuildTarget] = s.ready_at;
  }
  if (row.processor_auto_ready_at > 0) buildReadyAt['processor-auto'] = row.processor_auto_ready_at;
  if (row.processor_smelt_ready_at > 0) buildReadyAt['processor-smelt'] = row.processor_smelt_ready_at;
  const daily: DailyState = {
    day: row.daily_day ?? 0,
    taps: row.daily_taps ?? 0,
    mined: row.daily_mined ?? 0,
    processed: row.daily_processed ?? 0,
    deposited: row.daily_deposited ?? 0,
    commandsClaimed: row.daily_commands_claimed ?? 0,
    contracts: parseStored<DailyContract[]>(row.daily_contracts, () => generateContracts(row.drill), isDailyContracts),
    streak: row.daily_streak ?? 0,
    lastCompletedDay: row.daily_last_completed ?? 0
  };
  const enhancers: Enhancer[] = (db.prepare('SELECT id, type, level, slot FROM enhancers WHERE player_id = ?').all(id) as any[]).map((e) => ({
    id: e.id,
    type: e.type,
    level: e.level,
    slot: e.slot ?? null
  }));
  const commands: Command[] = (db.prepare('SELECT * FROM commands WHERE player_id = ?').all(id) as any[]).map((c) => ({
    id: c.id,
    kind: c.kind,
    color: c.color ?? null,
    oreLevel: c.ore_level ?? null,
    target: c.target,
    progress: c.progress,
    rewardContribution: c.reward_contribution,
    rewardEnergy: c.reward_energy,
    expiresAt: c.expires_at,
    accepted: Boolean(c.accepted)
  }));
  const weapons = (db.prepare('SELECT weapon_id FROM weapons WHERE player_id = ?').all(id) as any[]).map((w) => w.weapon_id as string);
  const veins: Vein[] = (db.prepare('SELECT spot, taps_left, max_taps, big, color FROM veins WHERE player_id = ? ORDER BY rowid').all(id) as any[]).map((v) => ({
    spot: v.spot,
    tapsLeft: v.taps_left,
    maxTaps: v.max_taps,
    ...(v.big ? { big: true } : {}),
    ...(v.color ? { color: v.color } : {})
  }));
  const megaRow = db.prepare('SELECT * FROM mega_veins WHERE player_id = ?').get(id) as any;
  const megaVein: MegaVein | null = megaRow
    ? {
        id: megaRow.id,
        spot: megaRow.spot,
        spawnAt: megaRow.spawn_at,
        expiresAt: megaRow.expires_at,
        tapsLeft: megaRow.taps_left,
        maxTaps: megaRow.max_taps,
        hp: megaRow.hp,
        maxHp: megaRow.max_hp
      }
    : null;
  return {
    id: row.id,
    name: row.name,
    faction: row.faction,
    drill: row.drill,
    pendingDrill: row.pending_drill,
    mined,
    stock,
    energy: row.energy,
    energyAt: row.energy_at,
    autoTapAt: row.auto_tap_at,
    lastCommandAt: row.last_command_at,
    structures,
    processor: { auto: row.processor_auto ?? 1, smelt: row.processor_smelt ?? 1 },
    buildReadyAt,
    drillReadyAt: row.drill_ready_at ?? 0,
    autoProcess: parseStored<AutoProcessChoice | null>(row.auto_process, () => null, isAutoProcessChoice),
    autoProcessAt: row.auto_process_at ?? 0,
    daily,
    radar: row.radar ?? 1,
    enhancers,
    commands,
    contribution: row.contribution,
    processed: row.processed,
    deposited: row.deposited,
    weapons,
    autoTap: Boolean(row.auto_tap),
    autoScan: row.auto_scan !== 0,
    veins,
    megaVein
  };
}

export function save(db: LegacyDb, state: PlayerState): void {
  db.transaction(() => {
    const processorReady = (target: BuildTarget) => state.buildReadyAt[target] ?? 0;
    db.prepare(
      `UPDATE players SET name = ?, drill = ?, pending_drill = ?, energy = ?, energy_at = ?, auto_tap_at = ?, last_command_at = ?,
       auto_tap = ?, auto_scan = ?, contribution = ?, processed = ?, deposited = ?, radar = ?,
       drill_ready_at = ?, processor_auto = ?, processor_smelt = ?, processor_auto_ready_at = ?, processor_smelt_ready_at = ?,
       auto_process = ?, auto_process_at = ?, daily_day = ?, daily_taps = ?, daily_mined = ?, daily_processed = ?,
       daily_deposited = ?, daily_commands_claimed = ?, daily_streak = ?, daily_last_completed = ?, daily_contracts = ?
       WHERE id = ?`
    ).run(
      state.name, state.drill, state.pendingDrill, state.energy, state.energyAt, state.autoTapAt, state.lastCommandAt,
      state.autoTap ? 1 : 0, state.autoScan ? 1 : 0, state.contribution, state.processed, state.deposited, state.radar ?? 1,
      state.drillReadyAt, state.processor.auto, state.processor.smelt,
      processorReady('processor-auto'), processorReady('processor-smelt'),
      state.autoProcess ? JSON.stringify(state.autoProcess) : null, state.autoProcessAt,
      state.daily.day, state.daily.taps, state.daily.mined, state.daily.processed, state.daily.deposited,
      state.daily.commandsClaimed, state.daily.streak, state.daily.lastCompletedDay, JSON.stringify(state.daily.contracts),
      state.id
    );
    db.prepare('DELETE FROM ore WHERE player_id = ?').run(state.id);
    const insertOre = db.prepare('INSERT INTO ore (player_id, level, color, mined, stock) VALUES (?, ?, ?, ?, ?)');
    for (const level of ORE_LEVELS) {
      for (const color of ALL_COLORS) {
        const key = oreKey(level, color);
        const mined = state.mined[key] ?? 0;
        const stock = state.stock[key] ?? 0;
        if (mined > 0 || stock > 0) insertOre.run(state.id, level, color, mined, stock);
      }
    }
    db.prepare('DELETE FROM structures WHERE player_id = ?').run(state.id);
    const insertStructure = db.prepare('INSERT INTO structures (player_id, structure, level, ready_at) VALUES (?, ?, ?, ?)');
    for (const structure of STRUCTURES) insertStructure.run(state.id, structure, state.structures[structure], state.buildReadyAt[structure] ?? 0);
    db.prepare('DELETE FROM enhancers WHERE player_id = ?').run(state.id);
    const insertEnhancer = db.prepare('INSERT INTO enhancers (id, player_id, type, level, slot) VALUES (?, ?, ?, ?, ?)');
    for (const e of state.enhancers) insertEnhancer.run(e.id, state.id, e.type, e.level, e.slot);
    db.prepare('DELETE FROM commands WHERE player_id = ?').run(state.id);
    const insertCommand = db.prepare(
      `INSERT INTO commands (id, player_id, kind, color, ore_level, target, progress, reward_contribution, reward_energy, expires_at, accepted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const c of state.commands) {
      insertCommand.run(c.id, state.id, c.kind, c.color, c.oreLevel, c.target, c.progress, c.rewardContribution, c.rewardEnergy, c.expiresAt, c.accepted ? 1 : 0);
    }
    db.prepare('DELETE FROM weapons WHERE player_id = ?').run(state.id);
    const insertWeapon = db.prepare('INSERT INTO weapons (player_id, weapon_id) VALUES (?, ?)');
    for (const weapon of state.weapons) insertWeapon.run(state.id, weapon);
    db.prepare('DELETE FROM veins WHERE player_id = ?').run(state.id);
    const insertVein = db.prepare('INSERT INTO veins (player_id, spot, taps_left, max_taps, big, color) VALUES (?, ?, ?, ?, ?, ?)');
    for (const vein of state.veins) insertVein.run(state.id, vein.spot, vein.tapsLeft, vein.maxTaps, vein.big ? 1 : 0, vein.color ?? null);
    db.prepare('DELETE FROM mega_veins WHERE player_id = ?').run(state.id);
    if (state.megaVein) {
      const vein = state.megaVein;
      db.prepare(
        `INSERT INTO mega_veins (player_id, id, spot, spawn_at, expires_at, taps_left, max_taps, hp, max_hp)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(state.id, vein.id, vein.spot, vein.spawnAt, vein.expiresAt, vein.tapsLeft, vein.maxTaps, vein.hp, vein.maxHp);
    }
  })();
}

export function createSession(db: LegacyDb, token: string, playerId: string, now: number): void {
  db.prepare('DELETE FROM sessions WHERE created_at < ?').run(now - SESSION_TTL_MS);
  db.prepare('INSERT INTO sessions (token, player_id, created_at) VALUES (?, ?, ?)').run(token, playerId, now);
}

export function playerIdByToken(db: LegacyDb, token: string, now?: number): string | null {
  if (now === undefined) {
    const row = db.prepare('SELECT player_id FROM sessions WHERE token = ?').get(token) as { player_id: string } | undefined;
    return row?.player_id ?? null;
  }
  const row = db
    .prepare('SELECT player_id FROM sessions WHERE token = ? AND created_at >= ?')
    .get(token, now - SESSION_TTL_MS) as { player_id: string } | undefined;
  return row?.player_id ?? null;
}
