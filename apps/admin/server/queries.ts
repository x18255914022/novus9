import type { PlayerView } from './metrics';

export type { PlayerView };

export interface Range {
  min?: number;
  max?: number;
}

export interface PlayerFilters {
  q?: string;
  platforms?: string[];
  factions?: string[];
  segments?: string[];
  ageDays?: Range;
  daysSinceLastSeen?: Range;
  churnRisk?: Range;
  drill?: Range;
  radar?: Range;
  storage?: Range;
  reactor?: Range;
  comm?: Range;
  teleport?: Range;
  processorAuto?: Range;
  processorSmelt?: Range;
  totalMined?: Range;
  totalStock?: Range;
  rareMined?: Range;
  processed?: Range;
  deposited?: Range;
  contribution?: Range;
  activeDays30?: Range;
  dailyStreak?: Range;
  dailyTaps?: Range;
  dailyMined?: Range;
  dailyProcessed?: Range;
  dailyDeposited?: Range;
  logins30d?: Range;
  drillPerDay?: Range;
  minedPerDay?: Range;
  depositedPerDay?: Range;
}

/** Числовые фильтры: пары «полеMin»/«полеMax». */
const RANGE_FIELDS = [
  'ageDays',
  'daysSinceLastSeen',
  'churnRisk',
  'drill',
  'radar',
  'storage',
  'reactor',
  'comm',
  'teleport',
  'processorAuto',
  'processorSmelt',
  'totalMined',
  'totalStock',
  'rareMined',
  'processed',
  'deposited',
  'contribution',
  'activeDays30',
  'dailyStreak',
  'dailyTaps',
  'dailyMined',
  'dailyProcessed',
  'dailyDeposited',
  'logins30d',
  'drillPerDay',
  'minedPerDay',
  'depositedPerDay'
] as const;

/**
 * Списки: query-параметры принимаются и во множественном («factions»),
 * и в единственном («faction») числе — ключ фильтра всегда во множественном.
 */
const LIST_FIELDS: { key: 'platforms' | 'factions' | 'segments'; aliases: string[] }[] = [
  { key: 'platforms', aliases: ['platforms', 'platform'] },
  { key: 'factions', aliases: ['factions', 'faction'] },
  { key: 'segments', aliases: ['segments', 'segment'] }
];

/** Десятичная запись числа: «0x10», «1e3» и «12abc» границами не считаются. */
const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;

function toNumber(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  if (text === '' || !DECIMAL.test(text)) return undefined;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Список из query-параметра: строка («crystal,vortex»), повторяющийся параметр
 * (массив строк) или число. Прочее — пустые значения, мусор и null — игнорируется.
 */
function toList(value: unknown): string[] | undefined {
  const entries = Array.isArray(value) ? value : [value];
  const items: string[] = [];
  for (const entry of entries) {
    if (typeof entry === 'string') items.push(...entry.split(','));
    else if (typeof entry === 'number' && Number.isFinite(entry)) items.push(String(entry));
  }
  const cleaned = items.map((item) => item.trim()).filter((item) => item !== '');
  return cleaned.length > 0 ? cleaned : undefined;
}

/** Разбирает query-параметры в набор фильтров. */
export function parseFilters(query: Record<string, unknown>): PlayerFilters {
  const filters: PlayerFilters = {};
  const q = query.q;
  if (typeof q === 'string' && q.trim() !== '') filters.q = q.trim().toLowerCase();
  for (const { key, aliases } of LIST_FIELDS) {
    for (const alias of aliases) {
      const list = toList(query[alias]);
      if (list) {
        filters[key] = list;
        break;
      }
    }
  }
  for (const field of RANGE_FIELDS) {
    const min = toNumber(query[`${field}Min`]);
    const max = toNumber(query[`${field}Max`]);
    if (min !== undefined || max !== undefined) filters[field] = { min, max };
  }
  return filters;
}

function inRange(value: number, range: Range | undefined): boolean {
  if (!range) return true;
  if (range.min !== undefined && value < range.min) return false;
  if (range.max !== undefined && value > range.max) return false;
  return true;
}

/** Проверяет, что игрок подходит под все фильтры. */
export function matchesFilters(view: PlayerView, filters: PlayerFilters): boolean {
  if (filters.q) {
    const needle = filters.q.toLowerCase();
    if (!view.name.toLowerCase().includes(needle) && !view.id.toLowerCase().includes(needle)) return false;
  }
  if (filters.platforms && !filters.platforms.includes(view.platform)) return false;
  if (filters.factions && !filters.factions.includes(view.faction)) return false;
  if (filters.segments && !filters.segments.includes(view.metrics.segment)) return false;
  const metrics = view.metrics;
  const checks: [number, Range | undefined][] = [
    [metrics.ageDays, filters.ageDays],
    [metrics.daysSinceLastSeen, filters.daysSinceLastSeen],
    [metrics.churnRisk, filters.churnRisk],
    [view.drill, filters.drill],
    [view.radar, filters.radar],
    [view.storage, filters.storage],
    [view.reactor, filters.reactor],
    [view.comm, filters.comm],
    [view.teleport, filters.teleport],
    [view.processorAuto, filters.processorAuto],
    [view.processorSmelt, filters.processorSmelt],
    [view.totalMined, filters.totalMined],
    [view.totalStock, filters.totalStock],
    [view.rareMined, filters.rareMined],
    [view.processed, filters.processed],
    [view.deposited, filters.deposited],
    [view.contribution, filters.contribution],
    [metrics.activeDays30, filters.activeDays30],
    [view.dailyStreak, filters.dailyStreak],
    [view.dailyTaps, filters.dailyTaps],
    [view.dailyMined, filters.dailyMined],
    [view.dailyProcessed, filters.dailyProcessed],
    [view.dailyDeposited, filters.dailyDeposited],
    [view.logins30d, filters.logins30d],
    [metrics.drillPerDay, filters.drillPerDay],
    [metrics.minedPerDay, filters.minedPerDay],
    [metrics.depositedPerDay, filters.depositedPerDay]
  ];
  for (const [value, range] of checks) {
    if (!inRange(value, range)) return false;
  }
  return true;
}

/** Значение колонки для сортировки. */
export const SORTABLE: Record<string, (view: PlayerView) => number | string> = {
  id: (view) => view.id,
  name: (view) => view.name,
  faction: (view) => view.faction,
  platform: (view) => view.platform,
  segment: (view) => view.metrics.segment,
  createdAt: (view) => view.createdAt,
  lastActiveAt: (view) => view.lastActiveAt,
  ageDays: (view) => view.metrics.ageDays,
  daysSinceLastSeen: (view) => view.metrics.daysSinceLastSeen,
  activeDays30: (view) => view.metrics.activeDays30,
  drill: (view) => view.drill,
  radar: (view) => view.radar,
  totalMined: (view) => view.totalMined,
  totalStock: (view) => view.totalStock,
  rareMined: (view) => view.rareMined,
  processed: (view) => view.processed,
  deposited: (view) => view.deposited,
  contribution: (view) => view.contribution,
  dailyStreak: (view) => view.dailyStreak,
  drillPerDay: (view) => view.metrics.drillPerDay,
  minedPerDay: (view) => view.metrics.minedPerDay,
  depositedPerDay: (view) => view.metrics.depositedPerDay,
  progressIndex: (view) => view.metrics.progressIndex,
  churnRisk: (view) => view.metrics.churnRisk
};

export interface PlayerListResult {
  rows: PlayerView[];
  total: number;
  page: number;
  pageSize: number;
}

/** Отфильтрованная и отсортированная выборка целиком — для выгрузки CSV без пагинации. */
export function selectPlayers(
  players: PlayerView[],
  filters: PlayerFilters,
  sort: string,
  dir: 'asc' | 'desc'
): PlayerView[] {
  const filtered = players.filter((view) => matchesFilters(view, filters));
  const accessor = SORTABLE[sort] ?? SORTABLE.contribution;
  const factor = dir === 'asc' ? 1 : -1;
  return filtered.sort((left, right) => {
    const a = accessor(left);
    const b = accessor(right);
    if (typeof a === 'number' && typeof b === 'number') return (a - b) * factor;
    return String(a).localeCompare(String(b), 'ru') * factor;
  });
}

/** Фильтрует, сортирует и разбивает выборку на страницы. */
export function queryPlayers(
  players: PlayerView[],
  filters: PlayerFilters,
  sort: string,
  dir: 'asc' | 'desc',
  page: number,
  pageSize: number
): PlayerListResult {
  const sorted = selectPlayers(players, filters, sort, dir);
  const safePage = Math.max(1, page);
  const safeSize = Math.min(500, Math.max(1, pageSize));
  const start = (safePage - 1) * safeSize;
  return {
    rows: sorted.slice(start, start + safeSize),
    total: sorted.length,
    page: safePage,
    pageSize: safeSize
  };
}

const CSV_COLUMNS: { header: string; value: (view: PlayerView) => number | string }[] = [
  { header: 'id', value: (view) => view.id },
  { header: 'name', value: (view) => view.name },
  { header: 'faction', value: (view) => view.faction },
  { header: 'platform', value: (view) => view.platform },
  { header: 'createdAt', value: (view) => new Date(view.createdAt).toISOString() },
  { header: 'ageDays', value: (view) => view.metrics.ageDays },
  { header: 'daysSinceLastSeen', value: (view) => view.metrics.daysSinceLastSeen },
  { header: 'activeDays30', value: (view) => view.metrics.activeDays30 },
  { header: 'segment', value: (view) => view.metrics.segment },
  { header: 'drill', value: (view) => view.drill },
  { header: 'totalMined', value: (view) => view.totalMined },
  { header: 'totalStock', value: (view) => view.totalStock },
  { header: 'rareMined', value: (view) => view.rareMined },
  { header: 'processed', value: (view) => view.processed },
  { header: 'deposited', value: (view) => view.deposited },
  { header: 'contribution', value: (view) => view.contribution },
  { header: 'dailyStreak', value: (view) => view.dailyStreak },
  { header: 'drillPerDay', value: (view) => view.metrics.drillPerDay.toFixed(3) },
  { header: 'minedPerDay', value: (view) => view.metrics.minedPerDay.toFixed(3) },
  { header: 'depositedPerDay', value: (view) => view.metrics.depositedPerDay.toFixed(3) },
  { header: 'progressIndex', value: (view) => view.metrics.progressIndex },
  { header: 'churnRisk', value: (view) => view.metrics.churnRisk }
];

function csvCell(value: number | string): string {
  const text = String(value);
  if (/[";\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** CSV выгрузки: разделитель `;` и BOM, чтобы Excel открыл файл в UTF-8. */
export function toCsv(players: PlayerView[]): string {
  const header = CSV_COLUMNS.map((column) => column.header).join(';');
  const lines = players.map((view) => CSV_COLUMNS.map((column) => csvCell(column.value(view))).join(';'));
  return `\uFEFF${[header, ...lines].join('\n')}\n`;
}
