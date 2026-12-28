import type { Rng } from '../rng';
import {
  ASTEROID_CRATER_CLEARANCE,
  ASTEROID_FALLBACK_GAP_FACTOR,
  ASTEROID_FALLBACK_RADIUS_MARGIN,
  ASTEROID_FALLBACK_RING_OFFSET,
  ASTEROID_FALLBACK_RINGS,
  ASTEROID_FALLBACK_STEPS,
  ASTEROID_NODE_ATTEMPTS,
  ASTEROID_NODE_MIN_DISTANCE,
  ASTEROID_NODE_RADIUS
} from './tuning';
import type { AsteroidCrater, AsteroidNode } from './types';

/** Золотой угол: кандидаты расходятся по кругу ровно, а не слипаются в одном месте. */
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/**
 * Точка годится, если она не внутри кратера и стоит не ближе минимальной
 * дистанции к уже занятым узлам.
 */
function nodeFits(craters: AsteroidCrater[], taken: AsteroidNode[], x: number, y: number): boolean {
  for (const crater of craters) {
    if (Math.hypot(crater.x - x, crater.y - y) < crater.r * ASTEROID_CRATER_CLEARANCE) return false;
  }
  for (const node of taken) {
    if (Math.hypot(node.x - x, node.y - y) < ASTEROID_NODE_MIN_DISTANCE) return false;
  }
  return true;
}

/**
 * Расстановка узлов астероида: места, где могут стоять жилы.
 *
 * Узел не ставится в кратер и не ближе минимальной дистанции к соседу. Случайный
 * отбор может не набрать нужное число узлов: места заняты кратерами и соседями.
 * Тогда недостающие узлы доставляет резервная расстановка — детерминированная,
 * без расхода случайности (см. fallbackNodes).
 */
export function placeNodes(rng: Rng, craters: AsteroidCrater[], count: number): AsteroidNode[] {
  const nodes: AsteroidNode[] = [];
  let attempts = 0;
  while (nodes.length < count && attempts < ASTEROID_NODE_ATTEMPTS) {
    attempts++;
    const angle = rng.next() * Math.PI * 2;
    const distance = Math.sqrt(rng.next()) * ASTEROID_NODE_RADIUS;
    const x = Math.cos(angle) * distance;
    const y = Math.sin(angle) * distance;
    const inCrater = craters.some((crater) => Math.hypot(crater.x - x, crater.y - y) < crater.r * ASTEROID_CRATER_CLEARANCE);
    const tooClose = nodes.some((node) => Math.hypot(node.x - x, node.y - y) < ASTEROID_NODE_MIN_DISTANCE);
    if (inCrater || tooClose) continue;
    nodes.push({ x, y });
  }

  // Резерв: случайный отбор мог не набрать нужное число узлов. Молча отдавать меньше
  // нельзя — индексы жил старых игроков (0–6) должны остаться валидными, — поэтому
  // недостающие узлы доставляются детерминированно, без расхода случайности.
  if (nodes.length < count) {
    nodes.push(...fallbackNodes(craters, count - nodes.length, nodes));
  }
  return nodes;
}

/**
 * Резервное размещение узлов — детерминированное, без случайности.
 *
 * Случайный отбор в asteroid.ts может не набрать нужное число узлов: места заняты
 * кратерами и соседями. Отдавать меньше узлов молча нельзя — индексы жил старых
 * игроков (0–6) стали бы невалидными. Поэтому недостающие узлы доставляются этим
 * проходом: кольца идут от внешнего к внутреннему, углы на кольце разнесены золотым
 * углом, каждая точка проверяется на зазор до кратера и до соседей.
 *
 * Случайность при этом не расходуется: порядок вызовов rng.next() не меняется, так
 * что фазы рельефа остаются теми же, что и при удачном случайном отборе, а форма
 * зависит только от сида.
 *
 * Если нужное число узлов разместить не удалось, бросаем ошибку: астероид с неполным
 * набором узлов сломал бы и инварианты, и индексы жил.
 */
export function fallbackNodes(craters: AsteroidCrater[], count: number, taken: AsteroidNode[] = []): AsteroidNode[] {
  const nodes = [...taken];
  const target = taken.length + count;
  // Соседние кольца дальше минимальной дистанции, поэтому узлы с разных колец не мешают друг другу.
  const gap = ASTEROID_NODE_MIN_DISTANCE * ASTEROID_FALLBACK_GAP_FACTOR;
  for (let ring = 0; ring < ASTEROID_FALLBACK_RINGS && nodes.length < target; ring++) {
    const radius = ASTEROID_NODE_RADIUS - ring * gap - ASTEROID_FALLBACK_RADIUS_MARGIN;
    if (radius <= 0) break;
    for (let step = 0; step < ASTEROID_FALLBACK_STEPS && nodes.length < target; step++) {
      const angle = (step * GOLDEN_ANGLE + ring * ASTEROID_FALLBACK_RING_OFFSET) % (Math.PI * 2);
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      if (!nodeFits(craters, nodes, x, y)) continue;
      nodes.push({ x, y });
    }
  }
  if (nodes.length < target) {
    throw new Error(`Астероид: не удалось разместить ${count} узлов, размещено ${nodes.length - taken.length}`);
  }
  return nodes.slice(taken.length);
}
