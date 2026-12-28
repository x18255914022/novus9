import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DAILY_FULL_SESSIONS,
  DAILY_HALF_SESSIONS,
  DRILL_RECEIVE_ENERGY,
  MAX_VEINS,
  RADAR_ENERGY_COST,
  REACTOR_CAPACITY,
  REACTOR_SESSION_SHARE,
  SESSION_TAPS_PER_ENERGY,
  STARTING_VEIN_COUNT,
  createPlayerState,
  oreKey
} from '@novus/shared';

/** Корень HUD: разметка пишется в innerHTML, обработчикам нечего привязывать. */
const { root } = vi.hoisted(() => ({
  root: { dataset: {}, innerHTML: '', querySelector: () => null, querySelectorAll: () => [] }
}));

/** Ширина полосы в строке квоты по названию руды. */
function rowWidth(markup: string, name: string): number {
  const match = new RegExp(`${name}</span><i class="bar"><i style="width:([\\d.]+)%`).exec(markup);
  expect(match, `в HUD нет строки «${name}»`).not.toBeNull();
  return Number(match![1]);
}

describe('HUD', () => {
  let renderHud: (element: HTMLElement) => void;
  let store: typeof import('../src/store').store;
  let nextChipWarAt: (at: number) => void;

  beforeEach(async () => {
    // Модули экрана трогают window/document при импорте: заглушки ставим до загрузки.
    vi.stubGlobal('window', { innerHeight: 640, addEventListener: () => {}, clearTimeout: () => {}, setTimeout: () => 0 });
    vi.stubGlobal('document', { dispatchEvent: () => {}, addEventListener: () => {} });
    vi.resetModules();
    root.innerHTML = '';
    ({ store } = await import('../src/store'));
    ({ renderHud, setNextChipWar: nextChipWarAt } = await import('../src/ui/hud'));
  });

  it('строка квоты показывает прогресс по своему виду руды', () => {
    store.setPlayer(createPlayerState('p1', 'Тест', 'crystal', 0));
    renderHud(root as unknown as HTMLElement);
    expect(rowWidth(root.innerHTML, 'красная')).toBe(0);

    // Полная квота первого уровня: по 100 базовых цветов и 50 редкой.
    const full = {
      ...createPlayerState('p1', 'Тест', 'crystal', 0),
      mined: {
        [oreKey(1, 'red')]: 100,
        [oreKey(1, 'blue')]: 100,
        [oreKey(1, 'green')]: 100,
        [oreKey(1, 'black')]: 100,
        [oreKey(1, 'rare')]: 50
      }
    };
    store.setPlayer(full);
    renderHud(root as unknown as HTMLElement);
    expect(rowWidth(root.innerHTML, 'красная')).toBe(100);
    expect(rowWidth(root.innerHTML, 'редкая')).toBe(100);
  });

  it('половина красной — половина её строки, остальные не тронуты', () => {
    store.setPlayer({
      ...createPlayerState('p1', 'Тест', 'crystal', 0),
      mined: { [oreKey(1, 'red')]: 50 }
    });
    renderHud(root as unknown as HTMLElement);
    expect(rowWidth(root.innerHTML, 'красная')).toBe(50);
    expect(rowWidth(root.innerHTML, 'синяя')).toBe(0);
  });

  it('новичку показывается подсказка, игроку с добычей — нет', () => {
    store.setPlayer(createPlayerState('p1', 'Тест', 'crystal', 0));
    renderHud(root as unknown as HTMLElement);
    expect(root.innerHTML).toContain('Тапайте по жилам');
    store.setPlayer({ ...createPlayerState('p1', 'Тест', 'crystal', 0), mined: { [oreKey(1, 'red')]: 7 } });
    renderHud(root as unknown as HTMLElement);
    expect(root.innerHTML).not.toContain('Тапайте по жилам');
  });

  it('на шахте видно, работает авто-тап или стоит', () => {
    // Базовая скорость есть у всех, «Поток» её ускоряет.
    store.setPlayer(createPlayerState('p1', 'Тест', 'crystal', 0));
    renderHud(root as unknown as HTMLElement);
    expect(root.innerHTML).toContain('авто-тап 1/с');
    const flow = { ...createPlayerState('p1', 'Тест', 'crystal', 0), enhancers: [{ id: 'e1', type: 'flow', level: 1, slot: 0 } as const] };
    store.setPlayer(flow);
    renderHud(root as unknown as HTMLElement);
    expect(root.innerHTML).toContain('авто-тап 2/с');

    store.setPlayer({ ...flow, stock: { [oreKey(1, 'red')]: 500 } });
    renderHud(root as unknown as HTMLElement);
    expect(root.innerHTML).toContain('авто-тап стоит');

    store.setPlayer({ ...flow, autoTap: false });
    renderHud(root as unknown as HTMLElement);
    expect(root.innerHTML).not.toContain('авто-тап');
  });

  it('таймер ЧВ и кнопка приёма бура на месте', () => {
    nextChipWarAt(Date.now() + 3_600_000);
    store.setPlayer({ ...createPlayerState('p1', 'Тест', 'crystal', 0), pendingDrill: 1 });
    renderHud(root as unknown as HTMLElement);
    expect(root.innerHTML).toContain('Принять бур через телепорт');
    expect(root.innerHTML).toContain('chipwar-timer');
  });

  it('приём бура показывает цену и блокируется без энергии', () => {
    const base = createPlayerState('p1', 'Тест', 'crystal', Date.now());
    const cost = DRILL_RECEIVE_ENERGY[1];
    store.setPlayer({ ...base, pendingDrill: 1, energy: cost - 50 });
    renderHud(root as unknown as HTMLElement);
    expect(root.innerHTML).toContain('data-action="receive" disabled');
    expect(root.innerHTML).toContain(`Нужно ${cost} энергии`);
    store.setPlayer({ ...base, pendingDrill: 1, energy: cost + 50 });
    renderHud(root as unknown as HTMLElement);
    expect(root.innerHTML).not.toContain('data-action="receive" disabled');
    expect(root.innerHTML).toContain(`Стоимость: ${cost} энергии`);
  });

  it('приём бура учитывает энергию, накопленную до опроса', () => {
    const base = createPlayerState('p1', 'Тест', 'crystal', Date.now());
    const cost = DRILL_RECEIVE_ENERGY[1];
    // 50 энергии реактор 1 уровня выработает за 12,5 мин; за 15 минут накопится с запасом.
    store.setPlayer({ ...base, pendingDrill: 1, energy: cost - 50, energyAt: Date.now() - 15 * 60_000 });
    renderHud(root as unknown as HTMLElement);
    expect(root.innerHTML).not.toContain('data-action="receive" disabled');
    expect(root.innerHTML).toContain(`Стоимость: ${cost} энергии`);
  });

  it('во время установки бура вместо приёма показывается таймер', () => {
    store.setPlayer({
      ...createPlayerState('p1', 'Тест', 'crystal', 0),
      pendingDrill: 1,
      drillReadyAt: Date.now() + (15 * 60 + 30) * 1000
    });
    renderHud(root as unknown as HTMLElement);
    expect(root.innerHTML).toContain('Установка бура · 15 мин');
    expect(root.innerHTML).not.toContain('data-action="receive"');
    expect(root.innerHTML).toContain('class="drill-ready c-btn c-btn--gold c-btn--block" disabled');
  });

  it('чип лимита показывает ступень дневной отдачи', () => {
    const base = createPlayerState('p1', 'Тест', 'crystal', 0);
    store.setPlayer(base);
    renderHud(root as unknown as HTMLElement);
    expect(root.innerHTML).toContain('Лимит <b>100%</b>');

    const boundary = (REACTOR_CAPACITY[base.structures.reactor] / REACTOR_SESSION_SHARE) * SESSION_TAPS_PER_ENERGY;
    store.setPlayer({ ...base, daily: { ...base.daily, taps: Math.ceil(boundary * DAILY_FULL_SESSIONS) } });
    renderHud(root as unknown as HTMLElement);
    expect(root.innerHTML).toContain('Лимит <b>50%</b>');

    store.setPlayer({ ...base, daily: { ...base.daily, taps: Math.ceil(boundary * DAILY_HALF_SESSIONS) } });
    renderHud(root as unknown as HTMLElement);
    expect(root.innerHTML).toContain('Лимит <b>25%</b>');
  });

  it('кнопка радара показывает энергию, лимит жил и их отсутствие', () => {
    store.setPlayer({ ...createPlayerState('p1', 'Тест', 'crystal', 0), energy: 0 });
    renderHud(root as unknown as HTMLElement);
    expect(root.innerHTML).toContain('data-action="radar" disabled');
    expect(root.innerHTML).toContain(`Нужно ${RADAR_ENERGY_COST} энергии`);
    expect(root.innerHTML).toContain(`Жилы: ${STARTING_VEIN_COUNT}/${MAX_VEINS}`);
    // Жил нет — подсказка меняется на запуск радара, а авто-тап помечается стоящим.
    store.setPlayer({ ...createPlayerState('p1', 'Тест', 'crystal', 0), energy: 100, veins: [] });
    renderHud(root as unknown as HTMLElement);
    expect(root.innerHTML).not.toContain('data-action="radar" disabled');
    expect(root.innerHTML).toContain('Жил нет — запустите радар');
    expect(root.innerHTML).toContain('авто-тап стоит');
    // Энергия есть, но жил уже максимум — кнопка отключена с объяснением лимита.
    const limit = {
      ...createPlayerState('p1', 'Тест', 'crystal', 0),
      energy: 100,
      veins: [0, 1, 6].map((spot) => ({ spot, tapsLeft: 5, maxTaps: 5 }))
    };
    store.setPlayer(limit);
    renderHud(root as unknown as HTMLElement);
    expect(root.innerHTML).toContain('data-action="radar" disabled');
    expect(root.innerHTML).toContain(`Найдено максимум жил: ${MAX_VEINS}`);
  });

  it('на 2 уровне радар показывает скидку и авто-скан', () => {
    store.setPlayer({ ...createPlayerState('p1', 'Тест', 'crystal', 0), radar: 2, energy: 10, veins: [] });
    renderHud(root as unknown as HTMLElement);
    expect(root.innerHTML).toContain('Радар: найти жилу (10 энергии)');
    expect(root.innerHTML).toContain(`Жилы: 0/${MAX_VEINS} · авто-скан`);
    expect(root.innerHTML).not.toContain('data-action="radar" disabled');
    // Выключенный авто-скан виден в HUD отдельной пометкой.
    store.setPlayer({ ...createPlayerState('p1', 'Тест', 'crystal', 0), radar: 2, autoScan: false, energy: 10, veins: [] });
    renderHud(root as unknown as HTMLElement);
    expect(root.innerHTML).toContain('· авто выкл');
  });
});
