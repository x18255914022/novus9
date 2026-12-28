import type { Db } from './db';
import { GameApiError, type AdminPlayerRow, type GameResponse, type Upstream } from './upstream';

const DAY_MS = 86_400_000;
/** Размер страницы снапшота. */
const SNAPSHOT_PAGE_SIZE = 5000;
/** Сколько полных обходов снапшота допустимо, если сервер отдаёт меньше игроков, чем обещает. */
const MAX_SNAPSHOT_ATTEMPTS = 3;

/** Номер суток UTC — тот же счётчик, что у игры в `dayOf` из `@novus/shared`. */
export function dayOf(now: number): number {
  return Math.floor(now / DAY_MS);
}

export interface SyncState {
  lastSyncAt: number;
  lastFullSyncAt: number;
  lastError: string | null;
  lastErrorAt: number;
  players: number;
  /** Начало собранной истории — день первого снимка. */
  historySince: number | null;
}

/**
 * Русская формулировка ошибки синхронизации: в интерфейсе не должно быть системных
 * текстов Node («fetch failed»). Техническая причина уходит в лог.
 */
function syncErrorMessage(error: unknown): string {
  if (error instanceof GameApiError) return `игровой сервер ответил кодом ${error.status}`;
  // fetch обрывается TypeError: сообщение Node нечитаемо, а в интерфейсе нужен смысл.
  if (error instanceof TypeError) return 'игровой сервер не отвечает';
  return 'причина сбоя неизвестна';
}

/**
 * Итог цикла синхронизации: состояние зеркала и вид снимка, которым цикл закончился.
 * Вид снимка нужен, чтобы честно сказать оператору, каким снимком закончилось
 * ручное обновление: полным или инкрементальным.
 */
export interface SyncResult {
  /** Состояние зеркала после цикла. */
  sync: SyncState;
  /** Снимок был полным (вся база игроков) — true, инкрементальным — false. */
  full: boolean;
}

function readState(db: Db, key: string): string | null {
  const row = db.prepare('SELECT value FROM sync_state WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

function writeState(db: Db, key: string, value: string): void {
  db.prepare('INSERT INTO sync_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    key,
    value
  );
}

export function readSyncState(db: Db): SyncState {
  return {
    lastSyncAt: Number(readState(db, 'lastSyncAt') ?? 0),
    lastFullSyncAt: Number(readState(db, 'lastFullSyncAt') ?? 0),
    // Пустая строка в sync_state означает «ошибки нет» — наружу отдаём null.
    lastError: readState(db, 'lastError') || null,
    lastErrorAt: Number(readState(db, 'lastErrorAt') ?? 0),
    players: Number(readState(db, 'players') ?? 0),
    historySince: readState(db, 'historySince') === null ? null : Number(readState(db, 'historySince'))
  };
}

/** Раскладывает строки снапшота в зеркало игроков. Возвращает число обновлённых строк. */
export function upsertPlayers(db: Db, rows: AdminPlayerRow[], now: number): number {
  const statement = db.prepare(`
    INSERT INTO mirror_players (
      id, name, platform, faction, created_at, last_active_at, drill, pending_drill, radar,
      processor_auto, processor_smelt, storage, reactor, comm, teleport,
      total_mined, total_stock, rare_mined, mined_by_level, stock_by_level,
      processed, deposited, contribution,
      daily_streak, daily_day, daily_taps, daily_mined, daily_processed, daily_deposited, daily_commands,
      enhancer_count, enhancer_power, weapons, logins_30d, synced_at
    ) VALUES (
      @id, @name, @platform, @faction, @created_at, @last_active_at, @drill, @pending_drill, @radar,
      @processor_auto, @processor_smelt, @storage, @reactor, @comm, @teleport,
      @total_mined, @total_stock, @rare_mined, @mined_by_level, @stock_by_level,
      @processed, @deposited, @contribution,
      @daily_streak, @daily_day, @daily_taps, @daily_mined, @daily_processed, @daily_deposited, @daily_commands,
      @enhancer_count, @enhancer_power, @weapons, @logins_30d, @synced_at
    )
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      platform = excluded.platform,
      faction = excluded.faction,
      created_at = excluded.created_at,
      last_active_at = excluded.last_active_at,
      drill = excluded.drill,
      pending_drill = excluded.pending_drill,
      radar = excluded.radar,
      processor_auto = excluded.processor_auto,
      processor_smelt = excluded.processor_smelt,
      storage = excluded.storage,
      reactor = excluded.reactor,
      comm = excluded.comm,
      teleport = excluded.teleport,
      total_mined = excluded.total_mined,
      total_stock = excluded.total_stock,
      rare_mined = excluded.rare_mined,
      mined_by_level = excluded.mined_by_level,
      stock_by_level = excluded.stock_by_level,
      processed = excluded.processed,
      deposited = excluded.deposited,
      contribution = excluded.contribution,
      daily_streak = excluded.daily_streak,
      daily_day = excluded.daily_day,
      daily_taps = excluded.daily_taps,
      daily_mined = excluded.daily_mined,
      daily_processed = excluded.daily_processed,
      daily_deposited = excluded.daily_deposited,
      daily_commands = excluded.daily_commands,
      enhancer_count = excluded.enhancer_count,
      enhancer_power = excluded.enhancer_power,
      weapons = excluded.weapons,
      logins_30d = excluded.logins_30d,
      synced_at = excluded.synced_at
  `);
  const write = db.transaction((players: AdminPlayerRow[]) => {
    for (const player of players) {
      statement.run({
        id: player.id,
        name: player.name,
        platform: player.platform,
        faction: player.faction,
        created_at: player.createdAt,
        last_active_at: player.lastActiveAt,
        drill: player.drill,
        pending_drill: player.pendingDrill,
        radar: player.radar,
        processor_auto: player.processorAuto,
        processor_smelt: player.processorSmelt,
        storage: player.storage,
        reactor: player.reactor,
        comm: player.comm,
        teleport: player.teleport,
        total_mined: player.totalMined,
        total_stock: player.totalStock,
        rare_mined: player.rareMined,
        mined_by_level: JSON.stringify(player.minedByLevel),
        stock_by_level: JSON.stringify(player.stockByLevel),
        processed: player.processed,
        deposited: player.deposited,
        contribution: player.contribution,
        daily_streak: player.dailyStreak,
        daily_day: player.dailyDay,
        daily_taps: player.dailyTaps,
        daily_mined: player.dailyMined,
        daily_processed: player.dailyProcessed,
        daily_deposited: player.dailyDeposited,
        daily_commands: player.dailyCommands,
        enhancer_count: player.enhancerCount,
        enhancer_power: player.enhancerPower,
        weapons: JSON.stringify(player.weapons),
        logins_30d: player.logins30d,
        synced_at: now
      });
    }
  });
  write(rows);
  return rows.length;
}

/**
 * Дневной срез игрока: строка за день его последней активности.
 * baseline = 1 — первая запись для пары (игрок, день); baseline = 0 — срез дня уже существовал и обновился.
 * Флаг не признак пригодности строки для дельты: дельта считается между соседними днями одного игрока.
 */
export function recordDaily(db: Db, rows: AdminPlayerRow[], now: number): void {
  const existing = db.prepare('SELECT 1 FROM player_daily WHERE player_id = ? AND day = ?');
  const insert = db.prepare(`
    INSERT INTO player_daily (
      player_id, day, drill, total_mined, processed, deposited, contribution, active, baseline, last_active_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    ON CONFLICT(player_id, day) DO UPDATE SET
      drill = excluded.drill,
      total_mined = excluded.total_mined,
      processed = excluded.processed,
      deposited = excluded.deposited,
      contribution = excluded.contribution,
      active = excluded.active,
      baseline = excluded.baseline,
      last_active_at = excluded.last_active_at
  `);
  const write = db.transaction((players: AdminPlayerRow[]) => {
    for (const player of players) {
      const day = dayOf(player.lastActiveAt);
      const known = existing.get(player.id, day);
      insert.run(
        player.id,
        day,
        player.drill,
        player.totalMined,
        player.processed,
        player.deposited,
        player.contribution,
        known ? 0 : 1,
        player.lastActiveAt
      );
    }
  });
  write(rows);
}

/**
 * Пересчитывает агрегаты за день: активность, новые игроки и дельты накопленных счётчиков.
 * Дельта за день — разница со срезом предыдущего дня того же игрока.
 * Первое наблюдение игрока дельты не даёт, потому что предыдущего дня у него нет, а не из-за флага baseline.
 */
interface DailyAggregateRow {
  player_id: string;
  day: number;
  total_mined: number;
  processed: number;
  deposited: number;
  contribution: number;
}

export function recomputeDailyAggregates(db: Db, day: number, game?: GameResponse | null, now?: number): void {
  const players = db.prepare('SELECT * FROM mirror_players').all() as Record<string, number>[];
  const dayStart = day * DAY_MS;
  const dayEnd = dayStart + DAY_MS;
  const activeIds = new Set(
    (db.prepare('SELECT player_id FROM player_daily WHERE day = ? AND active = 1').all(day) as { player_id: string }[]).map(
      (row) => row.player_id
    )
  );
  // Дельта за день считается от предыдущего наблюдения игрока: он мог не заходить
  // несколько дней подряд, и тогда его вклад в этот день виден целиком.
  const deltas = new Map<string, { mined: number; processed: number; deposited: number; contribution: number }>();
  let previousRow: DailyAggregateRow | undefined;
  for (const row of db
    .prepare(
      `SELECT player_id, day, total_mined, processed, deposited, contribution
       FROM player_daily ORDER BY player_id, day`
    )
    .all() as DailyAggregateRow[]) {
    if (previousRow && previousRow.player_id === row.player_id) {
      const delta = {
        mined: Math.max(0, row.total_mined - previousRow.total_mined),
        processed: Math.max(0, row.processed - previousRow.processed),
        deposited: Math.max(0, row.deposited - previousRow.deposited),
        contribution: Math.max(0, row.contribution - previousRow.contribution)
      };
      if (row.day === day) {
        const current = deltas.get(row.player_id) ?? { mined: 0, processed: 0, deposited: 0, contribution: 0 };
        current.mined += delta.mined;
        current.processed += delta.processed;
        current.deposited += delta.deposited;
        current.contribution += delta.contribution;
        deltas.set(row.player_id, current);
      }
    }
    previousRow = row;
  }

  let active1d = 0;
  let active7d = 0;
  let newPlayers = 0;
  let mined = 0;
  let processed = 0;
  let deposited = 0;
  let contribution = 0;
  let taps = 0;
  const weekStart = (day - 6) * DAY_MS;
  const factionAgg = new Map<string, { players: number; active: number; mined: number; deposited: number; contribution: number }>();

  for (const player of players) {
    const faction = String(player.faction);
    const createdAt = Number(player.created_at);
    const lastActiveAt = Number(player.last_active_at);
    const bucket = factionAgg.get(faction) ?? { players: 0, active: 0, mined: 0, deposited: 0, contribution: 0 };
    bucket.players += 1;
    if (createdAt >= dayStart && createdAt < dayEnd) newPlayers += 1;
    if (activeIds.has(String(player.id))) {
      active1d += 1;
      bucket.active += 1;
      taps += Number(player.daily_taps);
      const delta = deltas.get(String(player.id));
      if (delta) {
        mined += delta.mined;
        processed += delta.processed;
        deposited += delta.deposited;
        contribution += delta.contribution;
        bucket.mined += delta.mined;
        bucket.deposited += delta.deposited;
        bucket.contribution += delta.contribution;
      }
    }
    if (lastActiveAt >= weekStart && lastActiveAt < dayEnd) active7d += 1;
    factionAgg.set(faction, bucket);
  }

  db.prepare(
    `INSERT INTO daily_overview (day, players_total, active_1d, active_7d, new_players, mined, processed, deposited, contribution, taps)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(day) DO UPDATE SET
       players_total = excluded.players_total,
       active_1d = excluded.active_1d,
       active_7d = excluded.active_7d,
       new_players = excluded.new_players,
       mined = excluded.mined,
       processed = excluded.processed,
       deposited = excluded.deposited,
       contribution = excluded.contribution,
       taps = excluded.taps`
  ).run(day, players.length, active1d, active7d, newPlayers, mined, processed, deposited, contribution, taps);

  // Остатки фракций из состояния игры: котёл, очки сезона, число игроков на буре-5.
  const gameFactions = new Map((game?.factions ?? []).map((item) => [item.id, item]));

  // Остатки относятся к тому дню, в который их отдал игровой сервер: за прошлый день
  // сегодняшний котёл записывать нельзя, там сохраняется прежнее значение.
  const useGameStocks = game !== undefined && game !== null && now !== undefined && day === dayOf(now);

  // Фракция из состояния игры без игроков в зеркале тоже получает строку истории:
  // в таблице сравнения она видна со своим котлом, а без строки история была бы пустой.
  for (const id of gameFactions.keys()) {
    if (!factionAgg.has(id)) {
      factionAgg.set(id, { players: 0, active: 0, mined: 0, deposited: 0, contribution: 0 });
    }
  }

  for (const [faction, bucket] of factionAgg) {
    // Котёл, очки сезона и число игроков на буре-5 — остатки, а не потоки:
    // их значение даёт состояние игры. Если состояния нет или в нём нет этой фракции,
    // прежнее значение строки сохраняется — пересчёт не обнуляет собранную историю.
    const gameState = gameFactions.get(faction);
    const previous = db.prepare('SELECT pot, season_score, drill5 FROM daily_faction WHERE day = ? AND faction = ?').get(
      day,
      faction
    ) as { pot: number; season_score: number; drill5: number } | undefined;
    db.prepare(
      `INSERT INTO daily_faction (day, faction, players, active, mined, deposited, contribution, pot, season_score, drill5)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(day, faction) DO UPDATE SET
         players = excluded.players,
         active = excluded.active,
         mined = excluded.mined,
         deposited = excluded.deposited,
         contribution = excluded.contribution,
         pot = excluded.pot,
         season_score = excluded.season_score,
         drill5 = excluded.drill5`
    ).run(
      day,
      faction,
      bucket.players,
      bucket.active,
      bucket.mined,
      bucket.deposited,
      bucket.contribution,
      useGameStocks ? (gameState?.pot ?? previous?.pot ?? 0) : (previous?.pot ?? 0),
      useGameStocks ? (gameState?.seasonScore ?? previous?.season_score ?? 0) : (previous?.season_score ?? 0),
      useGameStocks ? (gameState?.drill5Count ?? previous?.drill5 ?? 0) : (previous?.drill5 ?? 0)
    );
  }
}

/** Сохраняет состояние игры (котёл, сезон, ЧВ) в зеркало. */
export function saveGameState(db: Db, game: GameResponse, now: number): void {
  const write = db.prepare(
    'INSERT INTO game_state (key, value, synced_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, synced_at = excluded.synced_at'
  );
  const save = db.transaction(() => {
    write.run('game', JSON.stringify(game), now);
    for (const faction of game.factions) {
      write.run(`faction:${faction.id}`, JSON.stringify(faction), now);
    }
  });
  save();
}

/**
 * Собирает всех игроков окна (since, until] постранично.
 * Страницы берём до пустой: условие «собрано не меньше total» не годится — игрок,
 * сыгравший во время обхода, уходит из окна, набор сжимается и сдвигается,
 * и обход может остановиться раньше времени.
 * Остаточный риск: offset-пагинация по сдвигающемуся окну может пропустить игрока —
 * гарантированный обход потребовал бы keyset-пагинации в /api/admin/snapshot (курсор по id),
 * это меняет контракт задачи 1 и вынесено в отложенные находки финального ревью.
 */
async function collectPlayers(
  upstream: Upstream,
  since: number | null,
  until: number
): Promise<{ rows: AdminPlayerRow[]; total: number }> {
  const seen = new Map<string, AdminPlayerRow>();
  const rows: AdminPlayerRow[] = [];
  // offset считаем по сырым строкам страницы: по числу уникальных id сдвиг при
  // повторе игрока не дал бы пройти вперёд.
  let fetched = 0;
  let total = 0;
  for (;;) {
    const page = await upstream.snapshot(since, until, SNAPSHOT_PAGE_SIZE, fetched);
    total = page.total;
    for (const player of page.players) {
      if (!seen.has(player.id)) {
        seen.set(player.id, player);
        rows.push(player);
      }
    }
    fetched += page.players.length;
    if (page.players.length === 0) break;
  }
  return { rows, total };
}

/** Число игроков в зеркале — это и есть «players» в служебном состоянии синхронизации. */
function countMirrorPlayers(db: Db): number {
  const row = db.prepare('SELECT COUNT(*) AS n FROM mirror_players').get() as { n: number };
  return row.n;
}

/**
 * Полный цикл синхронизации: тянет состояние игры и снапшот игроков, раскладывает их
 * в зеркало и дневные срезы, пересчитывает агрегаты за текущий день.
 */
async function performSync(db: Db, upstream: Upstream, now: number, options: { full?: boolean }): Promise<SyncResult> {
  try {
    // Состояние читаем внутри try: ошибка чтения должна попасть в catch, а не уйти мимо него.
    const state = readSyncState(db);
    const full = options.full === true || state.lastFullSyncAt === 0 || now - state.lastFullSyncAt >= DAY_MS;
    const since = full ? null : state.lastSyncAt || null;
    // Окно синхронизации фиксируется до обхода страниц: игрок, активный во время
    // обхода, попадёт в следующее окно, а не потеряется между страницами.
    const until = now;
    const game = await upstream.game();
    saveGameState(db, game, now);
    // Изменённых игроков может быть больше одной страницы — забираем всё постранично,
    // иначе часть игроков молча выпадет из инкрементальной синхронизации.
    let rows: AdminPlayerRow[] = [];
    for (let attempt = 1; attempt <= MAX_SNAPSHOT_ATTEMPTS; attempt += 1) {
      const collected = await collectPlayers(upstream, since, until);
      rows = collected.rows;
      // Сервер обещает total игроков, а уникальных собрали меньше: окно сдвинулось под
      // обходом (кто-то сыграл и вышел из него). Такой набор пересобираем с нуля.
      if (rows.length >= collected.total) break;
    }
    upsertPlayers(db, rows, now);
    recordDaily(db, rows, now);
    recomputeDailyAggregates(db, dayOf(now), game, now);
    const historySince = state.historySince ?? dayOf(now);
    writeState(db, 'historySince', String(historySince));
    writeState(db, 'lastSyncAt', String(until));
    if (full) writeState(db, 'lastFullSyncAt', String(now));
    // players в состоянии — число игроков в зеркале, а не число изменившихся в окне
    // снапшота: total из ответа считается по окну и меняется от вызова к вызову.
    writeState(db, 'players', String(countMirrorPlayers(db)));
    writeState(db, 'lastError', '');
    writeState(db, 'lastErrorAt', '0');
    // Вид снимка — тот, которым закончился именно этот цикл: если цикл уже шёл,
    // ручное обновление ждёт его и получает его вид, а не запрошенный.
    return { sync: readSyncState(db), full };
  } catch (error) {
    // Техническая причина — в лог, в интерфейс (sync_state.lastError) — русский текст.
    console.error('Цикл синхронизации дашборда не удался:', error);
    const message = syncErrorMessage(error);
    try {
      writeState(db, 'lastError', message);
      writeState(db, 'lastErrorAt', String(now));
      return { sync: readSyncState(db), full: false };
    } catch {
      // База недоступна: записать состояние ошибки не удалось — отдаём его без чтения базы,
      // чтобы цикл не превратился в отклонённый промис.
      return {
        sync: {
          lastSyncAt: 0,
          lastFullSyncAt: 0,
          lastError: message,
          lastErrorAt: now,
          players: 0,
          historySince: null
        },
        full: false
      };
    }
  }
}

/**
 * Цикл синхронизации, уже идущий по базе. Тик планировщика и ручной POST /refresh
 * не должны запускать два цикла сразу: завершившийся позже откатил бы lastSyncAt назад
 * и переписал дневные срезы более старыми значениями. Второй вызов ждёт текущий цикл.
 */
const inFlight = new WeakMap<Db, Promise<SyncResult>>();

/**
 * Запускает цикл синхронизации. Если по этой базе цикл уже идёт, новый не начинается:
 * вызов ждёт текущий и получает его результат вместе с видом снимка этого цикла.
 */
export async function runSync(
  db: Db,
  upstream: Upstream,
  now: number,
  options: { full?: boolean } = {}
): Promise<SyncResult> {
  const running = inFlight.get(db);
  if (running) return running;
  const cycle = performSync(db, upstream, now, options);
  inFlight.set(db, cycle);
  // Цикл завершён — база свободна для следующего.
  const release = (): void => {
    if (inFlight.get(db) === cycle) inFlight.delete(db);
  };
  void cycle.then(release, release);
  return cycle;
}
