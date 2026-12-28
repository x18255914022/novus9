import { describe, expect, it } from 'vitest';
import { matchesFilters, parseFilters, queryPlayers, selectPlayers, toCsv, type PlayerView } from '../server/queries';

function view(overrides: Partial<PlayerView> = {}): PlayerView {
  return {
    id: 'p1',
    name: 'Игрок',
    platform: 'tg',
    faction: 'crystal',
    createdAt: 0,
    lastActiveAt: 0,
    drill: 2,
    pendingDrill: 0,
    radar: 1,
    processorAuto: 1,
    processorSmelt: 1,
    storage: 1,
    reactor: 1,
    comm: 1,
    teleport: 1,
    totalMined: 1000,
    totalStock: 100,
    rareMined: 10,
    processed: 300,
    deposited: 200,
    contribution: 50,
    dailyStreak: 3,
    dailyTaps: 120,
    dailyMined: 500,
    dailyProcessed: 40,
    dailyDeposited: 30,
    logins30d: 5,
    minedByLevel: {},
    stockByLevel: {},
    weapons: [],
    metrics: {
      ageDays: 10,
      daysSinceLastSeen: 1,
      activeDays30: 5,
      drillPerDay: 0.5,
      minedPerDay: 100,
      depositedPerDay: 20,
      progressIndex: 60,
      churnRisk: 10,
      segment: 'regular',
      estimated: false
    },
    ...overrides
  };
}

describe('фильтры', () => {
  it('разбирает диапазоны и списки из query', () => {
    const filters = parseFilters({
      faction: 'crystal,vortex',
      ageDaysMin: '5',
      ageDaysMax: '30',
      q: 'ivan'
    });
    expect(filters.factions).toEqual(['crystal', 'vortex']);
    expect(filters.ageDays?.min).toBe(5);
    expect(filters.ageDays?.max).toBe(30);
    expect(filters.q).toBe('ivan');
  });

  it('фильтрует по фракции', () => {
    expect(matchesFilters(view(), { factions: ['crystal'] })).toBe(true);
    expect(matchesFilters(view(), { factions: ['shadow'] })).toBe(false);
  });

  it('фильтрует по диапазону чисел', () => {
    expect(matchesFilters(view(), { totalMined: { min: 500 } })).toBe(true);
    expect(matchesFilters(view(), { totalMined: { min: 2000 } })).toBe(false);
    expect(matchesFilters(view(), { drill: { max: 2 } })).toBe(true);
  });

  it('фильтрует по сегменту и риску оттока', () => {
    expect(matchesFilters(view(), { segments: ['regular'] })).toBe(true);
    expect(matchesFilters(view(), { segments: ['dormant_7d'] })).toBe(false);
    expect(matchesFilters(view(), { churnRisk: { min: 60 } })).toBe(false);
  });

  it('ищет по имени', () => {
    expect(matchesFilters(view({ name: 'Иван' }), { q: 'иван' })).toBe(true);
    expect(matchesFilters(view({ name: 'Иван' }), { q: 'пётр' })).toBe(false);
  });

  it('сортирует и разбивает на страницы', () => {
    const players = [
      view({ id: 'a', totalMined: 10 }),
      view({ id: 'b', totalMined: 30 }),
      view({ id: 'c', totalMined: 20 })
    ];
    const result = queryPlayers(players, {}, 'totalMined', 'desc', 1, 2);
    expect(result.total).toBe(3);
    expect(result.rows.map((row) => row.id)).toEqual(['b', 'c']);
  });

  it('CSV содержит заголовок и строки', () => {
    const csv = toCsv([view()]);
    expect(csv).toContain('id;name;faction');
    expect(csv).toContain('p1');
  });
});

describe('доработки слоя выборки', () => {
  it('selectPlayers отдаёт всю отфильтрованную выборку без клэмпа', () => {
    const players = Array.from({ length: 600 }, (_, index) => view({ id: `p${index}` }));
    const selected = selectPlayers(players, {}, 'id', 'asc');
    expect(selected).toHaveLength(600);
  });

  it('queryPlayers по-прежнему ограничивает страницу 500 строками', () => {
    const players = Array.from({ length: 600 }, (_, index) => view({ id: `p${index}` }));
    const result = queryPlayers(players, {}, 'id', 'asc', 1, 1000);
    expect(result.rows).toHaveLength(500);
    expect(result.pageSize).toBe(500);
    expect(result.total).toBe(600);
  });

  it('сортирует по активности, а не по вкладу', () => {
    const players = [
      view({ id: 'a', lastActiveAt: 300, contribution: 10 }),
      view({ id: 'b', lastActiveAt: 100, contribution: 900 })
    ];
    const byActivity = queryPlayers(players, {}, 'lastActiveAt', 'desc', 1, 10);
    expect(byActivity.rows.map((row) => row.id)).toEqual(['a', 'b']);
    const byContribution = queryPlayers(players, {}, 'contribution', 'desc', 1, 10);
    expect(byContribution.rows.map((row) => row.id)).toEqual(['b', 'a']);
  });

  it('CSV экранирует значение с переводом строки', () => {
    const csv = toCsv([view({ name: 'Иван\rПётр' })]);
    expect(csv).toContain('"Иван\rПётр"');
  });

  it('разбирает список из массива query-параметров и одиночный параметр', () => {
    expect(parseFilters({ factions: ['crystal', 'vortex'] }).factions).toEqual(['crystal', 'vortex']);
    expect(parseFilters({ faction: 'crystal' }).factions).toEqual(['crystal']);
  });

  it('ищет игрока без учёта регистра собранного фильтра', () => {
    expect(matchesFilters(view({ name: 'Иван' }), { q: 'ИВАН' })).toBe(true);
  });

  it('игнорирует недесятичные границы', () => {
    expect(parseFilters({ totalMinedMin: '0x10' }).totalMined).toBeUndefined();
    expect(parseFilters({ totalMinedMin: '1e3' }).totalMined).toBeUndefined();
  });
});
