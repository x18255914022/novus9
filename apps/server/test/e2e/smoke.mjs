import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const CHROME = process.env.CHROMIUM_PATH ?? '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const PORT = 3999;
const BASE = `http://localhost:${PORT}`;
const VIEWPORTS = [
  { width: 360, height: 640 },
  { width: 360, height: 700 },
  { width: 430, height: 932 }
];
/** Клиент отправляет накопленные тапы пачкой через 1000 мс после первого тапа. */
const FLUSH_DELAY_MS = 1500;
const EXIT_TIMEOUT_MS = 5_000;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

async function main() {
  if (!existsSync('apps/client/dist/index.html')) throw new Error('сначала выполните npm run build');
  // Node с загрузчиком tsx напрямую: npx добавляет процесс-обёртку, из-за которой сервер
  // переживает kill, а его stdout держит открытым канал дочернего процесса.
  const server = spawn(process.execPath, ['--import', 'tsx', 'apps/server/src/index.ts'], {
    // Вход без подписи платформы включается только здесь: без него /api/auth ответит 401.
    env: { ...process.env, PORT: String(PORT), DB_PATH: ':memory:', ALLOW_DEV_AUTH: '1' },
    stdio: 'inherit'
  });
  let browser = null;
  try {
    await waitForServer(server);
    browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
    for (const viewport of VIEWPORTS) {
      const label = `${viewport.width}x${viewport.height}`;
      const page = await browser.newPage({ viewport });
      try {
        await page.goto(BASE);
        await page.getByRole('button', { name: 'Кристалл' }).click();
        await page.waitForSelector('.hud-quota .quota-row');
        // Сцена публикует жилы после раскладки: без них тап по центру свободной области
        // может не попасть в жилу, а проверка перекрытия читала бы пустой список.
        await page.waitForFunction(() => document.getElementById('stage')?.dataset.veins !== undefined);
        const before = await readQuota(page);
        if (before.mined.length !== 5 || before.mined.some((value) => !Number.isFinite(value))) {
          throw new Error(`в HUD квоты не пять строк «добыто/нужно» при ${label}: ${JSON.stringify(before.mined)}`);
        }
        // Центральная жила лежит в середине свободной области между чипами и панелью квоты (см. ui/layout.ts).
        const vein = await page.evaluate(() => {
          const chips = document.querySelector('.hud-top').getBoundingClientRect();
          const quota = document.querySelector('.hud-quota').getBoundingClientRect();
          return { x: window.innerWidth / 2, y: (chips.bottom + quota.top) / 2 };
        });
        for (let i = 0; i < 12; i++) await page.mouse.click(vein.x, vein.y);
        await wait(FLUSH_DELAY_MS);
        // Перезагрузка отбрасывает оптимистичный локальный пересчёт: игрок тот же (devUid в
        // localStorage), поэтому HUD после неё показывает состояние, сохранённое сервером.
        await page.reload();
        await page.waitForSelector('.hud-quota .quota-row');
        await page.waitForFunction(() => document.getElementById('stage')?.dataset.veins !== undefined);
        const after = await readQuota(page);
        if (after.mined.length !== 5) {
          throw new Error(`в HUD квоты не пять строк «добыто/нужно» после перезагрузки при ${label}: ${JSON.stringify(after.mined)}`);
        }
        if (before.text === after.text) throw new Error(`сервер не изменил квоту от 12 тапов при ${label}`);
        if (!(sumMined(after.mined) > sumMined(before.mined))) {
          throw new Error(`добыча на сервере не выросла от 12 тапов при ${label}: ${sumMined(before.mined)} → ${sumMined(after.mined)}`);
        }
        // Ни одна жила не должна оказаться под панелью квоты: в точке жилы лежит канвас.
        const covered = await page.evaluate(() => {
          const canvas = document.getElementById('stage');
          const veins = JSON.parse(canvas.dataset.veins ?? '[]');
          return veins.filter(([x, y]) => document.elementFromPoint(x, y) !== canvas).length;
        });
        if (covered > 0) throw new Error(`панель квоты перекрывает жил: ${covered} при ${label}`);
        await page.getByRole('button', { name: 'База' }).click();
        const heading = page.locator('.panel.open[data-tab="base"] h2');
        await heading.waitFor();
        const title = (await heading.innerText()).trim();
        if (title !== 'База') throw new Error(`экран «База» открылся с заголовком «${title}» при ${label}`);
        await page.screenshot({ path: `apps/server/test/e2e/shot-${label}.png` });
      } finally {
        await page.close();
      }
    }
    await browser.close();
    browser = null;
    console.log('e2e ok');
  } finally {
    await browser?.close().catch(() => {});
    server.kill('SIGTERM');
    // Ждём выхода, чтобы порт 3999 освободился до конца сценария; упрямый процесс добиваем.
    if (!(await waitForExit(server, EXIT_TIMEOUT_MS))) {
      server.kill('SIGKILL');
      if (!(await waitForExit(server, EXIT_TIMEOUT_MS))) throw new Error('сервер не завершился даже после SIGKILL');
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
