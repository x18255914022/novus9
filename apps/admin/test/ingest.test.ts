import { describe, expect, it, vi } from 'vitest';
import { openDb } from '../server/db';
import { dayOf, readSyncState, recordDaily, recomputeDailyAggregates, runSync, upsertPlayers } from '../server/ingest';
import { GameApiError, type AdminPlayerRow, type GameResponse, type Upstream } from '../server/upstream';

const NOW = Date.UTC(2026, 0, 15, 12);
const DAY = 86_400_000;

function row(overrides: Partial<AdminPlayerRow> = {}): AdminPlayerRow {
  return {
    id: 'p1',
    name: 'Игрок',
    platform: 'tg',
    faction: 'crystal',
    createdAt: NOW - 10 * DAY,
    lastActiveAt: NOW,
    drill: 2,
    pendingDrill: 0,
    radar: 1,
    processorAuto: 1,
    processorSmelt: 1,
    storage: 1,
    reactor: 1,
    comm: 1,
    teleport: 1,
    totalMined: 1000,
    totalStock: 100,
    rareMined: 10,
    minedByLevel: { '1': 600, '2': 400 },
    stockByLevel: { '1': 100 },
    processed: 300,
    deposited: 200,
    contribution: 50,
    dailyStreak: 3,
    dailyDay: dayOf(NOW),
    dailyTaps: 120,
    dailyMined: 500,
    dailyProcessed: 40,
    dailyDeposited: 30,
    dailyCommands: 1,
    enhancerCount: 2,
    enhancerPower: 4,
    weapons: ['crystal-cutter'],
    logins30d: 5,
    ...overrides
  };
}

describe('ингест', () => {
  it('раскладывает игроков в зеркало', () => {
    const db = openDb(':memory:');
    expect(upsertPlayers(db, [row()], NOW)).toBe(1);
    const stored = db.prepare('SELECT * FROM mirror_players WHERE id = ?').get('p1') as any;
    expect(stored.name).toBe('Игрок');
    expect(stored.total_mined).toBe(1000);
    expect(JSON.parse(stored.mined_by_level)).toEqual({ '1': 600, '2': 400 });
  });

  it('повторный снапшот обновляет строку, а не плодит новые', () => {
    const db = openDb(':memory:');
    upsertPlayers(db, [row()], NOW);
    upsertPlayers(db, [row({ drill: 3, totalMined: 1500 })], NOW + 1000);
    const count = db.prepare('SELECT COUNT(*) AS n FROM mirror_players').get() as { n: number };
    expect(count.n).toBe(1);
    const stored = db.prepare('SELECT drill, total_mined FROM mirror_players WHERE id = ?').get('p1') as any;
    expect(stored.drill).toBe(3);
    expect(stored.total_mined).toBe(1500);
  });

  it('дневной срез пишется за день последней активности', () => {
    const db = openDb(':memory:');
    const yesterday = NOW - DAY;
    recordDaily(db, [row({ lastActiveAt: yesterday })], NOW);
    const stored = db.prepare('SELECT * FROM player_daily WHERE player_id = ?').get('p1') as any;
    expect(stored.day).toBe(dayOf(yesterday));
    expect(stored.active).toBe(1);
    expect(stored.baseline).toBe(1);
  });

  it('вторая запись того же дня перезаписывает срез без duplicate', () => {
    const db = openDb(':memory:');
    recordDaily(db, [row({ drill: 2 })], NOW);
    recordDaily(db, [row({ drill: 4, totalMined: 2000 })], NOW + 1000);
    const rows = db.prepare('SELECT * FROM player_daily WHERE player_id = ?').all('p1') as any[];
    expect(rows).toHaveLength(1);
    expect(rows[0].drill).toBe(4);
    expect(rows[0].baseline).toBe(0);
  });

  it('агрегаты за день считают активность и дельты', () => {
    const db = openDb(':memory:');
    upsertPlayers(db, [row({ id: 'p1', lastActiveAt: NOW, totalMined: 1000, deposited: 200 })], NOW);
    recordDaily(db, [row({ id: 'p1', lastActiveAt: NOW, totalMined: 1000, deposited: 200 })], NOW);
    // Первая строка игрока — базовая, дельта за день не считается.
    recomputeDailyAggregates(db, dayOf(NOW));
    const overview = db.prepare('SELECT * FROM daily_overview WHERE day = ?').get(dayOf(NOW)) as any;
    expect(overview.active_1d).toBe(1);
    expect(overview.players_total).toBe(1);
    expect(overview.mined).toBe(0);
    const faction = db.prepare('SELECT * FROM daily_faction WHERE day = ? AND faction = ?').get(dayOf(NOW), 'crystal') as any;
    expect(faction.active).toBe(1);
  });
});

const GAME: GameResponse = {
  serverTime: NOW,
  season: { state: 'active', startedAt: NOW - DAY, endedAt: null },
  ranking: [],
  factions: [{ id: 'crystal', pot: 100, seasonScore: 10, drill5Count: 2, scoreReachedAt: NOW }],
  chipwars: [],
  constants: { factionNames: { crystal: 'Империя Акретия' }, quotaByLevel: {}, maxDrillLevel: 5 }
};

/**
 * Состояние игры с двумя фракциями: у «vortex» нет игроков в зеркале,
 * но у неё есть свой котёл — как в боевой игре.
 */
const GAME_TWO_FACTIONS: GameResponse = {
  ...GAME,
  factions: [
    { id: 'crystal', pot: 100, seasonScore: 10, drill5Count: 2, scoreReachedAt: NOW },
    { id: 'vortex', pot: 700, seasonScore: 30, drill5Count: 1, scoreReachedAt: NOW }
  ]
};

/** Состояние игры с заданным котлом: остальные поля — как в фикстуре GAME. */
function gameWithPot(pot: number): GameResponse {
  return { ...GAME, factions: [{ id: 'crystal', pot, seasonScore: 10, drill5Count: 2, scoreReachedAt: NOW }] };
}

/**
 * Поддельный upstream: отдаёт игроков постранично, по pageSize строк на страницу.
 * Состояние игры можно подменить — так проверяется запись остатков фракции.
 */
function fakeUpstream(
  players: AdminPlayerRow[],
  pageSize: number,
  total = players.length,
  game: GameResponse = GAME
): Upstream {
  return {
    game: async () => game,
    snapshot: async (_since, _until, _limit, offset = 0) => ({
      serverTime: NOW,
      since: null,
      total,
      players: players.slice(offset, offset + pageSize)
    })
  };
}

/** Поддельный upstream, который падает на снимке игроков. */
function failingUpstream(message: string): Upstream {
  return {
    game: async () => GAME,
    snapshot: async () => {
      throw new Error(message);
    }
  };
}

describe('синхронизация', () => {
  it('readSyncState: пустая ошибка — null, текст ошибки как есть', () => {
    const db = openDb(':memory:');
    db.prepare('INSERT INTO sync_state (key, value) VALUES (?, ?)').run('lastError', '');
    expect(readSyncState(db).lastError).toBeNull();
    db.prepare(
      'INSERT INTO sync_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    ).run('lastError', 'сбой связи с игровым сервером');
    expect(readSyncState(db).lastError).toBe('сбой связи с игровым сервером');
  });

  it('runSync: две страницы снапшота раскладываются в зеркало, lastSyncAt = until', async () => {
    const db = openDb(':memory:');
    // total сервера отстаёт от отданных строк (окно сдвигается под обходом) —
    // обход не должен останавливаться на этом счётчике.
    const upstream = fakeUpstream([row({ id: 'p1' }), row({ id: 'p2' }), row({ id: 'p3' })], 2, 2);
    const state = await runSync(db, upstream, NOW);
    const stored = db.prepare('SELECT id FROM mirror_players ORDER BY id').all() as { id: string }[];
    expect(stored.map((item) => item.id)).toEqual(['p1', 'p2', 'p3']);
    expect(state.sync.lastSyncAt).toBe(NOW);
    expect(state.sync.lastFullSyncAt).toBe(NOW);
    expect(state.sync.lastError).toBeNull();
  });

  it('runSync: players в состоянии — число игроков зеркала, а не total окна', async () => {
    const db = openDb(':memory:');
    // Сервер обещает больше игроков, чем отдаёт: обход повторяется с нуля,
    // а в состояние попадает число строк зеркала.
    const upstream = fakeUpstream([row({ id: 'p1' }), row({ id: 'p2' })], 2, 9);
    const state = await runSync(db, upstream, NOW);
    const count = db.prepare('SELECT COUNT(*) AS n FROM mirror_players').get() as { n: number };
    expect(count.n).toBe(2);
    expect(state.sync.players).toBe(2);
  });

  it('runSync: остатки фракции берутся из состояния игры', async () => {
    const db = openDb(':memory:');
    await runSync(db, fakeUpstream([row({ id: 'p1' })], 2), NOW);
    const faction = db
      .prepare('SELECT * FROM daily_faction WHERE day = ? AND faction = ?')
      .get(dayOf(NOW), 'crystal') as any;
    expect(faction.pot).toBe(100);
    expect(faction.season_score).toBe(10);
    expect(faction.drill5).toBe(2);
  });

  it('runSync: изменившийся котёл обновляет остаток фракции', async () => {
    const db = openDb(':memory:');
    await runSync(db, fakeUpstream([row({ id: 'p1' })], 2), NOW);
    await runSync(db, fakeUpstream([row({ id: 'p1' })], 2, 1, gameWithPot(250)), NOW + 1000);
    const faction = db
      .prepare('SELECT * FROM daily_faction WHERE day = ? AND faction = ?')
      .get(dayOf(NOW), 'crystal') as any;
    expect(faction.pot).toBe(250);
  });

  it('runSync: фракции нет в состоянии игры — прежний остаток сохраняется', async () => {
    const db = openDb(':memory:');
    await runSync(db, fakeUpstream([row({ id: 'p1' })], 2), NOW);
    // В состоянии игры фракции нет: прежнее значение строки не затирается нулём.
    await runSync(db, fakeUpstream([row({ id: 'p1' })], 2, 1, { ...GAME, factions: [] }), NOW + 1000);
    const faction = db
      .prepare('SELECT * FROM daily_faction WHERE day = ? AND faction = ?')
      .get(dayOf(NOW), 'crystal') as any;
    expect(faction.pot).toBe(100);
    expect(faction.season_score).toBe(10);
    expect(faction.drill5).toBe(2);
  });

  it('runSync: фракция из состояния игры без игроков в зеркале получает строку истории', async () => {
    const db = openDb(':memory:');
    // В зеркале только «crystal», а в состоянии игры есть ещё и «vortex» с котлом.
    await runSync(db, fakeUpstream([row({ id: 'p1' })], 2, 1, GAME_TWO_FACTIONS), NOW);
    const faction = db
      .prepare('SELECT * FROM daily_faction WHERE day = ? AND faction = ?')
      .get(dayOf(NOW), 'vortex') as any;
    expect(faction).toBeTruthy();
    // Потоковые агрегаты нулевые: игроков этой фракции в зеркале нет.
    expect(faction.players).toBe(0);
    expect(faction.active).toBe(0);
    expect(faction.mined).toBe(0);
    expect(faction.deposited).toBe(0);
    expect(faction.contribution).toBe(0);
    // Остатки — из состояния игры.
    expect(faction.pot).toBe(700);
    expect(faction.season_score).toBe(30);
    expect(faction.drill5).toBe(1);
  });

  it('recomputeDailyAggregates: пересчёт за прошлый день не берёт остатки из состояния игры', () => {
    const db = openDb(':memory:');
    upsertPlayers(db, [row({ id: 'p1' })], NOW);
    recomputeDailyAggregates(db, dayOf(NOW), GAME, NOW);
    const today = db.prepare('SELECT * FROM daily_faction WHERE day = ? AND faction = ?').get(dayOf(NOW), 'crystal') as any;
    expect(today.pot).toBe(100);
    // Пересчёт за вчера: сегодняшний котёл в прошлую строку не попадает.
    recomputeDailyAggregates(db, dayOf(NOW) - 1, GAME, NOW);
    const yesterday = db
      .prepare('SELECT * FROM daily_faction WHERE day = ? AND faction = ?')
      .get(dayOf(NOW) - 1, 'crystal') as any;
    expect(yesterday.pot).toBe(0);
    expect(yesterday.season_score).toBe(0);
    expect(yesterday.players).toBe(1);
  });

  it('recomputeDailyAggregates: без now остатки остаются прежними', () => {
    const db = openDb(':memory:');
    upsertPlayers(db, [row({ id: 'p1' })], NOW);
    recomputeDailyAggregates(db, dayOf(NOW), GAME, NOW);
    // Пересчёт без времени: состояние игры не даёт права переписать остатки.
    // Состояние игры отличается от записанного (котёл 250 вместо 100), иначе проверка
    // не различала бы перезапись остатков и сохранение прежних значений.
    recomputeDailyAggregates(db, dayOf(NOW), gameWithPot(250));
    const today = db.prepare('SELECT * FROM daily_faction WHERE day = ? AND faction = ?').get(dayOf(NOW), 'crystal') as any;
    expect(today.pot).toBe(100);
    expect(today.season_score).toBe(10);
    expect(today.drill5).toBe(2);
  });

  it('runSync: ошибка upstream не выходит наружу и не сдвигает lastSyncAt', async () => {
    const db = openDb(':memory:');
    await runSync(db, fakeUpstream([row({ id: 'p1' })], 2), NOW);
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const failed = await runSync(db, failingUpstream('fetch failed'), NOW + 1000);
      // В интерфейс уходит русский текст, а не системное сообщение Node.
      expect(failed.sync.lastError).toBe('причина сбоя неизвестна');
      expect(failed.sync.lastErrorAt).toBe(NOW + 1000);
      expect(failed.sync.lastSyncAt).toBe(NOW);
      // Техническая причина остаётся в логе сервера.
      expect(log).toHaveBeenCalled();
      expect(String(log.mock.calls[0]?.[1])).toContain('fetch failed');
    } finally {
      log.mockRestore();
    }
  });

  it('runSync: обрыв связи даёт русскую формулировку ошибки', async () => {
    const db = openDb(':memory:');
    const upstream: Upstream = {
      game: async () => {
        throw new TypeError('fetch failed');
      },
      snapshot: async () => ({ serverTime: NOW, since: null, total: 0, players: [] })
    };
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const failed = await runSync(db, upstream, NOW);
      expect(failed.sync.lastError).toBe('игровой сервер не отвечает');
    } finally {
      log.mockRestore();
    }
  });

  it('runSync: ошибка ответа игрового сервера называет его код', async () => {
    const db = openDb(':memory:');
    const upstream: Upstream = {
      game: async () => {
        throw new GameApiError(503, 'admin token not configured');
      },
      snapshot: async () => ({ serverTime: NOW, since: null, total: 0, players: [] })
    };
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const failed = await runSync(db, upstream, NOW);
      expect(failed.sync.lastError).toBe('игровой сервер ответил кодом 503');
    } finally {
      log.mockRestore();
    }
  });

  it('runSync: первый снимок полный, следующий — инкрементальный', async () => {
    const db = openDb(':memory:');
    const first = await runSync(db, fakeUpstream([row({ id: 'p1' })], 2), NOW);
    expect(first.full).toBe(true);
    // Полный снимок делали только что: следующий цикл идёт по окну.
    const second = await runSync(db, fakeUpstream([row({ id: 'p1' })], 2), NOW + 1000);
    expect(second.full).toBe(false);
    // Явный запрос полного снимка — снова полный.
    const third = await runSync(db, fakeUpstream([row({ id: 'p1' })], 2), NOW + 2000, { full: true });
    expect(third.full).toBe(true);
  });
});
