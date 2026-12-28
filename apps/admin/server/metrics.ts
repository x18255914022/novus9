import type { Db } from './db';
import { dayOf } from './ingest';

const DAY_MS = 86_400_000;
const WINDOW_DAYS = 30;
const COHORT_MIN = 10;

export type SegmentId =
  | 'new'
  | 'veteran_slow'
  | 'slow_progress'
  | 'dormant_30d'
  | 'dormant_7d'
  | 'at_risk'
  | 'active'
  | 'regular';

export const SEGMENT_LABELS: Record<SegmentId, string> = {
  new: 'Новичок',
  veteran_slow: 'Давно играет, редко заходит',
  slow_progress: 'Медленный прогресс',
  dormant_30d: 'Не заходил 30+ дней',
  dormant_7d: 'Не заходил 7+ дней',
  at_risk: 'Риск оттока',
  active: 'Активный',
  regular: 'Обычный'
};

export interface PlayerMetrics {
  ageDays: number;
  daysSinceLastSeen: number;
  activeDays30: number;
  drillPerDay: number;
  minedPerDay: number;
  depositedPerDay: number;
  progressIndex: number;
  churnRisk: number;
  segment: SegmentId;
  /** Метрики скорости посчитаны по неполному окну — это оценка, а не точные данные. */
  estimated: boolean;
}

export interface PlayerView {
  id: string;
  name: string;
  platform: string;
  faction: string;
  createdAt: number;
  lastActiveAt: number;
  drill: number;
  pendingDrill: number;
  radar: number;
  processorAuto: number;
  processorSmelt: number;
  storage: number;
  reactor: number;
  comm: number;
  teleport: number;
  totalMined: number;
  totalStock: number;
  rareMined: number;
  processed: number;
  deposited: number;
  contribution: number;
  dailyStreak: number;
  dailyTaps: number;
  dailyMined: number;
  dailyProcessed: number;
  dailyDeposited: number;
  logins30d: number;
  minedByLevel: Record<string, number>;
  stockByLevel: Record<string, number>;
  weapons: string[];
  metrics: PlayerMetrics;
}

interface MirrorRow {
  id: string;
  name: string;
  platform: string;
  faction: string;
  created_at: number;
  last_active_at: number;
  drill: number;
  pending_drill: number;
  radar: number;
  processor_auto: number;
  processor_smelt: number;
  storage: number;
  reactor: number;
  comm: number;
  teleport: number;
  total_mined: number;
  total_stock: number;
  rare_mined: number;
  processed: number;
  deposited: number;
  contribution: number;
  daily_streak: number;
  daily_taps: number;
  daily_mined: number;
  daily_processed: number;
  daily_deposited: number;
  logins_30d: number;
  mined_by_level: string;
  stock_by_level: string;
  weapons: string;
}

interface DailyRow {
  player_id: string;
  day: number;
  drill: number;
  total_mined: number;
  deposited: number;
  active: number;
  baseline: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function ageBucket(ageDays: number): number {
  if (ageDays <= 3) return 0;
  if (ageDays <= 14) return 1;
  if (ageDays <= 60) return 2;
  return 3;
}

/** Перцентиль значения в отсортированном массиве: доля значений не больше заданного. */
function percentileRank(sorted: number[], value: number): number {
  const n = sorted.length;
  if (n === 0) return 50;
  let low = 0;
  let high = n;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (sorted[mid] < value) low = mid + 1;
    else high = mid;
  }
  const lower = low;
  let equal = 0;
  while (low + equal < n && sorted[low + equal] === value) equal += 1;
  return ((lower + equal / 2) / n) * 100;
}

function segmentOf(metrics: Omit<PlayerMetrics, 'segment'>): SegmentId {
  if (metrics.ageDays <= 3) return 'new';
  if (metrics.ageDays >= 14 && metrics.daysSinceLastSeen >= 7 && metrics.progressIndex < 30) return 'veteran_slow';
  if (metrics.ageDays >= 7 && metrics.progressIndex < 25) return 'slow_progress';
  if (metrics.daysSinceLastSeen >= 30) return 'dormant_30d';
  if (metrics.daysSinceLastSeen >= 7) return 'dormant_7d';
  if (metrics.churnRisk >= 60) return 'at_risk';
  if (metrics.daysSinceLastSeen <= 1) return 'active';
  return 'regular';
}

/** Пересчитывает метрики всех игроков зеркала. */
export function computeMetrics(db: Db, now: number): { players: PlayerView[]; historyDays: number } {
  const rows = db.prepare('SELECT * FROM mirror_players').all() as MirrorRow[];
  const historyRow = db.prepare("SELECT value FROM sync_state WHERE key = 'historySince'").get() as
    | { value: string }
    | undefined;
  const historySince = historyRow ? Number(historyRow.value) : null;
  const historyDays = historySince === null ? 0 : Math.max(0, dayOf(now) - historySince);

  const windowStart = dayOf(now) - WINDOW_DAYS + 1;
  const daily = db
    .prepare(
      `SELECT player_id, day, drill, total_mined, deposited, active, baseline
       FROM player_daily WHERE day >= ? ORDER BY player_id, day`
    )
    .all(windowStart) as DailyRow[];

  const byPlayer = new Map<string, DailyRow[]>();
  for (const row of daily) {
    const list = byPlayer.get(row.player_id) ?? [];
    list.push(row);
    byPlayer.set(row.player_id, list);
  }

  const views: PlayerView[] = rows.map((row) => {
    const ageDays = Math.max(0, Math.floor((now - row.created_at) / DAY_MS));
    const daysSinceLastSeen = Math.max(0, Math.floor((now - row.last_active_at) / DAY_MS));
    const history = byPlayer.get(row.id) ?? [];
    const activeDays = history.filter((entry) => entry.active === 1).length;
    const first = history[0];
    const estimated = historyDays < WINDOW_DAYS;

    let drillPerDay: number;
    let minedPerDay: number;
    let depositedPerDay: number;
    let activeDays30 = activeDays;

    if (history.length > 0) {
      const denominator = Math.max(1, activeDays);
      drillPerDay = (row.drill - first.drill) / denominator;
      minedPerDay = (row.total_mined - first.total_mined) / denominator;
      depositedPerDay = (row.deposited - first.deposited) / denominator;
    } else if (historyDays >= WINDOW_DAYS) {
      // Окно закрыто и игрок не появлялся — он не активен, прогресса не было.
      drillPerDay = 0;
      minedPerDay = 0;
      depositedPerDay = 0;
      activeDays30 = 0;
    } else {
      // Истории пока мало: оцениваем по накопленным итогам и суткам в игре.
      const denominator = Math.max(1, ageDays);
      drillPerDay = row.drill / denominator;
      minedPerDay = row.total_mined / denominator;
      depositedPerDay = row.deposited / denominator;
      activeDays30 = Math.min(row.logins_30d, WINDOW_DAYS);
    }

    return {
      id: row.id,
      name: row.name,
      platform: row.platform,
      faction: row.faction,
      createdAt: row.created_at,
      lastActiveAt: row.last_active_at,
      drill: row.drill,
      pendingDrill: row.pending_drill,
      radar: row.radar,
      processorAuto: row.processor_auto,
      processorSmelt: row.processor_smelt,
      storage: row.storage,
      reactor: row.reactor,
      comm: row.comm,
      teleport: row.teleport,
      totalMined: row.total_mined,
      totalStock: row.total_stock,
      rareMined: row.rare_mined,
      processed: row.processed,
      deposited: row.deposited,
      contribution: row.contribution,
      dailyStreak: row.daily_streak,
      dailyTaps: row.daily_taps,
      dailyMined: row.daily_mined,
      dailyProcessed: row.daily_processed,
      dailyDeposited: row.daily_deposited,
      logins30d: row.logins_30d,
      minedByLevel: parseJson<Record<string, number>>(row.mined_by_level, {}),
      stockByLevel: parseJson<Record<string, number>>(row.stock_by_level, {}),
      weapons: parseJson<string[]>(row.weapons, []),
      metrics: {
        ageDays,
        daysSinceLastSeen,
        activeDays30,
        drillPerDay,
        minedPerDay,
        depositedPerDay,
        progressIndex: 0,
        churnRisk: 0,
        segment: 'regular',
        estimated
      }
    };
  });

  // Когорты: фракция × возрастной бакет. Малые когорты укрупняются до фракции, затем до общей выборки.
  const cohortOf = new Map<string, string>();
  const counts = new Map<string, number>();
  for (const view of views) {
    const key = `${view.faction}:${ageBucket(view.metrics.ageDays)}`;
    cohortOf.set(view.id, key);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const factionCounts = new Map<string, number>();
  for (const view of views) factionCounts.set(view.faction, (factionCounts.get(view.faction) ?? 0) + 1);

  const groups = new Map<string, PlayerView[]>();
  for (const view of views) {
    const bucket = cohortOf.get(view.id)!;
    const faction = view.faction;
    const key =
      (counts.get(bucket) ?? 0) >= COHORT_MIN
        ? bucket
        : (factionCounts.get(faction) ?? 0) >= COHORT_MIN
          ? faction
          : '*';
    const list = groups.get(key) ?? [];
    list.push(view);
    groups.set(key, list);
  }

  for (const group of groups.values()) {
    const drills = group.map((view) => view.drill).sort((a, b) => a - b);
    const mined = group.map((view) => view.metrics.minedPerDay).sort((a, b) => a - b);
    const deposited = group.map((view) => view.metrics.depositedPerDay).sort((a, b) => a - b);
    for (const view of group) {
      const progressIndex =
        (percentileRank(drills, view.drill) +
          percentileRank(mined, view.metrics.minedPerDay) +
          percentileRank(deposited, view.metrics.depositedPerDay)) /
        3;
      view.metrics.progressIndex = Math.round(progressIndex);
      const staleness = clamp(view.metrics.daysSinceLastSeen / 14, 0, 1);
      const inactivity = clamp(1 - view.metrics.activeDays30 / WINDOW_DAYS, 0, 1);
      const slow = view.metrics.ageDays >= 7 ? clamp(1 - view.metrics.progressIndex / 100, 0, 1) : 0;
      view.metrics.churnRisk = Math.round(100 * (0.45 * staleness + 0.35 * inactivity + 0.2 * slow));
      view.metrics.segment = segmentOf(view.metrics);
    }
  }

  return { players: views, historyDays };
}

/** Запись кэша метрик одной базы. */
type MetricsCache = { at: number; players: PlayerView[]; historyDays: number };

/**
 * Кэш живёт по экземпляру базы: у разных баз свои игроки и свой TTL.
 * Общий кэш отдавал бы экрану данные чужой базы, пока не истекла минута.
 */
let cache = new WeakMap<Db, MetricsCache>();

/** Кэш метрик на минуту: пересчёт при каждом запросе не нужен, после синхронизации кэш сбрасывается. */
export function readPlayerViews(db: Db, now: number): { players: PlayerView[]; historyDays: number } {
  const cached = cache.get(db);
  if (cached && now - cached.at < 60_000) return { players: cached.players, historyDays: cached.historyDays };
  const result = computeMetrics(db, now);
  cache.set(db, { at: now, players: result.players, historyDays: result.historyDays });
  return result;
}

/** Сброс кэша всех баз — после синхронизации зеркало изменилось. */
export function invalidateMetricsCache(): void {
  cache = new WeakMap<Db, MetricsCache>();
}
