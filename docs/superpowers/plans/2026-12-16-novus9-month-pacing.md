# «Новус-9»: растягивание на месяц-два и ветки переработки — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Растянуть забег до бура 5 на 30–33 дня при 2–3 сессиях в день по 10–15 минут (бюджет сессии на энергии, таймеры строек и бура, дневные лимиты и контракты) и заменить станцию переработки на две ветки — авто-переработка и переплавка руды, с новыми ценами зданий (основная + второстепенная руда).

**Architecture:** Все правила остаются чистыми функциями в `shared/src/sim/` с внедряемыми `now`/`rng` и константами в `shared/src/config.ts`. Сервер хранит таймеры и дневное состояние в SQLite (идемпотентные `ALTER TABLE`), применяет завершение таймеров и ролловер дня лениво в `settle`. Клиент рисует таймеры, контракты и ветки станции поверх существующих экранов (`hud.ts`, `screens.ts`).

**Tech Stack:** Node.js 22, TypeScript 5.9, Vitest 3, Express, better-sqlite3, Phaser/Vite.

**Spec:** `docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md`

## Global Constraints

- `shared` остаётся без рантайм-зависимостей; `shared/src/index.ts` реэкспортирует все публичные модули.
- Все числа баланса — только в `shared/src/config.ts`; симуляция принимает `now: number` (мс) и `rng: Rng`, не вызывает `Date.now()`/`Math.random()`.
- Правила импортируются как `@novus/shared` из сервера и клиента; тесты запускаются `npm test` (Vitest).
- Миграции БД идемпотентны (`CREATE TABLE IF NOT EXISTS` + проверка `table_info` перед `ALTER TABLE`), старые сейвы продолжают загружаться.
- Комментарии и тексты интерфейса — по-русски, как в существующем коде.
- После каждого шага — зелёные тесты и отдельный коммит. Не коммитить чужие незакоммиченные файлы (`DESIGN.md`, `README.md`, ассеты, `ui-prototype/` и т.п.).

---

### Task 1: Константы, типы и состояние под новый баланс

**Files:**
- Modify: `shared/src/config.ts`
- Modify: `shared/src/types.ts`
- Modify: `shared/src/sim/state.ts`
- Modify: `shared/src/sim/enhancers.ts`
- Modify: `shared/src/sim/base.ts`
- Modify: `shared/src/sim/mining.ts`
- Test: `shared/test/config.test.ts`, `shared/test/enhancers.test.ts`, `shared/test/base.test.ts`, `shared/test/mining.test.ts`

**Interfaces:**
- Consumes: существующие `OreLevel`, `OreColor`, `EnhancerType`, `FactionId`, `WeaponDef`.
- Produces (экспорт из `@novus/shared`):
  - `REACTOR_GEN_PER_HOUR: number[]`, `REACTOR_CAPACITY: number[]`, `REACTOR_SESSION_SHARE: number`, `STARTING_ENERGY: number`;
  - `QUOTA_BY_LEVEL: Record<OreLevel, Record<OreColor, number>>`, `quotaFor(level, color): number`;
  - `StructureId = 'storage'|'reactor'|'comm'|'teleport'`, `ProcessorBranch = 'auto'|'smelt'`, `BuildTarget = StructureId | 'processor-auto' | 'processor-smelt'`;
  - `STRUCTURES: StructureId[]` (4 здания), `PROCESSOR_BRANCHES: ProcessorBranch[]`;
  - `STRUCTURE_COLOR: Record<BuildTarget, OreColor>`, `STRUCTURE_SECONDARY_COLOR: Record<BuildTarget, OreColor>`, `MAX_BUILD_LEVEL: Record<BuildTarget, number>`, `STRUCTURE_UPGRADE_COSTS`, `STRUCTURE_BUILD_MS`, `DRILL_BUILD_MS`;
  - `DAY_MS`, `SESSION_TAPS_PER_ENERGY`, `DAILY_FULL_SESSIONS`, `DAILY_HALF_SESSIONS`, `DAILY_CONTRACT_TARGETS`, `DAILY_REWARDS`, `DAILY_ALL_ENERGY`, `DAILY_STREAK_DAYS`, `DAILY_STREAK_RARE`, `DAILY_STREAK_CONTRIBUTION`, `AUTO_PROCESS_INTERVAL_MIN`, `AUTO_PROCESS_CATCHUP_MS`, `SMELT_RATE`;
  - `PlayerState`: `structures: Record<StructureId, number>`, `processor: { auto: number; smelt: number }`, `buildReadyAt`, `drillReadyAt`, `autoProcess: AutoProcessChoice | null`, `autoProcessAt`, `daily: DailyState`.

- [ ] **Step 1: Обновить `shared/test/config.test.ts` под новые таблицы (падающий тест)**

```ts
import { describe, expect, it } from 'vitest';
import {
  COMM_INTERVAL_MIN, COMM_SLOTS, DAILY_CONTRACT_TARGETS, DRILL_BUILD_MS, MAX_BUILD_LEVEL,
  PLACE_MULTIPLIER, QUOTA_BY_LEVEL, REACTOR_CAPACITY, REACTOR_GEN_PER_HOUR, STRUCTURE_BUILD_MS,
  STRUCTURE_SECONDARY_COLOR, STRUCTURE_UPGRADE_COSTS, STORAGE_CAPACITY, TELEPORT_ENERGY_PER_UNIT,
  TELEPORT_MAX_SEND, WEAPONS, quotaFor
} from '../src/config';

describe('config', () => {
  it('таблицы сооружений покрывают уровни 1..5', () => {
    for (const table of [STORAGE_CAPACITY, REACTOR_CAPACITY, REACTOR_GEN_PER_HOUR, COMM_SLOTS, COMM_INTERVAL_MIN, TELEPORT_MAX_SEND, TELEPORT_ENERGY_PER_UNIT]) {
      expect(table).toHaveLength(6);
      expect(table[0]).toBe(0);
    }
  });

  it('квоты по уровням: 450 / 1125 / 2700 / 6300 / 13500', () => {
    const totals = ([1, 2, 3, 4, 5] as const).map((level) => Object.values(QUOTA_BY_LEVEL[level]).reduce((s, n) => s + n, 0));
    expect(totals).toEqual([450, 1125, 2700, 6300, 13500]);
    expect(quotaFor(2, 'red')).toBe(250);
    expect(quotaFor(5, 'rare')).toBe(1500);
  });

  it('лестница цен зданий: 100 → 200+50 → 400+100 → 800+200', () => {
    expect(STRUCTURE_UPGRADE_COSTS).toEqual([
      { main: 100, secondary: 0 }, { main: 200, secondary: 50 },
      { main: 400, secondary: 100 }, { main: 800, secondary: 200 }
    ]);
    expect(STRUCTURE_SECONDARY_COLOR).toEqual({
      storage: 'red', reactor: 'green', comm: 'black', teleport: 'blue',
      'processor-auto': 'red', 'processor-smelt': 'red'
    });
    expect(MAX_BUILD_LEVEL['processor-auto']).toBe(5);
    expect(MAX_BUILD_LEVEL['processor-smelt']).toBe(4);
  });

  it('таймеры строек и бура', () => {
    expect(STRUCTURE_BUILD_MS).toEqual({ 2: 15 * 60_000, 3: 3_600_000, 4: 4 * 3_600_000, 5: 12 * 3_600_000 });
    expect(DRILL_BUILD_MS).toEqual([0, 15 * 60_000, 2 * 3_600_000, 8 * 3_600_000, 24 * 3_600_000, 48 * 3_600_000]);
  });

  it('множители мест и оружие не изменились', () => {
    expect(PLACE_MULTIPLIER).toEqual([1.5, 1.2, 1.0]);
    for (const faction of ['crystal', 'vortex', 'shadow'] as const) {
      expect(WEAPONS.filter((w) => w.faction === faction)).toHaveLength(3);
    }
    expect(DAILY_CONTRACT_TARGETS.mine).toHaveLength(5);
  });
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `npx vitest run shared/test/config.test.ts`
Expected: FAIL — `REACTOR_GEN_PER_HOUR`/`QUOTA_BY_LEVEL` не экспортируются.

- [ ] **Step 3: Внести константы в `shared/src/config.ts`**

Заменить `STRUCTURES`/`STRUCTURE_COLOR`/`STRUCTURE_COST` (строки ~50–60) на:

```ts
export const STRUCTURES: StructureId[] = ['storage', 'reactor', 'comm', 'teleport'];
export const PROCESSOR_BRANCHES: ProcessorBranch[] = ['auto', 'smelt'];
export const STRUCTURE_COLOR: Record<BuildTarget, OreColor> = {
  storage: 'black', reactor: 'blue', comm: 'green', teleport: 'red',
  'processor-auto': 'rare', 'processor-smelt': 'rare'
};
export const STRUCTURE_SECONDARY_COLOR: Record<BuildTarget, OreColor> = {
  storage: 'red', reactor: 'green', comm: 'black', teleport: 'blue',
  'processor-auto': 'red', 'processor-smelt': 'red'
};
export const MAX_BUILD_LEVEL: Record<BuildTarget, number> = {
  storage: 5, reactor: 5, comm: 5, teleport: 5, 'processor-auto': 5, 'processor-smelt': 4
};
/** Индекс = текущий уровень − 1. Уровень руды равен текущему уровню здания. */
export const STRUCTURE_UPGRADE_COSTS = [
  { main: 100, secondary: 0 },
  { main: 200, secondary: 50 },
  { main: 400, secondary: 100 },
  { main: 800, secondary: 200 }
] as const;
export const STRUCTURE_BUILD_MS: Record<number, number> = {
  2: 15 * 60_000, 3: 3_600_000, 4: 4 * 3_600_000, 5: 12 * 3_600_000
};
export const DRILL_BUILD_MS = [0, 15 * 60_000, 2 * 3_600_000, 8 * 3_600_000, 24 * 3_600_000, 48 * 3_600_000];
export const STARTING_ENERGY = 300;
```

Заменить `REACTOR_GEN`/`REACTOR_CAPACITY` на:

```ts
/** Выработка энергии в час; в секунду переводит reactorGenPerSecond в sim/base.ts. */
export const REACTOR_GEN_PER_HOUR = [0, 240, 320, 400, 500, 600];
export const REACTOR_CAPACITY = [0, 6000, 8000, 10000, 12500, 15000];
/** Доля ёмкости реактора, равная бюджету одной сессии (5 часов выработки). */
export const REACTOR_SESSION_SHARE = 5;
```

Заменить `QUOTA` на:

```ts
export const QUOTA_BY_LEVEL: Record<OreLevel, Record<OreColor, number>> = {
  1: { red: 100, blue: 100, green: 100, black: 100, rare: 50 },
  2: { red: 250, blue: 250, green: 250, black: 250, rare: 125 },
  3: { red: 600, blue: 600, green: 600, black: 600, rare: 300 },
  4: { red: 1400, blue: 1400, green: 1400, black: 1400, rare: 700 },
  5: { red: 3000, blue: 3000, green: 3000, black: 3000, rare: 1500 }
};
export function quotaFor(level: OreLevel, color: OreColor): number {
  return QUOTA_BY_LEVEL[level][color];
}
```

Добавить блок дневных и станционных констант в конец `config.ts`:

```ts
export const DAY_MS = 86_400_000;
/** 13 тапов жилы за 10 энергии на радаре 2-го уровня. */
export const SESSION_TAPS_PER_ENERGY = 1.3;
export const DAILY_FULL_SESSIONS = 2;
export const DAILY_HALF_SESSIONS = 3;
export const DAILY_CONTRACT_TARGETS = {
  mine: [500, 1200, 2000, 3000, 4000],
  process: [100, 200, 300, 400, 500],
  deposit: 300
} as const;
export const DAILY_REWARDS = {
  mine: { energy: 150, rare: 0, contribution: 0 },
  process: { energy: 0, rare: 15, contribution: 0 },
  deposit: { energy: 0, rare: 0, contribution: 10 }
} as const;
export const DAILY_ALL_ENERGY = 300;
export const DAILY_STREAK_DAYS = 7;
export const DAILY_STREAK_RARE = 30;
export const DAILY_STREAK_CONTRIBUTION = 30;
/** Интервал авто-переработки в минутах по уровням ветки auto (1..5). */
export const AUTO_PROCESS_INTERVAL_MIN = [0, 60, 45, 30, 15, 5];
export const AUTO_PROCESS_CATCHUP_MS = 24 * 3_600_000;
/** Сколько руды +N уходит на одну +N+1 при переплавке. */
export const SMELT_RATE = 10;
```

- [ ] **Step 4: Обновить `shared/src/types.ts`**

Заменить тип `StructureId` и добавить типы:

```ts
export type StructureId = 'storage' | 'reactor' | 'comm' | 'teleport';
export type ProcessorBranch = 'auto' | 'smelt';
export type BuildTarget = StructureId | `processor-${ProcessorBranch}`;
export type AutoProcessChoice = { level: OreLevel; color: OreColor } | { mode: 'auto' };
export type DailyContractKind = 'mine' | 'process' | 'deposit';

export interface DailyContract {
  kind: DailyContractKind;
  target: number;
  claimed: boolean;
  rewardEnergy: number;
  rewardRare: number;
  rewardContribution: number;
}

export interface DailyState {
  day: number;
  taps: number;
  mined: number;
  processed: number;
  deposited: number;
  commandsClaimed: number;
  contracts: DailyContract[];
  streak: number;
  lastCompletedDay: number;
}
```

В `PlayerState` заменить `structures` и добавить поля:

```ts
  structures: Record<StructureId, number>;
  processor: { auto: number; smelt: number };
  buildReadyAt: Partial<Record<BuildTarget, number>>;
  drillReadyAt: number;
  autoProcess: AutoProcessChoice | null;
  autoProcessAt: number;
  daily: DailyState;
```

- [ ] **Step 5: Создать `shared/src/sim/daily.ts` с `createDailyState` и базовыми помощниками**

```ts
import {
  DAILY_CONTRACT_TARGETS, DAILY_REWARDS, DAY_MS, MAX_DRILL_LEVEL, REACTOR_CAPACITY,
  REACTOR_SESSION_SHARE, SESSION_TAPS_PER_ENERGY, quotaFor
} from '../config';
import type { DailyContract, DailyState, OreColor, PlayerState } from '../types';

export function dayOf(now: number): number {
  return Math.floor(now / DAY_MS);
}

export function generateContracts(drill: number): DailyContract[] {
  const index = Math.max(0, Math.min(drill, MAX_DRILL_LEVEL - 1));
  const mine = DAILY_REWARDS.mine;
  const process = DAILY_REWARDS.process;
  const deposit = DAILY_REWARDS.deposit;
  return [
    { kind: 'mine', target: DAILY_CONTRACT_TARGETS.mine[index], claimed: false, rewardEnergy: mine.energy, rewardRare: mine.rare, rewardContribution: mine.contribution },
    { kind: 'process', target: DAILY_CONTRACT_TARGETS.process[index], claimed: false, rewardEnergy: process.energy, rewardRare: process.rare, rewardContribution: process.contribution },
    { kind: 'deposit', target: DAILY_CONTRACT_TARGETS.deposit, claimed: false, rewardEnergy: deposit.energy, rewardRare: deposit.rare, rewardContribution: deposit.contribution }
  ];
}

export function createDailyState(now: number, drill: number): DailyState {
  return {
    day: dayOf(now), taps: 0, mined: 0, processed: 0, deposited: 0, commandsClaimed: 0,
    contracts: generateContracts(drill), streak: 0, lastCompletedDay: 0
  };
}

export function sessionTaps(state: PlayerState): number {
  return (REACTOR_CAPACITY[state.structures.reactor] / REACTOR_SESSION_SHARE) * SESSION_TAPS_PER_ENERGY;
}

/** 1 — полная отдача, 0.5 — вторая ступень, 0.25 — третья. */
export function dailyYield(state: PlayerState): number {
  const boundary = sessionTaps(state);
  if (state.daily.taps < boundary * 2) return 1;
  if (state.daily.taps < boundary * 3) return 0.5;
  return 0.25;
}

export function contractProgress(state: PlayerState, contract: DailyContract): number {
  if (contract.kind === 'mine') return Math.min(contract.target, state.daily.mined);
  if (contract.kind === 'process') return Math.min(contract.target, state.daily.processed);
  return Math.min(contract.target, state.daily.deposited + state.daily.commandsClaimed * 300);
}

export function quotaLevel(state: PlayerState): 1 | 2 | 3 | 4 | 5 {
  return Math.min(5, state.drill + 1) as 1 | 2 | 3 | 4 | 5;
}

export { quotaFor, REACTOR_CAPACITY };
export type { OreColor };
```

- [ ] **Step 6: Обновить `shared/src/sim/state.ts`**

```ts
import type { FactionId, PlayerState } from '../types';
import { STARTING_ENERGY } from '../config';
import { createDailyState } from './daily';
import { startingVeins } from './veins';

export function createPlayerState(id: string, name: string, faction: FactionId, now: number): PlayerState {
  return {
    id, name, faction, drill: 0, pendingDrill: 0, mined: {}, stock: {},
    energy: STARTING_ENERGY, energyAt: now, autoTapAt: now, lastCommandAt: now,
    structures: { storage: 1, reactor: 1, comm: 1, teleport: 1 },
    processor: { auto: 1, smelt: 1 },
    buildReadyAt: {}, drillReadyAt: 0, autoProcess: null, autoProcessAt: now,
    daily: createDailyState(now, 0),
    radar: 1, enhancers: [], commands: [], contribution: 0, processed: 0, deposited: 0,
    weapons: [], autoTap: true, autoScan: true, veins: startingVeins(), megaVein: null
  };
}
```

- [ ] **Step 7: Поправить зависимости в `shared/src/sim/base.ts`, `enhancers.ts`, `mining.ts`**

В `base.ts`: импортировать `REACTOR_GEN_PER_HOUR`, `REACTOR_CAPACITY`, заменить `REACTOR_GEN` в `accrueEnergy`/`applyAutoTaps`:

```ts
export function reactorGenPerSecond(state: PlayerState): number {
  return REACTOR_GEN_PER_HOUR[state.structures.reactor] / 3600;
}
export function sessionEnergy(state: PlayerState): number {
  return energyCapacity(state) / REACTOR_SESSION_SHARE;
}
```

`accrueEnergy`: `const gained = seconds * reactorGenPerSecond(state);`
`applyAutoTaps`: `const generated = seconds * reactorGenPerSecond(state);`

В `enhancers.ts`: `processChance(level, color, stationLevel = 1)` оставить, но вызов в `processOre` заменить на `processChance(level, color, state.processor.auto)`.

В `mining.ts`: `quotaProgress(state, level)` использует `quotaFor(level, color)` вместо `QUOTA[color]`:

```ts
export function quotaProgress(state: PlayerState, level: OreLevel): { color: OreColor; have: number; need: number }[] {
  return ALL_COLORS.map((color) => ({
    color,
    have: Math.min(state.mined[oreKey(level, color)] ?? 0, quotaFor(level, color)),
    need: quotaFor(level, color)
  }));
}
```

- [ ] **Step 8: Поправить существующие тесты shared под новые типы/числа**

- В `shared/test/base.test.ts`:
  - `player()`: `createPlayerState` уже даёт нужные поля; фикстуры `structures` заменить на 4 ключа без `processor`;
  - тесты энергии переписать на часовую выработку: `accrueEnergy(player(0), 3_600_000).energy` ≈ 240, `energyCapacity(player())` = 6000, потолок — `accrueEnergy(state, 90_000_000).energy === 6000`;
  - тесты `upgradeCost/upgradeStructure/receiveDrill` временно пометить/удалить и перенести в Task 2 (`timers.test.ts`), а в этом шаге заменить их на проверки `upgradeCostFor` не требуется — просто удалить блоки «прокачка сооружений» и «приём бура» из `base.test.ts`, тесты авто-тапа оставить (ожидания пересчитать: 10 с = 10/360 эн; либо использовать `accrueEnergy` с 3600 с);
  - в `enhancers.test.ts` заменить `structures: { ...base.structures, processor: 2 }` на `processor: { ...base.processor, auto: 2 }`.
- В `shared/test/commands.test.ts` и остальных фикстурах убрать `processor` из `structures`.

- [ ] **Step 9: Запустить тесты и убедиться, что всё зелёное**

Run: `npm test`
Expected: PASS (часть старых тестов обновлена; новые модули `timers.ts`/`processor.ts` появятся в следующих задачах).

- [ ] **Step 10: Commit**

```bash
git add shared/src/config.ts shared/src/types.ts shared/src/sim/state.ts shared/src/sim/daily.ts shared/src/sim/base.ts shared/src/sim/enhancers.ts shared/src/sim/mining.ts shared/test/config.test.ts shared/test/base.test.ts shared/test/enhancers.test.ts shared/test/commands.test.ts shared/test/mining.test.ts shared/test/veins.test.ts shared/test/megavein.test.ts
git commit -m "feat(shared): новая модель квот, энергии и состояния игрока"
```

---

### Task 2: Таймеры строек, веток станции и установки бура

**Files:**
- Create: `shared/src/sim/timers.ts`
- Modify: `shared/src/index.ts`
- Test: `shared/test/timers.test.ts`

**Interfaces:**
- Consumes: `PlayerState`, `BuildTarget`, `STRUCTURE_UPGRADE_COSTS`, `STRUCTURE_BUILD_MS`, `DRILL_BUILD_MS`, `DRILL_RECEIVE_ENERGY`, `accrueEnergy`, `oreKey`.
- Produces:
  - `UpgradeCost = { main: OreRequirement; secondary?: OreRequirement }`;
  - `buildLevel(state, target): number`, `isBuilding(state, target): boolean`;
  - `upgradeCostFor(state, target): UpgradeCost | null`, `canAffordUpgrade(state, target): boolean`;
  - `startBuild(state, target, now): PlayerState | null`, `completeBuilds(state, now): PlayerState`;
  - `startDrillInstall(state, now): PlayerState | null`, `completeDrillInstall(state, now): PlayerState`, `completeTimers(state, now): PlayerState`.

- [ ] **Step 1: Написать падающий `shared/test/timers.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { DRILL_BUILD_MS, STRUCTURE_BUILD_MS, oreKey } from '../src';
import { createPlayerState } from '../src/sim/state';
import { buildLevel, canAffordUpgrade, completeTimers, isBuilding, startBuild, startDrillInstall, upgradeCostFor } from '../src/sim/timers';
import type { PlayerState } from '../src/types';

function player(overrides: Partial<PlayerState> = {}): PlayerState {
  return { ...createPlayerState('p1', 'Тест', 'crystal', 0), ...overrides };
}

describe('цены и таймеры строек', () => {
  it('лестница цен и второстепенный цвет по кругу', () => {
    expect(upgradeCostFor(player(), 'comm')).toEqual({ main: { level: 1, color: 'green', amount: 100 } });
    const lvl2 = player({ structures: { storage: 1, reactor: 1, comm: 2, teleport: 1 } });
    expect(upgradeCostFor(lvl2, 'comm')).toEqual({
      main: { level: 2, color: 'green', amount: 200 },
      secondary: { level: 1, color: 'black', amount: 50 }
    });
    expect(upgradeCostFor(player(), 'processor-auto')).toEqual({ main: { level: 1, color: 'rare', amount: 100 } });
    expect(upgradeCostFor(player(), 'processor-smelt')).toEqual({ main: { level: 1, color: 'rare', amount: 100 } });
  });

  it('переплавка упирается в 4 уровень, авто-ветка — в 5', () => {
    const maxed = player({ processor: { auto: 5, smelt: 4 } });
    expect(upgradeCostFor(maxed, 'processor-auto')).toBeNull();
    expect(upgradeCostFor(maxed, 'processor-smelt')).toBeNull();
  });

  it('апгрейд списывает обе руды и запускает таймер; повторный запуск запрещён', () => {
    const state = player({
      structures: { storage: 1, reactor: 1, comm: 2, teleport: 1 },
      stock: { [oreKey(2, 'green')]: 250, [oreKey(1, 'black')]: 60 }
    });
    expect(canAffordUpgrade(state, 'comm')).toBe(true);
    const started = startBuild(state, 'comm', 1000)!;
    expect(started.stock[oreKey(2, 'green')]).toBe(50);
    expect(started.stock[oreKey(1, 'black')]).toBe(10);
    expect(started.structures.comm).toBe(2);
    expect(started.buildReadyAt.comm).toBe(1000 + STRUCTURE_BUILD_MS[3]);
    expect(isBuilding(started, 'comm')).toBe(true);
    expect(startBuild(started, 'comm', 1000)).toBeNull();
  });

  it('стройка завершается только по достижении срока', () => {
    const state = player({ stock: { [oreKey(1, 'black')]: 100 } });
    const started = startBuild(state, 'storage', 0)!;
    expect(completeTimers(started, STRUCTURE_BUILD_MS[2] - 1).structures.storage).toBe(1);
    const done = completeTimers(started, STRUCTURE_BUILD_MS[2]);
    expect(done.structures.storage).toBe(2);
    expect(done.buildReadyAt.storage).toBeUndefined();
  });

  it('ветки станции качаются независимо', () => {
    const state = player({ stock: { [oreKey(1, 'rare')]: 100 } });
    const started = startBuild(state, 'processor-auto', 0)!;
    expect(started.processor).toEqual({ auto: 1, smelt: 1 });
    const done = completeTimers(started, STRUCTURE_BUILD_MS[2]);
    expect(done.processor).toEqual({ auto: 2, smelt: 1 });
    expect(buildLevel(done, 'processor-auto')).toBe(2);
  });
});

describe('установка бура', () => {
  it('списывает энергию и ставит таймер, бур растёт по завершении', () => {
    const state = player({ pendingDrill: 2, energy: 500 });
    const started = startDrillInstall(state, 0)!;
    expect(started.energy).toBe(300);
    expect(started.drill).toBe(0);
    expect(started.drillReadyAt).toBe(DRILL_BUILD_MS[2]);
    expect(startDrillInstall(started, 0)).toBeNull();
    expect(completeTimers(started, DRILL_BUILD_MS[2] - 1).drill).toBe(0);
    expect(completeTimers(started, DRILL_BUILD_MS[2]).drill).toBe(2);
  });

  it('без ожидающего бура или энергии — null', () => {
    expect(startDrillInstall(player({ pendingDrill: 0, energy: 1000 }), 0)).toBeNull();
    expect(startDrillInstall(player({ pendingDrill: 1, energy: 50 }), 0)).toBeNull();
  });
});
```

- [ ] **Step 2: Запустить тест — убедиться, что падает**

Run: `npx vitest run shared/test/timers.test.ts`
Expected: FAIL — модуль `../src/sim/timers` не найден.

- [ ] **Step 3: Создать `shared/src/sim/timers.ts`**

```ts
import {
  DRILL_BUILD_MS, DRILL_RECEIVE_ENERGY, MAX_BUILD_LEVEL, STRUCTURE_BUILD_MS,
  STRUCTURE_COLOR, STRUCTURE_SECONDARY_COLOR, STRUCTURE_UPGRADE_COSTS
} from '../config';
import type { BuildTarget, OreColor, OreLevel, PlayerState } from '../types';
import { accrueEnergy } from './base';
import { oreKey } from './mining';

export interface OreRequirement { level: OreLevel; color: OreColor; amount: number }
export interface UpgradeCost { main: OreRequirement; secondary?: OreRequirement }

export function buildLevel(state: PlayerState, target: BuildTarget): number {
  if (target === 'processor-auto') return state.processor.auto;
  if (target === 'processor-smelt') return state.processor.smelt;
  return state.structures[target];
}

export function isBuilding(state: PlayerState, target: BuildTarget): boolean {
  return (state.buildReadyAt[target] ?? 0) > 0;
}

export function upgradeCostFor(state: PlayerState, target: BuildTarget): UpgradeCost | null {
  const level = buildLevel(state, target);
  if (level >= MAX_BUILD_LEVEL[target]) return null;
  const step = STRUCTURE_UPGRADE_COSTS[level - 1];
  const main: OreRequirement = { level: level as OreLevel, color: STRUCTURE_COLOR[target], amount: step.main };
  const secondary = step.secondary > 0
    ? { level: (level - 1) as OreLevel, color: STRUCTURE_SECONDARY_COLOR[target], amount: step.secondary }
    : undefined;
  return secondary ? { main, secondary } : { main };
}

function has(state: PlayerState, req: OreRequirement): boolean {
  return (state.stock[oreKey(req.level, req.color)] ?? 0) >= req.amount;
}

export function canAffordUpgrade(state: PlayerState, target: BuildTarget): boolean {
  const cost = upgradeCostFor(state, target);
  if (!cost) return false;
  return has(state, cost.main) && (!cost.secondary || has(state, cost.secondary));
}

function take(stock: Record<string, number>, req: OreRequirement): Record<string, number> {
  const key = oreKey(req.level, req.color);
  return { ...stock, [key]: stock[key] - req.amount };
}

export function startBuild(state: PlayerState, target: BuildTarget, now: number): PlayerState | null {
  if (isBuilding(state, target)) return null;
  const cost = upgradeCostFor(state, target);
  if (!cost || !canAffordUpgrade(state, target)) return null;
  let stock = take(state.stock, cost.main);
  if (cost.secondary) stock = take(stock, cost.secondary);
  const nextLevel = buildLevel(state, target) + 1;
  return { ...state, stock, buildReadyAt: { ...state.buildReadyAt, [target]: now + STRUCTURE_BUILD_MS[nextLevel] } };
}

export function completeBuilds(state: PlayerState, now: number): PlayerState {
  const due = (Object.entries(state.buildReadyAt) as [BuildTarget, number][]).filter(([, endsAt]) => endsAt > 0 && endsAt <= now);
  if (due.length === 0) return state;
  let next: PlayerState = { ...state, buildReadyAt: { ...state.buildReadyAt } };
  for (const [target] of due) {
    delete next.buildReadyAt[target];
    if (target === 'processor-auto') next = { ...next, processor: { ...next.processor, auto: next.processor.auto + 1 } };
    else if (target === 'processor-smelt') next = { ...next, processor: { ...next.processor, smelt: next.processor.smelt + 1 } };
    else next = { ...next, structures: { ...next.structures, [target]: next.structures[target] + 1 } };
  }
  return next;
}

export function startDrillInstall(state: PlayerState, now: number): PlayerState | null {
  if (state.pendingDrill <= state.drill) return null;
  if (state.drillReadyAt > 0) return null;
  const settled = accrueEnergy(state, now);
  const cost = DRILL_RECEIVE_ENERGY[settled.pendingDrill];
  if (settled.energy < cost) return null;
  return { ...settled, energy: settled.energy - cost, drillReadyAt: now + DRILL_BUILD_MS[settled.pendingDrill] };
}

export function completeDrillInstall(state: PlayerState, now: number): PlayerState {
  if (state.drillReadyAt <= 0 || now < state.drillReadyAt) return state;
  return { ...state, drill: state.pendingDrill, drillReadyAt: 0 };
}

export function completeTimers(state: PlayerState, now: number): PlayerState {
  return completeDrillInstall(completeBuilds(state, now), now);
}
```

- [ ] **Step 4: Экспортировать модуль в `shared/src/index.ts`**

Добавить строку `export * from './sim/timers';`.

- [ ] **Step 5: Запустить тесты**

Run: `npx vitest run shared/test/timers.test.ts shared/test/base.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add shared/src/sim/timers.ts shared/src/index.ts shared/test/timers.test.ts
git commit -m "feat(shared): таймеры построек, веток станции и установки бура"
```

---

### Task 3: Дневной цикл — ролловер, ступени лимита и контракты

**Files:**
- Modify: `shared/src/sim/daily.ts`
- Test: `shared/test/daily.test.ts`

**Interfaces:**
- Consumes: `daily.ts` из Task 1 (`dayOf`, `generateContracts`, `createDailyState`, `sessionTaps`, `dailyYield`, `contractProgress`, `quotaLevel`), `oreKey`.
- Produces:
  - `rolloverDaily(state, now): PlayerState`;
  - `claimDailyContract(state, kind): PlayerState | null`;
  - `DailyContractKind`.

- [ ] **Step 1: Написать `shared/test/daily.test.ts` (падающий)**

```ts
import { describe, expect, it } from 'vitest';
import { DAILY_ALL_ENERGY, DAILY_STREAK_DAYS, DAY_MS, oreKey } from '../src';
import { claimDailyContract, contractProgress, createDailyState, dailyYield, quotaLevel, rolloverDaily, sessionTaps } from '../src/sim/daily';
import { createPlayerState } from '../src/sim/state';
import type { PlayerState } from '../src/types';

function player(overrides: Partial<PlayerState> = {}): PlayerState {
  return { ...createPlayerState('p1', 'Тест', 'crystal', 0), ...overrides };
}

describe('дневной ролловер и лимит', () => {
  it('новый день сбрасывает счётчики и пересобирает контракты, серия остаётся', () => {
    const state = player({ daily: { ...createDailyState(0, 0), taps: 3000, mined: 999, streak: 4, lastCompletedDay: 1 } });
    const next = rolloverDaily(state, DAY_MS);
    expect(next.daily.day).toBe(1);
    expect(next.daily.taps).toBe(0);
    expect(next.daily.mined).toBe(0);
    expect(next.daily.streak).toBe(4);
    expect(next.daily.lastCompletedDay).toBe(1);
    expect(next.daily.contracts).toHaveLength(3);
  });

  it('порог ступеней считается от сессий текущего реактора', () => {
    expect(sessionTaps(player())).toBeCloseTo(1560, 5);
    const at = (taps: number) => player({ daily: { ...createDailyState(0, 0), taps } });
    expect(dailyYield(at(3119))).toBe(1);
    expect(dailyYield(at(3120))).toBe(0.5);
    expect(dailyYield(at(4679))).toBe(0.5);
    expect(dailyYield(at(4680))).toBe(0.25);
  });

  it('цели контрактов зависят от бура', () => {
    const c0 = createDailyState(0, 0);
    expect(c0.contracts.map((c) => c.target)).toEqual([500, 100, 300]);
    const c2 = createDailyState(0, 2);
    expect(c2.contracts.map((c) => c.target)).toEqual([2000, 300, 300]);
    expect(quotaLevel(player({ drill: 4 }))).toBe(5);
  });
});

describe('ежедневные контракты', () => {
  it('невыполненный и повторно забранный контракт отклоняются', () => {
    expect(claimDailyContract(player(), 'mine')).toBeNull();
    const done = player({ daily: { ...createDailyState(0, 0), mined: 500 } });
    expect(contractProgress(done, done.daily.contracts[0])).toBe(500);
    const claimed = claimDailyContract(done, 'mine')!;
    expect(claimed.energy).toBe(300 + 150);
    expect(claimDailyContract(claimed, 'mine')).toBeNull();
  });

  it('приказ или сдача 300 руды закрывают третий контракт', () => {
    const byDeposit = player({ daily: { ...createDailyState(0, 0), deposited: 300 } });
    expect(claimDailyContract(byDeposit, 'deposit')).not.toBeNull();
    const byCommand = player({ daily: { ...createDailyState(0, 0), commandsClaimed: 1 } });
    expect(claimDailyContract(byCommand, 'deposit')).not.toBeNull();
  });

  it('все три контракта дают бонус, серию и редкую награду', () => {
    const state = player({ drill: 1, daily: { ...createDailyState(0, 1), mined: 1200, processed: 200, deposited: 300 } });
    const a = claimDailyContract(state, 'mine')!;
    const b = claimDailyContract(a, 'process')!;
    expect(b.stock[oreKey(2, 'rare')]).toBe(15);
    const c = claimDailyContract(b, 'deposit')!;
    expect(c.energy).toBe(state.energy + 150 + DAILY_ALL_ENERGY);
    expect(c.contribution).toBe(10);
    expect(c.daily.streak).toBe(1);
    expect(c.daily.lastCompletedDay).toBe(0);
  });

  it('пропуск дня сбрасывает серию, 7-й день даёт усиленную награду', () => {
    const base = player({ daily: { ...createDailyState(0, 0), day: 5, lastCompletedDay: 4, streak: 2 } });
    const missed = claimAll({ ...base, daily: { ...base.daily, day: 6 } });
    expect(missed.daily.streak).toBe(1);
    const sixth = claimAll(player({ daily: { ...createDailyState(0, 0), day: 6, lastCompletedDay: 5, streak: 6 } }));
    expect(sixth.daily.streak).toBe(DAILY_STREAK_DAYS);
    expect(sixth.contribution).toBe(10 + 30);
  });
});

function claimAll(state: PlayerState): PlayerState {
  const withCounters: PlayerState = { ...state, daily: { ...state.daily, mined: 4000, processed: 500, deposited: 300 } };
  return claimDailyContract(claimDailyContract(claimDailyContract(withCounters, 'mine')!, 'process')!, 'deposit')!;
}
```

- [ ] **Step 2: Запустить тест — убедиться, что он падает**

Run: `npx vitest run shared/test/daily.test.ts`
Expected: FAIL — `rolloverDaily`/`claimDailyContract` не экспортируются.

- [ ] **Step 3: Дописать функции в `shared/src/sim/daily.ts`**

Добавить импорты `DAILY_ALL_ENERGY`, `DAILY_STREAK_CONTRIBUTION`, `DAILY_STREAK_DAYS`, `DAILY_STREAK_RARE`, `DailyContractKind`, `oreKey` и функции:

```ts
export function rolloverDaily(state: PlayerState, now: number): PlayerState {
  const day = dayOf(now);
  if (state.daily.day === day) return state;
  return {
    ...state,
    daily: {
      ...state.daily, day, taps: 0, mined: 0, processed: 0, deposited: 0, commandsClaimed: 0,
      contracts: generateContracts(state.drill)
    }
  };
}

export function claimDailyContract(state: PlayerState, kind: DailyContractKind): PlayerState | null {
  const contract = state.daily.contracts.find((c) => c.kind === kind);
  if (!contract || contract.claimed) return null;
  if (contractProgress(state, contract) < contract.target) return null;
  let next: PlayerState = {
    ...state,
    energy: state.energy + contract.rewardEnergy,
    contribution: state.contribution + contract.rewardContribution,
    stock: { ...state.stock },
    daily: { ...state.daily, contracts: state.daily.contracts.map((c) => (c.kind === kind ? { ...c, claimed: true } : c)) }
  };
  if (contract.rewardRare > 0) {
    const key = oreKey(quotaLevel(state), 'rare');
    next = { ...next, stock: { ...next.stock, [key]: (next.stock[key] ?? 0) + contract.rewardRare } };
  }
  if (next.daily.contracts.every((c) => c.claimed)) {
    const streak = next.daily.lastCompletedDay === next.daily.day - 1 ? next.daily.streak + 1 : 1;
    next = {
      ...next,
      energy: next.energy + DAILY_ALL_ENERGY,
      daily: { ...next.daily, streak, lastCompletedDay: next.daily.day }
    };
    if (streak % DAILY_STREAK_DAYS === 0) {
      const key = oreKey(quotaLevel(state), 'rare');
      next = {
        ...next,
        stock: { ...next.stock, [key]: (next.stock[key] ?? 0) + DAILY_STREAK_RARE },
        contribution: next.contribution + DAILY_STREAK_CONTRIBUTION
      };
    }
  }
  return next;
}
```

- [ ] **Step 4: Запустить тесты**

Run: `npx vitest run shared/test/daily.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add shared/src/sim/daily.ts shared/test/daily.test.ts
git commit -m "feat(shared): дневной ролловер, ступени лимита и контракты"
```

---

### Task 4: Станция переработки — авто-переработка и переплавка

**Files:**
- Create: `shared/src/sim/processor.ts`
- Modify: `shared/src/sim/enhancers.ts` (шанс от `processor.auto`, счётчик `daily.processed`)
- Modify: `shared/src/index.ts`
- Test: `shared/test/processor.test.ts`, `shared/test/enhancers.test.ts`

**Interfaces:**
- Consumes: `processOre(state, level, color, rng, newId)`, `startBuild`, `upgradeCostFor`, `AutoProcessChoice`, `Rng`.
- Produces:
  - `branchOf(branch): 'processor-auto' | 'processor-smelt'`;
  - `startBranchUpgrade(state, branch, now): PlayerState | null`;
  - `autoProcessIntervalMs(state): number`;
  - `setAutoProcess(state, choice: AutoProcessChoice | null): PlayerState`;
  - `runAutoProcess(state, now, rng, newId): PlayerState`;
  - `canSmelt(state, level, color, times): boolean`, `smelt(state, level, color, times?): PlayerState | null`.

- [ ] **Step 1: Написать падающий `shared/test/processor.test.ts`**

```ts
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

  it('режим «авто» берёт самый обильный вид руды', () => {
    const state = setAutoProcess(
      player({ stock: { [oreKey(1, 'red')]: 20, [oreKey(1, 'blue')]: 40 } }),
      { mode: 'auto' }
    );
    const next = runAutoProcess(state, 3600_000, always, () => 'e');
    expect(next.stock[oreKey(1, 'blue')]).toBe(30);
    expect(next.stock[oreKey(1, 'red')]).toBe(20);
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
```

- [ ] **Step 2: Запустить тест — убедиться, что падает**

Run: `npx vitest run shared/test/processor.test.ts`
Expected: FAIL — модуль `../src/sim/processor` не найден.

- [ ] **Step 3: Создать `shared/src/sim/processor.ts`**

```ts
import {
  ALL_COLORS, AUTO_PROCESS_CATCHUP_MS, AUTO_PROCESS_INTERVAL_MIN, ORE_LEVELS,
  PROCESS_BATCH, SMELT_RATE
} from '../config';
import type { Rng } from '../rng';
import type { AutoProcessChoice, OreColor, OreLevel, PlayerState, ProcessorBranch } from '../types';
import { processOre } from './enhancers';
import { startBuild } from './timers';

export function branchOf(branch: ProcessorBranch): 'processor-auto' | 'processor-smelt' {
  return branch === 'auto' ? 'processor-auto' : 'processor-smelt';
}

export function startBranchUpgrade(state: PlayerState, branch: ProcessorBranch, now: number): PlayerState | null {
  return startBuild(state, branchOf(branch), now);
}

export function autoProcessIntervalMs(state: PlayerState): number {
  return AUTO_PROCESS_INTERVAL_MIN[state.processor.auto] * 60_000;
}

export function setAutoProcess(state: PlayerState, choice: AutoProcessChoice | null): PlayerState {
  return { ...state, autoProcess: choice };
}

function pickAuto(state: PlayerState): { level: OreLevel; color: OreColor } | null {
  let best: { level: OreLevel; color: OreColor; amount: number } | null = null;
  for (const level of ORE_LEVELS) {
    for (const color of ALL_COLORS) {
      const amount = state.stock[`${level}:${color}`] ?? 0;
      if (amount >= PROCESS_BATCH && (!best || amount > best.amount)) best = { level, color, amount };
    }
  }
  return best ? { level: best.level, color: best.color } : null;
}

export function runAutoProcess(state: PlayerState, now: number, rng: Rng, newId: () => string): PlayerState {
  if (!state.autoProcess) return state;
  const anchor = state.autoProcessAt > 0 ? state.autoProcessAt : now;
  const elapsed = Math.min(Math.max(0, now - anchor), AUTO_PROCESS_CATCHUP_MS);
  const interval = autoProcessIntervalMs(state);
  let due = Math.floor(elapsed / interval);
  if (due <= 0) return state;
  let next = state;
  while (due > 0) {
    const choice = next.autoProcess;
    if (!choice) break;
    const pick = 'mode' in choice ? pickAuto(next) : choice;
    if (!pick) break;
    const key = `${pick.level}:${pick.color}`;
    if ((next.stock[key] ?? 0) < PROCESS_BATCH) break;
    next = processOre(next, pick.level, pick.color, rng, newId).state;
    due--;
  }
  return { ...next, autoProcessAt: now };
}

export function canSmelt(state: PlayerState, level: number, color: OreColor, times = 1): boolean {
  if (!Number.isInteger(times) || times < 1) return false;
  if (level < 1 || level > 4 || level > state.processor.smelt) return false;
  return (state.stock[`${level}:${color}`] ?? 0) >= times * SMELT_RATE;
}

/** Переплавка руды +N в +(N+1) тем же цветом; в квоту и processed не идёт. */
export function smelt(state: PlayerState, level: number, color: OreColor, times = 1): PlayerState | null {
  if (!canSmelt(state, level, color, times)) return null;
  const source = `${level}:${color}`;
  const target = `${level + 1}:${color}`;
  return {
    ...state,
    stock: {
      ...state.stock,
      [source]: state.stock[source] - times * SMELT_RATE,
      [target]: (state.stock[target] ?? 0) + times
    }
  };
}
```

- [ ] **Step 4: Поправить `shared/src/sim/enhancers.ts`**

В `processOre` заменить `processChance(level, color, state.structures.processor)` на `processChance(level, color, state.processor.auto)`, а в `spent` добавить счётчик дня:

```ts
  const spent: PlayerState = {
    ...state,
    stock: { ...state.stock, [key]: have - PROCESS_BATCH },
    processed: state.processed + PROCESS_BATCH,
    daily: { ...state.daily, processed: state.daily.processed + PROCESS_BATCH }
  };
```

- [ ] **Step 5: Экспортировать `processor.ts` в `shared/src/index.ts`**

Добавить `export * from './sim/processor';` и `export * from './sim/daily';`.

- [ ] **Step 6: Запустить тесты**

Run: `npx vitest run shared/test/processor.test.ts shared/test/enhancers.test.ts`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add shared/src/sim/processor.ts shared/src/sim/enhancers.ts shared/src/index.ts shared/test/processor.test.ts shared/test/enhancers.test.ts
git commit -m "feat(shared): ветки станции переработки — авто-переработка и переплавка"
```

---

### Task 5: Интеграция лимитов и счётчиков дня в добычу, телепорт и приказы

**Files:**
- Modify: `shared/src/sim/mining.ts` (`rollTap`)
- Modify: `shared/src/sim/veins.ts` (`scanVein`, `autoScanVeins`)
- Modify: `shared/src/sim/base.ts` (`applyAutoTaps`, `sendOre`)
- Modify: `shared/src/sim/commands.ts` (`claimCommand`)
- Test: `shared/test/daily-limits.test.ts` (новый), обновить `shared/test/base.test.ts`, `shared/test/veins.test.ts`

**Interfaces:**
- Consumes: `dailyYield(state)`, `applyTapCredited`.
- Produces:
  - `rollTap(state, rng, veinColor?, yieldMul = 1): TapResult` — шанс редкой умножается на `yieldMul`;
  - `scanVein(state, rng, yieldMul = 1): PlayerState | null` — шансы большой/цветной умножаются на `yieldMul`;
  - `autoScanVeins(state, rng)` передаёт `dailyYield(state)` в `scanVein`;
  - `applyAutoTaps` учитывает `daily.taps` и `daily.mined`; `sendOre` — `daily.deposited`; `claimCommand` — `daily.commandsClaimed`.

- [ ] **Step 1: Написать падающий `shared/test/daily-limits.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { mulberry32, oreKey } from '../src';
import { applyAutoTaps, sendOre } from '../src/sim/base';
import { claimCommand } from '../src/sim/commands';
import { createDailyState } from '../src/sim/daily';
import { rollTap } from '../src/sim/mining';
import { createPlayerState } from '../src/sim/state';
import { scanVein } from '../src/sim/veins';
import type { PlayerState } from '../src/types';

function player(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    ...createPlayerState('p1', 'Тест', 'crystal', 0),
    veins: [{ spot: 0, tapsLeft: 100_000, maxTaps: 100_000 }],
    ...overrides
  };
}

describe('дневные лимиты в симуляции', () => {
  it('yieldMul масштабирует шанс редкой руды', () => {
    const state = player({ drill: 0 });
    const rng = { next: () => 0.09 }; // 9% < 10% базы, но 9% > 10% × 0.5
    expect(rollTap(state, rng, null, 1).rare).not.toBeNull();
    expect(rollTap(state, rng, null, 0.5).rare).toBeNull();
  });

  it('yieldMul масштабирует шанс большой жилы', () => {
    const state = player({ veins: [], energy: 100 });
    const seq = (values: number[]) => { let i = 0; return { next: () => values[i++] ?? 0 }; };
    // место 0; бросок 0.05 < 10% большой, но > 10% × 0.25 = 2.5%.
    expect(scanVein(state, seq([0, 0.05, 0.5]), 1)!.veins[0].big).toBe(true);
    expect(scanVein(state, seq([0, 0.05, 0.5, 0.5]), 0.25)!.veins[0].big).toBeUndefined();
  });

  it('авто-тап увеличивает дневные счётчики тапов и добытой руды', () => {
    const state = player({ energy: 1200 });
    const before = state.daily.mined;
    const result = applyAutoTaps(state, 10_000, mulberry32(1));
    expect(result.state.daily.taps).toBe(result.taps);
    expect(result.state.daily.mined).toBeGreaterThan(before);
  });

  it('завершение приказа увеличивает дневной счётчик приказов', () => {
    const state = player({
      commands: [{ id: 'c1', kind: 'mine', color: 'red', oreLevel: 1, target: 1, progress: 1, rewardContribution: 1, rewardEnergy: 50, expiresAt: 999999, accepted: true }]
    });
    const next = claimCommand(state, 'c1')!;
    expect(next.daily.commandsClaimed).toBe(1);
  });

  it('отправка руды увеличивает дневной счётчик сдачи', () => {
    const state = player({ stock: { [oreKey(1, 'red')]: 100 }, energy: 1000, daily: createDailyState(0, 0) });
    const next = sendOre(state, 100, 0)!;
    expect(next.daily.deposited).toBe(100);
  });
});
```

- [ ] **Step 2: Запустить тест — убедиться, что падает**

Run: `npx vitest run shared/test/daily-limits.test.ts`
Expected: FAIL — `rollTap`/`scanVein` не принимают `yieldMul`, счётчики не растут.

- [ ] **Step 3: Внести изменения в `mining.ts`**

```ts
export function rollTap(state: PlayerState, rng: Rng, veinColor?: BaseColor | null, yieldMul = 1): TapResult {
  const level = veinColor ? (Math.min(state.drill + 1, ORE_LEVELS.length) as OreLevel) : rollOreLevel(state, rng);
  const color: OreColor =
    veinColor ?? BASE_COLORS[Math.min(BASE_COLORS.length - 1, Math.floor(rng.next() * BASE_COLORS.length))];
  const base = { level, color, amount: tapPower(state) };
  const rare = rng.next() < rareChance(state) * yieldMul ? { level, color: 'rare' as OreColor, amount: RARE_DROP_AMOUNT } : null;
  return { base, rare };
}
```

- [ ] **Step 4: Внести изменения в `veins.ts`**

```ts
import { dailyYield } from './daily';
// scanVein(state, rng, yieldMul = 1):
export function scanVein(state: PlayerState, rng: Rng, yieldMul = 1): PlayerState | null {
  if (radarBlock(state) !== null) return null;
  const spots = freeVeinSpots(state);
  const spot = spots[Math.min(spots.length - 1, Math.floor(rng.next() * spots.length))];
  const big = rng.next() < BIG_VEIN_CHANCE * yieldMul;
  const color: BaseColor | undefined =
    !big && rng.next() < COLORED_VEIN_CHANCE * yieldMul
      ? BASE_COLORS[Math.min(BASE_COLORS.length - 1, Math.floor(rng.next() * BASE_COLORS.length))]
      : undefined;
  // ...остальное тело без изменений
}
// autoScanVeins:
export function autoScanVeins(state: PlayerState, rng: Rng): PlayerState {
  if (!state.autoScan) return state;
  if (!((state.radar ?? 1) >= RADAR_AUTO_SCAN_LEVEL)) return state;
  const yieldMul = dailyYield(state);
  let next = state;
  while (radarBlock(next) === null) {
    const scanned = scanVein(next, rng, yieldMul);
    if (!scanned) break;
    next = scanned;
  }
  return next;
}
```

- [ ] **Step 5: Внести изменения в `base.ts`**

В `applyAutoTaps` заменить вызовы `applyTap(...)` на `applyTapCredited(...)`, накапливать `minedGain` и в конце записать дневные счётчики:

```ts
  const yieldMul = dailyYield(state);
  let minedGain = 0;
  // ...
  if (i < free) {
    const applied = applyTapCredited(tapped.state, rollTap(tapped.state, rng, tapped.vein.color, yieldMul));
    next = applied.state;
    minedGain += applied.drops.reduce((sum, drop) => sum + drop.amount, 0);
    taps++;
    continue;
  }
  const paidState = deduct(tapped.state, AUTOTAP_ENERGY);
  if (!paidState) break;
  const applied = applyTapCredited(paidState, rollTap(paidState, rng, tapped.vein.color, yieldMul));
  next = applied.state;
  minedGain += applied.drops.reduce((sum, drop) => sum + drop.amount, 0);
  taps++;
  paidTaps++;
  // ...
  return {
    state: {
      ...next,
      energy: Math.max(afterSpend, Math.min(energyCapacity(next), next.energy)),
      autoTapAt: now,
      daily: { ...next.daily, taps: next.daily.taps + taps, mined: next.daily.mined + minedGain }
    },
    taps
  };
```

В `sendOre` в возвращаемый объект добавить:

```ts
    daily: { ...paid.daily, deposited: paid.daily.deposited + units },
```

- [ ] **Step 6: Внести изменения в `commands.ts`**

В `claimCommand` в возвращаемый объект добавить:

```ts
    daily: { ...state.daily, commandsClaimed: state.daily.commandsClaimed + 1 },
```

- [ ] **Step 7: Поправить ожидания существующих тестов**

- `shared/test/base.test.ts`: пересчитать ожидания под часовую выработку (или выставить `structures.reactor` и интервалы, кратные часу); проверить, что `createPlayerState` стартует с `STARTING_ENERGY = 300`; в тесте «без энергии» учесть стартовые 300.
- `shared/test/veins.test.ts`: вызовы `scanVein(state, rng)` не меняются (дефолт `yieldMul = 1`), проверить зелёный прогон.
- `shared/test/daily-limits.test.ts`: убедиться, что импорт `applyAutoTaps, sendOre` статический (уже в коде теста выше).

- [ ] **Step 8: Запустить тесты**

Run: `npm test`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add shared/src/sim/mining.ts shared/src/sim/veins.ts shared/src/sim/base.ts shared/src/sim/commands.ts shared/test/daily-limits.test.ts shared/test/base.test.ts
git commit -m "feat(shared): дневные лимиты и счётчики в добыче, телепорте и приказах"
```

---

### Task 6: БД и репозиторий — миграции и хранение нового состояния

**Files:**
- Modify: `apps/server/src/db.ts`
- Modify: `apps/server/src/repo.ts`
- Test: `apps/server/test/repo.test.ts`

**Interfaces:**
- Consumes: `PlayerState` (новые поля), `generateContracts`, `BuildTarget`, `AutoProcessChoice`, `DailyState` из `@novus/shared`.
- Produces: `load/save` сохраняют и восстанавливают `buildReadyAt`, `drillReadyAt`, `processor`, `autoProcess`, `autoProcessAt`, `daily`; миграция старой колонки `structures.processor`.

- [ ] **Step 1: Расширить `apps/server/test/repo.test.ts`**

Обновить фикстуру `state` (убрать `processor` из `structures`, добавить `processor: { auto: 3, smelt: 2 }`, `buildReadyAt`, `drillReadyAt`, `autoProcess`, `autoProcessAt`, `daily` с `createDailyState(0, 2)`), затем добавить тест миграции:

```ts
import Database from 'better-sqlite3';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

it('мигрирует старую станцию processor в ветку auto и убирает её из structures', () => {
  const dir = mkdtempSync(join(tmpdir(), 'novus-'));
  const file = join(dir, 'old.sqlite');
  const old = new Database(file);
  old.exec(`
    CREATE TABLE players (id TEXT PRIMARY KEY, platform TEXT NOT NULL, platform_uid TEXT NOT NULL, name TEXT NOT NULL, faction TEXT NOT NULL,
      drill INTEGER NOT NULL DEFAULT 0, pending_drill INTEGER NOT NULL DEFAULT 0, energy REAL NOT NULL DEFAULT 0, energy_at INTEGER NOT NULL,
      auto_tap_at INTEGER NOT NULL, last_command_at INTEGER NOT NULL, auto_tap INTEGER NOT NULL DEFAULT 1, contribution INTEGER NOT NULL DEFAULT 0,
      processed INTEGER NOT NULL DEFAULT 0, deposited INTEGER NOT NULL DEFAULT 0, radar INTEGER NOT NULL DEFAULT 1, auto_scan INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL, UNIQUE (platform, platform_uid));
    CREATE TABLE structures (player_id TEXT NOT NULL, structure TEXT NOT NULL, level INTEGER NOT NULL, PRIMARY KEY (player_id, structure));
    INSERT INTO players (id, platform, platform_uid, name, faction, energy_at, auto_tap_at, last_command_at, created_at)
      VALUES ('p1', 'dev', 'u1', 'Старатель', 'crystal', 0, 0, 0, 0);
    INSERT INTO structures (player_id, structure, level) VALUES ('p1', 'processor', 3), ('p1', 'storage', 2);
  `);
  old.close();
  const db = openDb(file);
  const loaded = load(db, 'p1');
  expect(loaded.processor).toEqual({ auto: 3, smelt: 1 });
  expect(loaded.structures.storage).toBe(2);
  expect(db.prepare("SELECT 1 FROM structures WHERE structure = 'processor'").get()).toBeUndefined();
});
```

- [ ] **Step 2: Запустить тест — убедиться, что падает**

Run: `npx vitest run apps/server/test/repo.test.ts`
Expected: FAIL — новые поля не сохраняются, миграции нет.

- [ ] **Step 3: Миграции в `apps/server/src/db.ts`**

После существующего блока миграций `auto_scan` добавить:

```ts
  const structureColumns = db.pragma('table_info(structures)') as { name: string }[];
  if (!structureColumns.some((column) => column.name === 'ready_at')) {
    db.exec('ALTER TABLE structures ADD COLUMN ready_at INTEGER NOT NULL DEFAULT 0');
  }
  const addPlayerColumn = (name: string, ddl: string) => {
    if (!playerColumns.some((column) => column.name === name)) db.exec(`ALTER TABLE players ADD COLUMN ${ddl}`);
  };
  addPlayerColumn('drill_ready_at', 'drill_ready_at INTEGER NOT NULL DEFAULT 0');
  addPlayerColumn('processor_auto', 'processor_auto INTEGER NOT NULL DEFAULT 1');
  addPlayerColumn('processor_smelt', 'processor_smelt INTEGER NOT NULL DEFAULT 1');
  addPlayerColumn('processor_auto_ready_at', 'processor_auto_ready_at INTEGER NOT NULL DEFAULT 0');
  addPlayerColumn('processor_smelt_ready_at', 'processor_smelt_ready_at INTEGER NOT NULL DEFAULT 0');
  addPlayerColumn('auto_process', 'auto_process TEXT');
  addPlayerColumn('auto_process_at', 'auto_process_at INTEGER NOT NULL DEFAULT 0');
  addPlayerColumn('daily_day', 'daily_day INTEGER NOT NULL DEFAULT 0');
  addPlayerColumn('daily_taps', 'daily_taps REAL NOT NULL DEFAULT 0');
  addPlayerColumn('daily_mined', 'daily_mined REAL NOT NULL DEFAULT 0');
  addPlayerColumn('daily_processed', 'daily_processed REAL NOT NULL DEFAULT 0');
  addPlayerColumn('daily_deposited', 'daily_deposited REAL NOT NULL DEFAULT 0');
  addPlayerColumn('daily_commands_claimed', 'daily_commands_claimed INTEGER NOT NULL DEFAULT 0');
  addPlayerColumn('daily_streak', 'daily_streak INTEGER NOT NULL DEFAULT 0');
  addPlayerColumn('daily_last_completed', 'daily_last_completed INTEGER NOT NULL DEFAULT 0');
  addPlayerColumn('daily_contracts', 'daily_contracts TEXT');
  // Старый уровень processor переносится в авто-ветку, сама строка из structures удаляется.
  const legacyProcessors = db.prepare("SELECT player_id, level FROM structures WHERE structure = 'processor'").all() as { player_id: string; level: number }[];
  const setLegacy = db.prepare('UPDATE players SET processor_auto = ? WHERE id = ?');
  for (const row of legacyProcessors) setLegacy.run(Math.max(1, Math.min(5, row.level)), row.player_id);
  db.prepare("DELETE FROM structures WHERE structure = 'processor'").run();
```

- [ ] **Step 4: Обновить `load`/`save` в `apps/server/src/repo.ts`**

В `load`:

```ts
  const structures: Record<StructureId, number> = { storage: 1, reactor: 1, comm: 1, teleport: 1 };
  const buildReadyAt: Partial<Record<BuildTarget, number>> = {};
  for (const s of db.prepare('SELECT structure, level, ready_at FROM structures WHERE player_id = ?').all(id) as any[]) {
    if (s.structure in structures) structures[s.structure as StructureId] = s.level;
    if (s.ready_at > 0) buildReadyAt[s.structure as BuildTarget] = s.ready_at;
  }
  if (row.processor_auto_ready_at > 0) buildReadyAt['processor-auto'] = row.processor_auto_ready_at;
  if (row.processor_smelt_ready_at > 0) buildReadyAt['processor-smelt'] = row.processor_smelt_ready_at;
  const daily: DailyState = {
    day: row.daily_day ?? 0,
    taps: row.daily_taps ?? 0,
    mined: row.daily_mined ?? 0,
    processed: row.daily_processed ?? 0,
    deposited: row.daily_deposited ?? 0,
    commandsClaimed: row.daily_commands_claimed ?? 0,
    contracts: row.daily_contracts ? JSON.parse(row.daily_contracts) : generateContracts(row.drill),
    streak: row.daily_streak ?? 0,
    lastCompletedDay: row.daily_last_completed ?? 0
  };
```

и в возвращаемый объект `load`: `processor: { auto: row.processor_auto ?? 1, smelt: row.processor_smelt ?? 1 }, buildReadyAt, drillReadyAt: row.drill_ready_at ?? 0, autoProcess: row.auto_process ? JSON.parse(row.auto_process) : null, autoProcessAt: row.auto_process_at ?? 0, daily`.

В `save` обновить SQL `UPDATE players` (добавить перечисленные колонки) и аргументы:

```ts
    const processorReady = (target: BuildTarget) => state.buildReadyAt[target] ?? 0;
    db.prepare(
      `UPDATE players SET name = ?, drill = ?, pending_drill = ?, energy = ?, energy_at = ?, auto_tap_at = ?, last_command_at = ?,
       auto_tap = ?, auto_scan = ?, contribution = ?, processed = ?, deposited = ?, radar = ?,
       drill_ready_at = ?, processor_auto = ?, processor_smelt = ?, processor_auto_ready_at = ?, processor_smelt_ready_at = ?,
       auto_process = ?, auto_process_at = ?, daily_day = ?, daily_taps = ?, daily_mined = ?, daily_processed = ?,
       daily_deposited = ?, daily_commands_claimed = ?, daily_streak = ?, daily_last_completed = ?, daily_contracts = ?
       WHERE id = ?`
    ).run(
      state.name, state.drill, state.pendingDrill, state.energy, state.energyAt, state.autoTapAt, state.lastCommandAt,
      state.autoTap ? 1 : 0, state.autoScan ? 1 : 0, state.contribution, state.processed, state.deposited, state.radar ?? 1,
      state.drillReadyAt, state.processor.auto, state.processor.smelt,
      processorReady('processor-auto'), processorReady('processor-smelt'),
      state.autoProcess ? JSON.stringify(state.autoProcess) : null, state.autoProcessAt,
      state.daily.day, state.daily.taps, state.daily.mined, state.daily.processed, state.daily.deposited,
      state.daily.commandsClaimed, state.daily.streak, state.daily.lastCompletedDay, JSON.stringify(state.daily.contracts),
      state.id
    );
```

Сохранение сооружений — только 4 здания с `ready_at`:

```ts
    const insertStructure = db.prepare('INSERT INTO structures (player_id, structure, level, ready_at) VALUES (?, ?, ?, ?)');
    for (const structure of STRUCTURES) insertStructure.run(state.id, structure, state.structures[structure], state.buildReadyAt[structure] ?? 0);
```

- [ ] **Step 5: Запустить тесты**

Run: `npx vitest run apps/server/test/repo.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/server/src/db.ts apps/server/src/repo.ts apps/server/test/repo.test.ts
git commit -m "feat(server): миграции и хранение таймеров, веток станции и дневного состояния"
```

---

### Task 7: Серверные действия и роуты

**Files:**
- Modify: `apps/server/src/actions.ts`
- Modify: `apps/server/src/app.ts`
- Test: `apps/server/test/pacing.test.ts` (новый), обновить `apps/server/test/mine.test.ts`, `apps/server/test/base.test.ts`, `apps/server/test/commands.test.ts`

**Interfaces:**
- Consumes из `@novus/shared`: `completeTimers`, `rolloverDaily`, `runAutoProcess`, `dailyYield`, `startBuild`, `startDrillInstall`, `setAutoProcess`, `smelt`, `claimDailyContract`, `PROCESSOR_BRANCHES`.
- Produces HTTP:
  - `POST /api/upgrade { structure }` — только 4 здания, запускает таймер;
  - `POST /api/processor/upgrade { branch: 'auto' | 'smelt' }` — таймер ветки;
  - `POST /api/teleport/receive-drill {}` — запускает установку бура;
  - `POST /api/processor/auto { mode: 'auto' } | { level, color }` — выбор авто-переработки;
  - `POST /api/smelt { level, color, times? }` — переплавка;
  - `POST /api/daily/claim { kind: 'mine' | 'process' | 'deposit' }` — награда контракта.

- [ ] **Step 1: Написать падающий `apps/server/test/pacing.test.ts`**

```ts
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { oreKey } from '@novus/shared';
import { createApp } from '../src/app';
import { openDb } from '../src/db';
import { TokenBucket } from '../src/limiter';
import { load, playerIdByToken, save } from '../src/repo';
import { mulberry32, type Rng } from '@novus/shared';

function setup(rng: Rng = mulberry32(7)) {
  const db = openDb(':memory:');
  let clock = 0;
  const app = createApp({
    db, config: { tgBotToken: '', vkAppSecret: '', desantSecret: 's', secondGameUrl: '', allowDevAuth: true },
    rng, now: () => clock, hub: { broadcast() {}, add() {} }, limiter: new TokenBucket(20)
  });
  return { app, db, tick: (ms: number) => { clock += ms; } };
}
async function login(app: any) {
  const res = await request(app).post('/api/auth').send({ platform: 'dev', devUid: 'dev-1', name: 'Тест', faction: 'crystal' });
  return res.body.token as string;
}

describe('темп и станция переработки', () => {
  it('апгрейд идёт по таймеру, затем применяется', async () => {
    const { app, db, tick } = setup();
    const token = await login(app);
    const state = load(db, playerIdByToken(db, token)!);
    save(db, { ...state, stock: { [oreKey(1, 'black')]: 100 } });
    const start = await request(app).post('/api/upgrade').set('Authorization', `Bearer ${token}`).send({ structure: 'storage' });
    expect(start.status).toBe(200);
    expect(start.body.player.structures.storage).toBe(1);
    expect(start.body.player.buildReadyAt.storage).toBe(15 * 60_000);
    const again = await request(app).post('/api/upgrade').set('Authorization', `Bearer ${token}`).send({ structure: 'storage' });
    expect(again.status).toBe(400);
    tick(15 * 60_000);
    const done = await request(app).get('/api/state').set('Authorization', `Bearer ${token}`);
    expect(done.body.player.structures.storage).toBe(2);
  });

  it('приём бура ставит установку, бур растёт после таймера', async () => {
    const { app, db, tick } = setup();
    const token = await login(app);
    const state = load(db, playerIdByToken(db, token)!);
    save(db, { ...state, pendingDrill: 1, energy: 500 });
    const start = await request(app).post('/api/teleport/receive-drill').set('Authorization', `Bearer ${token}`).send({});
    expect(start.status).toBe(200);
    expect(start.body.player.drill).toBe(0);
    expect(start.body.player.drillReadyAt).toBe(15 * 60_000);
    tick(15 * 60_000);
    const done = await request(app).get('/api/state').set('Authorization', `Bearer ${token}`);
    expect(done.body.player.drill).toBe(1);
  });

  it('переплавка 10→1 и запрет недоступной ступени', async () => {
    const { app, db } = setup();
    const token = await login(app);
    const state = load(db, playerIdByToken(db, token)!);
    save(db, { ...state, stock: { [oreKey(1, 'green')]: 20 } });
    const ok = await request(app).post('/api/smelt').set('Authorization', `Bearer ${token}`).send({ level: 1, color: 'green', times: 1 });
    expect(ok.status).toBe(200);
    expect(ok.body.player.stock[oreKey(2, 'green')]).toBe(1);
    const locked = await request(app).post('/api/smelt').set('Authorization', `Bearer ${token}`).send({ level: 2, color: 'green' });
    expect(locked.status).toBe(400);
  });

  it('контракт дня забирается и начисляет награду', async () => {
    const { app, db, tick } = setup();
    const token = await login(app);
    const state = load(db, playerIdByToken(db, token)!);
    save(db, { ...state, daily: { ...state.daily, mined: 600 } });
    const res = await request(app).post('/api/daily/claim').set('Authorization', `Bearer ${token}`).send({ kind: 'mine' });
    expect(res.status).toBe(200);
    expect(res.body.player.energy).toBe(state.energy + 150);
    expect(res.body.player.daily.contracts[0].claimed).toBe(true);
    tick(1000);
  });

  it('валидация фиксированных ошибок: плохая ветка/вид руды/контракт — 400', async () => {
    const { app } = setup();
    const token = await login(app);
    for (const [path, body] of [
      ['/api/processor/upgrade', { branch: 'nope' }],
      ['/api/processor/auto', { level: 9, color: 'red' }],
      ['/api/daily/claim', { kind: 'nope' }]
    ] as const) {
      const res = await request(app).post(path).set('Authorization', `Bearer ${token}`).send(body);
      expect(res.status, path).toBe(400);
    }
  });
});
```

- [ ] **Step 2: Запустить тест — убедиться, что падает**

Run: `npx vitest run apps/server/test/pacing.test.ts`
Expected: FAIL — роутов нет, таймеры не работают.

- [ ] **Step 3: Обновить `apps/server/src/actions.ts`**

```ts
import {
  applyAutoTaps, autoScanVeins, commandIntervalMs, commandSlots, completeTimers, expireCommands,
  generateCommand, rolloverDaily, runAutoProcess, settleMegaVein, syncPendingDrill, trackProgress,
  type PlayerState, type Rng
} from '@novus/shared';

export function settle(state: PlayerState, now: number, rng: Rng, newId: () => string, options: SettleOptions = {}): PlayerState {
  const ready = rolloverDaily(completeTimers(settleMegaVein(state, now), now), now);
  const auto = applyAutoTaps(ready, now, rng);
  const processed = runAutoProcess(auto.state, now, rng, newId);
  const scanned = options.autoScan === false ? processed : autoScanVeins(processed, rng);
  const expired = expireCommands(scanned, now);
  const tracked = syncPendingDrill(trackProgress(state, expired));
  if (tracked.commands.length >= commandSlots(tracked)) return tracked;
  if (now - tracked.lastCommandAt < commandIntervalMs(tracked)) return tracked;
  return { ...tracked, lastCommandAt: now, commands: [...tracked.commands, generateCommand(tracked, rng, now, newId)] };
}
```

- [ ] **Step 4: Обновить `apps/server/src/app.ts`**

Импорты: убрать `receiveDrill`, `upgradeStructure`; добавить `PROCESSOR_BRANCHES`, `claimDailyContract`, `dailyYield`, `rolloverDaily` не нужен (settle), `setAutoProcess`, `smelt`, `startBuild`, `startDrillInstall`, `completeTimers` (не нужен напрямую), типы `ProcessorBranch`, `DailyContractKind`.

Заменить обработчики:

```ts
  app.post('/api/upgrade', (req: Request, res: Response) =>
    act(req, res, (state, body, now) => {
      if (!STRUCTURES.includes(body.structure as StructureId)) return null;
      return startBuild(state, body.structure as StructureId, now);
    })
  );

  app.post('/api/processor/upgrade', (req: Request, res: Response) =>
    act(req, res, (state, body, now) => {
      if (!PROCESSOR_BRANCHES.includes(body.branch as ProcessorBranch)) return null;
      return startBuild(state, `processor-${body.branch}` as 'processor-auto' | 'processor-smelt', now);
    })
  );

  app.post('/api/teleport/receive-drill', (req: Request, res: Response) => act(req, res, (state, _body, now) => startDrillInstall(state, now)));

  app.post('/api/processor/auto', (req: Request, res: Response) =>
    act(req, res, (state, body) => {
      if (body.mode === 'auto') return setAutoProcess(state, { mode: 'auto' });
      const level = Number(body.level);
      const color = body.color as OreColor;
      if (!ORE_LEVELS.includes(level as OreLevel) || !ALL_COLORS.includes(color)) return null;
      return setAutoProcess(state, { level: level as OreLevel, color });
    })
  );

  app.post('/api/smelt', (req: Request, res: Response) =>
    act(req, res, (state, body) => {
      const level = Number(body.level);
      const color = body.color as OreColor;
      const times = body.times === undefined ? 1 : Number(body.times);
      if (!ORE_LEVELS.includes(level as OreLevel) || !ALL_COLORS.includes(color)) return null;
      return smelt(state, level, color, Math.min(100, times));
    })
  );

  app.post('/api/daily/claim', (req: Request, res: Response) =>
    act(req, res, (state, body) => {
      if (!['mine', 'process', 'deposit'].includes(body.kind)) return null;
      return claimDailyContract(state, body.kind as DailyContractKind);
    })
  );
```

В `/api/mine` перед циклом: `const yieldMul = dailyYield(state);`, вызов `rollTap(tapped, ctx.rng, tappedColor, yieldMul)`. После цикла обновить дневные счётчики:

```ts
    state = {
      ...state,
      daily: { ...state.daily, taps: state.daily.taps + performed, mined: state.daily.mined + drops.reduce((sum, d) => sum + d.amount, 0) }
    };
```

В `/api/radar`: `const after = scanVein(before, ctx.rng, dailyYield(before));`.

- [ ] **Step 5: Обновить старые серверные тесты**

- `apps/server/test/mine.test.ts`: если проверяется мгновенный приём бура/старый processor — перевести на таймеры/ветки (см. новый `pacing.test.ts`); тесты добычи обычно не ломаются, но стартовый `energy` теперь 300 — проверить ожидания энергии.
- `apps/server/test/base.test.ts`, `apps/server/test/commands.test.ts`: обновить фикстуры `structures` (без processor) и энергию/высокие значения, где нужно.
- `apps/server/test/repo.test.ts` уже обновлён в Task 6.

- [ ] **Step 6: Запустить тесты**

Run: `npm test`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add apps/server/src/actions.ts apps/server/src/app.ts apps/server/test/pacing.test.ts apps/server/test/mine.test.ts apps/server/test/base.test.ts apps/server/test/commands.test.ts
git commit -m "feat(server): таймеры, дневные контракты и роуты веток переработки"
```

---

### Task 8: Клиент — таймеры, HUD дня, контракты и ветки переработки

**Files:**
- Modify: `apps/client/src/ui/format.ts`
- Modify: `apps/client/src/ui/hud.ts`
- Modify: `apps/client/src/ui/screens.ts`
- Modify: `apps/client/src/ui/tabs.ts`
- Test: `apps/client/test/format.test.ts`, `apps/client/test/screens.test.ts`, `apps/client/test/hud.test.ts`

**Interfaces:**
- Consumes из `@novus/shared`: `dailyYield`, `contractProgress`, `isBuilding`, `upgradeCostFor`, `buildLevel`, `AUTO_PROCESS_INTERVAL_MIN`, `PROCESSOR_BRANCHES`, `REACTOR_GEN_PER_HOUR`.
- Produces: `formatDuration(ms): string`; экран «База» с двумя карточками веток, выбором руды для авто-переработки и переплавкой; «Связь» с блоком ежедневных контрактов; HUD с индикатором дневной ступени и таймером установки бура.

- [ ] **Step 1: Тест `format.test.ts` + `formatDuration`**

```ts
import { formatDuration } from '../src/ui/format';
it('formatDuration: дни/часы/минуты/секунды', () => {
  expect(formatDuration(15 * 60_000)).toBe('15 мин');
  expect(formatDuration(3_600_000 + 12 * 60_000)).toBe('1 ч 12 мин');
  expect(formatDuration(2 * 86_400_000 + 3 * 3_600_000)).toBe('2 д 3 ч');
  expect(formatDuration(42_000)).toBe('42 с');
  expect(formatDuration(-5)).toBe('0 с');
});
```

Реализация в `format.ts`:

```ts
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const d = Math.floor(total / 86_400), h = Math.floor((total % 86_400) / 3_600);
  const m = Math.floor((total % 3_600) / 60), s = total % 60;
  if (d > 0) return `${d} д ${h} ч`;
  if (h > 0) return `${h} ч ${m} мин`;
  if (m > 0) return `${m} мин`;
  return `${s} с`;
}
```

- [ ] **Step 2: HUD (`hud.ts`)**

Импортировать `dailyYield` и `formatDuration`. В `.hud-top` после энергии добавить чип лимита:

```ts
<div class="chip">Лимит <b>${Math.round(dailyYield(player) * 100)}%</b></div>
```

Кнопку приёма бура заменить на три состояния:

```ts
${player.drillReadyAt > 0
  ? `<button class="drill-ready" disabled>Установка бура · ${formatDuration(player.drillReadyAt - Date.now())}</button>`
  : player.pendingDrill > player.drill
    ? '<button class="drill-ready" data-action="receive">Принять бур через телепорт</button>'
    : ''}
```

- [ ] **Step 3: «Связь» — блок ежедневных контрактов (`screens.ts`)**

В `html` для `tab === 'comm'` перед списком приказов вставить:

```ts
const dayLeft = DAY_MS * (player.daily.day + 1) - Date.now();
const CONTRACT_NAMES = { mine: 'Добыть руду', process: 'Переработать руду', deposit: 'Приказ или сдача руды' } as const;
${`<div class="card"><b>Ежедневные контракты</b> · серия ${player.daily.streak} дн. · сброс через ${formatDuration(dayLeft)}
  ${player.daily.contracts.map((c) => {
    const progress = contractProgress(player, c);
    const rewards = [c.rewardEnergy ? `${c.rewardEnergy} энергии` : '', c.rewardRare ? `${c.rewardRare} редкой` : '', c.rewardContribution ? `${c.rewardContribution} вклада` : ''].filter(Boolean).join(', ');
    return `<div class="quota-row"><span>${CONTRACT_NAMES[c.kind]}</span><i class="bar"><i style="width:${Math.min(100, (progress / c.target) * 100)}%"></i></i><b>${Math.floor(progress)}/${c.target}</b>
      ${c.claimed ? '<span class="dim">получено</span>' : `<button data-daily-claim="${c.kind}" ${progress >= c.target ? '' : 'disabled'}>Забрать</button>`}
      <div class="dim">Награда: ${rewards}</div></div>`;
  }).join('')}
  ${player.daily.contracts.every((c) => c.claimed) ? '<div class="dim">Дневная норма выполнена</div>' : '<div class="dim">За все три: +300 энергии и серия</div>'}
</div>`}
```

Импортировать `DAY_MS` и `contractProgress` из `@novus/shared`.

- [ ] **Step 4: «База» — цены, таймеры и две ветки станции (`screens.ts`, `tabs.ts`)**

В `tabs.ts` убрать `processor` из `STRUCTURE_NAMES` и `STRUCTURE_HINT` (оставить 4 здания), `structureList` продолжает работать от `STRUCTURES`.

В `screens.ts`:
- импортировать `AUTO_PROCESS_INTERVAL_MIN`, `PROCESSOR_BRANCHES`, `isBuilding`, `upgradeCostFor`, `canAffordUpgrade`, `buildLevel`, `dailyYield`, `contractProgress`, `DAY_MS` и `formatDuration` (оставить `PROCESS_STATION_CHANCE_PER_LEVEL`);
- убрать `upgradeCost` из импортов; `structureEffect`:

```ts
function structureEffect(id: StructureId, level: number): string {
  if (id === 'storage') return `${STORAGE_CAPACITY[level]}`;
  if (id === 'reactor') return `${REACTOR_GEN_PER_HOUR[level]} эн/ч, ёмкость ${REACTOR_CAPACITY[level]}`;
  if (id === 'comm') return `слотов ${COMM_SLOTS[level]}, раз в ${COMM_INTERVAL_MIN[level]} мин`;
  return `до ${TELEPORT_MAX_SEND[level]} руды, ${TELEPORT_ENERGY_PER_UNIT[level]} энергии за единицу`;
}
```

- `costText(cost)` и карточка апгрейда:

```ts
function costText(cost: { main: { amount: number; color: OreColor; level: OreLevel }; secondary?: { amount: number; color: OreColor; level: OreLevel } }): string {
  const part = (r: { amount: number; color: OreColor; level: OreLevel }) => `${r.amount} ${COLOR_NAMES[r.color]} +${r.level}`;
  return cost.secondary ? `${part(cost.main)} + ${part(cost.secondary)}` : part(cost.main);
}
```

Для каждого из 4 зданий в «Основное» и «Карта»: `const cost = upgradeCostFor(player, s.id); const building = isBuilding(player, s.id); const can = canAffordUpgrade(player, s.id) && !building;` кнопка:

```ts
`<button data-upgrade="${s.id}" ${can ? '' : 'disabled'}>${building ? `Строится · ${formatDuration((player.buildReadyAt[s.id] ?? 0) - Date.now())}` : cost ? `Улучшить: ${costText(cost)}` : 'Максимальный уровень'}</button>`
```

- Блок станции переработки (заменить старую карточку «Переработка»):

```ts
function branchCard(player: PlayerState, branch: 'auto' | 'smelt'): string {
  const target = branch === 'auto' ? 'processor-auto' : 'processor-smelt';
  const level = branch === 'auto' ? player.processor.auto : player.processor.smelt;
  const cost = upgradeCostFor(player, target);
  const building = isBuilding(player, target);
  const effect = branch === 'auto'
    ? `+${Math.round(PROCESS_STATION_CHANCE_PER_LEVEL * level * 100)}% к шансу, попытка раз в ${AUTO_PROCESS_INTERVAL_MIN[level]} мин`
    : level >= 4 ? 'открыты все ступени +1→+5' : `открыто до +${level}→+${level + 1}`;
  return `<div class="card"><b>${branch === 'auto' ? 'Авто-переработка' : 'Переплавка'}</b> · ур. ${level}/${branch === 'auto' ? 5 : 4}
    <div class="dim">${effect}</div>
    <button data-branch-upgrade="${branch}" ${!building && cost && canAffordUpgrade(player, target) ? '' : 'disabled'}>${building ? `Строится · ${formatDuration((player.buildReadyAt[target] ?? 0) - Date.now())}` : cost ? `Улучшить: ${costText(cost)}` : 'Максимальный уровень'}</button></div>`;
}
```

Ниже карточек:
- выбор авто-переработки: `<select id="auto-level">` (уровни 1..5), `<select id="auto-color">` (ALL_COLORS), кнопка `data-action="auto-process"` «Настроить авто» и кнопка `data-action="auto-mode"` «Авто: самый обильный»; показать текущий выбор `player.autoProcess`;
- переплавка: `<select id="smelt-level">` (1..min(4, player.processor.smelt)), `<select id="smelt-color">`, кнопка `data-action="smelt"` «Переплавить 10 → 1»; причина недоступности текстом.
- ручная переработка (`processChance(...)`) должна брать `player.processor.auto`.

- [ ] **Step 5: Обработчики в `bind()` (`screens.ts`)**

Добавить рядом с существующими:

```ts
  root.querySelectorAll<HTMLButtonElement>('[data-branch-upgrade]').forEach((b) =>
    b.addEventListener('click', () => act('/api/processor/upgrade', { branch: b.dataset.branchUpgrade }))
  );
  root.querySelectorAll<HTMLButtonElement>('[data-daily-claim]').forEach((b) =>
    b.addEventListener('click', () => act('/api/daily/claim', { kind: b.dataset.dailyClaim }))
  );
  root.querySelector('[data-action="auto-mode"]')?.addEventListener('click', () => act('/api/processor/auto', { mode: 'auto' }));
  root.querySelector('[data-action="auto-process"]')?.addEventListener('click', () => {
    const level = Number(root.querySelector<HTMLSelectElement>('#auto-level')?.value ?? 1);
    const color = root.querySelector<HTMLSelectElement>('#auto-color')?.value;
    act('/api/processor/auto', { level, color });
  });
  root.querySelector('[data-action="smelt"]')?.addEventListener('click', () => {
    const level = Number(root.querySelector<HTMLSelectElement>('#smelt-level')?.value ?? 1);
    const color = root.querySelector<HTMLSelectElement>('#smelt-color')?.value;
    act('/api/smelt', { level, color, times: 1 });
  });
```

Кнопка «Принять бур» в `bind`/HUD остаётся на `/api/teleport/receive-drill`; после клика появится таймер из состояния.

- [ ] **Step 6: Обновить клиентские тесты**

- В `screens.test.ts` поправить фикстуры `structures` (без `processor`, добавить `processor`, `buildReadyAt`, `drillReadyAt`, `daily`) — собрать helper `makePlayer()`; проверить, что в html «Базы» есть «Авто-переработка» и «Переплавка», а в «Связи» — «Ежедневные контракты»;
- В `hud.test.ts` проверить индикатор «Лимит» и кнопку «Установка бура · …» при `drillReadyAt > Date.now()`.

- [ ] **Step 7: Запустить клиентские тесты и сборку**

Run: `npx vitest run apps/client/test && npm run build`
Expected: PASS, сборка `apps/client/dist/index.html` успешна.

- [ ] **Step 8: Commit**

```bash
git add apps/client/src/ui/format.ts apps/client/src/ui/hud.ts apps/client/src/ui/screens.ts apps/client/src/ui/tabs.ts apps/client/test
git commit -m "feat(client): таймеры, дневные контракты и ветки переработки"
```

---

### Task 9: E2E, балансовая проверка и финальная верификация

**Files:**
- Modify: `apps/server/test/e2e/smoke.mjs`
- Modify (только константы по итогам симуляции): `shared/src/config.ts`

**Interfaces:**
- Consumes: `POST /api/teleport/receive-drill` теперь ставит `drill_ready_at`; `settle` завершает таймеры.
- Produces: зелёные `npm test`, `npm run build`, `npm run e2e`; подтверждённая дневная кривая.

- [ ] **Step 1: Обновить e2e-сценарий приёма бура (`smoke.mjs`)**

В `checkDrillCycle` после `await receive.click();` ждать кнопку установки, затем перевести таймер в прошлое в БД и перезапустить сервер:

```js
  await receive.click();
  await page.getByRole('button', { name: /^Установка бура/ }).waitFor({ timeout: 15_000 });
  await stopServer(getServer());
  try {
    const db = new Database(DB_FILE);
    try {
      db.prepare('UPDATE players SET drill_ready_at = ? WHERE platform_uid = ?').run(Date.now() - 1, devUid);
    } finally {
      db.close();
    }
  } finally {
    restartServer();
  }
  await waitForServer(getServer());
  await page.reload();
  await page.waitForFunction(() => /бур 1/.test(document.querySelector('.hud-quota .quota-title')?.innerText ?? ''));
```

`seedDrill` оставить как есть (он выставляет `pending_drill = 1` и энергию; `drill_ready_at` по умолчанию 0).

- [ ] **Step 2: Балансовая симуляция (временный скрипт в `.tools/`, не коммитить)**

Прогнать ожидаемую дневную кривую по константам `config.ts`: сессия = `REACTOR_CAPACITY / REACTOR_SESSION_SHARE / 10 × 13` тапов (радар 2), 2–3 сессии в день, квоты `QUOTA_BY_LEVEL`, шансы с учётом цветных жил (f = 0.9×0.1×10/13) и мега-жил на ручных тапах; реактор и склад растут по таймерам `STRUCTURE_BUILD_MS`, приём бура — по `DRILL_BUILD_MS`. Критерий:

- бур 1 — день 1;
- бур 3 — не позже дня 7;
- бур 5 — день 30–33 при 2–3 сессиях в день.

Если не попадает — править только константы в `shared/src/config.ts` (квоты, выработку/ёмкость реактора, таймеры, дневные пороги/награды) и повторить `npm test`. Скрипт в `.tools/` удалить после проверки.

- [ ] **Step 3: Финальная верификация**

Run: `npm test`
Expected: PASS.

Run: `npm run build`
Expected: успешная сборка `apps/client/dist/index.html`.

Run: `npm run e2e` (при необходимости `CHROMIUM_PATH`/`NODE_PATH` по README)
Expected: PASS, скриншоты созданы локально.

- [ ] **Step 4: Commit**

```bash
git add apps/server/test/e2e/smoke.mjs shared/src/config.ts shared/src/sim apps/server/src apps/client/src apps/server/test apps/client/test shared/test
git commit -m "feat: растягивание темпа на месяц и ветки станции переработки"
```
