import {
  LEVEL_HEX,
  MAX_BUILD_LEVEL,
  ORE_HEX,
  STRUCTURE_BUILD_MS,
  TERMINAL_HEX,
  UI_COLORS,
  buildLevel,
  type BuildTarget,
  type PlayerState,
  type StructureId
} from '@novus/shared';
import { prefersReducedMotion } from '../settings';
import { baseSceneLayout } from './baseLayout';

/**
 * Изометрическая сцена базы: порт визуального экрана
 * из прототипа в продакшен-клиент.
 *
 * Сцена рисует настоящее состояние игрока: уровни зданий берутся из
 * `PlayerState.structures`, `PlayerState.processor` и `PlayerState.radar`,
 * таймеры стройки — из `buildReadyAt`. Новых серверных контрактов не требуется.
 *
 * Все цвета приходят из палитры `@novus/shared`; своих hex-литералов здесь нет.
 */

export type BaseBuilding = 'storage' | 'reactor' | 'comm' | 'teleport' | 'processor' | 'radar';

/** Участок базы: 3×3 в изометрии, последний ряд оставлен под будущие постройки. */
interface Plot {
  id: string;
  building: BaseBuilding | null;
  col: number;
  row: number;
}

const PLOTS: Plot[] = [
  { id: 'storage', building: 'storage', col: 0, row: 0 },
  { id: 'reactor', building: 'reactor', col: 1, row: 0 },
  { id: 'comm', building: 'comm', col: 2, row: 0 },
  { id: 'teleport', building: 'teleport', col: 0, row: 1 },
  { id: 'processor', building: 'processor', col: 1, row: 1 },
  { id: 'radar', building: 'radar', col: 2, row: 1 },
  { id: 'free1', building: null, col: 0, row: 2 },
  { id: 'free2', building: null, col: 1, row: 2 },
  { id: 'free3', building: null, col: 2, row: 2 }
];

const BUILDING_NAMES: Record<BaseBuilding, string> = {
  storage: 'Хранилище',
  reactor: 'Энергоустановка',
  comm: 'Станция связи',
  teleport: 'Телепорт',
  processor: 'Станция переработки',
  radar: 'Радар'
};

/** Акцент здания совпадает с цветом руды, за который отвечает постройка. */
const BUILDING_ACCENT: Record<BaseBuilding, string> = {
  storage: ORE_HEX.black,
  reactor: ORE_HEX.blue,
  comm: ORE_HEX.green,
  teleport: ORE_HEX.red,
  radar: UI_COLORS.primary,
  processor: ORE_HEX.rare
};

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];

/** Оттенок цвета: k > 0 осветляет к белому, k < 0 затемняет к чёрному. */
function shade(hex: string, k: number): string {
  const value = Number.parseInt(hex.slice(1), 16);
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  const target = k >= 0 ? 255 : 0;
  const amount = Math.abs(k);
  const parts = [r, g, b].map((channel) => Math.round(channel + (target - channel) * amount));
  return `#${parts.map((part) => part.toString(16).padStart(2, '0')).join('')}`;
}

/** Полупрозрачный цвет для канваса: CSS-переменные тут не работают. */
function rgba(hex: string, alpha: number): string {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(value >> 16) & 255},${(value >> 8) & 255},${value & 255},${alpha})`;
}

/** Детерминированный генератор: одинаковая фракция всегда даёт одну и ту же породу. */
function rndGen(seedText: string): () => number {
  let seed = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    seed ^= seedText.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }
  return function next(): number {
    seed ^= seed >>> 15;
    seed = Math.imul(seed, 1701411833);
    seed ^= seed >>> 13;
    return (seed >>> 0) / 4294967296;
  };
}

const BODY = TERMINAL_HEX['asteroid-body'];
const C = {
  body: BODY,
  bodyTop: shade(BODY, 0.1),
  bodyMid: shade(BODY, -0.08),
  bodyLow: shade(BODY, -0.26),
  plate: shade(BODY, -0.32),
  sky: UI_COLORS.primary,
  gold: TERMINAL_HEX['accent-gold'],
  ink: UI_COLORS.ink,
  dim: UI_COLORS.muted,
  bg: UI_COLORS.canvas,
  letterbox: UI_COLORS.letterbox,
  surface: TERMINAL_HEX['surface-recessed']
};

interface Geometry {
  w: number;
  h: number;
  tileW: number;
  tileH: number;
  cx: number;
  gridTop: number;
  plots: Map<string, { x: number; y: number; bbox: HitBox | null; hits: HitShape[] | null }>;
}

interface HitBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

type HitShape = HitBox | { ellipse: true; cx: number; cy: number; rx: number; ry: number };

function computeGeom(w: number, h: number): Geometry {
  // Размер плитки и положение сетки — из общей раскладки: та же функция задаёт
  // высоту канваса, поэтому сцена занимает его целиком, без пустой полосы снизу.
  const { tileW, tileH, gridTop } = baseSceneLayout(w);
  const cx = w / 2;
  const plots = new Map<string, Geometry['plots'] extends Map<string, infer V> ? V : never>();
  for (const plot of PLOTS) {
    const x = cx + (plot.col - plot.row) * (tileW / 2);
    const y = gridTop + (plot.col + plot.row) * (tileH / 2);
    plots.set(plot.id, { x, y, bbox: null, hits: null });
  }
  return { w, h, tileW, tileH, cx, gridTop, plots };
}

function inDiamond(px: number, py: number, cx: number, cy: number, tw: number, th: number): boolean {
  return Math.abs(px - cx) / (tw / 2) + Math.abs(py - cy) / (th / 2) <= 1;
}

/** Уровень здания для отрисовки: у станции переработки берём старшую из веток. */
export function buildingLevel(player: PlayerState, building: BaseBuilding): number {
  if (building === 'radar') return player.radar;
  if (building === 'processor') return Math.max(player.processor.auto, player.processor.smelt);
  return player.structures[building as StructureId];
}

/** Ветки, по которым идёт стройка: у станции их две, у радара — ни одной. */
function buildingTargets(building: BaseBuilding): BuildTarget[] {
  if (building === 'processor') return ['processor-auto', 'processor-smelt'];
  if (building === 'radar') return [];
  return [building];
}

/* ---------- фон и территория ---------- */

function drawBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number, faction: string): void {
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, C.bodyMid);
  grad.addColorStop(0.55, C.bg);
  grad.addColorStop(1, C.letterbox);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  const rnd = rndGen(`stars-${faction}`);
  for (let i = 0; i < 54; i++) {
    const x = rnd() * w;
    const y = rnd() * h * 0.8;
    const r = 0.4 + rnd() * 1.1;
    ctx.fillStyle = rgba(C.ink, Number((0.12 + rnd() * 0.4).toFixed(2)));
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function terrainPoints(geom: Geometry, faction: string): { pts: [number, number][]; cx: number; cy: number; rx: number; ry: number } {
  const { cx, gridTop, tileW, tileH } = geom;
  const cy = gridTop + tileH;
  const rx = tileW * 1.62;
  const ry = tileH * 2.05;
  const rnd = rndGen(`terrain-${faction}`);
  const pts: [number, number][] = [];
  const count = 12;
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + 0.22;
    const jitter = 0.84 + rnd() * 0.26;
    pts.push([cx + Math.cos(angle) * rx * jitter, cy + Math.sin(angle) * ry * jitter]);
  }
  return { pts, cx, cy, rx, ry };
}

function tracePoly(ctx: CanvasRenderingContext2D, pts: [number, number][], dy: number): void {
  ctx.beginPath();
  pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py + dy) : ctx.moveTo(px, py + dy)));
  ctx.closePath();
}

function drawTerrain(ctx: CanvasRenderingContext2D, geom: Geometry, faction: string, accent: string, now: number, reduced: boolean): void {
  const { pts, cx, cy, rx, ry } = terrainPoints(geom, faction);
  const rnd = rndGen(`cracks-${faction}`);

  // Толщина плиты: тёмный слой со сдвигом вниз даёт вид парящей породы.
  ctx.save();
  tracePoly(ctx, pts, 30);
  ctx.fillStyle = C.letterbox;
  ctx.fill();
  ctx.strokeStyle = rgba(C.sky, 0.1);
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  // Верхняя плита породы.
  tracePoly(ctx, pts, 0);
  const grad = ctx.createLinearGradient(0, cy - ry, 0, cy + ry + 30);
  grad.addColorStop(0, C.bodyTop);
  grad.addColorStop(0.45, C.bodyMid);
  grad.addColorStop(1, C.bodyLow);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = rgba(C.sky, 0.3);
  ctx.stroke();

  ctx.save();
  tracePoly(ctx, pts, 0);
  ctx.clip();

  // Кратер.
  ctx.fillStyle = rgba(C.letterbox, 0.45);
  ctx.beginPath();
  ctx.ellipse(cx + rx * 0.58, cy - ry * 0.52, 18, 8, -0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = rgba(C.ink, 0.14);
  ctx.lineWidth = 1;
  ctx.stroke();

  // Трещины.
  ctx.strokeStyle = rgba(C.letterbox, 0.55);
  ctx.lineWidth = 1.2;
  for (let c = 0; c < 5; c++) {
    let px = cx + (rnd() - 0.5) * rx * 1.5;
    let py = cy + (rnd() - 0.5) * ry * 1.5;
    ctx.beginPath();
    ctx.moveTo(px, py);
    for (let k = 0; k < 4; k++) {
      px += (rnd() - 0.5) * 34;
      py += (rnd() - 0.5) * 22 + 6;
      ctx.lineTo(px, py);
    }
    ctx.stroke();
  }

  // Рудные жилы фракции — мягкое свечение.
  const pulse = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(now / 700);
  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.35 + 0.25 * pulse;
  ctx.shadowColor = accent;
  ctx.shadowBlur = 7;
  ctx.lineWidth = 1.4;
  for (let v = 0; v < 3; v++) {
    let px = cx + (rnd() - 0.5) * rx * 1.7;
    let py = cy + (rnd() - 0.5) * ry * 1.6;
    ctx.beginPath();
    ctx.moveTo(px, py);
    for (let k = 0; k < 5; k++) {
      px += (rnd() - 0.35) * 26;
      py += (rnd() - 0.5) * 26;
      ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/* ---------- примитивы зданий ---------- */

function isoBlock(ctx: CanvasRenderingContext2D, x: number, y: number, hw: number, hh: number, height: number, edge?: string): void {
  const top = y - height;
  ctx.beginPath();
  ctx.moveTo(x - hw, top);
  ctx.lineTo(x, top + hh);
  ctx.lineTo(x, y + hh);
  ctx.lineTo(x - hw, y);
  ctx.closePath();
  ctx.fillStyle = shade(C.body, -0.06);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x, top + hh);
  ctx.lineTo(x + hw, top);
  ctx.lineTo(x + hw, y);
  ctx.lineTo(x, y + hh);
  ctx.closePath();
  ctx.fillStyle = shade(C.body, -0.42);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x, top - hh);
  ctx.lineTo(x + hw, top);
  ctx.lineTo(x, top + hh);
  ctx.lineTo(x - hw, top);
  ctx.closePath();
  ctx.fillStyle = shade(C.body, 0.26);
  ctx.fill();
  ctx.strokeStyle = edge ?? rgba(C.ink, 0.22);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x - hw, top);
  ctx.lineTo(x, top + hh);
  ctx.lineTo(x + hw, top);
  ctx.moveTo(x, top + hh);
  ctx.lineTo(x, y + hh);
  ctx.stroke();
}

function glowDot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, blur: number): void {
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = blur;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

interface BuildingArt {
  top: number;
  hits: HitShape[];
}

function drawStorage(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, lv: number): BuildingArt {
  const hh = s * 0.1;
  const h1 = (15 + lv * 4.5) * (s / 100);
  isoBlock(ctx, x - s * 0.05, y, s * 0.21, hh, h1);
  ctx.strokeStyle = rgba(C.ink, 0.25);
  ctx.lineWidth = 1;
  for (let i = 1; i < lv; i++) {
    const dy = y - (h1 / lv) * i;
    ctx.beginPath();
    ctx.moveTo(x - s * 0.05 - s * 0.21, dy);
    ctx.lineTo(x - s * 0.05, dy + hh);
    ctx.lineTo(x - s * 0.05 + s * 0.21, dy);
    ctx.stroke();
  }
  const h2 = (10 + lv * 2.5) * (s / 100);
  isoBlock(ctx, x + s * 0.21, y + s * 0.02, s * 0.12, s * 0.06, h2);
  glowDot(ctx, x + s * 0.21, y + s * 0.02 - h2 + s * 0.06, 2.2, ORE_HEX.red, 6);
  for (let i = 1; i < lv && i < 4; i++) {
    const bx = x - s * 0.05 - s * 0.15 + i * s * 0.07;
    const topY = y - h1 - hh;
    ctx.fillStyle = i % 2 ? ORE_HEX.black : shade(ORE_HEX.black, -0.35);
    ctx.fillRect(bx, topY - 5, 6, 5);
    ctx.strokeStyle = rgba(C.ink, 0.35);
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, topY - 5, 6, 5);
  }
  return {
    top: y - h1 - hh - s * 0.05,
    hits: [
      { x0: x - s * 0.05 - s * 0.21, y0: y - h1 - hh, x1: x - s * 0.05 + s * 0.21, y1: y + hh },
      { x0: x + s * 0.09, y0: y + s * 0.02 - h2 - s * 0.06, x1: x + s * 0.33, y1: y + s * 0.08 }
    ]
  };
}

function drawReactor(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, lv: number, now: number, reduced: boolean): BuildingArt {
  isoBlock(ctx, x, y, s * 0.24, s * 0.12, 7);
  const rw = s * 0.13;
  const top = y - (22 + lv * 6) * (s / 100);
  const grad = ctx.createLinearGradient(x - rw, 0, x + rw, 0);
  grad.addColorStop(0, shade(C.body, -0.42));
  grad.addColorStop(0.5, shade(C.body, 0.12));
  grad.addColorStop(1, shade(C.body, -0.42));
  ctx.fillStyle = grad;
  ctx.fillRect(x - rw, top, rw * 2, y - top - 2);
  ctx.beginPath();
  ctx.ellipse(x, top, rw, rw * 0.5, 0, 0, Math.PI * 2);
  ctx.fillStyle = shade(C.body, 0.26);
  ctx.fill();
  ctx.strokeStyle = rgba(C.ink, 0.22);
  ctx.lineWidth = 1;
  ctx.stroke();
  const pulse = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(now / 420);
  const cy = y - (11 + lv * 3) * (s / 100);
  ctx.save();
  ctx.shadowColor = ORE_HEX.blue;
  ctx.shadowBlur = 8 + 6 * pulse;
  ctx.fillStyle = ORE_HEX.blue;
  ctx.beginPath();
  ctx.ellipse(x, cy, rw * 0.42, rw * 0.62, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = rgba(C.ink, 0.75);
  ctx.beginPath();
  ctx.ellipse(x, cy, rw * 0.16, rw * 0.3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = shade(C.body, 0.3);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x, top - rw * 0.5);
  ctx.lineTo(x, top - rw * 0.5 - 7 - lv);
  ctx.stroke();
  glowDot(ctx, x, top - rw * 0.5 - 7 - lv, 1.6, ORE_HEX.blue, 5);
  return { top: top - rw * 0.5 - 12, hits: [{ x0: x - rw, y0: top - rw * 0.5, x1: x + rw, y1: y + s * 0.12 }] };
}

function drawComm(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, lv: number, now: number, reduced: boolean): BuildingArt {
  isoBlock(ctx, x, y, s * 0.17, s * 0.085, 9);
  const top = y - (30 + lv * 6) * (s / 100);
  ctx.strokeStyle = C.dim;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, y - 9);
  ctx.lineTo(x, top);
  ctx.stroke();
  ctx.lineWidth = 1;
  for (let i = 1; i <= Math.min(lv, 3); i++) {
    const my = y - 9 - ((y - 9 - top) * i) / (Math.min(lv, 3) + 1);
    ctx.beginPath();
    ctx.moveTo(x - 4 - lv, my);
    ctx.lineTo(x + 4 + lv, my);
    ctx.stroke();
  }
  ctx.save();
  ctx.translate(x + 3, top + 4);
  ctx.rotate(-0.55);
  ctx.fillStyle = shade(C.body, 0.12);
  ctx.strokeStyle = ORE_HEX.green;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.ellipse(0, 0, s * 0.11, s * 0.042, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  const wave = reduced ? 0.5 : (now / 600) % 1;
  ctx.strokeStyle = ORE_HEX.green;
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 2; i++) {
    const r = (10 + ((wave + i * 0.5) % 1) * 16) * (s / 100);
    ctx.globalAlpha = 0.55 * (1 - ((wave + i * 0.5) % 1));
    ctx.beginPath();
    ctx.arc(x + 3, top + 4, r, -2.2, -0.9);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  glowDot(ctx, x, top, 1.8, ORE_HEX.green, 5);
  return { top: top - 6, hits: [{ x0: x - s * 0.17, y0: top - 2, x1: x + s * 0.17, y1: y + s * 0.085 }] };
}

function drawTeleport(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, lv: number, now: number, reduced: boolean): BuildingArt {
  isoBlock(ctx, x, y, s * 0.26, s * 0.13, 6);
  ctx.strokeStyle = rgba(ORE_HEX.red, 0.55);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(x, y - 6, s * 0.16, s * 0.08, 0, 0, Math.PI * 2);
  ctx.stroke();
  const ringY = y - (24 + lv * 4) * (s / 100);
  const rx = s * 0.145;
  const ry = s * 0.21;
  const pulse = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(now / 380);
  ctx.save();
  ctx.shadowColor = ORE_HEX.red;
  ctx.shadowBlur = 10 + 6 * pulse;
  ctx.fillStyle = rgba(ORE_HEX.red, 0.12);
  ctx.beginPath();
  ctx.ellipse(x, ringY, rx * 0.72, ry * 0.72, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = ORE_HEX.red;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(x, ringY, rx, ry, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = rgba(C.ink, 0.7);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(x, ringY, rx * 0.62, ry * 0.62, 0, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 3; i++) {
    const angle = reduced ? i * 2.1 : now / 500 + i * 2.1;
    glowDot(ctx, x + Math.cos(angle) * rx * 0.4, ringY + Math.sin(angle) * ry * 0.4, 1.5, C.ink, 5);
  }
  ctx.fillStyle = shade(C.body, 0.05);
  ctx.fillRect(x - s * 0.2, ringY + ry * 0.55, 3, 10);
  ctx.fillRect(x + s * 0.2 - 3, ringY + ry * 0.55, 3, 10);
  return {
    top: ringY - ry - 4,
    hits: [
      { ellipse: true, cx: x, cy: ringY, rx: rx + 4, ry: ry + 4 },
      { x0: x - s * 0.26, y0: y - 6 - s * 0.13, x1: x + s * 0.26, y1: y + s * 0.13 }
    ]
  };
}

function drawRadar(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, lv: number, now: number, reduced: boolean): BuildingArt {
  isoBlock(ctx, x, y, s * 0.18, s * 0.09, 8);
  const top = y - (22 + lv * 5) * (s / 100);
  ctx.strokeStyle = C.dim;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, y - 8);
  ctx.lineTo(x, top);
  ctx.stroke();
  const angle = reduced ? -0.45 : Math.sin(now / 900) * 0.55 - 0.45;
  ctx.save();
  ctx.translate(x, top);
  ctx.rotate(angle);
  ctx.fillStyle = shade(C.body, 0.16);
  ctx.strokeStyle = C.sky;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.ellipse(0, 0, s * 0.15, s * 0.055, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(s * 0.11, -6);
  ctx.stroke();
  ctx.restore();
  const blip = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(now / 300);
  ctx.save();
  ctx.globalAlpha = 0.35 + 0.4 * blip;
  ctx.strokeStyle = C.gold;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(x, top, s * 0.19, angle - 2.4, angle - 1.2);
  ctx.stroke();
  ctx.restore();
  glowDot(ctx, x, top, 1.8, C.gold, 6);
  return { top: top - s * 0.16, hits: [{ x0: x - s * 0.19, y0: top - s * 0.16, x1: x + s * 0.19, y1: y + s * 0.09 }] };
}

function drawProcessor(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, lv: number, now: number, reduced: boolean): BuildingArt {
  const unit = s / 100;
  const h = (15 + lv * 3) * unit;
  isoBlock(ctx, x - s * 0.04, y, s * 0.24, s * 0.12, h);
  const chimneyTop = y - h - (13 + lv * 3) * unit;
  for (const dx of [-0.15, 0.02]) {
    const px = x - s * 0.04 + dx * s;
    ctx.fillStyle = shade(C.body, -0.25);
    ctx.fillRect(px - 3, chimneyTop, 6, y - h - chimneyTop + s * 0.12);
    ctx.fillStyle = shade(C.body, 0.22);
    ctx.fillRect(px - 4, chimneyTop - 2, 8, 3);
  }
  const pulse = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(now / 500);
  ctx.save();
  ctx.shadowColor = ORE_HEX.rare;
  ctx.shadowBlur = 7 + 5 * pulse;
  ctx.fillStyle = ORE_HEX.rare;
  ctx.fillRect(x - s * 0.04 - s * 0.1, y - h + s * 0.18, s * 0.09, 3);
  ctx.restore();
  const vx = x + s * 0.23;
  const vy = y - 10 * unit;
  const vr = (6.5 + lv * 0.6) * unit;
  const vg = ctx.createRadialGradient(vx - vr * 0.3, vy - vr * 0.3, 1, vx, vy, vr);
  vg.addColorStop(0, shade(ORE_HEX.rare, 0.45));
  vg.addColorStop(0.55, ORE_HEX.rare);
  vg.addColorStop(1, shade(ORE_HEX.rare, -0.55));
  ctx.save();
  ctx.shadowColor = ORE_HEX.rare;
  ctx.shadowBlur = 6 + 4 * pulse;
  ctx.fillStyle = vg;
  ctx.beginPath();
  ctx.arc(vx, vy, vr, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = rgba(C.letterbox, 0.65);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(vx, vy, vr, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = C.dim;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x + s * 0.08, y - h * 0.4);
  ctx.lineTo(vx, vy);
  ctx.stroke();
  return {
    top: chimneyTop - 4,
    hits: [
      { x0: x - s * 0.15, y0: chimneyTop - 2, x1: x + s * 0.15, y1: y - h },
      { x0: x - s * 0.28, y0: y - h - s * 0.12, x1: x + s * 0.2, y1: y + s * 0.12 },
      { ellipse: true, cx: vx, cy: vy, rx: vr + 2, ry: vr + 2 }
    ]
  };
}

const DRAWERS: Record<BaseBuilding, (ctx: CanvasRenderingContext2D, x: number, y: number, s: number, lv: number, now: number, reduced: boolean) => BuildingArt> = {
  storage: (ctx, x, y, s, lv) => drawStorage(ctx, x, y, s, lv),
  reactor: drawReactor,
  comm: drawComm,
  teleport: drawTeleport,
  radar: drawRadar,
  processor: drawProcessor
};

/* ---------- участки, бейджи и подписи ---------- */

function traceDiamond(ctx: CanvasRenderingContext2D, x: number, y: number, tw: number, th: number): void {
  ctx.beginPath();
  ctx.moveTo(x, y - th / 2);
  ctx.lineTo(x + tw / 2, y);
  ctx.lineTo(x, y + th / 2);
  ctx.lineTo(x - tw / 2, y);
  ctx.closePath();
}

function traceRoundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawBadge(ctx: CanvasRenderingContext2D, x: number, y: number, lv: number, selected: boolean): void {
  const w = 24;
  const h = 16;
  traceRoundRect(ctx, x - w / 2, y - h / 2, w, h, 4);
  ctx.fillStyle = rgba(C.bg, 0.92);
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = selected ? C.gold : (LEVEL_HEX[lv as keyof typeof LEVEL_HEX] ?? rgba(C.sky, 0.5));
  ctx.stroke();
  ctx.fillStyle = C.ink;
  ctx.font = '700 11px "Tektur", "Inter", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(ROMAN[lv] ?? String(lv), x, y + 0.5);
}

function drawLabel(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, width: number): void {
  ctx.font = '700 12px "Tektur", "Inter", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const w = ctx.measureText(text).width + 18;
  const h = 22;
  const bx = Math.min(Math.max(x, w / 2 + 4), width - w / 2 - 4);
  const by = Math.max(y, 14);
  traceRoundRect(ctx, bx - w / 2, by - h / 2, w, h, 6);
  ctx.fillStyle = rgba(C.surface, 0.95);
  ctx.fill();
  ctx.strokeStyle = C.gold;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = C.ink;
  ctx.fillText(text, bx, by + 0.5);
}

function drawPlot(ctx: CanvasRenderingContext2D, geom: Geometry, plot: Plot, player: PlayerState, now: number, reduced: boolean, selected: BaseBuilding | null): void {
  const { tileW, tileH } = geom;
  const point = geom.plots.get(plot.id);
  if (!point) return;
  const x = point.x;
  const y = point.y;
  const isSelected = plot.building !== null && selected === plot.building;

  traceDiamond(ctx, x, y, tileW * 0.94, tileH * 0.94);
  if (!plot.building) {
    ctx.fillStyle = rgba(C.sky, 0.055);
    ctx.fill();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = rgba(C.sky, 0.55);
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = rgba(C.sky, 0.8);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x - 5, y);
    ctx.lineTo(x + 5, y);
    ctx.moveTo(x, y - 3);
    ctx.lineTo(x, y + 3);
    ctx.stroke();
    ctx.fillStyle = rgba(C.sky, 0.85);
    ctx.font = '700 12px "Inter", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('СВОБОДНО', x, y + tileH * 0.5 + 14);
    point.bbox = null;
    point.hits = null;
    return;
  }

  ctx.fillStyle = rgba(UI_COLORS.surface, 0.72);
  ctx.fill();
  ctx.strokeStyle = isSelected ? C.gold : rgba(C.ink, 0.24);
  ctx.lineWidth = isSelected ? 1.6 : 1;
  if (isSelected) {
    ctx.save();
    ctx.shadowColor = C.gold;
    ctx.shadowBlur = 8;
  }
  ctx.stroke();
  if (isSelected) ctx.restore();

  const lv = buildingLevel(player, plot.building);
  const info = DRAWERS[plot.building](ctx, x, y, tileW, lv, now, reduced);

  // Метка «идёт строительство»: пульсирующая рамка и прогресс-бар.
  let progress = -1;
  for (const target of buildingTargets(plot.building)) {
    const readyAt = player.buildReadyAt[target] ?? 0;
    if (readyAt > now) {
      const startLevel = buildLevel(player, target);
      const duration = STRUCTURE_BUILD_MS[startLevel + 1] ?? 1;
      progress = Math.max(progress, Math.min(1, Math.max(0, 1 - (readyAt - now) / duration)));
    }
  }
  if (progress >= 0) {
    const bw = tileW * 0.52;
    const bh = 5;
    const bx = x - bw / 2;
    const by = y + tileH * 0.34;
    ctx.fillStyle = rgba(C.letterbox, 0.9);
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = C.gold;
    ctx.fillRect(bx + 1, by + 1, (bw - 2) * progress, bh - 2);
    ctx.strokeStyle = rgba(C.ink, 0.35);
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, by, bw, bh);
  }

  drawBadge(ctx, x + tileW * 0.3, info.top + 6, lv, isSelected);
  if (isSelected) drawLabel(ctx, BUILDING_NAMES[plot.building], x, info.top - 10, geom.w);

  point.hits = info.hits;
  point.bbox = {
    x0: x - tileW * 0.34,
    x1: x + tileW * 0.34,
    y0: info.top - (isSelected ? 24 : 8),
    y1: y
  };
}

function hitShape(shape: HitShape, x: number, y: number): boolean {
  if ('ellipse' in shape) {
    const dx = (x - shape.cx) / shape.rx;
    const dy = (y - shape.cy) / shape.ry;
    return dx * dx + dy * dy <= 1;
  }
  return x >= shape.x0 && x <= shape.x1 && y >= shape.y0 && y <= shape.y1;
}

/**
 * Живая изометрическая сцена базы.
 *
 * Канвас живёт дольше перерисовок панели: при обновлении состояния элемент
 * сохраняется, а сцена продолжает рисоваться в том же цикле кадров.
 */
export class BaseSceneView {
  private readonly canvas: HTMLCanvasElement;
  private readonly onPick: (building: BaseBuilding) => void;
  private player: PlayerState | null = null;
  private selected: BaseBuilding | null = null;
  private geom: Geometry | null = null;
  private frame = 0;
  private running = false;
  /** Ширина, под которую уже выставлена высота канваса. */
  private layoutWidth = -1;

  constructor(canvas: HTMLCanvasElement, onPick: (building: BaseBuilding) => void) {
    this.canvas = canvas;
    this.onPick = onPick;
    canvas.addEventListener('pointerdown', this.handlePointer);
  }

  setPlayer(player: PlayerState): void {
    this.player = player;
  }

  setSelected(building: BaseBuilding | null): void {
    this.selected = building;
  }

  start(): void {
    if (this.running) return;
    // Высота под содержимое ставится до первого кадра, чтобы не мигала пустая полоса.
    this.fit();
    this.running = true;
    this.frame = requestAnimationFrame(this.tick);
  }

  /** Подгоняет высоту канваса под ширину: сцена занимает его целиком. */
  private fit(width?: number): void {
    const w = Math.max(1, Math.round(width ?? this.canvas.getBoundingClientRect().width));
    if (w === this.layoutWidth) return;
    this.layoutWidth = w;
    this.canvas.style.height = `${baseSceneLayout(w).height}px`;
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.frame);
  }

  /** Освобождает канвас: обработчик тапа снимается, цикл кадров останавливается. */
  destroy(): void {
    this.stop();
    this.canvas.removeEventListener('pointerdown', this.handlePointer);
  }

  /** Здание под точкой тапа: сперва силуэты передних рядов, затем ромбы участков. */
  pick(clientX: number, clientY: number): BaseBuilding | null {
    if (!this.geom) return null;
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const order = [...PLOTS].sort((a, b) => (b.col + b.row) - (a.col + a.row));
    for (const plot of order) {
      const point = this.geom.plots.get(plot.id);
      if (!point) continue;
      if (plot.building && point.hits?.some((shape) => hitShape(shape, x, y))) return plot.building;
      if (inDiamond(x, y, point.x, point.y, this.geom.tileW * 0.94, this.geom.tileH * 0.94)) return plot.building;
    }
    return null;
  }

  private readonly handlePointer = (event: PointerEvent): void => {
    const building = this.pick(event.clientX, event.clientY);
    if (building) this.onPick(building);
  };

  private readonly tick = (now: number): void => {
    if (!this.running) return;
    this.draw(now);
    this.frame = requestAnimationFrame(this.tick);
  };

  private draw(now: number): void {
    const player = this.player;
    if (!player) return;
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    // Ширина сменилась (поворот/ресайз) — пересобираем высоту под содержимое.
    this.fit(w);
    const h = baseSceneLayout(w).height;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const geom = computeGeom(w, h);
    this.geom = geom;
    const accent = ORE_HEX[player.faction === 'crystal' ? 'red' : player.faction === 'vortex' ? 'blue' : 'green'];
    const reduced = prefersReducedMotion();
    ctx.clearRect(0, 0, w, h);
    drawBackdrop(ctx, w, h, player.faction);
    drawTerrain(ctx, geom, player.faction, accent, now, reduced);
    const order = [...PLOTS].sort((a, b) => (a.col + a.row) - (b.col + b.row));
    ctx.save();
    for (const plot of order) drawPlot(ctx, geom, plot, player, now, reduced, this.selected);
    ctx.restore();
  }
}

/** Имена зданий для подписей в интерфейсе. */
export const BASE_BUILDING_NAMES = BUILDING_NAMES;
