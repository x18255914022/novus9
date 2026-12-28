import { describe, expect, it } from 'vitest';
import {
  BASE_COLORS, BIG_VEIN_CHANCE, BIG_VEIN_TAPS_MAX, BIG_VEIN_TAPS_MIN, COLORED_VEIN_CHANCE,
  COLOR_DAY_MULT, DAILY_FULL_SESSIONS, DAY_MS, DRILL_BUILD_MS, ENHANCER_POWER_PER_LEVEL, ENHANCER_RARE_PER_LEVEL,
  ENHANCER_RESONANCE_PER_LEVEL, LEVEL_BASE_CHANCE, QUOTA_BY_LEVEL, RADAR_SCAN_COST, RARE_BASE_CHANCE,
  RARE_DAY_MULT, RARE_DROP_AMOUNT, REACTOR_CAPACITY, REACTOR_SESSION_SHARE, SESSION_TAPS_PER_ENERGY,
  SUNDAY_BASE_MULT, VEIN_TAPS_MAX, VEIN_TAPS_MIN, WINNER_CONTRIBUTION_MULT
} from '../src/config';
import { colorDayOf, contributionMultiplier, isRareDay, isSunday } from '../src/sim/week';
import type { BaseColor } from '../src/types';

const avg = (min: number, max: number) => (min + max) / 2;
const tapsPerScan = BIG_VEIN_CHANCE * avg(BIG_VEIN_TAPS_MIN, BIG_VEIN_TAPS_MAX)
  + (1 - BIG_VEIN_CHANCE) * avg(VEIN_TAPS_MIN, VEIN_TAPS_MAX);
const coloredShare = ((1 - BIG_VEIN_CHANCE) * COLORED_VEIN_CHANCE * avg(VEIN_TAPS_MIN, VEIN_TAPS_MAX)) / tapsPerScan;
const tapsPerEnergy = tapsPerScan / RADAR_SCAN_COST[1];

const REACTOR_BY_STAGE = [0, 1, 1, 2, 3, 4] as const;

interface WeekFactors {
  base: number;
  rare: number;
}

const NO_WEEK: WeekFactors = { base: 1, rare: 1 };

/** Неделя 21–27 декабря 2026 (понедельник — воскресенье). */
const WEEK_START = Date.UTC(2026, 11, 21, 0, 0, 0);

/** Средние за неделю множители добычи: цвет считается от дней календаря. */
function weekFactors(colorMult: number, rareMult: number, sundayMult: number, color: BaseColor = 'red'): WeekFactors {
  let base = 0;
  let rare = 0;
  for (let day = 0; day < 7; day++) {
    const now = WEEK_START + day * DAY_MS;
    let baseMul = isSunday(now) ? sundayMult : 1;
    if (colorDayOf(now) === color) baseMul *= colorMult;
    base += baseMul;
    rare += isRareDay(now) ? rareMult : 1;
  }
  return { base: base / 7, rare: rare / 7 };
}

const WEEK = weekFactors(COLOR_DAY_MULT, RARE_DAY_MULT, SUNDAY_BASE_MULT);

interface Profile {
  label: string;
  might: number;
  precision: number;
  resonance: number;
  weaponPower: number;
  weaponRare: number;
}

const PROFILES: Record<'none' | 'might' | 'mid' | 'max', Profile> = {
  none: { label: 'без усилителей', might: 0, precision: 0, resonance: 0, weaponPower: 0, weaponRare: 0 },
  might: { label: 'только Мощь 5', might: 5, precision: 0, resonance: 0, weaponPower: 0, weaponRare: 0 },
  mid: { label: 'Мощь 2 / Точность 2 / Резонанс 2', might: 2, precision: 2, resonance: 2, weaponPower: 0, weaponRare: 0 },
  max: { label: 'Мощь 5 + оружие / Точность 5 + оружие / Резонанс 5', might: 5, precision: 5, resonance: 5, weaponPower: 1, weaponRare: 0.05 }
};

function stageDays(level: 1 | 2 | 3 | 4 | 5, profile: Profile = PROFILES.none, week: WeekFactors = NO_WEEK): number {
  const tapPower = 1 + profile.might * ENHANCER_POWER_PER_LEVEL + profile.weaponPower;
  const rareChance = Math.min(1, RARE_BASE_CHANCE + profile.precision * ENHANCER_RARE_PER_LEVEL + profile.weaponRare);
  const nextChance = Math.min(1, LEVEL_BASE_CHANCE[level] * (1 + profile.resonance * ENHANCER_RESONANCE_PER_LEVEL));
  const perColor = (nextChance / 4 + coloredShare / 4) * tapPower * week.base;
  const rare = rareChance * (nextChance + coloredShare) * RARE_DROP_AMOUNT * week.rare;
  const baseQuota = Math.max(...BASE_COLORS.map((c) => QUOTA_BY_LEVEL[level][c]));
  const rareQuota = QUOTA_BY_LEVEL[level].rare;
  const taps = Math.max(baseQuota / perColor, rareQuota / rare);
  const reactor = REACTOR_BY_STAGE[level];
  const tapsPerDay = (REACTOR_CAPACITY[reactor] / REACTOR_SESSION_SHARE) * tapsPerEnergy * DAILY_FULL_SESSIONS;
  return taps / tapsPerDay + DRILL_BUILD_MS[level] / DAY_MS;
}

const totalDays = (profile: Profile, week: WeekFactors = NO_WEEK) =>
  ([1, 2, 3, 4, 5] as const).reduce((sum, level) => sum + stageDays(level, profile, week), 0);

describe('кривая прогрессии (EV-оценка)', () => {
  it('тапов на энергию из модели скана совпадает с SESSION_TAPS_PER_ENERGY', () => {
    expect(tapsPerEnergy).toBeCloseTo(SESSION_TAPS_PER_ENERGY, 5);
  });

  it('без усилителей: этап 4→5 занимает 16–18 дней, сумма 30–35', () => {
    expect(stageDays(5, PROFILES.none)).toBeGreaterThanOrEqual(16);
    expect(stageDays(5, PROFILES.none)).toBeLessThanOrEqual(18);
    expect(totalDays(PROFILES.none)).toBeGreaterThanOrEqual(30);
    expect(totalDays(PROFILES.none)).toBeLessThanOrEqual(35);
  });

  it('кривая ускоряется с усилителями, но остаётся многонедельной', () => {
    expect(totalDays(PROFILES.mid)).toBeGreaterThanOrEqual(20);
    expect(totalDays(PROFILES.mid)).toBeLessThanOrEqual(28);
    expect(totalDays(PROFILES.max)).toBeGreaterThanOrEqual(11);
    expect(totalDays(PROFILES.max)).toBeLessThanOrEqual(16);
    expect(totalDays(PROFILES.mid)).toBeLessThan(totalDays(PROFILES.none));
    expect(totalDays(PROFILES.max)).toBeLessThan(totalDays(PROFILES.mid));
  });

  it('одна лишь Мощь не ускоряет квоту: редкая руда не масштабируется силой', () => {
    expect(totalDays(PROFILES.might)).toBeCloseTo(totalDays(PROFILES.none), 5);
    expect(stageDays(5, PROFILES.might)).toBeCloseTo(stageDays(5, PROFILES.none), 5);
  });
});

describe('недельный микросезон (EV-сторож)', () => {
  it('факторы календаря: F_base = 8.25/7 ≈ 1.179, F_rare = 7.5/7 ≈ 1.071', () => {
    expect(WEEK.base).toBeCloseTo((7 + (COLOR_DAY_MULT - 1) + (SUNDAY_BASE_MULT - 1)) / 7, 5);
    expect(WEEK.rare).toBeCloseTo((6 + RARE_DAY_MULT) / 7, 5);
  });

  it('профили none/mid/max остаются в коридорах: 30.8 / 21.4 / 12.4 дня', () => {
    expect(totalDays(PROFILES.none, WEEK)).toBeCloseTo(30.8, 1);
    expect(totalDays(PROFILES.mid, WEEK)).toBeCloseTo(21.4, 1);
    expect(totalDays(PROFILES.max, WEEK)).toBeCloseTo(12.4, 1);
    expect(totalDays(PROFILES.none, WEEK)).toBeGreaterThanOrEqual(30);
    expect(totalDays(PROFILES.none, WEEK)).toBeLessThanOrEqual(35);
    expect(totalDays(PROFILES.mid, WEEK)).toBeGreaterThanOrEqual(20);
    expect(totalDays(PROFILES.mid, WEEK)).toBeLessThanOrEqual(28);
    expect(totalDays(PROFILES.max, WEEK)).toBeGreaterThanOrEqual(11);
    expect(totalDays(PROFILES.max, WEEK)).toBeLessThanOrEqual(16);
  });

  it('цветной множитель не влияет на темп квоты: ×1.5 и ×2 дают тот же EV', () => {
    const color15 = weekFactors(1.5, RARE_DAY_MULT, SUNDAY_BASE_MULT);
    const color2 = weekFactors(2, RARE_DAY_MULT, SUNDAY_BASE_MULT);
    for (const profile of [PROFILES.none, PROFILES.mid, PROFILES.max]) {
      expect(totalDays(profile, color15)).toBeCloseTo(totalDays(profile, color2), 5);
    }
    expect(totalDays(PROFILES.none, color15)).toBeCloseTo(30.8, 1);
  });

  it('воскресный бонус и бонус победителя не попадают в season_score', () => {
    const withoutSunday = weekFactors(COLOR_DAY_MULT, RARE_DAY_MULT, 1);
    for (const profile of [PROFILES.none, PROFILES.mid, PROFILES.max]) {
      // +25% к базе в воскресенье не ускоряет квоты: узкое место — редкая руда.
      expect(totalDays(profile, WEEK)).toBeCloseTo(totalDays(profile, withoutSunday), 5);
    }
    // Бонус победителя — только +25% к вкладу за сдачу в воскресенье; котёл и season_score
    // считаются по сданным единицам и недельными множителями не масштабируются.
    const sunday = Date.UTC(2026, 11, 27, 12, 0, 0);
    expect(isSunday(sunday)).toBe(true);
    expect(contributionMultiplier(sunday, true)).toBe(WINNER_CONTRIBUTION_MULT);
    expect(contributionMultiplier(sunday, false)).toBe(1);
  });
});
