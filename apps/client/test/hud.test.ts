import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPlayerState, oreKey } from '@novus/shared';

/** Корень HUD: разметка пишется в innerHTML, обработчикам нечего привязывать. */
const { root } = vi.hoisted(() => ({
  root: { dataset: {}, innerHTML: '', querySelector: () => null, querySelectorAll: () => [] }
}));

function barWidth(markup: string): number {
  const match = /id="drill-progress"><i style="width:([\d.]+)%"/.exec(markup);
  expect(match, 'в HUD нет полосы бура').not.toBeNull();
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

  it('полоса бура показывает общий прогресс квоты уровня', () => {
    store.setPlayer(createPlayerState('p1', 'Тест', 'crystal', 0));
    renderHud(root as unknown as HTMLElement);
    expect(barWidth(root.innerHTML)).toBe(0);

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
    expect(barWidth(root.innerHTML)).toBe(100);
  });

  it('полоса бура не спорит с квотой: половина красной — четверть полосы', () => {
    store.setPlayer({
      ...createPlayerState('p1', 'Тест', 'crystal', 0),
      mined: { [oreKey(1, 'red')]: 50 }
    });
    renderHud(root as unknown as HTMLElement);
    // 50 из 450 нужных единиц: квота уровня — 100+100+100+100+50.
    expect(barWidth(root.innerHTML)).toBeCloseTo((50 / 450) * 100, 6);
  });

  it('таймер ЧВ и кнопка приёма бура на месте', () => {
    nextChipWarAt(Date.now() + 3_600_000);
    store.setPlayer({ ...createPlayerState('p1', 'Тест', 'crystal', 0), pendingDrill: 1 });
    renderHud(root as unknown as HTMLElement);
    expect(root.innerHTML).toContain('Принять бур через телепорт');
    expect(root.innerHTML).toContain('chipwar-timer');
  });
});
