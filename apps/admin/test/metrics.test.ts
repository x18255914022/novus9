import { describe, expect, it } from 'vitest';
import { openDb, type Db } from '../server/db';
import { dayOf } from '../server/ingest';
import { computeMetrics, invalidateMetricsCache, readPlayerViews } from '../server/metrics';

const NOW = Date.UTC(2026, 0, 31, 12);
const DAY = 86_400_000;

interface Seed {
  id: string;
  faction?: string;
  createdAt?: number;
  lastActiveAt?: number;
  drill?: number;
  totalMined?: number;
  deposited?: number;
  contribution?: number;
  logins30d?: number;
}

function seed(db: Db, player: Seed): void {
  const createdAt = player.createdAt ?? NOW - 40 * DAY;
  const lastActiveAt = player.lastActiveAt ?? NOW;
  db.prepare(
    `INSERT INTO mirror_players (
       id, name, platform, faction, created_at, last_active_at, drill, pending_drill, radar,
       processor_auto, processor_smelt, storage, reactor, comm, teleport,
       total_mined, total_stock, rare_mined, mined_by_level, stock_by_level,
       processed, deposited, contribution, daily_streak, daily_day, daily_taps, daily_mined,
       daily_processed, daily_deposited, daily_commands, enhancer_count, enhancer_power, weapons, logins_30d, synced_at
     ) VALUES (?, ?, 'tg', ?, ?, ?, ?, 0, 1, 1, 1, 1, 1, 1, 1, ?, 0, 0, '{}', '{}', 0, ?, ?, 0, ?, 0, 0, 0, 0, 0, 0, 0, '[]', ?, ?)`
  ).run(
    player.id,
    `Игрок ${player.id}`,
    player.faction ?? 'crystal',
    createdAt,
    lastActiveAt,
    player.drill ?? 2,
    player.totalMined ?? 0,
    player.deposited ?? 0,
    player.contribution ?? 0,
    dayOf(NOW),
    player.logins30d ?? 0,
    NOW
  );
}

function seedDaily(db: Db, player: Seed, daysAgo: number, drill: number, mined: number, deposited: number): void {
  db.prepare(
    `INSERT INTO player_daily (player_id, day, drill, total_mined, processed, deposited, contribution, active, baseline, last_active_at)
     VALUES (?, ?, ?, ?, 0, ?, 0, 1, 0, ?)`
  ).run(player.id, dayOf(NOW) - daysAgo, drill, mined, deposited, NOW - daysAgo * DAY);
}

function setHistory(db: Db, days: number): void {
  db.prepare('INSERT OR REPLACE INTO sync_state (key, value) VALUES (?, ?)').run('historySince', String(dayOf(NOW) - days));
}

describe('метрики', () => {
  it('считает возраст и давность последнего захода', () => {
    const db = openDb(':memory:');
    seed(db, { id: 'p1', createdAt: NOW - 40 * DAY, lastActiveAt: NOW - 3 * DAY });
    const { players } = computeMetrics(db, NOW);
    expect(players[0].metrics.ageDays).toBe(40);
    expect(players[0].metrics.daysSinceLastSeen).toBe(3);
  });

  it('считает активные дни по дневным срезам', () => {
    const db = openDb(':memory:');
    setHistory(db, 40);
    seed(db, { id: 'p1' });
    seedDaily(db, { id: 'p1' }, 2, 2, 100, 10);
    seedDaily(db, { id: 'p1' }, 5, 1, 50, 5);
    const { players } = computeMetrics(db, NOW);
    expect(players[0].metrics.activeDays30).toBe(2);
  });

  it('скорость прогресса считается по дельте за окно', () => {
    const db = openDb(':memory:');
    setHistory(db, 40);
    // Итоги зеркала совпадают с последним срезом окна: дельта считается от первого среза.
    seed(db, { id: 'p1', drill: 5, totalMined: 300, deposited: 40 });
    seedDaily(db, { id: 'p1' }, 10, 3, 100, 10);
    seedDaily(db, { id: 'p1' }, 2, 5, 300, 40);
    const { players } = computeMetrics(db, NOW);
    expect(players[0].metrics.drillPerDay).toBe(1);
    expect(players[0].metrics.minedPerDay).toBe(100);
  });

  it('показывает оценку, пока истории меньше окна', () => {
    const db = openDb(':memory:');
    setHistory(db, 2);
    seed(db, { id: 'p1', drill: 4, createdAt: NOW - 4 * DAY });
    const { players } = computeMetrics(db, NOW);
    expect(players[0].metrics.estimated).toBe(true);
    expect(players[0].metrics.drillPerDay).toBe(1);
  });

  it('неактивного игрока относит к dormant_30d', () => {
    const db = openDb(':memory:');
    setHistory(db, 40);
    seed(db, { id: 'p1', lastActiveAt: NOW - 31 * DAY });
    const { players } = computeMetrics(db, NOW);
    expect(players[0].metrics.segment).toBe('dormant_30d');
    expect(players[0].metrics.activeDays30).toBe(0);
  });

  it('давно играющего, но редко заходящего относит к veteran_slow', () => {
    const db = openDb(':memory:');
    setHistory(db, 40);
    // Перцентиль прогресса считается внутри когорты: одиночный игрок всегда медиана,
    // поэтому рядом нужны игроки с более быстрым прогрессом.
    seed(db, { id: 'p1', createdAt: NOW - 60 * DAY, lastActiveAt: NOW - 8 * DAY, drill: 1 });
    for (let i = 0; i < 11; i++) {
      seed(db, { id: `peer-${i}`, createdAt: NOW - 60 * DAY, lastActiveAt: NOW, drill: 5, totalMined: 600, deposited: 80 });
      seedDaily(db, { id: `peer-${i}` }, 10, 3, 300, 40);
      seedDaily(db, { id: `peer-${i}` }, 2, 9, 600, 80);
    }
    const { players } = computeMetrics(db, NOW);
    const veteran = players.find((player) => player.id === 'p1')!.metrics;
    expect(veteran.segment).toBe('veteran_slow');
  });

  it('progressIndex выше у быстрого игрока внутри когорты', () => {
    const db = openDb(':memory:');
    setHistory(db, 40);
    for (let i = 0; i < 12; i++) {
      seed(db, { id: `slow-${i}`, createdAt: NOW - 60 * DAY, lastActiveAt: NOW - 9 * DAY, drill: 1 });
      seed(db, { id: `fast-${i}`, createdAt: NOW - 60 * DAY, lastActiveAt: NOW, drill: 5 });
    }
    const { players } = computeMetrics(db, NOW);
    const slow = players.find((player) => player.id === 'slow-0')!.metrics;
    const fast = players.find((player) => player.id === 'fast-0')!.metrics;
    expect(fast.progressIndex).toBeGreaterThan(slow.progressIndex);
    expect(slow.progressIndex).toBeLessThan(50);
  });

  it('churnRisk растёт у давно не заходившего игрока', () => {
    const db = openDb(':memory:');
    setHistory(db, 40);
    seed(db, { id: 'fresh', lastActiveAt: NOW });
    seed(db, { id: 'gone', createdAt: NOW - 60 * DAY, lastActiveAt: NOW - 20 * DAY });
    const { players } = computeMetrics(db, NOW);
    const fresh = players.find((player) => player.id === 'fresh')!.metrics;
    const gone = players.find((player) => player.id === 'gone')!.metrics;
    expect(gone.churnRisk).toBeGreaterThan(fresh.churnRisk);
  });
});

describe('кэш метрик', () => {
  it('readPlayerViews отдаёт кэш, а после сброса считает заново', () => {
    invalidateMetricsCache();
    const db = openDb(':memory:');
    setHistory(db, 40);
    seed(db, { id: 'p1' });
    const first = readPlayerViews(db, NOW);
    expect(first.players).toHaveLength(1);
    // Зеркало изменилось, но кэш ещё жив — ответ прежний.
    seed(db, { id: 'p2' });
    const cached = readPlayerViews(db, NOW);
    expect(cached.players).toHaveLength(1);
    // Сброс кэша после синхронизации — метрики пересчитаны.
    invalidateMetricsCache();
    const fresh = readPlayerViews(db, NOW);
    expect(fresh.players).toHaveLength(2);
    invalidateMetricsCache();
  });

  it('кэш привязан к базе: чужая база не отдаёт чужих игроков', () => {
    invalidateMetricsCache();
    const db1 = openDb(':memory:');
    const db2 = openDb(':memory:');
    seed(db1, { id: 'p1' });
    seed(db2, { id: 'p2' });
    seed(db2, { id: 'p3' });
    const first = readPlayerViews(db1, NOW);
    expect(first.players.map((player) => player.id).sort()).toEqual(['p1']);
    // Без сброса кэша вторая база отдаёт своих игроков, а не игроков первой.
    const second = readPlayerViews(db2, NOW);
    expect(second.players.map((player) => player.id).sort()).toEqual(['p2', 'p3']);
    invalidateMetricsCache();
  });

  it('кэш истекает через минуту', () => {
    invalidateMetricsCache();
    const db = openDb(':memory:');
    seed(db, { id: 'p1' });
    readPlayerViews(db, NOW);
    seed(db, { id: 'p2' });
    const expired = readPlayerViews(db, NOW + 61_000);
    expect(expired.players).toHaveLength(2);
    invalidateMetricsCache();
  });
});
