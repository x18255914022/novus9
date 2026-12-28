import { Router } from 'express';
import type { AdminConfig } from './config';
import type { Db } from './db';
import { dayOf, readSyncState, runSync } from './ingest';
import { SEGMENT_LABELS, invalidateMetricsCache, readPlayerViews, type PlayerView, type SegmentId } from './metrics';
import { parseFilters, queryPlayers, selectPlayers, toCsv } from './queries';
import type { GameResponse, Upstream } from './upstream';
import type {
  FactionDetailResponse,
  FactionSummary,
  GameStateResponse,
  OverviewResponse,
  PlayerDetailResponse,
  PlayerRowResponse,
  PlayersResponse,
  SegmentsResponse,
  StatusResponse
} from '../src/types';

const DAY_MS = 86_400_000;

export interface ApiDeps {
  db: Db;
  config: AdminConfig;
  upstream: Upstream;
  now: () => number;
}

/** Состояние игры из зеркала: разобранный JSON, битый — как отсутствие состояния. */
function readGameState(db: Db): GameStateResponse | null {
  const row = db.prepare("SELECT value FROM game_state WHERE key = 'game'").get() as { value: string } | undefined;
  if (!row) return null;
  try {
    return JSON.parse(row.value) as GameStateResponse;
  } catch {
    return null;
  }
}

/**
 * Усилители игрока лежат в зеркале, но не входят в вид для метрик,
 * поэтому для карточки игрока читаем их прямо из базы.
 */
function readEnhancers(db: Db, playerId: string): { enhancerCount: number; enhancerPower: number } {
  const row = db.prepare('SELECT enhancer_count, enhancer_power FROM mirror_players WHERE id = ?').get(playerId) as
    | { enhancer_count: number; enhancer_power: number }
    | undefined;
  return { enhancerCount: row?.enhancer_count ?? 0, enhancerPower: row?.enhancer_power ?? 0 };
}

function toPlayerRow(view: PlayerView): PlayerRowResponse {
  return {
    id: view.id,
    name: view.name,
    platform: view.platform,
    faction: view.faction,
    createdAt: view.createdAt,
    lastActiveAt: view.lastActiveAt,
    drill: view.drill,
    radar: view.radar,
    totalMined: view.totalMined,
    totalStock: view.totalStock,
    rareMined: view.rareMined,
    processed: view.processed,
    deposited: view.deposited,
    contribution: view.contribution,
    dailyStreak: view.dailyStreak,
    ageDays: view.metrics.ageDays,
    daysSinceLastSeen: view.metrics.daysSinceLastSeen,
    activeDays30: view.metrics.activeDays30,
    drillPerDay: view.metrics.drillPerDay,
    minedPerDay: view.metrics.minedPerDay,
    depositedPerDay: view.metrics.depositedPerDay,
    progressIndex: view.metrics.progressIndex,
    churnRisk: view.metrics.churnRisk,
    segment: view.metrics.segment,
    estimated: view.metrics.estimated
  };
}

function countSegments(players: PlayerView[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const key of Object.keys(SEGMENT_LABELS)) counts[key] = 0;
  for (const view of players) counts[view.metrics.segment] = (counts[view.metrics.segment] ?? 0) + 1;
  return counts;
}

function factionSummaries(players: PlayerView[], game: GameStateResponse | null): FactionSummary[] {
  const names = game?.constants.factionNames ?? {};
  const ranking = new Map((game?.ranking ?? []).map((row) => [row.faction, row]));
  const states = new Map((game?.factions ?? []).map((row) => [row.id, row]));
  const ids = new Set<string>([...states.keys(), ...players.map((view) => view.faction)]);
  const summaries: FactionSummary[] = [];
  for (const id of ids) {
    const members = players.filter((view) => view.faction === id);
    const state = states.get(id);
    const place = ranking.get(id);
    const drills = new Map<number, number>();
    for (const view of members) drills.set(view.drill, (drills.get(view.drill) ?? 0) + 1);
    summaries.push({
      faction: id,
      name: names[id] ?? id,
      players: members.length,
      active1d: members.filter((view) => view.metrics.daysSinceLastSeen <= 1).length,
      active7d: members.filter((view) => view.metrics.daysSinceLastSeen <= 7).length,
      mined: members.reduce((sum, view) => sum + view.totalMined, 0),
      deposited: members.reduce((sum, view) => sum + view.deposited, 0),
      contribution: members.reduce((sum, view) => sum + view.contribution, 0),
      pot: state?.pot ?? 0,
      seasonScore: state?.seasonScore ?? 0,
      drill5: state?.drill5Count ?? 0,
      place: place?.place ?? null,
      multiplier: place?.multiplier ?? 1,
      drillDistribution: [...drills.entries()].map(([drill, count]) => ({ drill, count })).sort((a, b) => a.drill - b.drill)
    });
  }
  return summaries.sort((a, b) => b.contribution - a.contribution);
}

export function createApiRouter(deps: ApiDeps): Router {
  const router = Router();
  const { db, upstream } = deps;

  router.get('/status', (_req, res) => {
    const now = deps.now();
    const views = readPlayerViews(db, now);
    const payload: StatusResponse = {
      sync: readSyncState(db),
      historyDays: views.historyDays,
      estimated: views.historyDays < 30,
      segments: countSegments(views.players),
      game: readGameState(db)
    };
    res.json(payload);
  });

  router.post('/refresh', async (_req, res) => {
    const now = deps.now();
    const result = await runSync(db, upstream, now, { full: true });
    invalidateMetricsCache();
    // Признак полноты снимка: если цикл уже шёл, это вид того снимка, а не запрошенный.
    res.json({ sync: result.sync, full: result.full });
  });

  router.get('/overview', (req, res) => {
    const now = deps.now();
    const days = Math.min(365, Math.max(7, Number(req.query.days ?? 30) || 30));
    const views = readPlayerViews(db, now);
    const game = readGameState(db);
    const series = (
      db.prepare('SELECT * FROM daily_overview WHERE day >= ? ORDER BY day').all(dayOf(now) - days + 1) as Record<
        string,
        number
      >[]
    ).map((row) => ({
      day: Number(row.day),
      date: new Date(Number(row.day) * DAY_MS).toISOString().slice(0, 10),
      active: Number(row.active_1d),
      new: Number(row.new_players),
      mined: Number(row.mined),
      deposited: Number(row.deposited),
      contribution: Number(row.contribution),
      playersTotal: Number(row.players_total)
    }));
    const drills = new Map<number, number>();
    for (const view of views.players) drills.set(view.drill, (drills.get(view.drill) ?? 0) + 1);
    const segments = countSegments(views.players);
    const payload: OverviewResponse = {
      kpi: {
        playersTotal: views.players.length,
        active1d: views.players.filter((view) => view.metrics.daysSinceLastSeen <= 1).length,
        active7d: views.players.filter((view) => view.metrics.daysSinceLastSeen <= 7).length,
        newToday: views.players.filter((view) => view.metrics.ageDays === 0).length,
        dormant7d: segments.dormant_7d ?? 0,
        dormant30d: segments.dormant_30d ?? 0,
        highRisk: views.players.filter((view) => view.metrics.churnRisk >= 60).length
      },
      series,
      drillDistribution: [...drills.entries()].map(([drill, count]) => ({ drill, count })).sort((a, b) => a.drill - b.drill),
      funnel: [
        { step: 'Зарегистрированы', count: views.players.length },
        { step: 'Активны за сутки', count: views.players.filter((view) => view.metrics.daysSinceLastSeen <= 1).length },
        { step: 'Активны за 7 дней', count: views.players.filter((view) => view.metrics.daysSinceLastSeen <= 7).length },
        { step: 'Обычные', count: segments.regular ?? 0 },
        { step: 'Ушли 30+ дней', count: segments.dormant_30d ?? 0 }
      ],
      factions: factionSummaries(views.players, game)
    };
    res.json(payload);
  });

  router.get('/factions', (_req, res) => {
    const now = deps.now();
    const views = readPlayerViews(db, now);
    res.json({ factions: factionSummaries(views.players, readGameState(db)) });
  });

  router.get('/factions/:id', (req, res) => {
    const now = deps.now();
    const views = readPlayerViews(db, now);
    const game = readGameState(db);
    const summary = factionSummaries(views.players, game).find((item) => item.faction === req.params.id);
    if (!summary) {
      res.status(404).json({ error: 'faction not found' });
      return;
    }
    const members = views.players.filter((view) => view.faction === req.params.id);
    const timeline = (
      db
        .prepare('SELECT day, pot, season_score FROM daily_faction WHERE faction = ? ORDER BY day')
        .all(req.params.id) as { day: number; pot: number; season_score: number }[]
    ).map((row) => ({
      day: row.day,
      date: new Date(row.day * DAY_MS).toISOString().slice(0, 10),
      pot: row.pot,
      seasonScore: row.season_score
    }));
    const payload: FactionDetailResponse = {
      ...summary,
      topPlayers: [...members]
        .sort((a, b) => b.contribution - a.contribution)
        .slice(0, 20)
        .map((view) => ({
          id: view.id,
          name: view.name,
          contribution: view.contribution,
          deposited: view.deposited,
          drill: view.drill,
          segment: view.metrics.segment
        })),
      potTimeline: timeline
    };
    res.json(payload);
  });

  router.get('/players', (req, res) => {
    const now = deps.now();
    const views = readPlayerViews(db, now);
    const filters = parseFilters(req.query as Record<string, unknown>);
    const sort = typeof req.query.sort === 'string' ? req.query.sort : 'contribution';
    const dir = req.query.dir === 'asc' ? 'asc' : 'desc';
    const page = Number(req.query.page ?? 1) || 1;
    const pageSize = Number(req.query.pageSize ?? 50) || 50;
    const result = queryPlayers(views.players, filters, sort, dir, page, pageSize);
    const payload: PlayersResponse = {
      rows: result.rows.map(toPlayerRow),
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
      segments: countSegments(views.players),
      historyDays: views.historyDays,
      estimated: views.historyDays < 30
    };
    res.json(payload);
  });

  router.get('/players.csv', (req, res) => {
    const now = deps.now();
    const views = readPlayerViews(db, now);
    const filters = parseFilters(req.query as Record<string, unknown>);
    const sort = typeof req.query.sort === 'string' ? req.query.sort : 'contribution';
    const dir = req.query.dir === 'asc' ? 'asc' : 'desc';
    // Выгрузка отдаёт всю отфильтрованную выборку: пагинация списка не применяется.
    const rows = selectPlayers(views.players, filters, sort, dir);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="players.csv"');
    res.send(toCsv(rows));
  });

  router.get('/players/:id', (req, res) => {
    const now = deps.now();
    const views = readPlayerViews(db, now);
    const view = views.players.find((item) => item.id === req.params.id);
    if (!view) {
      res.status(404).json({ error: 'player not found' });
      return;
    }
    const game = readGameState(db);
    const faction = game?.factions.find((item) => item.id === view.faction);
    const daily = (
      db
        .prepare(
          `SELECT day, drill, total_mined, deposited, active FROM player_daily WHERE player_id = ? ORDER BY day`
        )
        .all(view.id) as { day: number; drill: number; total_mined: number; deposited: number; active: number }[]
    ).map((row) => ({
      day: row.day,
      date: new Date(row.day * DAY_MS).toISOString().slice(0, 10),
      drill: row.drill,
      mined: row.total_mined,
      deposited: row.deposited,
      active: row.active === 1
    }));
    const enhancers = readEnhancers(db, view.id);
    const payload: PlayerDetailResponse = {
      player: {
        ...toPlayerRow(view),
        pendingDrill: view.pendingDrill,
        storage: view.storage,
        reactor: view.reactor,
        comm: view.comm,
        teleport: view.teleport,
        processorAuto: view.processorAuto,
        processorSmelt: view.processorSmelt,
        dailyTaps: view.dailyTaps,
        dailyMined: view.dailyMined,
        dailyProcessed: view.dailyProcessed,
        dailyDeposited: view.dailyDeposited,
        logins30d: view.logins30d,
        minedByLevel: view.minedByLevel,
        stockByLevel: view.stockByLevel,
        weapons: view.weapons,
        enhancerCount: enhancers.enhancerCount,
        enhancerPower: enhancers.enhancerPower
      },
      daily,
      faction: faction
        ? {
            faction: faction.id,
            name: game?.constants.factionNames[faction.id] ?? faction.id,
            pot: faction.pot,
            seasonScore: faction.seasonScore
          }
        : null
    };
    res.json(payload);
  });

  router.get('/segments', (_req, res) => {
    const now = deps.now();
    const views = readPlayerViews(db, now);
    const counts = countSegments(views.players);
    const payload: SegmentsResponse = {
      segments: (Object.keys(SEGMENT_LABELS) as SegmentId[]).map((id) => ({
        id,
        label: SEGMENT_LABELS[id],
        count: counts[id] ?? 0
      }))
    };
    res.json(payload);
  });

  // Неизвестный путь внутри /api — это ошибка маршрута, а не экран SPA: отдаём JSON.
  router.use((_req, res) => {
    res.status(404).json({ error: 'not found' });
  });

  return router;
}
