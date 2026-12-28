/**
 * Превью астероида: разметка голограммы, области месторождений и вид тела.
 *
 * Страница живёт вне production-сборки: её открывают на dev-сервере
 * http://localhost:5173/preview/asteroid.html. Правка настроек подхватывается
 * сразу — Vite перезагружает страницу.
 */
import * as shared from '@novus/shared';
import { TERMINAL_HEX, UI_COLORS, asteroidSeed, asteroidShape, asteroidStartingNodes, rgbaHex } from '@novus/shared';
import {
  ASTEROID_ART_URL,
  ASTEROID_REGION_ALPHA,
  ASTEROID_REGION_FILL_ALPHA,
  asteroidArtRect,
  coreRadius,
  holoView,
  neighbourCoreBound,
  veinHitRadius
} from '../src/asteroid';
import * as viewTuning from '../src/asteroid/tuning';

const DEFAULTS = ['player-1', 'player-2', 'player-3', 'player-4', 'player-5', 'player-6'];
const seeds = [...DEFAULTS];

const grid = document.getElementById('grid') as HTMLDivElement;
const seedInput = document.getElementById('seed') as HTMLInputElement;

/** Изображение голограммы: тот же ассет, что грузит сцена шахты. */
const art = new Image();
art.src = ASTEROID_ART_URL;
const artReady = art.decode().catch(() => undefined);

/** Цвета страницы — из палитры shared: своих литералов в превью нет. */
function applyPalette(): void {
  const style = document.documentElement.style;
  style.setProperty('--bg', UI_COLORS.canvas);
  style.setProperty('--surface', UI_COLORS.surface);
  style.setProperty('--text', UI_COLORS.ink);
  style.setProperty('--dim', UI_COLORS.muted);
  style.setProperty('--accent', UI_COLORS.primary);
  style.setProperty('--line', UI_COLORS.hairline);
  style.setProperty('--gold', TERMINAL_HEX['accent-gold-hi']);
}

/** Рисует астероид игрока: тело-голограмму, области, жилы и зоны нажатия. */
function drawAsteroid(canvas: HTMLCanvasElement, seed: string): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const width = canvas.clientWidth || 240;
  const height = Math.round(width * 0.8);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const radius = Math.min(width, height) * 0.36;
  const playerSeed = asteroidSeed(seed);
  const shape = asteroidShape(playerSeed);
  const view = holoView(shape, width / 2, height / 2, radius);

  // Тело: голограмма, сплющенная под 2.5D-грань.
  const rect = asteroidArtRect(view.center.x, view.center.y, radius);
  if (art.complete && art.naturalWidth > 0) ctx.drawImage(art, rect.x, rect.y, rect.width, rect.height);

  // Области месторождений: шахматная заливка и светлые границы ячеек Вороного.
  ctx.fillStyle = rgbaHex(UI_COLORS.canvas, ASTEROID_REGION_FILL_ALPHA);
  view.regions.forEach((region, index) => {
    if (index % 2 !== 0 || region.length < 3) return;
    ctx.beginPath();
    ctx.moveTo(region[0].x, region[0].y);
    for (let point = 1; point < region.length; point++) ctx.lineTo(region[point].x, region[point].y);
    ctx.closePath();
    ctx.fill();
  });
  ctx.strokeStyle = rgbaHex(UI_COLORS.ink, ASTEROID_REGION_ALPHA);
  ctx.lineWidth = 1;
  for (const region of view.regions) {
    if (region.length < 2) continue;
    ctx.beginPath();
    ctx.moveTo(region[0].x, region[0].y);
    for (let index = 1; index < region.length; index++) ctx.lineTo(region[index].x, region[index].y);
    ctx.closePath();
    ctx.stroke();
  }

  const starting = new Set(asteroidStartingNodes(playerSeed));
  const veinRadius = radius * 0.11;
  const bound = neighbourCoreBound(view, veinRadius);
  for (let index = 0; index < view.nodes.length; index++) {
    const node = view.nodes[index];
    const hit = veinHitRadius(view, veinRadius);
    const core = coreRadius(view, index, veinRadius, 1, bound);
    ctx.strokeStyle = rgbaHex(UI_COLORS.primary, 0.45);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(node.x, node.y, hit, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = starting.has(index) ? TERMINAL_HEX['accent-gold-hi'] : TERMINAL_HEX['surface-recessed'];
    ctx.beginPath();
    ctx.arc(node.x, node.y, Math.max(2.5, core), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = UI_COLORS.ink;
    ctx.font = '10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(index), node.x, node.y);
  }
}

/** Перерисовывает сетку астероидов. */
function render(): void {
  grid.textContent = '';
  for (const seed of seeds) {
    const cell = document.createElement('div');
    cell.className = 'cell';
    const title = document.createElement('h2');
    title.textContent = seed;
    const canvas = document.createElement('canvas');
    cell.append(title, canvas);
    grid.append(cell);
    drawAsteroid(canvas, seed);
  }
}

/** Таблица текущих ручек: разметка из shared, вид из клиентского модуля. */
function renderKnobs(): void {
  const form = tuningEntries(shared);
  const view = tuningEntries(viewTuning);
  const host = document.getElementById('knobs') as HTMLDivElement;
  host.textContent = '';
  host.append(
    section('Узлы и разметка — shared/src/asteroid/tuning.ts, map.ts', form),
    section('Вид — apps/client/src/asteroid/tuning.ts', view)
  );
}

/** Числовые ручки с префиксом ASTEROID_ из модуля настроек. */
function tuningEntries(source: object): Array<[string, number]> {
  const entries = Object.entries(source as Record<string, unknown>);
  return entries.filter(
    (entry): entry is [string, number] => entry[0].startsWith('ASTEROID_') && typeof entry[1] === 'number'
  );
}

/** Один блок «заголовок + таблица» со значениями ручек. */
function section(title: string, entries: Array<[string, number]>): HTMLElement {
  const block = document.createElement('section');
  const heading = document.createElement('h2');
  heading.className = 'group';
  heading.textContent = title;
  const table = document.createElement('table');
  for (const [name, value] of entries) {
    const row = table.insertRow();
    row.insertCell().textContent = name;
    const cell = row.insertCell();
    cell.className = 'v';
    cell.textContent = formatValue(value);
  }
  block.append(heading, table);
  return block;
}

/** Число без шума float: 0.8500000000000001 → 0.85. */
function formatValue(value: number): string {
  return String(Number(value.toFixed(6)));
}

function addSeed(): void {
  const value = seedInput.value.trim();
  if (!value || seeds.includes(value)) return;
  seeds.push(value);
  render();
}

applyPalette();
render();
renderKnobs();
// Картинка догружается после первой отрисовки: перерисовываем сетку, когда она готова.
void artReady.then(render);
document.getElementById('add')?.addEventListener('click', addSeed);
seedInput.addEventListener('keydown', (event: KeyboardEvent) => {
  if (event.key === 'Enter') addSeed();
});
window.addEventListener('resize', render);
