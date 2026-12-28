import { TERMINAL_HEX, UI_COLORS, rgbaHex } from '@novus/shared';

/**
 * Фон шахты: световая среда вокруг астероида.
 *
 * Ключевой свет сцены приходит сверху слева — оттуда же падает свет на грань
 * астероида (apps/client/src/asteroid/body.ts). Поэтому фон не ровный градиент:
 * в верхнем левом углу лежит холодная дымка, за силуэтом камня — ореол,
 * отделяющий тёмную стенку от темноты, в объёме висит редкая звёздная пыль,
 * а углы уходят в виньетку. Всё рисуется один раз в текстуру при раскладке.
 */

/** Геометрия сцены, под которую рисуется фон. */
export interface BackdropGeometry {
  width: number;
  height: number;
  centerX: number;
  centerY: number;
  /** Радиус астероида в экранных координатах. */
  radius: number;
}

/** Звезда или пылинка: координаты нормированы (0..1), поэтому точки не зависят от размера окна. */
export interface BackdropStar {
  x: number;
  y: number;
  radius: number;
  alpha: number;
  color: string;
}

/** Сколько звёзд и пылинок в фоне. */
const STAR_COUNT = 90;
/** Доля мягких пылинок и ярких циановых искр в общем числе звёзд. */
const DUST_COUNT = 12;
const GLINT_COUNT = 8;

/** Детерминированный генератор: звёзды не должны дрожать при каждой перерисовке фона. */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Звёздная пыль фона. Набор детерминирован: одна и та же раскладка даёт одни
 * и те же точки, поэтому перерисовка фона не мерцает. Большинство звёзд —
 * тусклые точки служебных цветов, отдельно — мягкие пылинки и редкие
 * циановые искры в тон сканеру.
 */
export function backdropStars(): BackdropStar[] {
  const random = seededRandom(0x9e3779b9);
  const stars: BackdropStar[] = [];
  const starColors = [UI_COLORS.subtle, UI_COLORS.ink, UI_COLORS.muted];
  for (let i = 0; i < STAR_COUNT; i++) {
    const x = random();
    const y = random();
    if (i < STAR_COUNT - DUST_COUNT - GLINT_COUNT) {
      stars.push({
        x,
        y,
        radius: 0.5 + random() * 0.7,
        alpha: 0.1 + random() * 0.28,
        color: starColors[i % starColors.length]
      });
    } else if (i < STAR_COUNT - GLINT_COUNT) {
      stars.push({
        x,
        y,
        radius: 1.6 + random() * 1.4,
        alpha: 0.04 + random() * 0.06,
        color: TERMINAL_HEX['accent-cyan-hi']
      });
    } else {
      stars.push({
        x,
        y,
        radius: 0.7 + random() * 0.5,
        alpha: 0.28 + random() * 0.25,
        color: TERMINAL_HEX['accent-cyan-hi']
      });
    }
  }
  return stars;
}

/** Рисует фон шахты в контекст текстуры: градиент, дымка, ореол, звёзды, виньетка. */
export function drawMineBackdrop(ctx: CanvasRenderingContext2D, g: BackdropGeometry): void {
  const { width, height, centerX, centerY, radius } = g;
  const far = Math.hypot(width, height);
  const steel = TERMINAL_HEX['surface-steel-hi'];
  const cyanHi = TERMINAL_HEX['accent-cyan-hi'];
  const cyanDeep = TERMINAL_HEX['accent-cyan-deep'];

  // Основа: сталь в центре → обсидиан → почти чёрный край. Центр градиента
  // сдвинут к ключевому свету, чтобы светлое пятно совпало с освещённой гранью.
  const lightX = centerX - radius * 0.22;
  const lightY = centerY - radius * 0.26;
  const base = ctx.createRadialGradient(lightX, lightY, radius * 0.25, lightX, lightY, far);
  base.addColorStop(0, steel);
  base.addColorStop(0.5, UI_COLORS.canvas);
  base.addColorStop(1, UI_COLORS.letterbox);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, width, height);

  // Холодная дымка сверху слева: свет рассеивается в объёме.
  const hazeX = centerX - radius * 0.72;
  const hazeY = centerY - radius * 0.88;
  const haze = ctx.createRadialGradient(hazeX, hazeY, 0, hazeX, hazeY, radius * 2.3);
  haze.addColorStop(0, rgbaHex(UI_COLORS.primary, 0.14));
  haze.addColorStop(0.45, rgbaHex(UI_COLORS.primary, 0.05));
  haze.addColorStop(1, rgbaHex(UI_COLORS.primary, 0));
  ctx.fillStyle = haze;
  ctx.fillRect(0, 0, width, height);

  // Глубина снизу справа: холодный синий уводит угол в тень.
  const depthX = centerX + radius * 1.05;
  const depthY = centerY + radius * 0.95;
  const depth = ctx.createRadialGradient(depthX, depthY, 0, depthX, depthY, radius * 2);
  depth.addColorStop(0, rgbaHex(cyanDeep, 0.16));
  depth.addColorStop(0.55, rgbaHex(cyanDeep, 0.06));
  depth.addColorStop(1, rgbaHex(cyanDeep, 0));
  ctx.fillStyle = depth;
  ctx.fillRect(0, 0, width, height);

  // Ореол за силуэтом: отделяет тёмную стенку астероида от тёмного фона.
  const halo = ctx.createRadialGradient(centerX, centerY, radius * 0.62, centerX, centerY, radius * 1.9);
  halo.addColorStop(0, rgbaHex(cyanHi, 0));
  halo.addColorStop(0.31, rgbaHex(cyanHi, 0.18));
  halo.addColorStop(0.5, rgbaHex(UI_COLORS.primary, 0.08));
  halo.addColorStop(1, rgbaHex(UI_COLORS.primary, 0));
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, width, height);

  // Звёздная пыль: редкие точки в тёмном объёме.
  for (const star of backdropStars()) {
    ctx.globalAlpha = star.alpha;
    ctx.fillStyle = star.color;
    ctx.beginPath();
    ctx.arc(star.x * width, star.y * height, star.radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Виньетка: края уходят в темноту, взгляд остаётся на камне.
  const vignette = ctx.createRadialGradient(centerX, centerY, Math.min(width, height) * 0.42, centerX, centerY, far * 0.62);
  vignette.addColorStop(0, rgbaHex(UI_COLORS.letterbox, 0));
  vignette.addColorStop(1, rgbaHex(UI_COLORS.letterbox, 0.5));
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, width, height);
}
