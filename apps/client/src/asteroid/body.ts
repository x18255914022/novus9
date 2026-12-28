import {
  ASTEROID_CRATER_CLEARANCE,
  TERMINAL_HEX,
  UI_COLORS,
  rgbaHex,
  shadeHex,
  type AsteroidShape
} from '@novus/shared';
import {
  ASTEROID_BIG_SCALE,
  ASTEROID_CORE_GAP,
  ASTEROID_CORE_RATIO,
  ASTEROID_DEPTH,
  ASTEROID_FRAME_FLATTEN,
  ASTEROID_HALO_GAP,
  ASTEROID_MEGA_PULSE,
  ASTEROID_MEGA_PULSE_MAX,
  ASTEROID_MEGA_PULSE_MIN,
  ASTEROID_NODE_LIMIT,
  ASTEROID_NODE_MIN_SCREEN,
  ASTEROID_RELIEF,
  ASTEROID_SQUASH
} from './tuning';

/** Точка в экранных координатах. */
export interface Point {
  x: number;
  y: number;
}

/** Астероид, готовый к отрисовке: всё в экранных координатах. */
export interface AsteroidView {
  center: Point;
  outline: Point[];
  nodes: Point[];
  craters: { x: number; y: number; rx: number; ry: number }[];
  /**
   * Высота рельефа в координатах формы. Необязательна: без неё грань рисуется
   * без подсветки выпуклостей, но форма и узлы остаются верными.
   */
  relief?: (x: number, y: number) => number;
}

/**
 * Проекция формы астероида в экранные координаты: верхняя грань сплющена,
 * рельеф поднимает точку вверх, узлы и кратеры переезжают вместе с гранью.
 *
 * Порядок узлов не меняется: индекс в массиве — это номер жилы на сервере.
 */
export function asteroidView(shape: AsteroidShape, cx: number, cy: number, radius: number): AsteroidView {
  const project = (x: number, y: number): Point => ({
    x: cx + x * radius,
    y: cy + y * radius * ASTEROID_SQUASH - shape.heightAt(x, y) * radius * ASTEROID_RELIEF
  });
  const nodes = shape.nodes.map((node) => ({ x: node.x, y: node.y }));
  separateNodes(nodes, shape, project, radius);
  return {
    center: { x: cx, y: cy },
    outline: shape.outline.map((point) => project(Math.cos(point.angle) * point.radius, Math.sin(point.angle) * point.radius)),
    nodes: nodes.map((node) => project(node.x, node.y)),
    craters: shape.craters.map((crater) => {
      const point = project(crater.x, crater.y);
      return { x: point.x, y: point.y, rx: crater.r * radius, ry: crater.r * radius * ASTEROID_SQUASH };
    }),
    relief: (x: number, y: number) => shape.heightAt(x, y)
  };
}

/** Минимальная экранная дистанция между узлами астероида. */
export function minNodeDistance(view: AsteroidView): number {
  let min = Infinity;
  for (let i = 0; i < view.nodes.length; i++) {
    for (let j = i + 1; j < view.nodes.length; j++) {
      const distance = Math.hypot(view.nodes[i].x - view.nodes[j].x, view.nodes[i].y - view.nodes[j].y);
      if (distance < min) min = distance;
    }
  }
  return min;
}

/**
 * Радиус зоны нажатия жилы: половина минимальной дистанции между узлами,
 * но не больше veinRadius. Зоны нажатия соседних жил не пересекаются.
 */
export function veinHitRadius(view: AsteroidView, veinRadius: number, scale = 1): number {
  return Math.min(veinRadius * scale, minNodeDistance(view) / 2);
}

/**
 * Предел ядра соседней жилы: ореол места не должен накрывать это ядро.
 *
 * Берётся худший случай — большая жила, — иначе ореол мог бы накрыть ядро
 * соседа, который вырос.
 */
export function neighbourCoreBound(view: AsteroidView, veinRadius: number): number {
  return Math.min(veinRadius * ASTEROID_BIG_SCALE * ASTEROID_CORE_RATIO, minNodeDistance(view) / 2);
}

/**
 * Предел места жилы: половина минимальной дистанции между узлами и расстояние
 * до ближайшего соседа за вычетом его ядра.
 *
 * Оба ореола — обычный и большой — считаются от этого предела. Поэтому большой
 * ореол никогда не выходит меньше обычного, а ореол не накрывает ядро соседа.
 */
export function placeLimit(view: AsteroidView, index: number, coreBound: number): number {
  const limit = minNodeDistance(view) / 2;
  return Math.min(limit, nodeNeighbourDistance(view, index) - coreBound - 2);
}

/** Радиус ореола жилы: от общего предела места. */
export function haloRadius(view: AsteroidView, index: number, veinRadius: number, scale: number, coreBound: number): number {
  return Math.min(veinRadius * scale + ASTEROID_HALO_GAP, placeLimit(view, index, coreBound));
}

/** Радиус плотного ядра жилы: меньше ореола и не накрывает ядро соседа. */
export function coreRadius(view: AsteroidView, index: number, veinRadius: number, scale: number, coreBound: number): number {
  const limit = placeLimit(view, index, coreBound);
  return Math.max(0, Math.min(veinRadius * scale * ASTEROID_CORE_RATIO, limit - ASTEROID_CORE_GAP));
}

/** Расстояние от узла до ближайшего соседнего узла. */
export function nodeNeighbourDistance(view: AsteroidView, index: number): number {
  const node = view.nodes[index];
  if (!node) return Infinity;
  let min = Infinity;
  for (let i = 0; i < view.nodes.length; i++) {
    if (i === index) continue;
    const distance = Math.hypot(view.nodes[i].x - node.x, view.nodes[i].y - node.y);
    if (distance < min) min = distance;
  }
  return min;
}

/**
 * Радиус зоны нажатия мега-жилы.
 *
 * Мега-жила лежит поверх соседей, и её зона нажатия не должна перехватывать
 * тап по ним: зона заканчивается за половину расстояния до ближайшего узла.
 */
export function megaHitRadius(view: AsteroidView, spot: number, veinRadius: number): number {
  const limit = minNodeDistance(view) / 2;
  const room = nodeNeighbourDistance(view, spot) - limit - 2;
  return Math.min(veinRadius * 1.4, Math.max(0, room));
}

/**
 * Радиус видимого ядра мега-жилы: золотой диск целиком попадает в зону
 * нажатия и при этом не накрывает ядро соседней жилы.
 */
export function megaCoreRadius(view: AsteroidView, spot: number, veinRadius: number, scale: number): number {
  const limit = minNodeDistance(view) / 2;
  return Math.min(veinRadius * scale, limit, megaHitRadius(view, spot, veinRadius));
}

/**
 * Геометрия мега-жилы: видимое кольцо, зона нажатия и плотное ядро «М».
 *
 * Кольцо и зона — одна величина: игрок целится в золотое кольцо и должен
 * попасть в мегу. Раньше кольцо было втрое больше зоны, и тап по нему
 * пропадал. Собираем всё одной структурой, чтобы кольцо и зона не разошлись.
 */
export interface MegaGeometry {
  /** Радиус видимого золотого кольца. */
  ring: number;
  /** Радиус зоны нажатия: равен кольцу. */
  hit: number;
  /** Радиус плотного ядра «М». */
  core: number;
}

/** Геометрия мега-жилы для места с заданным номером узла. */
export function megaGeometry(view: AsteroidView, spot: number, veinRadius: number): MegaGeometry {
  const hit = megaHitRadius(view, spot, veinRadius);
  return {
    ring: hit,
    hit,
    core: megaCoreRadius(view, spot, veinRadius, ASTEROID_BIG_SCALE * ASTEROID_CORE_RATIO)
  };
}

/**
 * Разводит узлы в экранных координатах: пока есть пара ближе минимальной
 * дистанции, узлы расходятся вдоль соединяющей прямой и остаются внутри тела.
 */
function separateNodes(nodes: Point[], shape: AsteroidShape, project: (x: number, y: number) => Point, radius: number): void {
  // Разводим с запасом к инварианту: сетка камня не должна его нарушать.
  const minScreen = (ASTEROID_NODE_MIN_SCREEN + 0.01) * radius;
  for (let round = 0; round < 400; round++) {
    const screen = nodes.map((node) => project(node.x, node.y));
    let moved = false;
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const dx = screen[j].x - screen[i].x;
        const dy = screen[j].y - screen[i].y;
        const distance = Math.hypot(dx, dy);
        if (distance >= minScreen) continue;
        const ux = distance > 0.001 ? dx / distance : 1;
        const uy = distance > 0.001 ? dy / distance : 0;
        // Половину нехватки каждый узел берёт на себя, плюс запас на дробные шаги.
        const push = (minScreen - distance) / 2 + 1;
        const stepX = (push * ux) / radius;
        const stepY = (push * uy) / (radius * ASTEROID_SQUASH);
        nodes[i].x -= stepX;
        nodes[i].y -= stepY;
        nodes[j].x += stepX;
        nodes[j].y += stepY;
        moved = true;
      }
    }
    clampNodes(nodes);
    if (!moved) break;
  }
  liftOutOfCraters(nodes, shape, project, radius);
}

/**
 * Держит узел внутри тела: узел за контуром — жила в воздухе.
 *
 * Кратеры разбираются отдельным проходом: пока узлы расходятся, они могут
 * заехать в вмятину, и выталкивать их оттуда сразу мешало бы разведению.
 */
function clampNodes(nodes: Point[]): void {
  for (const node of nodes) {
    const distance = Math.hypot(node.x, node.y);
    if (distance > ASTEROID_NODE_LIMIT && distance > 0.001) {
      node.x = (node.x / distance) * ASTEROID_NODE_LIMIT;
      node.y = (node.y / distance) * ASTEROID_NODE_LIMIT;
    }
  }
}

/**
 * Выталкивает узлы из кратеров: узел в яме — жила в вмятине. Если места вне
 * кратера нет, узел остаётся на месте: расстояние между жилами важнее.
 */
function liftOutOfCraters(nodes: Point[], shape: AsteroidShape, project: (x: number, y: number) => Point, radius: number): void {
  const minScreen = (ASTEROID_NODE_MIN_SCREEN + 0.01) * radius;
  for (const node of nodes) {
    for (const crater of shape.craters) {
      const dx = node.x - crater.x;
      const dy = node.y - crater.y;
      const distance = Math.hypot(dx, dy);
      const clearance = crater.r * ASTEROID_CRATER_CLEARANCE;
      if (distance >= clearance || distance < 0.001) continue;
      const ux = dx / distance;
      const uy = dy / distance;
      // Ищем точку у края кратера, от которой до всех остальных узлов далеко.
      let best: Point | null = null;
      let bestDistance = -1;
      for (const scale of [1, 1.1, 1.2, 1.35, 1.5, 1.7]) {
        for (let step = 0; step < 24; step++) {
          const angle = (step / 24) * Math.PI * 2;
          const candidate = {
            x: crater.x + (ux * Math.cos(angle) - uy * Math.sin(angle)) * clearance * scale,
            y: crater.y + (ux * Math.sin(angle) + uy * Math.cos(angle)) * clearance * scale
          };
          const fromCenter = Math.hypot(candidate.x, candidate.y);
          if (fromCenter > ASTEROID_NODE_LIMIT) continue;
          // Кандидат не должен попасть в другой кратер.
          const inCrater = shape.craters.some((other) => Math.hypot(other.x - candidate.x, other.y - candidate.y) < other.r);
          if (inCrater) continue;
          const screen = project(candidate.x, candidate.y);
          const nearest = nodes.reduce((min, other) => {
            if (other === node) return min;
            const point = project(other.x, other.y);
            return Math.min(min, Math.hypot(point.x - screen.x, point.y - screen.y));
          }, Infinity);
          if (nearest < minScreen) continue;
          if (nearest > bestDistance) {
            bestDistance = nearest;
            best = candidate;
          }
        }
      }
      if (best) {
        node.x = best.x;
        node.y = best.y;
      }
    }
  }
}

/** Направление ключевого света в экранных координатах: сверху слева. */
const LIGHT_X = -0.78;
const LIGHT_Y = -0.63;

/** Длина вектора света: направление нормализуется один раз. */
const LIGHT_LENGTH = Math.hypot(LIGHT_X, LIGHT_Y);

/**
 * Тело астероида: тень, боковая стенка, верхняя грань, кратеры и ободок.
 *
 * Свет один и тот же по всей сцене — сверху слева, как у фона шахты
 * (scenes/backdrop.ts). Грань ловит ключевой блик у верхнего левого края и
 * уходит в собственную тень справа снизу; стенка светлее у кромки и темнеет
 * книзу; ободок горит на обращённых к свету сегментах и гаснет в тени.
 * Цвета — из палитры: своих hex-литералов в клиенте нет.
 */
export function drawAsteroidBody(ctx: CanvasRenderingContext2D, view: AsteroidView, radius: number): void {
  const body = TERMINAL_HEX['asteroid-body'];
  const shade = TERMINAL_HEX['asteroid-shade'];
  const cyanHi = TERMINAL_HEX['accent-cyan-hi'];
  const depth = radius * ASTEROID_DEPTH;
  const center = view.center;

  // Падающая тень: мягкое пятно, сдвинутое от света — вниз и вправо.
  ctx.save();
  ctx.translate(center.x + radius * 0.1, center.y + depth + radius * 0.09);
  ctx.scale(1, 0.62);
  const shadow = ctx.createRadialGradient(0, 0, radius * 0.1, 0, 0, radius * 1.02);
  shadow.addColorStop(0, rgbaHex(UI_COLORS.letterbox, 0.86));
  shadow.addColorStop(0.55, rgbaHex(UI_COLORS.letterbox, 0.52));
  shadow.addColorStop(1, rgbaHex(UI_COLORS.letterbox, 0));
  ctx.fillStyle = shadow;
  ctx.beginPath();
  ctx.ellipse(0, 0, radius * 1.02, radius * 1.02, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Контактная тень прямо под телом: камень не парит над пустотой.
  ctx.save();
  ctx.translate(center.x, center.y + depth * 0.92);
  ctx.scale(1, 0.55);
  const contact = ctx.createRadialGradient(0, 0, radius * 0.05, 0, 0, radius * 0.78);
  contact.addColorStop(0, rgbaHex(UI_COLORS.letterbox, 0.7));
  contact.addColorStop(0.7, rgbaHex(UI_COLORS.letterbox, 0.36));
  contact.addColorStop(1, rgbaHex(UI_COLORS.letterbox, 0));
  ctx.fillStyle = contact;
  ctx.beginPath();
  ctx.ellipse(0, 0, radius * 0.78, radius * 0.78, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Боковая стенка: у кромки грани светлее, книзу темнеет; слева светлее,
  // справа темнее — ключевой свет приходит сверху слева.
  ctx.beginPath();
  traceOutline(ctx, view.outline, depth);
  const wall = ctx.createLinearGradient(
    center.x - radius,
    center.y - radius * 0.2,
    center.x + radius,
    center.y + radius * ASTEROID_SQUASH + depth
  );
  wall.addColorStop(0, shadeHex(body, -0.24));
  wall.addColorStop(0.5, shadeHex(body, -0.42));
  wall.addColorStop(1, shadeHex(body, -0.64));
  ctx.fillStyle = wall;
  ctx.fill();

  // Грань нависает над стенкой и бросает на её верхний край полосу тени.
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = rgbaHex(UI_COLORS.letterbox, 0.5);
  ctx.lineWidth = Math.max(2, radius * 0.045);
  ctx.beginPath();
  traceOutline(ctx, view.outline, radius * 0.045);
  ctx.stroke();
  ctx.restore();

  // Верхняя грань: светлее навстречу свету, темнее в сторону тени.
  ctx.beginPath();
  traceOutline(ctx, view.outline);
  const face = ctx.createLinearGradient(
    center.x - radius * 0.85,
    center.y - radius * ASTEROID_SQUASH * 0.85,
    center.x + radius * 0.85,
    center.y + radius * ASTEROID_SQUASH * 0.85
  );
  face.addColorStop(0, shadeHex(body, 0.32));
  face.addColorStop(0.42, shadeHex(body, 0.1));
  face.addColorStop(0.72, body);
  face.addColorStop(1, shadeHex(body, -0.34));
  ctx.fillStyle = face;
  ctx.fill();

  // Рельеф, блик и кратеры — строго по силуэту грани: пятна не должны вылезать за камень.
  ctx.save();
  ctx.clip();

  // Ключевой блик: холодное пятно света на обращённой к нему части грани.
  const keyX = center.x - radius * 0.42;
  const keyY = center.y - radius * ASTEROID_SQUASH * 0.45;
  const key = ctx.createRadialGradient(keyX, keyY, 0, keyX, keyY, radius * 0.95);
  key.addColorStop(0, rgbaHex(cyanHi, 0.17));
  key.addColorStop(0.5, rgbaHex(cyanHi, 0.06));
  key.addColorStop(1, rgbaHex(cyanHi, 0));
  ctx.fillStyle = key;
  ctx.fillRect(center.x - radius * 1.2, center.y - radius * 1.2, radius * 2.4, radius * 2.4);

  // Терминатор: правый нижний край уходит в собственную тень.
  const termX = center.x + radius * 0.5;
  const termY = center.y + radius * ASTEROID_SQUASH * 0.45;
  const terminator = ctx.createRadialGradient(termX, termY, 0, termX, termY, radius);
  terminator.addColorStop(0, rgbaHex(UI_COLORS.letterbox, 0.36));
  terminator.addColorStop(0.6, rgbaHex(UI_COLORS.letterbox, 0.15));
  terminator.addColorStop(1, rgbaHex(UI_COLORS.letterbox, 0));
  ctx.fillStyle = terminator;
  ctx.fillRect(center.x - radius * 1.2, center.y - radius * 1.2, radius * 2.4, radius * 2.4);

  // Рельеф: выпуклости ловят свет, впадины уходят в тень. Без него грань — плоское пятно.
  if (view.relief) drawRelief(ctx, view, radius);

  // Кратеры: тёмная вмятина, подсвеченный верхний край и светлый внутренний склон.
  for (const crater of view.craters) {
    const gradient = ctx.createRadialGradient(
      crater.x - crater.rx * 0.3,
      crater.y - crater.ry * 0.4,
      crater.rx * 0.1,
      crater.x,
      crater.y,
      crater.rx
    );
    gradient.addColorStop(0, shadeHex(shade, -0.3));
    gradient.addColorStop(0.72, shade);
    gradient.addColorStop(0.92, shadeHex(shade, -0.45));
    gradient.addColorStop(1, shadeHex(body, -0.15));
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.ellipse(crater.x, crater.y, crater.rx, crater.ry, 0, 0, Math.PI * 2);
    ctx.fill();
    // Внутренний склон, обращённый к свету (нижняя часть чаши), чуть светлее.
    ctx.strokeStyle = rgbaHex(cyanHi, 0.18);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(crater.x, crater.y, crater.rx * 0.86, crater.ry * 0.86, 0, Math.PI * 0.08, Math.PI * 0.72);
    ctx.stroke();
    // Подсвеченный верхний край вмятины: он светлее камня, а не ярче жил.
    ctx.strokeStyle = rgbaHex(cyanHi, 0.5);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(crater.x, crater.y, crater.rx, crater.ry, 0, Math.PI * 0.95, Math.PI * 1.8);
    ctx.stroke();
  }

  // Внутренний блик кромки: грань ловит свет по верхнему левому краю.
  const bevel = ctx.createLinearGradient(
    center.x - radius,
    center.y - radius * ASTEROID_SQUASH,
    center.x + radius,
    center.y + radius * ASTEROID_SQUASH
  );
  bevel.addColorStop(0, rgbaHex(cyanHi, 0.3));
  bevel.addColorStop(0.5, rgbaHex(UI_COLORS.primary, 0.12));
  bevel.addColorStop(1, rgbaHex(UI_COLORS.primary, 0));
  ctx.strokeStyle = bevel;
  ctx.lineWidth = Math.max(2, radius * 0.025);
  ctx.beginPath();
  traceOutline(ctx, view.outline);
  ctx.stroke();
  ctx.restore();

  // Ободок тела: на свету — холодный луч, в тени — приглушённая линия силуэта.
  const edge = ctx.createLinearGradient(
    center.x - radius,
    center.y - radius * ASTEROID_SQUASH,
    center.x + radius,
    center.y + radius * ASTEROID_SQUASH
  );
  edge.addColorStop(0, rgbaHex(cyanHi, 0.65));
  edge.addColorStop(0.5, rgbaHex(UI_COLORS.primary, 0.5));
  edge.addColorStop(1, rgbaHex(TERMINAL_HEX['accent-cyan-deep'], 0.8));
  ctx.lineJoin = 'round';
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  traceOutline(ctx, view.outline);
  ctx.stroke();

  // Ключевой и ответный ободок по сегментам: обращённые к свету горят ярче и
  // толще, теневая сторона получает слабый отражённый свет — силуэт не пропадает.
  const lx = LIGHT_X / LIGHT_LENGTH;
  const ly = LIGHT_Y / LIGHT_LENGTH;
  for (let index = 0; index < view.outline.length; index++) {
    const from = view.outline[index];
    const to = view.outline[(index + 1) % view.outline.length];
    const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    const lit = facing(mid, center, lx, ly);
    const bounce = facing(mid, center, -lx, -ly);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    if (lit > 0.25) {
      const strength = (lit - 0.25) / 0.75;
      // Мягкое широкое свечение под лучом: свет без неона.
      ctx.strokeStyle = rgbaHex(cyanHi, 0.16 * strength);
      ctx.lineWidth = 4 + 2 * strength;
      ctx.stroke();
      ctx.strokeStyle = rgbaHex(cyanHi, 0.3 + 0.45 * strength);
      ctx.lineWidth = 1.3 + 1.2 * strength;
      ctx.stroke();
    }
    if (bounce > 0.4) {
      const strength = (bounce - 0.4) / 0.6;
      ctx.strokeStyle = rgbaHex(UI_COLORS.primary, 0.4 * strength);
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }
  }
}

/** Трассирует замкнутый контур с вертикальным сдвигом: грань, стенка, тень под кромкой. */
function traceOutline(ctx: CanvasRenderingContext2D, outline: Point[], offsetY = 0): void {
  outline.forEach((point, index) => (index ? ctx.lineTo(point.x, point.y + offsetY) : ctx.moveTo(point.x, point.y + offsetY)));
  ctx.closePath();
}

/** Насколько контур в точке смотрит навстречу направлению света (0..1). */
function facing(point: Point, center: Point, dx: number, dy: number): number {
  const nx = point.x - center.x;
  const ny = point.y - center.y;
  const length = Math.hypot(nx, ny) || 1;
  return Math.max(0, (nx / length) * dx + (ny / length) * dy);
}

/**
 * Подсветка рельефа: мягкие пятна света и тени по высоте поверхности.
 * Рисуется один раз в текстуру тела, поэтому цена не важна.
 */
function drawRelief(ctx: CanvasRenderingContext2D, view: AsteroidView, radius: number): void {
  const body = TERMINAL_HEX['asteroid-body'];
  const relief = view.relief;
  if (!relief) return;
  const step = 0.26;
  const blob = radius * 0.3;
  for (let gy = -0.95; gy <= 0.95; gy += step) {
    for (let gx = -0.95; gx <= 0.95; gx += step) {
      const height = relief(gx, gy);
      if (Math.abs(height) < 0.12) continue;
      const x = view.center.x + gx * radius;
      const y = view.center.y + gy * radius * ASTEROID_SQUASH - height * radius * ASTEROID_RELIEF;
      const color = height > 0 ? shadeHex(body, 0.58) : shadeHex(body, -0.52);
      // Пятна перекрываются, поэтому альфа держится низкой: иначе грань выцветает в серый.
      const alpha = Math.min(0.2, Math.abs(height) * 0.2);
      const gradient = ctx.createRadialGradient(x, y, 0, x, y, blob);
      gradient.addColorStop(0, rgbaHex(color, alpha));
      gradient.addColorStop(1, rgbaHex(color, 0));
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.ellipse(x, y, blob, blob * ASTEROID_SQUASH, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
