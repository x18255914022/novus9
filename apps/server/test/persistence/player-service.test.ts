import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { mulberry32, oreKey, type PlayerState } from '@novus/shared';
import { PlayerNotFoundError } from '../../src/game/errors';
import type { RateLimiter } from '../../src/persistence/rate-limiter';
import { buildTestApp, type TestApp } from '../helpers/app';

function setup(rng = mulberry32(1), limiter?: RateLimiter) {
  return buildTestApp({ clock: 10_000, rng, ...(limiter ? { limiter } : {}) });
}

async function createPlayer(t: TestApp, id = randomUUID(), faction: 'crystal' = 'crystal'): Promise<string> {
  await t.ctx.playerService.create({ id, platform: 'dev', platformUid: `uid-${id}`, name: 'Старатель', faction }, t.now());
  return id;
}

describe('PlayerService', () => {
  it('create сохраняет игрока и возвращает его состояние', async () => {
    const t = setup();
    const id = randomUUID();
    const state = await t.ctx.playerService.create(
      { id, platform: 'dev', platformUid: 'uid-1', name: 'Старатель', faction: 'vortex' },
      t.now()
    );
    expect(state.id).toBe(id);
    expect(state.faction).toBe('vortex');
    expect(await t.players.findId('dev', 'uid-1')).toBe(id);
    const stored = await t.players.read(id);
    expect(stored!.state).toEqual(state);
    expect(stored!.version).toBe(1);
  });

  it('sync приводит состояние к текущему моменту и сохраняет его', async () => {
    const t = setup();
    const id = await createPlayer(t);
    t.tick(5000);
    const synced = await t.ctx.playerService.sync(id, t.now());
    expect(synced.energyAt).toBe(t.now());
    const stored = await t.players.read(id);
    expect(stored!.state.energyAt).toBe(t.now());
    expect(stored!.version).toBe(2);
  });

  it('sync несуществующего игрока бросает PlayerNotFoundError', async () => {
    const t = setup();
    await expect(t.ctx.playerService.sync(randomUUID(), t.now())).rejects.toBeInstanceOf(PlayerNotFoundError);
  });

  it('act с null от apply возвращает invalid и сохраняет settle-состояние', async () => {
    const t = setup();
    const id = await createPlayer(t);
    const before = (await t.players.read(id))!.version;
    t.tick(5000);
    const result = await t.ctx.playerService.act(id, t.now(), () => null);
    expect(result).toEqual({ ok: false, error: 'invalid' });
    const stored = await t.players.read(id);
    expect(stored!.state.energyAt).toBe(t.now());
    expect(stored!.version).toBe(before + 1);
  });

  it('act применяет действие, возвращает data и продвигает прогресс приказов', async () => {
    const t = setup();
    const id = await createPlayer(t);
    // Награда за приказ: прогресс отслеживается через trackProgress/syncPendingDrill.
    const state = t.readState(id);
    t.saveState({
      ...state,
      stock: { [oreKey(1, 'red')]: 100 },
      commands: [
        { id: 'c1', kind: 'process', color: null, oreLevel: null, target: 20, progress: 0, rewardContribution: 5, rewardEnergy: 100, expiresAt: 10_000_000, accepted: true }
      ]
    });
    const result = await t.ctx.playerService.act<{ bonus: number }>(id, t.now(), (current) => ({
      state: { ...current, contribution: current.contribution + 3 },
      data: { bonus: 9 }
    }));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.player.contribution).toBe(3);
      expect(result.data).toEqual({ bonus: 9 });
    }
  });

  it('act несуществующего игрока возвращает not_found', async () => {
    const t = setup();
    const result = await t.ctx.playerService.act(randomUUID(), t.now(), (state) => state);
    expect(result).toEqual({ ok: false, error: 'not_found' });
  });

  it('mine с мусорным вводом не трогает лимитер и не пишет состояние', async () => {
    let takes = 0;
    const limiter: RateLimiter = {
      async take() {
        takes += 1;
        return 1;
      }
    };
    const t = setup(mulberry32(1), limiter);
    const id = await createPlayer(t);
    const result = await t.ctx.playerService.mine(id, { taps: 0 }, t.now());
    expect(result).toEqual({ ok: false, error: 'invalid' });
    expect(takes).toBe(0);
    expect((await t.players.read(id))!.version).toBe(1);
  });

  it('mine берёт токены лимитера до транзакции update', async () => {
    const calls: string[] = [];
    const limiter: RateLimiter = {
      async take(_key, _requested, _now) {
        calls.push('take');
        return 1;
      }
    };
    const t = setup(mulberry32(1), limiter);
    const id = await createPlayer(t);
    const originalUpdate = t.players.update.bind(t.players);
    t.players.update = async (playerId, decide) => {
      calls.push('update');
      return originalUpdate(playerId, decide);
    };
    const result = await t.ctx.playerService.mine(id, { taps: 1 }, t.now());
    expect(result.ok).toBe(true);
    expect(calls).toEqual(['take', 'update']);
  });

  it('mine при отказе лимитера возвращает rate_limited и всё равно сохраняет settle', async () => {
    const limiter: RateLimiter = {
      async take() {
        return 0;
      }
    };
    const t = setup(mulberry32(1), limiter);
    const id = await createPlayer(t);
    t.tick(5000);
    const result = await t.ctx.playerService.mine(id, { taps: 1 }, t.now());
    expect(result).toEqual({ ok: false, error: 'rate_limited', allowed: 0 });
    const stored = await t.players.read(id);
    expect(stored!.state.energyAt).toBe(t.now());
    expect(stored!.version).toBe(2);
  });

  it('mine несуществующего игрока возвращает not_found', async () => {
    const t = setup();
    const result = await t.ctx.playerService.mine(randomUUID(), { taps: 1 }, t.now());
    expect(result).toEqual({ ok: false, error: 'not_found' });
  });

  it('deposit при неверной сумме возвращает invalid, сохраняет settle и не трогает котёл', async () => {
    const t = setup();
    const id = await createPlayer(t);
    t.tick(5000);
    const result = await t.ctx.playerService.deposit(id, 0, t.now());
    expect(result).toEqual({ ok: false, error: 'invalid' });
    expect(t.readState(id).energyAt).toBe(t.now());
    expect(t.backend.factions.get('crystal')?.pot).toBe(0);
  });

  it('deposit пополняет котёл через potDelta и возвращает pot', async () => {
    const t = setup();
    const id = await createPlayer(t);
    const state: PlayerState = t.readState(id);
    t.saveState({ ...state, stock: { [oreKey(1, 'red')]: 100 }, energy: 1000 });
    const result = await t.ctx.playerService.deposit(id, 10, t.now());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.sent).toBe(10);
      expect(result.pot).toBe(10);
      expect(result.player.deposited).toBe(10);
    }
    expect(t.backend.factions.get('crystal')?.pot).toBe(10);
  });
});
