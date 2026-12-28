import { describe, expect, it } from 'vitest';
import { asteroidSeed, asteroidShape, asteroidStartingNodes } from '@novus/shared';
import { ASTEROID_BIG_SCALE, ASTEROID_FRAME_FLATTEN, holoView } from '../src/asteroid';
import { computeMineGeometry, layoutForHud, VEIN_HUD_PAD, type MineGeometry } from '../src/scenes/mineLayout';

const W = 360;
/** 360×640, свежий игрок с подсказкой: замер с живой страницы (shift.mjs). */
const AREA_WITH_HINT = { top: 114, bottom: 208.5 };
/** 360×640 после 5-й руды: подсказка исчезла, панель квоты стала ниже на 37.4 px. */
const AREA_WITHOUT_HINT = { top: 114, bottom: 245.89 };

const fresh = (area: { top: number; bottom: number }, width = W): MineGeometry => computeMineGeometry(width, 640, area);

/** Вертикали всех мест жил астероида в геометрии поля. */
function nodeYs(g: MineGeometry, seed = asteroidSeed('player-1')): number[] {
  const view = holoView(asteroidShape(seed), g.centerX, g.centerY, g.radius);
  return view.nodes.map((node) => node.y);
}

/** Вертикали стартовых жил игрока. */
function startingYs(g: MineGeometry, seed = asteroidSeed('player-1')): number[] {
  const ys = nodeYs(g, seed);
  return asteroidStartingNodes(seed).map((spot) => ys[spot]);
}

describe('раскладка поля шахты', () => {
  it('360×640: тело ограничено полом ширины и центрируется в свободной области', () => {
    const g = fresh(AREA_WITH_HINT);
    expect(g.radius).toBe(72); // width * 0.2
    expect(g.veinRadius).toBeCloseTo(16.2);
    expect(g.centerX).toBe(180);
    expect(g.centerY).toBeCloseTo((114 + 208.5) / 2);
  });

  it('на высоком экране радиус растёт до 0.36 ширины, в тесноте — по высоте тела', () => {
    expect(computeMineGeometry(430, 932, { top: 80, bottom: 526 }).radius).toBeCloseTo(430 * 0.36);
    const half = (280 - 80) / 2;
    const veinRadius = 430 * 0.045;
    expect(computeMineGeometry(430, 932, { top: 80, bottom: 280 }).radius).toBeCloseTo(
      (half - veinRadius * ASTEROID_BIG_SCALE - 6) / ASTEROID_FRAME_FLATTEN
    );
    // Совсем тесная полоса держит пол 0.2 ширины.
    expect(computeMineGeometry(430, 932, { top: 80, bottom: 160 }).radius).toBeCloseTo(430 * 0.2);
  });

  it('все места жил попадают в свободную полосу 360×640 с запасом VEIN_HUD_PAD', () => {
    const g = fresh(AREA_WITH_HINT);
    for (const y of nodeYs(g)) {
      expect(y).toBeGreaterThanOrEqual(AREA_WITH_HINT.top + VEIN_HUD_PAD);
      expect(y).toBeLessThanOrEqual(AREA_WITH_HINT.bottom - VEIN_HUD_PAD);
    }
  });

  it('H-2: исчезновение подсказки (панель стала ниже) не двигает стартовые жилы', () => {
    const before = fresh(AREA_WITH_HINT);
    expect(layoutForHud(before, AREA_WITHOUT_HINT, startingYs(before))).toEqual({ kind: 'keep' });
  });

  it('рост HUD поверх подсказки не двигает поле, пока активные жилы в свободной области', () => {
    const g = fresh(AREA_WITH_HINT);
    expect(layoutForHud(g, { top: 114, bottom: 224 }, startingYs(g))).toEqual({ kind: 'keep' });
  });

  it('если HUD накрыл жилу, поле сдвигается ровно на нахлёст и остаётся в свободной области', () => {
    const g = fresh(AREA_WITH_HINT);
    const veins = startingYs(g);
    const top = 150; // верхние чипы выросли и накрыли стартовые жилы
    const decision = layoutForHud(g, { top, bottom: AREA_WITH_HINT.bottom }, veins);
    expect(decision.kind).toBe('nudge');
    if (decision.kind !== 'nudge') return;
    expect(decision.centerY).toBeCloseTo(g.centerY + (top + VEIN_HUD_PAD - Math.min(...veins)));
    expect(decision.centerY).toBeGreaterThan(g.centerY);
  });

  it('рост верхних чипов сдвигает поле вниз, только если жила ушла под чипы', () => {
    const g = fresh(AREA_WITH_HINT);
    const veinY = g.centerY - 0.553 * g.radius;
    const decision = layoutForHud(g, { top: 142, bottom: 245.9 }, [veinY]);
    expect(decision.kind).toBe('nudge');
    if (decision.kind !== 'nudge') return;
    expect(decision.centerY).toBeCloseTo(g.centerY + (142 + VEIN_HUD_PAD - veinY));
  });

  it('когда полоса уже размаха жил, раскладка пересчитывается заново', () => {
    const g = fresh(AREA_WITH_HINT);
    const veins = [g.centerY - 0.553 * g.radius, g.centerY + 0.553 * g.radius];
    expect(layoutForHud(g, { top: 114, bottom: 186 }, veins)).toEqual({ kind: 'recompute' });
  });

  it('без активных жил поле не двигается', () => {
    const g = fresh(AREA_WITH_HINT);
    expect(layoutForHud(g, { top: 114, bottom: 150 }, [])).toEqual({ kind: 'keep' });
  });
});
