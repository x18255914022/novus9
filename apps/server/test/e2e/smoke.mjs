import { spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const Database = require('better-sqlite3');

const CHROME = process.env.CHROMIUM_PATH ?? '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const PORT = 3999;
const BASE = `http://localhost:${PORT}`;
/**
 * Файл БД, а не :memory:: фикстуру полного цикла пишет отдельный процесс,
 * пока сервер остановлен (см. seedDrill).
 */
const DB_FILE = 'apps/server/test/e2e/novus-e2e.sqlite';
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

function startServer() {
  // Node с загрузчиком tsx напрямую: npx добавляет процесс-обёртку, из-за которой сервер
  // переживает kill, а его stdout держит открытым канал дочернего процесса.
  return spawn(process.execPath, ['--import', 'tsx', 'apps/server/src/index.ts'], {
    // Вход без подписи платформы включается только здесь: без него /api/auth ответит 401.
    env: { ...process.env, PORT: String(PORT), DB_PATH: DB_FILE, ALLOW_DEV_AUTH: '1' },
    stdio: 'inherit'
  });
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

function removeDb() {
  for (const suffix of ['', '-wal', '-shm']) {
    const path = DB_FILE + suffix;
    if (existsSync(path)) rmSync(path);
  }
}

/**
 * Фикстура «квота первого уровня выполнена, бур ждёт приёма»: игроку того браузера,
 * чей devUid лежит в localStorage, выставляются добыча и энергия. Сервер к этому моменту
 * остановлен, поэтому запись в файл БД не конкурирует с обработкой запросов.
 */
function seedDrill(devUid) {
  const db = new Database(DB_FILE);
  try {
    const player = db.prepare('SELECT id FROM players WHERE platform_uid = ?').get(devUid);
    if (!player) throw new Error(`игрок с devUid ${devUid} не найден в БД`);
    const now = Date.now();
    db.transaction(() => {
      db.prepare('UPDATE players SET pending_drill = 1, energy = ?, energy_at = ?, last_command_at = ? WHERE id = ?').run(
        RECEIVE_ENERGY_FIXTURE,
        now,
        now,
        player.id
      );
      db.prepare('DELETE FROM ore WHERE player_id = ?').run(player.id);
      const insert = db.prepare('INSERT INTO ore (player_id, level, color, mined, stock) VALUES (?, 1, ?, ?, ?)');
      for (const [color, amount] of Object.entries(QUOTA_FIXTURE)) insert.run(player.id, color, amount, amount);
    })();
  } finally {
    db.close();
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

/** Ждёт публикации жил сценой: без них тап по центру свободной области может не попасть в жилу. */
async function waitForVeins(page) {
  await page.waitForFunction(() => document.getElementById('stage')?.dataset.veins !== undefined);
}

async function enterGame(page) {
  await page.goto(BASE);
  await page.getByRole('button', { name: 'Кристалл' }).click();
  await page.waitForSelector('.hud-quota .quota-row');
  await waitForVeins(page);
}

/** Быстрая проверка экрана: тапы доходят до сервера, квота меняется, жилы не под панелью. */
async function checkMining(page, label) {
  const before = await readQuota(page);
  if (before.mined.length !== 5 || before.mined.some((value) => !Number.isFinite(value))) {
    throw new Error(`в HUD квоты не пять строк «добыто/нужно» при ${label}: ${JSON.stringify(before.mined)}`);
  }
  // Центральная жила лежит в середине свободной области между чипами и панелью квоты (см. ui/layout.ts).
  const vein = await page.evaluate(() => {
    const chips = document.querySelector('.hud-top').getBoundingClientRect();
    const quota = document.querySelector('.hud-quota').getBoundingClientRect();
    return { x: (chips.left + chips.right) / 2, y: (chips.bottom + quota.top) / 2 };
  });
  for (let i = 0; i < 12; i++) await page.mouse.click(vein.x, vein.y);
  await wait(FLUSH_DELAY_MS);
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
  if (title !== 'База') throw new Error(`экран «База» открылся с заголовком «${title}» при ${label}`);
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
    seedDrill(devUid);
  } finally {
    restartServer();
  }
  await waitForServer(getServer());
  await page.reload();
  const receive = page.getByRole('button', { name: 'Принять бур через телепорт' });
  await receive.waitFor({ timeout: 15_000 });
  await receive.click();
  await page.waitForFunction(() => /бур 1/.test(document.querySelector('.hud-quota .quota-title')?.innerText ?? ''));
  const hud = await page.evaluate(() => ({
    title: document.querySelector('.hud-quota .quota-title')?.innerText ?? '',
    // Полоса бура: тонкая полоса общего прогресса квоты уровня.
    progress: document.querySelector('#drill-progress i')?.style.width ?? ''
  }));
  if (!/бур 1/.test(hud.title)) throw new Error(`HUD не показал бур 1 при ${label}: «${hud.title}»`);
  if (!/Руда\s+II/.test(hud.title)) throw new Error(`HUD не показал квоту уровня II при ${label}: «${hud.title}»`);
  if (!hud.progress.endsWith('%')) throw new Error(`в HUD нет полосы прогресса квоты при ${label}`);
  await page.screenshot({ path: `apps/server/test/e2e/shot-drill-${label}.png` });
}

async function main() {
  if (!existsSync('apps/client/dist/index.html')) throw new Error('сначала выполните npm run build');
  removeDb();
  let server = startServer();
  let browser = null;
  try {
    await waitForServer(server);
    browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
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
    removeDb();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
