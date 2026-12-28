import { describe, expect, it } from 'vitest';
import {
  COLOR_DAY_BY_WEEKDAY,
  COLOR_DAY_MULT,
  MICROSEASON_ANCHOR_MS,
  RARE_DAY_MULT,
  SUNDAY_BASE_MULT,
  WEEK_MS,
  WINNER_CONTRIBUTION_MULT
} from '../src/config';
import {
  baseOreMultiplier,
  colorDayOf,
  contributionMultiplier,
  isRareDay,
  isSunday,
  microSeasonIndexOf,
  rareChanceMultiplier,
  weekdayOf
} from '../src/sim/week';
import type { BaseColor } from '../src/types';

/** Дата в декабре 2026: 21.12 — понедельник, 27.12 — воскресенье. */
const at = (day: number, hour = 0, minute = 0, second = 0, ms = 0) =>
  Date.UTC(2026, 11, day, hour, minute, second, ms);

describe('день недели', () => {
  it('эпоха 01.01.1970 — четверг, Пн = 0, Пт = 4', () => {
    expect(weekdayOf(Date.UTC(1970, 0, 1))).toBe(3);
    expect(weekdayOf(Date.UTC(1970, 0, 5))).toBe(0);
    expect(weekdayOf(Date.UTC(1970, 0, 9))).toBe(4);
  });

  it('неделя 21–27 декабря 2026: Пн = 0 … Вс = 6', () => {
    for (let day = 21; day <= 27; day++) {
      expect(weekdayOf(at(day))).toBe(day - 21);
    }
  });

  it('граница дня — 00:00 UTC', () => {
    expect(weekdayOf(at(24, 23, 59, 59, 999))).toBe(3);
    expect(weekdayOf(at(25))).toBe(4);
    expect(weekdayOf(at(27, 23, 59, 59, 999))).toBe(6);
    expect(weekdayOf(at(28))).toBe(0);
  });
});

describe('цветные дни и пятница', () => {
  it('Пн–Чт: чёрная, синяя, зелёная, красная; Пт–Вс — без цвета', () => {
    expect(colorDayOf(at(21))).toBe('black');
    expect(colorDayOf(at(22))).toBe('blue');
    expect(colorDayOf(at(23))).toBe('green');
    expect(colorDayOf(at(24))).toBe('red');
    expect(colorDayOf(at(25))).toBeNull();
    expect(colorDayOf(at(26))).toBeNull();
    expect(colorDayOf(at(27))).toBeNull();
    expect(colorDayOf(at(24, 23, 59, 59, 999))).toBe('red');
    expect(colorDayOf(at(28))).toBe('black');
  });

  it('пятница — день редкой руды, остальные дни — нет', () => {
    expect(isRareDay(at(25))).toBe(true);
    expect(isRareDay(at(25, 23, 59, 59, 999))).toBe(true);
    expect(isRareDay(at(24, 23, 59, 59, 999))).toBe(false);
    expect(isRareDay(at(26))).toBe(false);
    expect(isRareDay(at(27))).toBe(false);
  });

  it('воскресенье — только Вс (00:00–24:00 UTC)', () => {
    expect(isSunday(at(27))).toBe(true);
    expect(isSunday(at(27, 23, 59, 59, 999))).toBe(true);
    expect(isSunday(at(26, 23, 59, 59, 999))).toBe(false);
    expect(isSunday(at(28))).toBe(false);
  });

  it('за неделю у каждого цвета ровно один цветной день и один день редкой', () => {
    const colors: BaseColor[] = ['black', 'blue', 'green', 'red'];
    for (const color of colors) {
      let days = 0;
      for (let day = 21; day <= 27; day++) if (colorDayOf(at(day)) === color) days++;
      expect(days).toBe(1);
    }
    let rareDays = 0;
    let sundays = 0;
    for (let day = 21; day <= 27; day++) {
      if (isRareDay(at(day))) rareDays++;
      if (isSunday(at(day))) sundays++;
    }
    expect(rareDays).toBe(1);
    expect(sundays).toBe(1);
  });
});

describe('микросезон', () => {
  it('граница микросезона — суббота 17:00 UTC', () => {
    const before = at(26, 16, 59, 59, 999);
    const start = at(26, 17);
    expect(microSeasonIndexOf(start)).toBe(microSeasonIndexOf(before) + 1);
    expect(microSeasonIndexOf(start + 1_000)).toBe(microSeasonIndexOf(start));
    expect(microSeasonIndexOf(at(27, 12))).toBe(microSeasonIndexOf(start));
    expect(microSeasonIndexOf(at(28))).toBe(microSeasonIndexOf(start));
    expect(microSeasonIndexOf(start + WEEK_MS)).toBe(microSeasonIndexOf(start) + 1);
  });

  it('якорь нумерации — суббота 03.01.1970 17:00 UTC', () => {
    expect(weekdayOf(MICROSEASON_ANCHOR_MS)).toBe(5);
    expect(microSeasonIndexOf(MICROSEASON_ANCHOR_MS)).toBe(0);
    expect(microSeasonIndexOf(MICROSEASON_ANCHOR_MS - 1)).toBe(-1);
    expect(microSeasonIndexOf(MICROSEASON_ANCHOR_MS + WEEK_MS - 1)).toBe(0);
    expect(microSeasonIndexOf(MICROSEASON_ANCHOR_MS + WEEK_MS)).toBe(1);
  });
});

describe('недельные множители', () => {
  it('цветной день удваивает только свой базовый цвет', () => {
    const expected: [number, BaseColor][] = [[21, 'black'], [22, 'blue'], [23, 'green'], [24, 'red']];
    for (const [day, colorDay] of expected) {
      for (const color of ['black', 'blue', 'green', 'red'] as BaseColor[]) {
        expect(baseOreMultiplier(color, at(day))).toBe(color === colorDay ? COLOR_DAY_MULT : 1);
      }
    }
  });

  it('пятница умножает только шанс редкой руды', () => {
    expect(rareChanceMultiplier(at(25))).toBe(RARE_DAY_MULT);
    for (const day of [21, 22, 23, 24, 26, 27]) {
      expect(rareChanceMultiplier(at(day))).toBe(1);
    }
    for (const color of ['black', 'blue', 'green', 'red'] as BaseColor[]) {
      expect(baseOreMultiplier(color, at(25))).toBe(1);
    }
  });

  it('воскресенье даёт +25% ко всем базовым цветам', () => {
    for (const color of ['black', 'blue', 'green', 'red'] as BaseColor[]) {
      expect(baseOreMultiplier(color, at(27))).toBe(SUNDAY_BASE_MULT);
    }
  });

  it('вклад победителя микросезона +25% только в воскресенье', () => {
    expect(contributionMultiplier(at(27, 12), true)).toBe(WINNER_CONTRIBUTION_MULT);
    expect(contributionMultiplier(at(27, 23, 59, 59, 999), true)).toBe(WINNER_CONTRIBUTION_MULT);
    expect(contributionMultiplier(at(27, 12), false)).toBe(1);
    expect(contributionMultiplier(at(26, 23, 59, 59, 999), true)).toBe(1);
    expect(contributionMultiplier(at(28), true)).toBe(1);
  });

  it('константы календаря закреплены', () => {
    expect(COLOR_DAY_BY_WEEKDAY).toEqual(['black', 'blue', 'green', 'red']);
    expect(COLOR_DAY_MULT).toBe(2);
    expect(RARE_DAY_MULT).toBe(1.5);
    expect(SUNDAY_BASE_MULT).toBe(1.25);
    expect(WINNER_CONTRIBUTION_MULT).toBe(1.25);
  });
});
