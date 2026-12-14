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

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Готовность сервера вместо фиксированной паузы: /api/season без токена отвечает 401,
 * но любой ответ значит, что порт слушается и Express поднялся.
 */
async function waitForServer(server, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`сервер завершился с кодом ${server.exitCode}`);
    try {
      await fetch(`${BASE}/api/season`);
      return;
    } catch {
      await wait(100);
    }
  }
  throw new Error(`сервер не ответил за ${timeoutMs} мс`);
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
      const page = await browser.newPage({ viewport });
      await page.goto(BASE);
      await page.getByRole('button', { name: 'Кристалл' }).click();
      await page.waitForSelector('.quota-row');
      // Сцена публикует жилы после раскладки: без них проверка перекрытия была бы пустой.
      await page.waitForFunction(() => document.getElementById('stage')?.dataset.veins !== undefined);
      // Ни одна жила не должна оказаться под панелью квоты: в точке жилы лежит канвас.
      const covered = await page.evaluate(() => {
        const canvas = document.getElementById('stage');
        const veins = JSON.parse(canvas.dataset.veins ?? '[]');
        return veins.filter(([x, y]) => document.elementFromPoint(x, y) !== canvas).length;
      });
      if (covered > 0) throw new Error(`панель квоты перекрывает жил: ${covered} при ${viewport.width}x${viewport.height}`);
      const before = await page.locator('.hud-quota').innerText();
      // Центральная жила лежит в середине свободной области между чипами и панелью квоты (см. ui/layout.ts).
      const vein = await page.evaluate(() => {
        const chips = document.querySelector('.hud-top').getBoundingClientRect();
        const quota = document.querySelector('.hud-quota').getBoundingClientRect();
        return { x: window.innerWidth / 2, y: (chips.bottom + quota.top) / 2 };
      });
      for (let i = 0; i < 12; i++) await page.mouse.click(vein.x, vein.y);
      await wait(1500);
      const after = await page.locator('.hud-quota').innerText();
      if (before === after) throw new Error(`счётчики не изменились при ${viewport.width}x${viewport.height}`);
      await page.getByRole('button', { name: 'База' }).click();
      await page.waitForSelector('.panel.open h2');
      await page.screenshot({ path: `apps/server/test/e2e/shot-${viewport.width}x${viewport.height}.png` });
      await page.close();
    }
    await browser.close();
    browser = null;
    console.log('e2e ok');
  } finally {
    await browser?.close().catch(() => {});
    server.kill('SIGTERM');
    // Ждём выхода, чтобы порт 3999 освободился до конца сценария.
    if (server.exitCode === null) await new Promise((resolve) => server.once('exit', resolve));
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
