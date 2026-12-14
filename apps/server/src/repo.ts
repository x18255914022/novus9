import { randomUUID } from 'node:crypto';
import {
  ALL_COLORS,
  ORE_LEVELS,
  STRUCTURES,
  createPlayerState,
  oreKey,
  type Command,
  type Enhancer,
  type FactionId,
  type PlayerState
} from '@novus/shared';
import type { Db } from './db';

export function newId(): string {
  return randomUUID();
}

export function findPlayerId(db: Db, platform: string, platformUid: string): string | null {
  const row = db.prepare('SELECT id FROM players WHERE platform = ? AND platform_uid = ?').get(platform, platformUid) as { id: string } | undefined;
  return row?.id ?? null;
}

export function createPlayer(
  db: Db,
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

export function load(db: Db, id: string): PlayerState {
  const row = db.prepare('SELECT * FROM players WHERE id = ?').get(id) as any;
  if (!row) throw new Error(`player not found: ${id}`);
  const mined: Record<string, number> = {};
  const stock: Record<string, number> = {};
  for (const ore of db.prepare('SELECT level, color, mined, stock FROM ore WHERE player_id = ?').all(id) as any[]) {
    mined[oreKey(ore.level, ore.color)] = ore.mined;
    stock[oreKey(ore.level, ore.color)] = ore.stock;
  }
  const structures = { storage: 1, reactor: 1, comm: 1, teleport: 1 };
  for (const s of db.prepare('SELECT structure, level FROM structures WHERE player_id = ?').all(id) as any[]) {
    structures[s.structure as keyof typeof structures] = s.level;
  }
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
    enhancers,
    commands,
    contribution: row.contribution,
    processed: row.processed,
    deposited: row.deposited,
    weapons,
    autoTap: Boolean(row.auto_tap)
  };
}

export function save(db: Db, state: PlayerState): void {
  db.transaction(() => {
    db.prepare(
      `UPDATE players SET name = ?, drill = ?, pending_drill = ?, energy = ?, energy_at = ?, auto_tap_at = ?, last_command_at = ?,
       auto_tap = ?, contribution = ?, processed = ?, deposited = ? WHERE id = ?`
    ).run(
      state.name,
      state.drill,
      state.pendingDrill,
      state.energy,
      state.energyAt,
      state.autoTapAt,
      state.lastCommandAt,
      state.autoTap ? 1 : 0,
      state.contribution,
      state.processed,
      state.deposited,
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
    const insertStructure = db.prepare('INSERT INTO structures (player_id, structure, level) VALUES (?, ?, ?)');
    for (const structure of STRUCTURES) insertStructure.run(state.id, structure, state.structures[structure]);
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
  })();
}

export function createSession(db: Db, token: string, playerId: string, now: number): void {
  db.prepare('INSERT INTO sessions (token, player_id, created_at) VALUES (?, ?, ?)').run(token, playerId, now);
}

export function playerIdByToken(db: Db, token: string): string | null {
  const row = db.prepare('SELECT player_id FROM sessions WHERE token = ?').get(token) as { player_id: string } | undefined;
  return row?.player_id ?? null;
}
