import {
  COLOR_DAY_BY_WEEKDAY,
  COLOR_DAY_MULT,
  FACTIONS,
  FACTION_NAMES,
  RARE_DAY_MULT,
  SUNDAY_BASE_MULT,
  WINNER_CONTRIBUTION_MULT,
  weekdayOf,
  type FactionId,
  type PlayerState
} from '@novus/shared';
import { factionMark } from './factions';
import { COLOR_NAMES } from './format';

/** Недельное состояние микросезона из GET /api/season. */
export interface MicroSeasonView {
  idx: number;
  gains: Record<FactionId, number>;
  winner: FactionId | null;
  winnerClosedAt: number | null;
  winnerActive: boolean;
  nextBonusAt: number;
}

const DAY_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const WEEK_WEEKDAYS = DAY_SHORT.length;

function dayBonus(index: number): string {
  if (index < COLOR_DAY_BY_WEEKDAY.length) {
    return `${COLOR_NAMES[COLOR_DAY_BY_WEEKDAY[index]]} ×${COLOR_DAY_MULT}`;
  }
  if (index === 4) return `${COLOR_NAMES.rare} ×${RARE_DAY_MULT}`;
  if (index === 5) return 'Чип-война';
  return `база +${Math.round((SUNDAY_BASE_MULT - 1) * 100)}%`;
}

/** Подсказка текущего дня — что сегодня даёт усиленный бонус. */
export function currentDayHint(now: number): string {
  const weekday = weekdayOf(now);
  if (weekday === 5) return 'Сегодня чип-война: в 17:00 UTC котлы переносятся в сезонный зачёт';
  if (weekday === 6) return 'Воскресенье изобилия: базовая руда +25%, победителю микросезона +25% к вкладу';
  return `Сегодня цветной день: ${dayBonus(weekday)}`;
}

/** Полоска дней микросезона с подсветкой активного дня. */
export function renderWeekStrip(now: number): string {
  const active = weekdayOf(now);
  const days = Array.from({ length: WEEK_WEEKDAYS }, (_, index) => {
    const cls = `week-day${index === active ? ' active' : ''}`;
    return `<span class="${cls}"><b>${DAY_SHORT[index]}</b> ${dayBonus(index)}</span>`;
  });
  return `<div class="week-strip">${days.join('')}</div>`;
}

/** Баннер победителя последнего закрытого микросезона; в воскресенье — с активным бонусом. */
export function renderWinnerBanner(player: PlayerState, microSeason: MicroSeasonView | null): string {
  if (!microSeason) return '';
  const winner = microSeason.winner;
  if (!winner) return '';
  const name = FACTION_NAMES[winner];
  const mine = winner === player.faction;
  const mark = factionMark(winner, 16);
  if (microSeason.winnerActive) {
    const bonus = Math.round((WINNER_CONTRIBUTION_MULT - 1) * 100);
    return `<div class="week-banner c-panel${mine ? ' mine' : ''}" data-faction="${winner}">${mark}Победитель микросезона: <b>${name}</b> · сегодня +${bonus}% к вкладу за сдачу${mine ? ' · ваша фракция' : ''}</div>`;
  }
  return `<div class="week-banner c-panel${mine ? ' mine' : ''}" data-faction="${winner}">${mark}Победитель микросезона: <b>${name}</b></div>`;
}

/** Сводка микросезона для профиля: полоска недели, подсказка дня, победитель и прирост зачёта. */
export function renderWeekSummary(player: PlayerState, microSeason: MicroSeasonView | null, now: number): string {
  const gains = microSeason
    ? `<div class="dim">Прирост сезона за микросезон: ${FACTIONS.map((f) => `${FACTION_NAMES[f]}: ${microSeason.gains[f]}`).join(' · ')}</div>`
    : '';
  return `${renderWeekStrip(now)}<div class="dim">${currentDayHint(now)}</div>${renderWinnerBanner(player, microSeason)}${gains}`;
}
