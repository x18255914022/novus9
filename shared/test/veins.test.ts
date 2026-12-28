import { describe, expect, it } from 'vitest';
import { BIG_VEIN_CHANCE, BIG_VEIN_TAPS_MAX, BIG_VEIN_TAPS_MIN, COLORED_VEIN_CHANCE, MAX_VEINS, RADAR_ENERGY_COST, RADAR_SCAN_COST, VEIN_TAPS_MAX, VEIN_TAPS_MIN } from '../src/config';
import { asteroidNodeCount, asteroidSeed, asteroidStartingNodes } from '../src/asteroid';
import { mulberry32, type Rng } from '../src/rng';
import { oreKey } from '../src/sim/mining';
import { createPlayerState } from '../src/sim/state';
import { autoScanVeins, consumeAnyVein, consumeVein, freeVeinSpots, radarBlock, radarEnergyCost, radarUpgradeCost, scanVein, setAutoScan, startingVeins, upgradeRadar, veinAt, veinTapsLeft } from '../src/sim/veins';
import type { PlayerState } from '../src/types';

function player(overrides: Partial<PlayerState> = {}): PlayerState {
  return { ...createPlayerState('p1', 'Тест', 'crystal', 0), ...overrides };
}

/** Генератор с заданной последовательностью: место · большая ли жила · цветная ли жила (и цвет) · тапы. */
function seq(values: number[]): Rng {
  let index = 0;
  return { next: () => values[index++] ?? 0 };
}

describe('жилы и радар', () => {
  it('новый игрок получает стартовые жилы, чтобы тапать до первой энергии', () => {
    const state = player();
    expect(state.veins).toEqual(startingVeins(asteroidSeed('p1')));
    expect(state.veins.map((v) => v.spot)).toEqual(asteroidStartingNodes(asteroidSeed('p1')));
    expect(veinTapsLeft(state)).toBeGreaterThan(0);
  });

  it('радар без энергии отклоняется', () => {
    expect(radarBlock(player({ energy: 0 }))).toBe('energy');
    expect(radarBlock(player({ energy: RADAR_ENERGY_COST - 1 }))).toBe('energy');
  });

  it('радар не ищет больше лимита жил', () => {
    const veins = [0, 1, 2].map((spot) => ({ spot, tapsLeft: 5, maxTaps: 5 }));
    const state = player({ energy: 100, veins });
    expect(radarBlock(state)).toBe('limit');
    // Лимит важнее энергии: ждать энергию при полном наборе жил бессмысленно.
    expect(radarBlock(player({ energy: 0, veins }))).toBe('limit');
    expect(scanVein(state, mulberry32(1))).toBeNull();
  });

  it('радар списывает энергию и находит жилу на свободном месте', () => {
    const state = player({ energy: 50, veins: [{ spot: 2, tapsLeft: 5, maxTaps: 5 }] });
    const rng = mulberry32(7);
    for (let i = 0; i < 50; i++) {
      const next = scanVein(state, rng)!;
      expect(next.energy).toBe(50 - RADAR_ENERGY_COST);
      expect(next.veins).toHaveLength(2);
      const found = next.veins[1];
      expect(found.spot).not.toBe(2);
      expect(found.tapsLeft).toBeGreaterThanOrEqual(found.big ? BIG_VEIN_TAPS_MIN : VEIN_TAPS_MIN);
      expect(found.tapsLeft).toBeLessThanOrEqual(found.big ? BIG_VEIN_TAPS_MAX : VEIN_TAPS_MAX);
      expect(found.maxTaps).toBe(found.tapsLeft);
    }
  });

  it('с малым шансом радар находит большую жилу с большим запасом тапов', () => {
    const state = player({ energy: 100, veins: [] });
    // место 0, бросок 0 < BIG_VEIN_CHANCE — большая жила, запас на середине диапазона.
    const big = scanVein(state, seq([0, 0, 0.5]))!;
    const span = BIG_VEIN_TAPS_MAX - BIG_VEIN_TAPS_MIN + 1;
    expect(big.veins[0].big).toBe(true);
    expect(big.veins[0].tapsLeft).toBe(BIG_VEIN_TAPS_MIN + Math.floor(0.5 * span));
    expect(big.veins[0].maxTaps).toBe(big.veins[0].tapsLeft);
    // Бросок мимо шанса — обычная жила без флага.
    const normal = scanVein(state, seq([0, 0.5, 0.5, 0.5]))!;
    expect(normal.veins[0].big).toBeUndefined();
    expect(normal.veins[0].tapsLeft).toBeGreaterThanOrEqual(VEIN_TAPS_MIN);
    expect(normal.veins[0].tapsLeft).toBeLessThanOrEqual(VEIN_TAPS_MAX);
  });

  it('порог большой жилы равен BIG_VEIN_CHANCE', () => {
    const state = player({ energy: 100, veins: [] });
    const justBig = scanVein(state, seq([0, BIG_VEIN_CHANCE - 0.001, 0]))!;
    const justNormal = scanVein(state, seq([0, BIG_VEIN_CHANCE, COLORED_VEIN_CHANCE, 0]))!;
    expect(justBig.veins[0].big).toBe(true);
    expect(justNormal.veins[0].big).toBeUndefined();
  });

  it('с шансом COLORED_VEIN_CHANCE радар находит цветную жилу случайного цвета', () => {
    const state = player({ energy: 100, veins: [] });
    // место 0, не большая (0.5), цветная (< COLORED_VEIN_CHANCE), цвет — синий (0.3), тапы — середина.
    const colored = scanVein(state, seq([0, 0.5, COLORED_VEIN_CHANCE - 0.001, 0.3, 0.5]))!;
    expect(colored.veins[0].big).toBeUndefined();
    expect(colored.veins[0].color).toBe('blue');
    expect(colored.veins[0].tapsLeft).toBeGreaterThanOrEqual(VEIN_TAPS_MIN);
    expect(colored.veins[0].tapsLeft).toBeLessThanOrEqual(VEIN_TAPS_MAX);
    // На пороге шанса цвет не выпадает: жила обычная.
    const normal = scanVein(state, seq([0, 0.5, COLORED_VEIN_CHANCE, 0.5]))!;
    expect(normal.veins[0].color).toBeUndefined();
  });

  it('тап по цветной жиле сохраняет её цвет до последнего тапа', () => {
    const state = player({ veins: [{ spot: 1, tapsLeft: 2, maxTaps: 2, color: 'green' }] });
    const once = consumeVein(state, 1)!;
    expect(once.veins[0]).toEqual({ spot: 1, tapsLeft: 1, maxTaps: 2, color: 'green' });
    expect(consumeVein(once, 1)!.veins).toEqual([]);
    // consumeAnyVein отдаёт исходную жилу, чтобы тап знал её цвет.
    expect(consumeAnyVein(state)!.vein.color).toBe('green');
  });

  it('второй уровень радара снижает стоимость скана вдвое', () => {
    expect(RADAR_SCAN_COST).toEqual([RADAR_ENERGY_COST, 10]);
    const lvl2 = player({ radar: 2, energy: 10, veins: [] });
    expect(radarEnergyCost(lvl2)).toBe(10);
    expect(radarBlock(lvl2)).toBeNull();
    expect(radarBlock(player({ radar: 2, energy: 9, veins: [] }))).toBe('energy');
    expect(radarBlock(player({ energy: 10, veins: [] }))).toBe('energy');
    const next = scanVein(lvl2, seq([0, 0.5, 0.5, 0.5]))!;
    expect(next.energy).toBe(0);
  });

  it('авто-скан второго уровня сам тратит энергию на жилы при наличии места', () => {
    const rng = mulberry32(11);
    // 25 энергии: два скана по 10, на третий не хватает.
    const scanned = autoScanVeins(player({ radar: 2, energy: 25, veins: [] }), rng);
    expect(scanned.veins).toHaveLength(2);
    expect(scanned.energy).toBe(5);
    // Три жилы — лимит: авто-скан ждёт, энергия остаётся.
    const full = autoScanVeins(player({ radar: 2, energy: 100, veins: [] }), rng);
    expect(full.veins).toHaveLength(MAX_VEINS);
    expect(full.energy).toBe(100 - MAX_VEINS * 10);
    // Первый уровень сам не сканирует.
    expect(autoScanVeins(player({ energy: 100, veins: [] }), rng).veins).toEqual([]);
  });

  it('авто-скан можно выключить, а переключатель доступен со 2 уровня', () => {
    const rng = mulberry32(11);
    const off = player({ radar: 2, autoScan: false, energy: 25, veins: [] });
    // Выключенный авто-скан не тратит энергию и не ищет жилы.
    expect(autoScanVeins(off, rng)).toBe(off);
    expect(off.energy).toBe(25);
    // На первом уровне тумблер недоступен.
    expect(setAutoScan(player(), false)).toBeNull();
    const disabled = setAutoScan(player({ radar: 2 }), false)!;
    expect(disabled.autoScan).toBe(false);
    expect(setAutoScan(disabled, true)!.autoScan).toBe(true);
  });

  it('радар улучшается на «Базе» за редкую руду и дальше не растёт', () => {
    expect(radarUpgradeCost(player())).toEqual({ level: 1, color: 'rare', amount: 20 });
    expect(upgradeRadar(player())).toBeNull();
    const rich = player({ stock: { [oreKey(1, 'rare')]: 25 } });
    const next = upgradeRadar(rich)!;
    expect(next.radar).toBe(2);
    expect(next.stock['1:rare']).toBe(5);
    expect(radarUpgradeCost(next)).toBeNull();
    expect(upgradeRadar(next)).toBeNull();
  });

  it('тап по большой жиле сохраняет её флаг и размер', () => {
    const state = player({ veins: [{ spot: 1, tapsLeft: 31, maxTaps: 50, big: true }] });
    const next = consumeVein(state, 1)!;
    expect(next.veins[0]).toEqual({ spot: 1, tapsLeft: 30, maxTaps: 50, big: true });
  });

  it('радар не ставит жилу на место мега-жилы', () => {
    const state = player({
      energy: 100,
      veins: [],
      megaVein: { id: 'm1', spot: 0, spawnAt: 0, expiresAt: 60_000, tapsLeft: 5, maxTaps: 5, hp: 5, maxHp: 5 }
    });
    expect(freeVeinSpots(state)).not.toContain(0);
    for (let i = 0; i < 30; i++) {
      const next = scanVein(state, mulberry32(100 + i))!;
      expect(next.veins[0].spot).not.toBe(0);
    }
  });

  it('тап расходует тап жилы, последний тап убирает жилу', () => {
    const state = player({ veins: [{ spot: 1, tapsLeft: 2, maxTaps: 2 }] });
    const once = consumeVein(state, 1)!;
    expect(veinAt(once, 1)?.tapsLeft).toBe(1);
    const twice = consumeVein(once, 1)!;
    expect(veinAt(twice, 1)).toBeNull();
    expect(twice.veins).toEqual([]);
    expect(consumeVein(twice, 1)).toBeNull();
  });

  it('consumeAnyVein берёт первую жилу по порядку', () => {
    const state = player({ veins: [{ spot: 1, tapsLeft: 1, maxTaps: 1 }, { spot: 3, tapsLeft: 2, maxTaps: 2 }] });
    const first = consumeAnyVein(state)!;
    expect(first.spot).toBe(1);
    expect(first.state.veins.map((v) => v.spot)).toEqual([3]);
    expect(consumeAnyVein(player({ veins: [] }))).toBeNull();
  });

  it('мест на астероиде хватает на лимит жил и мега-жилу', () => {
    expect(asteroidNodeCount(asteroidSeed('p1'))).toBeGreaterThanOrEqual(MAX_VEINS + 1);
  });
});
