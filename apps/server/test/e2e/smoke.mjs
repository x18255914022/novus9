import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const { Client } = require('pg');

const PORT = 3999;
const BASE = `http://localhost:${PORT}`;
/** База e2e берётся из TEST_DATABASE_URL или DATABASE_URL (без DB_PATH). */
const DB_URL = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || '';
const VIEWPORTS = [
  { width: 360, height: 640 },
  { width: 360, height: 700 },
  { width: 430, height: 932 }
];
/** Клиент отправляет накопленные тапы пачкой через 1000 мс после первого тапа. */
const FLUSH_DELAY_MS = 1500;
const EXIT_TIMEOUT_MS = 5_000;
/**
 * Квота первого уровня и энергия на приём бура повторяют shared/src/config.ts
 * (QUOTA: 100 базовых цветов, 50 редкой; DRILL_RECEIVE_ENERGY[1] = 100).
 * Смоук-тест запускается обычным Node по собранному клиенту, поэтому числа продублированы.
 */
const QUOTA_FIXTURE = { red: 100, blue: 100, green: 100, black: 100, rare: 50 };
const RECEIVE_ENERGY_FIXTURE = 200;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Переменные окружения сервера: PostgreSQL из TEST_DATABASE_URL/DATABASE_URL, без SQLite DB_PATH. */
function serverEnv() {
  const { DB_PATH: _legacyDbPath, ...rest } = process.env;
  return {
    ...rest,
    NODE_ENV: 'test',
    PORT: String(PORT),
    DATABASE_URL: DB_URL,
    // Вход без подписи платформы включается только здесь: без него /api/auth ответит 401.
    ALLOW_DEV_AUTH: '1'
  };
}

function startServer() {
  // Node с загрузчиком tsx напрямую: npx добавляет процесс-обёртку, из-за которой сервер
  // переживает kill, а его stdout держит открытым канал дочернего процесса.
  return spawn(process.execPath, ['--import', 'tsx', 'apps/server/src/index.ts'], {
    env: serverEnv(),
    stdio: 'inherit'
  });
}

/** Накатывает миграции Drizzle в целевую базу: e2e не зависит от ручного db:deploy. */
function runMigrations() {
  if (!DB_URL) throw new Error('задайте TEST_DATABASE_URL или DATABASE_URL для e2e');
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'apps/server/scripts/db-deploy.ts'], {
    env: serverEnv(),
    stdio: 'inherit'
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`db:deploy завершился с кодом ${result.status}`);
}

/**
 * Выбор Chromium: CHROMIUM_PATH → путь Playwright → автопоиск в кэше браузеров
 * (Windows/Linux/macOS) → понятная ошибка с подсказкой установить браузер.
 */
function resolveChromium() {
  if (process.env.CHROMIUM_PATH) {
    if (!existsSync(process.env.CHROMIUM_PATH)) {
      throw new Error(`CHROMIUM_PATH указывает на несуществующий файл: ${process.env.CHROMIUM_PATH}`);
    }
    return process.env.CHROMIUM_PATH;
  }
  const expected = chromium.executablePath();
  if (expected && existsSync(expected)) return expected;
  const cacheDirs = [];
  if (process.env.PLAYWRIGHT_BROWSERS_PATH) cacheDirs.push(process.env.PLAYWRIGHT_BROWSERS_PATH);
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) cacheDirs.push(join(process.env.LOCALAPPDATA, 'ms-playwright'));
  if (process.platform === 'darwin') cacheDirs.push(join(homedir(), 'Library', 'Caches', 'ms-playwright'));
  cacheDirs.push(join(homedir(), '.cache', 'ms-playwright'));
  for (const cacheDir of cacheDirs) {
    if (!existsSync(cacheDir)) continue;
    const versions = readdirSync(cacheDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && /^chromium-\d+$/.test(entry.name))
      .map((entry) => entry.name)
      .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
    for (const version of versions) {
      const root = join(cacheDir, version);
      const candidates = [
        join(root, 'chrome-win64', 'chrome.exe'),
        join(root, 'chrome-win', 'chrome.exe'),
        join(root, 'chrome-win32', 'chrome.exe'),
        join(root, 'chrome-linux64', 'chrome'),
        join(root, 'chrome-linux', 'chrome'),
        join(root, 'chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'),
        join(root, 'chrome-mac-arm64', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'),
        join(root, 'chrome-mac-x64', 'Chromium.app', 'Contents', 'MacOS', 'Chromium')
      ];
      const found = candidates.find((candidate) => existsSync(candidate));
      if (found) return found;
    }
  }
  throw new Error('Chromium не найден: задайте CHROMIUM_PATH или установите браузер командой bunx playwright install chromium');
}

/**
 * Готовность сервера: за готовность принимается только 401 с телом {"error":"unauthorized"}
 * от GET /api/season — ответ чужого процесса на порту 3999 за свой сервер не сойдёт.
 */
async function waitForServer(server, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (server.exitCode !== null || server.signalCode !== null) {
      throw new Error(`сервер завершился (код ${server.exitCode}, сигнал ${server.signalCode}) до готовности`);
    }
    try {
      const res = await fetch(`${BASE}/api/season`);
      const body = await res.json().catch(() => null);
      if (res.status === 401 && body?.error === 'unauthorized') return;
    } catch {
      // Порт ещё не слушается: ждём следующий опрос.
    }
    await wait(100);
  }
  throw new Error(`сервер не ответил за ${timeoutMs} мс`);
}

/** Ждёт выход процесса, но не дольше таймаута: тест не должен висеть на убитом сервере. */
function waitForExit(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.off('exit', onExit);
      resolve(false);
    }, timeoutMs);
    const onExit = () => {
      clearTimeout(timer);
      resolve(true);
    };
    child.once('exit', onExit);
  });
}

/** Останавливает сервер и ждёт освобождения порта: фикстура пишет в тот же файл БД. */
async function stopServer(server) {
  server.kill('SIGTERM');
  if (!(await waitForExit(server, EXIT_TIMEOUT_MS))) {
    server.kill('SIGKILL');
    if (!(await waitForExit(server, EXIT_TIMEOUT_MS))) throw new Error('сервер не завершился даже после SIGKILL');
  }
}

/**
 * Фикстура «квота первого уровня выполнена, бур ждёт приёма»: игроку того браузера,
 * чей devUid лежит в localStorage, выставляются добыча и энергия в players.state (JSONB)
 * и пересчитанные проекции. Сервер к этому моменту остановлен, поэтому запись не
 * конкурирует с обработкой запросов.
 */
async function seedDrill(devUid) {
  const client = new Client({ connectionString: DB_URL });
  await client.connect();
  try {
    const found = await client.query('SELECT id, state FROM players WHERE platform = $1 AND platform_uid = $2', ['dev', devUid]);
    const player = found.rows[0];
    if (!player) throw new Error(`игрок с devUid ${devUid} не найден в БД`);
    const now = Date.now();
    const mined = {};
    const stock = {};
    for (const [color, amount] of Object.entries(QUOTA_FIXTURE)) {
      mined[`1:${color}`] = amount;
      stock[`1:${color}`] = amount;
    }
    const totalMined = Object.values(mined).reduce((sum, amount) => sum + amount, 0);
    const totalStock = Object.values(stock).reduce((sum, amount) => sum + amount, 0);
    const state = {
      ...player.state,
      pendingDrill: 1,
      energy: RECEIVE_ENERGY_FIXTURE,
      energyAt: now,
      lastCommandAt: now,
      mined,
      stock
    };
    await client.query(
      `UPDATE players
       SET state = $2::jsonb,
           pending_drill = 1,
           last_active_at = $3,
           total_mined = $4,
           total_stock = $5,
           rare_mined = $6,
           mined_by_level = $7::jsonb,
           stock_by_level = $8::jsonb
       WHERE id = $1`,
      [
        player.id,
        JSON.stringify(state),
        now,
        totalMined,
        totalStock,
        mined['1:rare'] ?? 0,
        JSON.stringify({ '1': totalMined }),
        JSON.stringify({ '1': totalStock })
      ]
    );
  } finally {
    await client.end();
  }
}

/** Фикстура «бур установлен»: drillReadyAt в прошлом внутри state (JSONB), затем sync поднимет drill. */
async function setDrillReady(devUid) {
  const client = new Client({ connectionString: DB_URL });
  await client.connect();
  try {
    const found = await client.query('SELECT id, state FROM players WHERE platform = $1 AND platform_uid = $2', ['dev', devUid]);
    const player = found.rows[0];
    if (!player) throw new Error(`игрок с devUid ${devUid} не найден в БД`);
    const state = { ...player.state, drillReadyAt: Date.now() - 1 };
    await client.query('UPDATE players SET state = $2::jsonb WHERE id = $1', [player.id, JSON.stringify(state)]);
  } finally {
    await client.end();
  }
}

/**
 * Снимок квоты из HUD: текст панели и пять чисел «добыто» из строк вида `0/100`.
 * После перезагрузки это то, что сервер вернул на вход, а не локальный пересчёт клиента.
 */
async function readQuota(page) {
  return page.evaluate(() => {
    const panel = document.querySelector('.hud-quota');
    const rows = [...document.querySelectorAll('.hud-quota .quota-row')];
    return {
      text: panel?.innerText ?? '',
      mined: rows.map((row) => Number((row.querySelector('b')?.textContent ?? '').split('/')[0]))
    };
  });
}

function sumMined(mined) {
  return mined.reduce((total, value) => total + value, 0);
}

/** Ждёт публикации жил сценой и снятия стартового сплэша: оверлей перехватывает проверки. */
async function waitForVeins(page) {
  await page.waitForFunction(
    () => document.getElementById('stage')?.dataset.veins !== undefined && !document.getElementById('splash'),
    null,
    { timeout: 10_000 }
  );
}

/**
 * Координаты жил, которые сцена реально нарисовала, в системе страницы.
 *
 * Узлы астероида стали случайными, поэтому клик по центру свободной области
 * попадает в жилу в единицах случаев: тапать нужно туда, куда велела сцена.
 */
async function veinPoints(page) {
  return page.evaluate(() => {
    const canvas = document.getElementById('stage');
    const rect = canvas.getBoundingClientRect();
    const veins = JSON.parse(canvas.dataset.veins ?? '[]');
    return veins.map(([x, y]) => ({ x: rect.left + x, y: rect.top + y }));
  });
}

/**
 * Живая жила на сцене: серверный авто-тап вырабатывает стартовые жилы за секунды,
 * поэтому если жил нет — ищем новую радаром.
 */
async function ensureVein(page) {
  if ((await veinPoints(page)).length > 0) return;
  const radar = page.locator('[data-action="radar"]');
  if ((await radar.count()) === 0 || !(await radar.isEnabled())) {
    throw new Error('на сцене нет жил, а радар недоступен');
  }
  await radar.click();
  await page.waitForFunction(
    () => JSON.parse(document.getElementById('stage')?.dataset.veins ?? '[]').length > 0,
    { timeout: 15_000 }
  );
}

async function enterGame(page) {
  await page.goto(BASE);
  await page.getByRole('button', { name: 'Империя Акретия' }).click();
  await page.getByRole('button', { name: /^Подтвердить/ }).click();
  await page.waitForSelector('.hud-quota .quota-row');
  await waitForVeins(page);
}

/** Быстрая проверка экрана: тапы доходят до сервера, квота меняется, жилы не под панелью. */
async function checkMining(page, label) {
  const before = await readQuota(page);
  if (before.mined.length !== 5 || before.mined.some((value) => !Number.isFinite(value))) {
    throw new Error(`в HUD квоты не пять строк «добыто/нужно» при ${label}: ${JSON.stringify(before.mined)}`);
  }
  // Ручной тап по жилам, которые сцена нарисовала: клик по центру поля после
  // перехода на процедурные узлы попадает в жилу в единицах случаев.
  await ensureVein(page);
  const points = await veinPoints(page);
  // Тела пачек важны: по ним видно, что тапы адресованы жилам, а не ушли в пустоту.
  const mineBodies = [];
  const collect = (request) => {
    if (request.method() !== 'POST' || !request.url().endsWith('/api/mine')) return;
    const data = request.postData();
    if (!data) return;
    try {
      mineBodies.push(JSON.parse(data));
    } catch {
      /* тело не JSON — такой запрос не наш */
    }
  };
  page.on('request', collect);
  for (let i = 0; i < 12; i++) {
    const spot = points[i % points.length];
    await page.mouse.click(spot.x, spot.y);
  }
  await wait(FLUSH_DELAY_MS);
  page.off('request', collect);
  // Ручной тап обязан дойти до сервера пачкой по жилам: клик мимо жилы не даёт ничего.
  const manualTaps = mineBodies.reduce(
    (sum, body) => sum + (body.veinTaps ?? []).reduce((inner, vein) => inner + (vein.count ?? 0), 0),
    0
  );
  if (manualTaps === 0) {
    throw new Error(`ручной тап по ${points.length} жилам не дошёл до сервера при ${label}`);
  }
  // Перезагрузка отбрасывает оптимистичный локальный пересчёт: игрок тот же (devUid в
  // localStorage), поэтому HUD после неё показывает состояние, сохранённое сервером.
  await page.reload();
  await page.waitForSelector('.hud-quota .quota-row');
  await waitForVeins(page);
  const after = await readQuota(page);
  if (after.mined.length !== 5) {
    throw new Error(`в HUD квоты не пять строк «добыто/нужно» после перезагрузки при ${label}: ${JSON.stringify(after.mined)}`);
  }
  if (before.text === after.text) throw new Error(`сервер не изменил квоту от 12 тапов при ${label}`);
  if (!(sumMined(after.mined) > sumMined(before.mined))) {
    throw new Error(`добыча на сервере не выросла от 12 тапов при ${label}: ${sumMined(before.mined)} → ${sumMined(after.mined)}`);
  }
  // Ни одна жила не должна оказаться под панелью квоты: в точке жилы лежит канвас.
  // Координаты жил — в системе канваса, поэтому к ним прибавляется его положение на экране.
  const covered = await page.evaluate(() => {
    const canvas = document.getElementById('stage');
    const rect = canvas.getBoundingClientRect();
    const veins = JSON.parse(canvas.dataset.veins ?? '[]');
    return veins.filter(([x, y]) => document.elementFromPoint(rect.left + x, rect.top + y) !== canvas).length;
  });
  if (covered > 0) throw new Error(`панель квоты перекрывает жил: ${covered} при ${label}`);
  await page.getByRole('button', { name: 'База' }).click();
  const heading = page.locator('.panel.open[data-tab="base"] h2');
  await heading.waitFor();
  const title = (await heading.innerText()).trim();
  // Заголовок панели терминал рисует капсом, поэтому регистр не учитывается.
  if (title.toLowerCase() !== 'база') throw new Error(`экран «База» открылся с заголовком «${title}» при ${label}`);
}

/**
 * Полный цикл спеки §8 до бура 1: квота первого уровня закрыта фикстурой, бур ждёт в телепорте.
 * Кнопка «Принять бур через телепорт» нажимается в браузере, HUD должен показать бур 1 и «Руда II».
 */
async function checkDrillCycle(page, label, getServer, restartServer) {
  const devUid = await page.evaluate(() => localStorage.getItem('novus-dev-uid'));
  if (!devUid) throw new Error(`в localStorage нет devUid при ${label}`);
  await stopServer(getServer());
  try {
    await seedDrill(devUid);
  } finally {
    restartServer();
  }
  await waitForServer(getServer());
  await page.reload();
  const receive = page.getByRole('button', { name: 'Принять бур через телепорт' });
  await receive.waitFor({ timeout: 15_000 });
  await receive.click();
  await page.getByRole('button', { name: /^Установка бура/ }).waitFor({ timeout: 15_000 });
  await stopServer(getServer());
  try {
    await setDrillReady(devUid);
  } finally {
    restartServer();
  }
  await waitForServer(getServer());
  await page.reload();
  await page.waitForFunction(() => /бур 1/i.test(document.querySelector('.hud-quota .quota-title')?.innerText ?? ''));
  const hud = await page.evaluate(() => ({
    title: document.querySelector('.hud-quota .quota-title')?.innerText ?? '',
    // Полоса бура: тонкая полоса общего прогресса квоты уровня.
    progress: document.querySelector('.hud-quota .quota-row .bar i')?.style.width ?? ''
  }));
  if (!/бур 1/i.test(hud.title)) throw new Error(`HUD не показал бур 1 при ${label}: «${hud.title}»`);
  if (!/руда\s+ii/i.test(hud.title)) throw new Error(`HUD не показал квоту уровня II при ${label}: «${hud.title}»`);
  if (!hud.progress.endsWith('%')) throw new Error(`в HUD нет полосы прогресса квоты при ${label}`);
  await page.screenshot({ path: `apps/server/test/e2e/shot-drill-${label}.png` });
}

async function main() {
  if (!existsSync('apps/client/dist/index.html')) throw new Error('сначала выполните bun run build');
  if (!DB_URL) throw new Error('задайте TEST_DATABASE_URL или DATABASE_URL для e2e');
  const chromePath = resolveChromium();
  runMigrations();
  let server = startServer();
  let browser = null;
  try {
    await waitForServer(server);
    browser = await chromium.launch({ executablePath: chromePath, args: ['--no-sandbox'] });
    for (const [index, viewport] of VIEWPORTS.entries()) {
      const label = `${viewport.width}x${viewport.height}`;
      const page = await browser.newPage({ viewport });
      try {
        await enterGame(page);
        await checkMining(page, label);
        await page.screenshot({ path: `apps/server/test/e2e/shot-${label}.png` });
        // Полный цикл спеки §8 проверяется на основном экране 360×640, остальные — быстрой проверкой.
        if (index === 0) {
          await checkDrillCycle(
            page,
            label,
            () => server,
            () => {
              server = startServer();
            }
          );
        }
      } finally {
        await page.close();
      }
    }
    await browser.close();
    browser = null;
    console.log('e2e ok');
  } finally {
    await browser?.close().catch(() => {});
    await stopServer(server);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
