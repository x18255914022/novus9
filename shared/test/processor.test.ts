import { describe, expect, it } from 'vitest';
import { AUTO_PROCESS_INTERVAL_MIN, oreKey } from '../src';
import { processOre } from '../src/sim/enhancers';
import { runAutoProcess, setAutoProcess, smelt, startBranchUpgrade, autoProcessIntervalMs } from '../src/sim/processor';
import { createPlayerState } from '../src/sim/state';
import { completeTimers, upgradeCostFor } from '../src/sim/timers';
import type { PlayerState } from '../src/types';

function player(overrides: Partial<PlayerState> = {}): PlayerState {
  return { ...createPlayerState('p1', 'Тест', 'crystal', 0), ...overrides };
}
const always = { next: () => 0 };

describe('авто-переработка', () => {
  it('интервал зависит от уровня ветки auto', () => {
    const state = player({ processor: { auto: 2, smelt: 1 } });
    expect(autoProcessIntervalMs(state)).toBe(AUTO_PROCESS_INTERVAL_MIN[2] * 60_000);
  });

  it('по таймеру тратит 10 руды и делает попытки; остаток таймера не теряется', () => {
    const interval = AUTO_PROCESS_INTERVAL_MIN[2] * 60_000;
    const state = setAutoProcess(
      player({ processor: { auto: 2, smelt: 1 }, stock: { [oreKey(1, 'red')]: 100 } }),
      { level: 1, color: 'red' }
    );
    let id = 0;
    const once = runAutoProcess(state, interval, always, () => `e${id++}`);
    expect(once.stock[oreKey(1, 'red')]).toBe(90);
    expect(once.processed).toBe(10);
    expect(once.enhancers).toHaveLength(1);
    expect(once.autoProcessAt).toBe(interval);
    const twice = runAutoProcess(once, interval * 2, always, () => `e${id++}`);
    expect(twice.stock[oreKey(1, 'red')]).toBe(80);
  });

  it('офлайн-догон ограничен 24 часами и запасом руды', () => {
    const state = setAutoProcess(
      player({ processor: { auto: 5, smelt: 1 }, stock: { [oreKey(1, 'red')]: 5000 } }),
      { level: 1, color: 'red' }
    );
    const tenDays = 10 * 24 * 3600_000;
    const next = runAutoProcess(state, tenDays, always, () => 'e');
    // 24 ч / 5 мин = 288 попыток, по 10 руды: 2880.
    expect(next.processed).toBe(2880);
    expect(next.autoProcessAt).toBe(tenDays);
  });

  it('без руды попытка пропускается, таймер сбрасывается', () => {
    const state = setAutoProcess(player({ stock: { [oreKey(1, 'red')]: 5 } }), { level: 1, color: 'red' });
    const next = runAutoProcess(state, 3600_000, always, () => 'e');
    expect(next.processed).toBe(0);
    expect(next.stock[oreKey(1, 'red')]).toBe(5);
    expect(next.autoProcessAt).toBe(3600_000);
  });

  it('частичное выполнение попыток сбрасывает таймер на now', () => {
    const interval = AUTO_PROCESS_INTERVAL_MIN[2] * 60_000;
    const state = setAutoProcess(
      player({ processor: { auto: 2, smelt: 1 }, stock: { [oreKey(1, 'red')]: 15 } }),
      { level: 1, color: 'red' }
    );
    const now = interval * 2 + 17 * 60_000;
    const next = runAutoProcess(state, now, always, () => 'e');
    // Руды хватило только на одну попытку из двух: остаток интервала не сохраняется.
    expect(next.processed).toBe(10);
    expect(next.stock[oreKey(1, 'red')]).toBe(5);
    expect(next.autoProcessAt).toBe(now);
  });

  it('режим «авто» берёт самый обильный вид руды', () => {
    const state = setAutoProcess(
      player({ stock: { [oreKey(1, 'red')]: 20, [oreKey(1, 'blue')]: 40 } }),
      { mode: 'auto' }
    );
    const next = runAutoProcess(state, 3600_000, always, () => 'e');
    expect(next.stock[oreKey(1, 'blue')]).toBe(30);
    expect(next.stock[oreKey(1, 'red')]).toBe(20);
  });

  it('сохраняет остаток интервала после срабатывания', () => {
    const interval = AUTO_PROCESS_INTERVAL_MIN[2] * 60_000;
    const state = setAutoProcess(
      player({ processor: { auto: 2, smelt: 1 }, stock: { [oreKey(1, 'red')]: 100 } }),
      { level: 1, color: 'red' }
    );
    const first = runAutoProcess(state, interval + 17 * 60_000, always, () => 'e1');
    expect(first.processed).toBe(10);
    expect(first.autoProcessAt).toBe(interval);
    const second = runAutoProcess(first, interval * 2, always, () => 'e2');
    expect(second.processed).toBe(20);
    expect(second.autoProcessAt).toBe(interval * 2);
  });
});

describe('переплавка', () => {
  it('10 руды +N → 1 руда +(N+1), квота и processed не растут', () => {
    const state = player({ stock: { [oreKey(1, 'green')]: 25 } });
    const next = smelt(state, 1, 'green', 2)!;
    expect(next.stock[oreKey(1, 'green')]).toBe(5);
    expect(next.stock[oreKey(2, 'green')]).toBe(2);
    expect(next.mined).toEqual({});
    expect(next.processed).toBe(0);
  });

  it('ступени открываются уровнем ветки smelt (1..4)', () => {
    const smelt1 = player({ processor: { auto: 1, smelt: 1 }, stock: { [oreKey(2, 'red')]: 100 } });
    expect(smelt(smelt1, 2, 'red', 1)).toBeNull();
    const smelt2 = player({ processor: { auto: 1, smelt: 2 }, stock: { [oreKey(2, 'red')]: 100 } });
    expect(smelt(smelt2, 2, 'red', 1)!.stock[oreKey(3, 'red')]).toBe(1);
    expect(smelt(player({ processor: { auto: 1, smelt: 4 }, stock: { [oreKey(4, 'red')]: 10 } }), 4, 'red', 1)).not.toBeNull();
  });
});

describe('ветки станции', () => {
  it('качаются по общей лестнице и через таймер', () => {
    const state = player({ stock: { [oreKey(1, 'rare')]: 100 } });
    expect(upgradeCostFor(state, 'processor-auto')).toEqual({ main: { level: 1, color: 'rare', amount: 100 } });
    const started = startBranchUpgrade(state, 'auto', 0)!;
    expect(started.processor.auto).toBe(1);
    const done = completeTimers(started, 15 * 60_000);
    expect(done.processor.auto).toBe(2);
  });

  it('шанс ручной переработки читает processor.auto', () => {
    const base = player({ stock: { [oreKey(1, 'red')]: 10 } });
    const rng = { next: () => 0.18 };
    expect(processOre(base, 1, 'red', rng, () => 'e1').enhancer).toBeNull();
    const upgraded = { ...base, processor: { auto: 2, smelt: 1 } };
    expect(processOre(upgraded, 1, 'red', rng, () => 'e2').enhancer?.type).toBe('might');
  });
});
