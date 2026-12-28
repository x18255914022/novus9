import { describe, expect, it } from 'vitest';
import { COLOR_DAY_MULT, RARE_DAY_MULT, createPlayerState } from '@novus/shared';
import { currentDayHint, renderWeekStrip, renderWeekSummary, renderWinnerBanner, type MicroSeasonView } from '../src/ui/week';

describe('недельная полоска и баннер', () => {
  it('подсвечивает текущий день и показывает бонусы из конфига', () => {
    const monday = Date.UTC(2026, 11, 21, 12);
    const strip = renderWeekStrip(monday);
    expect(strip).toContain(`class="week-day active"><b>Пн</b> чёрная ×${COLOR_DAY_MULT}`);
    expect(strip).toContain(`<b>Пт</b> редкая ×${RARE_DAY_MULT}`);
    expect(strip).toContain('<b>Сб</b> Чип-война');
    expect(strip).toContain('<b>Вс</b> база +25%');

    const friday = Date.UTC(2026, 11, 25, 12);
    expect(renderWeekStrip(friday)).toContain(`class="week-day active"><b>Пт</b> редкая ×${RARE_DAY_MULT}`);
    expect(currentDayHint(friday)).toContain('редкая');
    expect(currentDayHint(Date.UTC(2026, 11, 27, 12))).toContain('+25%');
  });

  it('баннер победителя в воскресенье показывает активный бонус и свою фракцию', () => {
    const player = createPlayerState('p1', 'Тест', 'crystal', 0);
    const info: MicroSeasonView = {
      idx: 1,
      gains: { crystal: 350, vortex: 300, shadow: 0 },
      winner: 'crystal',
      winnerClosedAt: Date.UTC(2026, 11, 26, 17),
      winnerActive: true,
      nextBonusAt: Date.UTC(2026, 11, 28)
    };
    const banner = renderWinnerBanner(player, info);
    expect(banner).toContain('Победитель микросезона');
    expect(banner).toContain('+25% к вкладу');
    expect(banner).toContain('ваша фракция');
    const other = renderWinnerBanner(player, { ...info, winner: 'shadow' });
    expect(other).toContain('<b>Священный Альянс Кора</b>');
    expect(other).not.toContain('ваша фракция');
    expect(renderWinnerBanner(player, { ...info, winnerActive: false })).not.toContain('сегодня');
    expect(renderWinnerBanner(player, null)).toBe('');
  });

  it('сводка для профиля показывает прирост сезона за микросезон', () => {
    const player = createPlayerState('p1', 'Тест', 'crystal', 0);
    const info: MicroSeasonView = {
      idx: 1,
      gains: { crystal: 350, vortex: 300, shadow: 0 },
      winner: 'crystal',
      winnerClosedAt: Date.UTC(2026, 11, 26, 17),
      winnerActive: false,
      nextBonusAt: Date.UTC(2026, 11, 28)
    };
    const summary = renderWeekSummary(player, info, Date.UTC(2026, 11, 21, 12));
    expect(summary).toContain('Прирост сезона за микросезон: Империя Акретия: 350');
    expect(summary).toContain('Победитель микросезона');
  });
});
