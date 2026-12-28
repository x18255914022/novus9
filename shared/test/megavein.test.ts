import { describe, expect, it } from 'vitest';
import { MEGA_VEIN_HP, MEGA_VEIN_MAX_TAPS, MEGA_VEIN_MIN_TAPS, MEGA_VEIN_TTL_MS } from '../src/config';
import { asteroidNodeCount, asteroidSeed } from '../src/asteroid';
import { mulberry32, type Rng } from '../src/rng';
import {
  applyMegaHit,
  applyMegaMiss,
  createMegaVein,
  megaVeinAmount,
  megaVeinDrops,
  megaVeinLevel,
  megaVeinSpawnChance,
  rollMegaVein,
  settleMegaVein
} from '../src/sim/megavein';
import { createPlayerState } from '../src/sim/state';
import type { PlayerState } from '../src/types';

function player(): PlayerState {
  return createPlayerState('p1', 'Тест', 'crystal', 0);
}

/** Генератор, который всегда выдаёт одно и то же число. */
function fixed(value: number): Rng {
  return { next: () => value };
}

/** Все узлы астероида игрока: по ним можно поставить мега-жилу. */
function nodeSpots(): number[] {
  return Array.from({ length: asteroidNodeCount(asteroidSeed('p1')) }, (_, index) => index);
}

describe('мега-жила: правила', () => {
  it('даёт 1 + уровень бура каждой базовой руды, редкой руды нет', () => {
    const state = { ...player(), drill: 2 };
    const drops = megaVeinDrops(state);
    expect(drops).toHaveLength(4);
    expect(drops.map((d) => d.color)).toEqual(['red', 'blue', 'green', 'black']);
    expect(drops.every((d) => d.amount === 3)).toBe(true);
    expect(drops.every((d) => d.level === 3)).toBe(true);
    expect(megaVeinAmount(0)).toBe(1);
    expect(megaVeinLevel(0)).toBe(1);
  });

  it('уровень руды не выше пятого', () => {
    expect(megaVeinLevel(5)).toBe(5);
  });

  it('число тапов по жиле — случайное из 5..15, HP всегда 5', () => {
    const rng = mulberry32(4);
    const spots = nodeSpots();
    for (let i = 0; i < 200; i++) {
      const vein = createMegaVein(rng, 0, 'm1', spots);
      expect(vein.tapsLeft).toBeGreaterThanOrEqual(MEGA_VEIN_MIN_TAPS);
      expect(vein.tapsLeft).toBeLessThanOrEqual(MEGA_VEIN_MAX_TAPS);
      expect(vein.tapsLeft).toBe(vein.maxTaps);
      expect(vein.hp).toBe(MEGA_VEIN_HP);
      expect(vein.spot).toBeGreaterThanOrEqual(0);
      expect(vein.spot).toBeLessThan(spots.length);
    }
  });

  it('удар тратит один тап и приносит гарантированную добычу', () => {
    // Суббота — нейтральный день недели: без цветного бонуса и воскресных +25%.
    const neutral = Date.UTC(1970, 0, 3, 12);
    const state = { ...player(), megaVein: createMegaVein(fixed(0), neutral, 'm1', nodeSpots()) };
    const hit = applyMegaHit(state, neutral);
    expect(hit.drops).toHaveLength(4);
    expect(hit.state.megaVein!.tapsLeft).toBe(state.megaVein!.tapsLeft - 1);
    expect(hit.state.stock['1:red']).toBe(1);
    expect(hit.state.stock['1:blue']).toBe(1);
  });

  it('исчерпав тапы, жила исчезает', () => {
    const vein = { ...createMegaVein(fixed(0), 0, 'm1', nodeSpots()), tapsLeft: 1 };
    const hit = applyMegaHit({ ...player(), megaVein: vein }, 0);
    expect(hit.state.megaVein).toBeNull();
  });

  it('промах отнимает HP, а пятый промах убирает жилу', () => {
    let state: PlayerState = { ...player(), megaVein: createMegaVein(fixed(0), 0, 'm1', nodeSpots()) };
    for (let i = 0; i < MEGA_VEIN_HP - 1; i++) {
      state = applyMegaMiss(state, 0);
      expect(state.megaVein!.hp).toBe(MEGA_VEIN_HP - i - 1);
    }
    state = applyMegaMiss(state, 0);
    expect(state.megaVein).toBeNull();
  });

  it('истёкшая жила исчезает при приведении состояния к текущему моменту', () => {
    const state = { ...player(), megaVein: createMegaVein(fixed(0), 0, 'm1', nodeSpots()) };
    expect(settleMegaVein(state, MEGA_VEIN_TTL_MS - 1).megaVein).not.toBeNull();
    expect(settleMegaVein(state, MEGA_VEIN_TTL_MS).megaVein).toBeNull();
  });

  it('шанс появления растёт с числом тапов', () => {
    expect(megaVeinSpawnChance(0)).toBe(0);
    expect(megaVeinSpawnChance(1)).toBeCloseTo(0.002, 5);
    expect(megaVeinSpawnChance(1000)).toBeGreaterThan(0.8);
  });

  it('при живой жиле новая не появляется', () => {
    const state = { ...player(), megaVein: createMegaVein(fixed(0), 0, 'm1', nodeSpots()) };
    expect(rollMegaVein(state, 100, fixed(0), 0, () => 'm2').megaVein!.id).toBe('m1');
  });

  it('без жилы шанс срабатывает и жила появляется', () => {
    const next = rollMegaVein(player(), 100, fixed(0), 0, () => 'm2');
    expect(next.megaVein).not.toBeNull();
    expect(next.megaVein!.id).toBe('m2');
  });

  it('мега-жила не появляется на месте обычной жилы', () => {
    const state = {
      ...player(),
      veins: [
        { spot: 2, tapsLeft: 10, maxTaps: 10 },
        { spot: 4, tapsLeft: 10, maxTaps: 10 }
      ]
    };
    // sequence: 0 — срабатывает шанс появления, 0 — maxTaps, 0.3 — выбор свободного узла.
    const values = [0, 0, 0.3];
    let index = 0;
    const rng: Rng = { next: () => values[index++] ?? 0 };
    const next = rollMegaVein(state, 100, rng, 0, () => 'm2');
    expect(next.megaVein).not.toBeNull();
    const taken = new Set(state.veins.map((v) => v.spot));
    expect(taken.has(next.megaVein!.spot)).toBe(false);
  });

  it('мега-жила не появляется, когда свободных узлов нет', () => {
    const state = {
      ...player(),
      veins: Array.from({ length: asteroidNodeCount(asteroidSeed('p1')) }, (_, spot) => ({ spot, tapsLeft: 10, maxTaps: 10 }))
    };
    const next = rollMegaVein(state, 100, fixed(0), 0, () => 'm2');
    expect(next).toBe(state);
  });

  it('мега-жила встаёт на свободный узел', () => {
    const state = {
      ...player(),
      veins: [{ spot: 0, tapsLeft: 10, maxTaps: 10 }]
    };
    const next = rollMegaVein(state, 100, fixed(0), 0, () => 'm2');
    expect(next.megaVein).not.toBeNull();
    expect(next.megaVein!.spot).not.toBe(0);
  });
});
describe('недельный календарь мега-жилы', () => {
  const thursday = Date.UTC(2026, 11, 24, 12);
  const saturday = Date.UTC(2026, 11, 26, 12);
  const sunday = Date.UTC(2026, 11, 27, 12);

  it('в цветной день удваивается только доля своего цвета', () => {
    const state = { ...player(), drill: 1 };
    expect(megaVeinDrops(state, thursday).map((d) => [d.color, d.amount])).toEqual([
      ['red', 4], ['blue', 2], ['green', 2], ['black', 2]
    ]);
    expect(megaVeinDrops(state, saturday).every((d) => d.amount === 2)).toBe(true);
  });

  it('в воскресенье все базовые цвета +25%', () => {
    const state = { ...player(), drill: 1 };
    expect(megaVeinDrops(state, sunday).every((d) => d.amount === 2.5)).toBe(true);
  });

  it('удар по мега-жиле получает недельные множители от now', () => {
    const state = { ...player(), megaVein: createMegaVein(fixed(0), thursday, 'm1', nodeSpots()) };
    const hit = applyMegaHit(state, thursday);
    expect(hit.state.stock['1:red']).toBe(2);
    expect(hit.state.stock['1:blue']).toBe(1);
  });
});
