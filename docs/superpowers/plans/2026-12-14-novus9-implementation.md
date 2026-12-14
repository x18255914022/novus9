# «Новус-9» Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Собрать вертикальную idle-игру про добычу руды на астероиде с базой игрока, фракциями, сезоном и передачей состояния во вторую игру.

**Architecture:** Правила игры — чистый TypeScript в `shared/`, без зависимостей от сервера и Phaser. Сервер (Express + better-sqlite3 + ws) — источник истины: грузит состояние игрока из БД, прогоняет через чистые функции симулятора, сохраняет обратно. Клиент (Vite + Phaser 3 + DOM-HUD) рисует сцену шахты и экраны, держит кэш состояния и отправляет тапы пачками.

**Tech Stack:** Node 22, TypeScript 5.9, npm workspaces, Vitest, Express, better-sqlite3, ws, Vite 8, Phaser 3, vite-plugin-singlefile.

Спека: `docs/superpowers/specs/2026-12-14-novus9-idle-design.md`. Все числа берутся из `shared/src/config.ts`, в коде чисел быть не должно.

## Global Constraints

- Node 22, npm workspaces: `shared`, `apps/server`, `apps/client`.
- TypeScript strict. Импорт общих типов только через `@novus/shared`.
- Все балансные числа игры (шансы, стоимости, ёмкости, выработка, награды, пороги, сила тапа) — только в `shared/src/config.ts`. Структурные литералы формул (0, 1, 2, перевод секунд в миллисекунды `1000`, минут в миллисекунды `60_000`) в коде допустимы.
- Сервер — источник истины. Клиент не считает прогресс, он только показывает и отправляет действия.
- Симулятор — чистые функции без ввода-вывода: `(state, args, rng) => state`.
- Весь текст интерфейса — на русском.
- Часовой пояс ЧВ: МСК = UTC+3. Время ЧВ 20:00 МСК = 17:00 UTC, число в конфиге.
- Сборка клиента — один `index.html` с относительными путями, без внешних CDN и шрифтов.
- Экран вертикальный 9:16, вёрстка от 360×640 до 430×932.
- Секреты (токен бота, секрет приложения VK, ключ подписи жетона) — только из переменных окружения, в репозиторий не попадают.
- После каждой задачи — коммит. Сообщения коммитов на английском, в формате `feat:` / `fix:` / `test:` / `chore:` / `docs:`.

---

### Task 1: Каркас проекта, типы и конфиг чисел

**Files:**
- Create: `package.json`, `tsconfig.base.json`, `vitest.config.ts`
- Create: `shared/package.json`, `shared/tsconfig.json`, `shared/src/types.ts`, `shared/src/config.ts`, `shared/src/index.ts`
- Test: `shared/test/config.test.ts`
- Modify: `.gitignore` (добавить `.env`, `apps/client/dist`, `apps/server/data`)

**Interfaces:**
- Produces: `@novus/shared` с типами `PlayerState`, `Enhancer`, `Command`, `WeaponDef`, `TapDrop`, `TapResult` и константами из `config.ts`. Все следующие задачи импортируют только отсюда.

- [ ] **Step 1: Создать корневой `package.json`**

```json
{
  "name": "novus9",
  "private": true,
  "workspaces": ["shared", "apps/server", "apps/client"],
  "scripts": {
    "test": "vitest run",
    "dev:server": "npm run dev -w @novus/server",
    "dev:client": "npm run dev -w @novus/client",
    "build": "npm run build -w @novus/client",
    "e2e": "node apps/server/test/e2e/smoke.mjs"
  },
  "devDependencies": {
    "@types/node": "^22.10.0",
    "tsx": "^4.19.0",
    "typescript": "^5.9.0",
    "vitest": "^3.0.0"
  }
}
```

- [ ] **Step 2: Создать `tsconfig.base.json` и `vitest.config.ts`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "skipLibCheck": true,
    "esModuleInterop": true,
    "resolveJsonModule": true,
    "types": ["node"]
  }
}
```

```ts
import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: {
    alias: { '@novus/shared': fileURLToPath(new URL('./shared/src/index.ts', import.meta.url)) }
  },
  test: {
    include: ['shared/test/**/*.test.ts', 'apps/server/test/**/*.test.ts'],
    environment: 'node'
  }
});
```

- [ ] **Step 3: Создать `shared/package.json` и `shared/tsconfig.json`**

```json
{
  "name": "@novus/shared",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "exports": { ".": "./src/index.ts" }
}
```

```json
{
  "extends": "../tsconfig.base.json",
  "compilerOptions": { "noEmit": true },
  "include": ["src", "test"]
}
```

- [ ] **Step 4: Написать `shared/src/types.ts`**

```ts
export type BaseColor = 'red' | 'blue' | 'green' | 'black';
export type OreColor = BaseColor | 'rare';
export type OreLevel = 1 | 2 | 3 | 4 | 5;
export type StructureId = 'storage' | 'reactor' | 'comm' | 'teleport';
export type EnhancerType = 'might' | 'precision' | 'flow' | 'resonance';
export type FactionId = 'crystal' | 'vortex' | 'shadow';
export type CommandKind = 'mine' | 'mineRare' | 'process' | 'deposit';

export interface Enhancer {
  id: string;
  type: EnhancerType;
  level: number;
  slot: number | null;
}

export interface Command {
  id: string;
  kind: CommandKind;
  color: OreColor | null;
  oreLevel: OreLevel | null;
  target: number;
  progress: number;
  rewardContribution: number;
  rewardEnergy: number;
  expiresAt: number;
  accepted: boolean;
}

export interface WeaponDef {
  id: string;
  faction: FactionId;
  name: string;
  cost: number;
  power: number;
  rare: number;
  auto: number;
}

export interface TapDrop {
  level: OreLevel;
  color: OreColor;
  amount: number;
}

export interface TapResult {
  base: TapDrop;
  rare: TapDrop | null;
}

export interface PlayerState {
  id: string;
  name: string;
  faction: FactionId;
  drill: number;
  pendingDrill: number;
  mined: Record<string, number>;
  stock: Record<string, number>;
  energy: number;
  energyAt: number;
  autoTapAt: number;
  lastCommandAt: number;
  structures: Record<StructureId, number>;
  enhancers: Enhancer[];
  commands: Command[];
  contribution: number;
  processed: number;
  deposited: number;
  weapons: string[];
  autoTap: boolean;
}
```

- [ ] **Step 5: Написать `shared/src/config.ts`**

```ts
import type { BaseColor, EnhancerType, FactionId, OreColor, OreLevel, StructureId, WeaponDef } from './types';

export const ORE_LEVELS: OreLevel[] = [1, 2, 3, 4, 5];
export const BASE_COLORS: BaseColor[] = ['red', 'blue', 'green', 'black'];
export const ALL_COLORS: OreColor[] = ['red', 'blue', 'green', 'black', 'rare'];

export const QUOTA: Record<OreColor, number> = { red: 100, blue: 100, green: 100, black: 100, rare: 50 };

/** Базовый шанс руды уровня L за один тап (каскад сверху вниз). */
export const LEVEL_BASE_CHANCE: Record<OreLevel, number> = { 1: 1, 2: 0.25, 3: 0.1, 4: 0.04, 5: 0.015 };
export const DRILL_LEVEL_BONUS = 0.15;
export const RARE_BASE_CHANCE = 0.1;
/** Базовая сила тапа без усилителей и оружия. */
export const BASE_TAP_POWER = 1;
/** Сколько единиц редкой руды даёт один редкий бросок. */
export const RARE_DROP_AMOUNT = 1;

export const ENHANCER_BY_COLOR: Record<BaseColor, EnhancerType> = {
  red: 'might',
  blue: 'precision',
  green: 'flow',
  black: 'resonance'
};
export const ENHANCER_POWER_PER_LEVEL = 1;
export const ENHANCER_RARE_PER_LEVEL = 0.02;
export const ENHANCER_AUTOTAP_PER_LEVEL = 1;
export const ENHANCER_RESONANCE_PER_LEVEL = 0.03;
export const MAX_ENHANCER_LEVEL = 5;
/** Уровень бура, с которого открывается слот: индекс = номер слота. */
export const SLOT_UNLOCK_DRILL = [0, 3, 5];

export const STRUCTURES: StructureId[] = ['storage', 'reactor', 'comm', 'teleport'];
export const STRUCTURE_COLOR: Record<StructureId, BaseColor> = {
  storage: 'black',
  reactor: 'blue',
  comm: 'green',
  teleport: 'red'
};
/** Индекс = текущий уровень сооружения. Руда требуется того же уровня, что и текущий. */
export const STRUCTURE_COST = [0, 100, 150, 200, 250];
export const STORAGE_CAPACITY = [0, 500, 1000, 2000, 4000, 8000];
export const REACTOR_GEN = [0, 1, 2, 4, 8, 16];
export const REACTOR_CAPACITY = [0, 100, 250, 600, 1500, 4000];
export const COMM_SLOTS = [0, 1, 2, 3, 4, 5];
export const COMM_INTERVAL_MIN = [0, 30, 20, 15, 10, 5];
export const COMMAND_ENERGY_COST = 20;
export const COMMAND_TTL_MS = 12 * 3600 * 1000;
export const COMMAND_REWARD_CONTRIBUTION_RATE = [0.1, 0.4];
export const COMMAND_REWARD_ENERGY = [50, 300];
export const COMMAND_TARGET_RANGE: Record<'mine' | 'mineRare' | 'process' | 'deposit', [number, number]> = {
  mine: [50, 300],
  mineRare: [5, 25],
  process: [50, 200],
  deposit: [100, 500]
};

export const TELEPORT_MAX_SEND = [0, 100, 250, 500, 1000, 2500];
export const TELEPORT_ENERGY_PER_UNIT = [0, 2.0, 1.6, 1.2, 0.9, 0.6];
export const DRILL_RECEIVE_ENERGY = [0, 100, 200, 300, 400, 500];

export const AUTOTAP_ENERGY = 1;
export const OFFLINE_AUTOTAP_CAP_MS = 2 * 3600 * 1000;

export const PROCESS_BATCH = 10;
export const PROCESS_BASE_CHANCE = 0.12;
export const PROCESS_CHANCE_PER_LEVEL = 0.02;
export const PROCESS_RARE_CHANCE = 0.3;

export const WEAPONS: WeaponDef[] = [
  { id: 'crystal-cutter', faction: 'crystal', name: 'Плазма-резак', cost: 100, power: 1, rare: 0, auto: 0 },
  { id: 'crystal-carbine', faction: 'crystal', name: 'Термо-карабин', cost: 300, power: 0, rare: 0.05, auto: 0 },
  { id: 'crystal-rail', faction: 'crystal', name: 'Огненный рельсотрон', cost: 800, power: 0, rare: 0, auto: 2 },
  { id: 'vortex-blade', faction: 'vortex', name: 'Штормовой клинок', cost: 100, power: 1, rare: 0, auto: 0 },
  { id: 'vortex-rifle', faction: 'vortex', name: 'Импульсная винтовка', cost: 300, power: 0, rare: 0.05, auto: 0 },
  { id: 'vortex-rail', faction: 'vortex', name: 'Грозовой рельсотрон', cost: 800, power: 0, rare: 0, auto: 2 },
  { id: 'shadow-blade', faction: 'shadow', name: 'Клинок Пустоты', cost: 100, power: 1, rare: 0, auto: 0 },
  { id: 'shadow-needler', faction: 'shadow', name: 'Игломёт', cost: 300, power: 0, rare: 0.05, auto: 0 },
  { id: 'shadow-emitter', faction: 'shadow', name: 'Сумеречный излучатель', cost: 800, power: 0, rare: 0, auto: 2 }
];

export const FACTIONS: FactionId[] = ['crystal', 'vortex', 'shadow'];
export const FACTION_NAMES: Record<FactionId, string> = {
  crystal: 'Кристалл',
  vortex: 'Вихрь',
  shadow: 'Тень'
};

export const CONTRIBUTION_RATE = 0.1;
export const MIN_CONTRIBUTION_PER_SEND = 1;
export const PROCESS_RARE_LEVEL = 2;
export const CHIPWAR_HOUR_UTC = 17;
export const CHIPWAR_MINUTE_UTC = 0;
export const DEPOSIT_WINDOW_MS = 3 * 3600 * 1000;
export const SEASON_DRILL5_TARGET = 500;
export const SEASON_MAX_DAYS = 60;
export const PLACE_MULTIPLIER = [1.5, 1.2, 1.0];

export const TAP_RATE_LIMIT = 20;
export const MAX_TAP_BATCH = 40;
export const OFFLINE_TAP_BACKLOG = 300;
```

- [ ] **Step 6: Написать `shared/src/index.ts`**

```ts
export * from './types';
export * from './config';
```

- [ ] **Step 7: Написать тест `shared/test/config.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import {
  COMM_INTERVAL_MIN,
  COMM_SLOTS,
  PLACE_MULTIPLIER,
  QUOTA,
  REACTOR_CAPACITY,
  REACTOR_GEN,
  STORAGE_CAPACITY,
  STRUCTURE_COST,
  TELEPORT_ENERGY_PER_UNIT,
  TELEPORT_MAX_SEND,
  WEAPONS
} from '../src/config';

describe('config', () => {
  it('таблицы сооружений покрывают уровни 1..5', () => {
    for (const table of [STORAGE_CAPACITY, REACTOR_GEN, REACTOR_CAPACITY, COMM_SLOTS, COMM_INTERVAL_MIN, TELEPORT_MAX_SEND, TELEPORT_ENERGY_PER_UNIT]) {
      expect(table).toHaveLength(6);
      expect(table[0]).toBe(0);
    }
  });

  it('стоимость прокачки 100/150/200/250', () => {
    expect(STRUCTURE_COST).toEqual([0, 100, 150, 200, 250]);
  });

  it('квота одного уровня равна 450', () => {
    expect(Object.values(QUOTA).reduce((sum, n) => sum + n, 0)).toBe(450);
  });

  it('множители мест: 1.5, 1.2, 1.0', () => {
    expect(PLACE_MULTIPLIER).toEqual([1.5, 1.2, 1.0]);
  });

  it('у каждой фракции три предмета оружия', () => {
    for (const faction of ['crystal', 'vortex', 'shadow'] as const) {
      expect(WEAPONS.filter((w) => w.faction === faction)).toHaveLength(3);
    }
  });
});
```

- [ ] **Step 8: Установить зависимости и прогнать тест**

Run: `npm install && npm test`
Expected: PASS, 5 тестов.

- [ ] **Step 9: Коммит**

```bash
git add package.json package-lock.json tsconfig.base.json vitest.config.ts .gitignore shared
git commit -m "feat: workspace scaffold with shared types and game config"
```

---

### Task 2: Симулятор добычи

**Files:**
- Create: `shared/src/rng.ts`, `shared/src/sim/state.ts`, `shared/src/sim/mining.ts`
- Modify: `shared/src/index.ts`
- Test: `shared/test/mining.test.ts`

**Interfaces:**
- Consumes: типы и конфиг из Task 1.
- Produces:
  - `Rng { next(): number }`, `mulberry32(seed): Rng`
  - `createPlayerState(id, name, faction, now): PlayerState`
  - `oreKey(level, color): string`
  - `levelChance(state, level): number`
  - `tapPower(state): number`, `rareChance(state): number`, `autoTapRate(state): number`
  - `rollTap(state, rng): TapResult`
  - `storageCapacity(state): number`, `storageUsed(state): number`
  - `applyTap(state, result): PlayerState`
  - `quotaProgress(state, level): { color; have; need }[]`
  - `isQuotaComplete(state, level): boolean`
  - `syncPendingDrill(state): PlayerState`

- [ ] **Step 1: Написать `shared/src/rng.ts` и `shared/src/sim/state.ts`**

```ts
// shared/src/rng.ts
export interface Rng {
  next(): number;
}

/** Детерминированный генератор: одинаковое зерно даёт одинаковую последовательность. */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return {
    next() {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
  };
}
```

```ts
// shared/src/sim/state.ts
import type { FactionId, PlayerState } from '../types';

export function createPlayerState(id: string, name: string, faction: FactionId, now: number): PlayerState {
  return {
    id,
    name,
    faction,
    drill: 0,
    pendingDrill: 0,
    mined: {},
    stock: {},
    energy: 0,
    energyAt: now,
    autoTapAt: now,
    lastCommandAt: now,
    structures: { storage: 1, reactor: 1, comm: 1, teleport: 1 },
    enhancers: [],
    commands: [],
    contribution: 0,
    processed: 0,
    deposited: 0,
    weapons: [],
    autoTap: true
  };
}
```

- [ ] **Step 2: Написать падающий тест `shared/test/mining.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/rng';
import {
  applyTap,
  createPlayerState,
  isQuotaComplete,
  levelChance,
  oreKey,
  quotaProgress,
  rollTap,
  storageCapacity,
  storageUsed,
  syncPendingDrill,
  tapPower
} from '../src/sim/mining';
import type { OreLevel, PlayerState } from '../src/types';

function player(): PlayerState {
  return createPlayerState('p1', 'Тест', 'crystal', 0);
}

describe('каскад уровней', () => {
  it('без бура выпадает только руда +1', () => {
    const state = player();
    expect(levelChance(state, 1)).toBe(1);
    expect(levelChance(state, 2)).toBe(0);
    const rng = mulberry32(7);
    for (let i = 0; i < 500; i++) expect(rollTap(state, rng).base.level).toBe(1);
  });

  it('бур 1 открывает руду +2 с шансом 25%', () => {
    const state = { ...player(), drill: 1 };
    expect(levelChance(state, 2)).toBeCloseTo(0.25, 5);
    const rng = mulberry32(42);
    let hits = 0;
    const total = 20000;
    for (let i = 0; i < total; i++) if (rollTap(state, rng).base.level === 2) hits++;
    expect(hits / total).toBeGreaterThan(0.23);
    expect(hits / total).toBeLessThan(0.27);
  });

  it('бур 2 даёт +15% к руде +2 и открывает +3', () => {
    const state = { ...player(), drill: 2 };
    expect(levelChance(state, 2)).toBeCloseTo(0.4, 5);
    expect(levelChance(state, 3)).toBeCloseTo(0.1, 5);
    expect(levelChance(state, 4)).toBe(0);
  });
});

describe('добыча', () => {
  it('сила тапа без усилителей равна 1', () => {
    expect(tapPower(player())).toBe(1);
  });

  it('тап добавляет руду в добытое и в хранилище', () => {
    const rng = mulberry32(1);
    const state = applyTap(player(), rollTap(player(), rng));
    const total = Object.values(state.stock).reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThanOrEqual(1);
    expect(state.mined).toEqual(state.stock);
  });

  it('при полном хранилище тап не даёт руды', () => {
    const full: PlayerState = { ...player(), stock: { '1:red': storageCapacity(player()) } };
    const rng = mulberry32(1);
    const after = applyTap(full, rollTap(full, rng));
    expect(after).toBe(full);
    expect(storageUsed(after)).toBe(storageCapacity(full));
  });

  it('редкая руда выпадает примерно в 10% тапов и не заменяет базовую', () => {
    const state = player();
    const rng = mulberry32(99);
    let rare = 0;
    const total = 20000;
    for (let i = 0; i < total; i++) {
      const result = rollTap(state, rng);
      expect(result.base.color).not.toBe('rare');
      if (result.rare) rare++;
    }
    expect(rare / total).toBeGreaterThan(0.085);
    expect(rare / total).toBeLessThan(0.115);
  });
});

describe('квота', () => {
  it('показывает прогресс по пяти видам', () => {
    const state = { ...player(), mined: { '1:red': 40, '1:rare': 3 } };
    const progress = quotaProgress(state, 1);
    expect(progress).toHaveLength(5);
    expect(progress.find((p) => p.color === 'red')).toEqual({ color: 'red', have: 40, need: 100 });
    expect(progress.find((p) => p.color === 'rare')).toEqual({ color: 'rare', have: 3, need: 50 });
  });

  it('выполненная квота ставит бур в ожидание приёма', () => {
    const mined: Record<string, number> = {};
    for (const color of ['red', 'blue', 'green', 'black'] as const) mined[oreKey(1, color)] = 100;
    mined[oreKey(1, 'rare')] = 50;
    const state = { ...player(), mined };
    expect(isQuotaComplete(state, 1)).toBe(true);
    expect(syncPendingDrill(state).pendingDrill).toBe(1);
    expect(isQuotaComplete(state, 2 as OreLevel)).toBe(false);
  });
});
```

- [ ] **Step 3: Запустить тест и убедиться, что он падает**

Run: `npm test`
Expected: FAIL — модуль `../src/sim/mining` не найден.

- [ ] **Step 4: Написать `shared/src/sim/mining.ts`**

```ts
import {
  ALL_COLORS,
  BASE_COLORS,
  BASE_TAP_POWER,
  DRILL_LEVEL_BONUS,
  ENHANCER_AUTOTAP_PER_LEVEL,
  ENHANCER_POWER_PER_LEVEL,
  ENHANCER_RARE_PER_LEVEL,
  ENHANCER_RESONANCE_PER_LEVEL,
  LEVEL_BASE_CHANCE,
  ORE_LEVELS,
  QUOTA,
  RARE_BASE_CHANCE,
  RARE_DROP_AMOUNT,
  STORAGE_CAPACITY,
  WEAPONS
} from '../config';
import type { Rng } from '../rng';
import type { EnhancerType, OreColor, OreLevel, PlayerState, TapResult } from '../types';

export function oreKey(level: OreLevel, color: OreColor): string {
  return `${level}:${color}`;
}

export function enhancerLevel(state: PlayerState, type: EnhancerType): number {
  return state.enhancers
    .filter((e) => e.type === type && e.slot !== null)
    .reduce((sum, e) => sum + e.level, 0);
}

export function weaponBonus(state: PlayerState): { power: number; rare: number; auto: number } {
  const owned = WEAPONS.filter((w) => state.weapons.includes(w.id));
  return {
    power: owned.reduce((s, w) => s + w.power, 0),
    rare: owned.reduce((s, w) => s + w.rare, 0),
    auto: owned.reduce((s, w) => s + w.auto, 0)
  };
}

export function tapPower(state: PlayerState): number {
  return BASE_TAP_POWER + enhancerLevel(state, 'might') * ENHANCER_POWER_PER_LEVEL + weaponBonus(state).power;
}

export function rareChance(state: PlayerState): number {
  return Math.min(1, RARE_BASE_CHANCE + enhancerLevel(state, 'precision') * ENHANCER_RARE_PER_LEVEL + weaponBonus(state).rare);
}

export function autoTapRate(state: PlayerState): number {
  return enhancerLevel(state, 'flow') * ENHANCER_AUTOTAP_PER_LEVEL + weaponBonus(state).auto;
}

/** Шанс, что тап даст руду этого уровня. Уровни выше (бур + 1) закрыты. */
export function levelChance(state: PlayerState, level: OreLevel): number {
  if (level > state.drill + 1) return 0;
  let chance = LEVEL_BASE_CHANCE[level];
  if (level === state.drill) chance += DRILL_LEVEL_BONUS;
  if (level === state.drill + 1) chance += enhancerLevel(state, 'resonance') * ENHANCER_RESONANCE_PER_LEVEL;
  return Math.min(1, chance);
}

/** Каскад: от самого высокого открытого уровня вниз, в конце всегда +1. */
export function rollOreLevel(state: PlayerState, rng: Rng): OreLevel {
  const top = Math.min(state.drill + 1, ORE_LEVELS.length) as OreLevel;
  for (let level = top; level >= 2; level--) {
    if (rng.next() < levelChance(state, level as OreLevel)) return level as OreLevel;
  }
  return 1;
}

export function rollTap(state: PlayerState, rng: Rng): TapResult {
  const level = rollOreLevel(state, rng);
  const color = BASE_COLORS[Math.floor(rng.next() * BASE_COLORS.length)];
  const base = { level, color, amount: tapPower(state) };
  const rare = rng.next() < rareChance(state) ? { level, color: 'rare' as OreColor, amount: RARE_DROP_AMOUNT } : null;
  return { base, rare };
}

export function storageCapacity(state: PlayerState): number {
  return STORAGE_CAPACITY[state.structures.storage];
}

export function storageUsed(state: PlayerState): number {
  return Object.values(state.stock).reduce((sum, n) => sum + n, 0);
}

function addOre(state: PlayerState, level: OreLevel, color: OreColor, amount: number): PlayerState {
  const free = storageCapacity(state) - storageUsed(state);
  const added = Math.max(0, Math.min(amount, free));
  if (added === 0) return state;
  const key = oreKey(level, color);
  return {
    ...state,
    mined: { ...state.mined, [key]: (state.mined[key] ?? 0) + added },
    stock: { ...state.stock, [key]: (state.stock[key] ?? 0) + added }
  };
}

export function applyTap(state: PlayerState, result: TapResult): PlayerState {
  if (storageUsed(state) >= storageCapacity(state)) return state;
  let next = addOre(state, result.base.level, result.base.color, result.base.amount);
  if (result.rare) next = addOre(next, result.rare.level, result.rare.color, result.rare.amount);
  return next;
}

export function quotaProgress(state: PlayerState, level: OreLevel): { color: OreColor; have: number; need: number }[] {
  return ALL_COLORS.map((color) => ({
    color,
    have: Math.min(state.mined[oreKey(level, color)] ?? 0, QUOTA[color]),
    need: QUOTA[color]
  }));
}

export function isQuotaComplete(state: PlayerState, level: OreLevel): boolean {
  return quotaProgress(state, level).every((p) => p.have >= p.need);
}

/** Если квота следующего уровня выполнена, бур становится доступен к приёму. */
export function syncPendingDrill(state: PlayerState): PlayerState {
  const next = state.drill + 1;
  if (next > ORE_LEVELS.length) return state;
  if (state.pendingDrill >= next) return state;
  if (!isQuotaComplete(state, next as OreLevel)) return state;
  return { ...state, pendingDrill: next };
}
```

- [ ] **Step 5: Дополнить `shared/src/index.ts`**

```ts
export * from './types';
export * from './config';
export * from './rng';
export * from './sim/state';
export * from './sim/mining';
```

- [ ] **Step 6: Запустить тесты**

Run: `npm test`
Expected: PASS, все тесты Task 1 и Task 2.

- [ ] **Step 7: Коммит**

```bash
git add shared
git commit -m "feat: mining simulator — level cascade, rare roll, storage cap, quota"
```

---

### Task 3: Энергия, сооружения и телепорт

**Files:**
- Create: `shared/src/sim/base.ts`
- Modify: `shared/src/index.ts`
- Test: `shared/test/base.test.ts`

**Interfaces:**
- Consumes: `createPlayerState`, `oreKey`, `storageCapacity`, `storageUsed`, `autoTapRate`, `rollTap`, `applyTap` из Task 2.
- Produces:
  - `accrueEnergy(state, now): PlayerState`
  - `energyCapacity(state): number`
  - `upgradeCost(state, id): { level; color; amount } | null`
  - `upgradeStructure(state, id): PlayerState | null`
  - `sendOre(state, amount, now): PlayerState | null`
  - `receiveDrill(state, now): PlayerState | null`
  - `applyAutoTaps(state, now, rng): { state; taps }`
  - `setAutoTap(state, on): PlayerState`
  - `contributionFor(units): number`

- [ ] **Step 1: Написать падающий тест `shared/test/base.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/rng';
import {
  accrueEnergy,
  applyAutoTaps,
  contributionFor,
  energyCapacity,
  receiveDrill,
  sendOre,
  setAutoTap,
  upgradeCost,
  upgradeStructure
} from '../src/sim/base';
import { createPlayerState, oreKey, storageCapacity, storageUsed } from '../src/sim/mining';
import type { PlayerState } from '../src/types';

function player(now = 0): PlayerState {
  return createPlayerState('p1', 'Тест', 'crystal', now);
}

describe('энергия', () => {
  it('копится по выработке и не выше ёмкости', () => {
    const state = accrueEnergy(player(0), 10_000);
    expect(state.energy).toBe(10);
    expect(energyCapacity(state)).toBe(100);
    const capped = accrueEnergy(state, 1_000_000);
    expect(capped.energy).toBe(100);
  });

  it('энергия выше ёмкости не сгорает', () => {
    const state = accrueEnergy({ ...player(0), energy: 350 }, 10_000);
    expect(state.energy).toBe(350);
  });
});

describe('прокачка сооружений', () => {
  it('уровень 2 стоит 100 чёрной руды +1', () => {
    const cost = upgradeCost(player(), 'storage');
    expect(cost).toEqual({ level: 1, color: 'black', amount: 100 });
  });

  it('без руды прокачка не проходит', () => {
    expect(upgradeStructure(player(), 'storage')).toBeNull();
  });

  it('списывает руду и поднимает уровень', () => {
    const state = { ...player(), stock: { [oreKey(1, 'black')]: 120 } };
    const next = upgradeStructure(state, 'storage');
    expect(next?.structures.storage).toBe(2);
    expect(next?.stock[oreKey(1, 'black')]).toBe(20);
    expect(storageCapacity(next!)).toBe(1000);
  });

  it('пятого уровня не бывает', () => {
    const state = { ...player(), structures: { storage: 5, reactor: 1, comm: 1, teleport: 1 } };
    expect(upgradeCost(state, 'storage')).toBeNull();
  });
});

describe('телепорт', () => {
  it('отправка списывает руду младшего уровня и энергию, начисляет вклад', () => {
    const state: PlayerState = {
      ...player(0),
      stock: { [oreKey(1, 'red')]: 60, [oreKey(2, 'blue')]: 60 },
      energy: 500,
      energyAt: 0
    };
    const next = sendOre(state, 100, 0)!;
    expect(next.stock[oreKey(1, 'red')]).toBe(0);
    expect(next.stock[oreKey(2, 'blue')]).toBe(20);
    expect(next.energy).toBe(300);
    expect(next.deposited).toBe(100);
    expect(next.contribution).toBe(contributionFor(100));
  });

  it('больше лимита одной передачи отправить нельзя', () => {
    const state: PlayerState = { ...player(0), stock: { [oreKey(1, 'red')]: 400 }, energy: 5000, energyAt: 0 };
    const next = sendOre(state, 400, 0)!;
    expect(next.deposited).toBe(100);
  });

  it('без энергии отправка не проходит', () => {
    const state: PlayerState = { ...player(0), stock: { [oreKey(1, 'red')]: 50 }, energy: 10, energyAt: 0 };
    expect(sendOre(state, 50, 0)).toBeNull();
  });

  it('нечисловое количество не отправляется', () => {
    const state: PlayerState = { ...player(0), stock: { [oreKey(1, 'red')]: 50 }, energy: 500, energyAt: 0 };
    expect(sendOre(state, Number.NaN, 0)).toBeNull();
    expect(sendOre(state, Number.POSITIVE_INFINITY, 0)).toBeNull();
  });

  it('приём бура стоит 100 энергии за первый уровень', () => {
    const state: PlayerState = { ...player(0), pendingDrill: 1, energy: 150, energyAt: 0 };
    const next = receiveDrill(state, 0)!;
    expect(next.drill).toBe(1);
    expect(next.pendingDrill).toBe(0);
    expect(next.energy).toBe(50);
  });

  it('бур нельзя принять без энергии и без ожидающего бура', () => {
    expect(receiveDrill({ ...player(0), pendingDrill: 1, energy: 10 }, 0)).toBeNull();
    expect(receiveDrill({ ...player(0), energy: 500 }, 0)).toBeNull();
  });
});

describe('авто-тап', () => {
  it('выключенный тумблер не добывает', () => {
    const state = { ...player(0), energy: 100, enhancers: [{ id: 'e1', type: 'flow' as const, level: 2, slot: 0 }] };
    const result = applyAutoTaps(setAutoTap(state, false), 10_000, mulberry32(1));
    expect(result.taps).toBe(0);
  });

  it('тратит энергию и добывает руду', () => {
    const state = { ...player(0), energy: 100, enhancers: [{ id: 'e1', type: 'flow' as const, level: 2, slot: 0 }] };
    const result = applyAutoTaps(state, 10_000, mulberry32(1));
    expect(result.taps).toBe(20);
    // За 10 с установка выработала 10 энергии, авто-тап потратил 20: 100 + 10 − 20 = 90.
    expect(result.state.energy).toBe(90);
    // Базовая руда — ровно одна единица за тап; редкая руда падает сверху отдельным ключом `L:rare`.
    const base = Object.entries(result.state.stock)
      .filter(([key]) => !key.endsWith(':rare'))
      .reduce((sum, [, n]) => sum + n, 0);
    expect(base).toBe(20);
  });

  it('останавливается на полном хранилище', () => {
    const state = { ...player(0), energy: 100, stock: { [oreKey(1, 'red')]: 495 }, enhancers: [{ id: 'e1', type: 'flow' as const, level: 2, slot: 0 }] };
    const result = applyAutoTaps(state, 10_000, mulberry32(1));
    expect(result.taps).toBeLessThanOrEqual(5);
  });

  it('быстрее выработки — ограничено энергией', () => {
    const state = { ...player(0), energy: 0, enhancers: [{ id: 'e1', type: 'flow' as const, level: 5, slot: 0 }] };
    const result = applyAutoTaps(state, 10_000, mulberry32(1));
    expect(result.taps).toBe(10);
  });

  it('офлайн: до 2 часов, дальше потолок', () => {
    const state = {
      ...player(0),
      structures: { storage: 5, reactor: 1, comm: 1, teleport: 1 },
      enhancers: [{ id: 'e1', type: 'flow' as const, level: 1, slot: 0 }]
    };
    const twoHours = applyAutoTaps(state, 2 * 3600 * 1000, mulberry32(1));
    const threeHours = applyAutoTaps(state, 3 * 3600 * 1000, mulberry32(1));
    expect(twoHours.taps).toBe(7200);
    expect(threeHours.taps).toBe(7200);
    expect(twoHours.state.energy).toBe(0);
    expect(storageUsed(twoHours.state)).toBeLessThanOrEqual(storageCapacity(twoHours.state));
  });

  it('энергия выше ёмкости переживает авто-тап', () => {
    const state = { ...player(0), energy: 350, enhancers: [{ id: 'e1', type: 'flow' as const, level: 2, slot: 0 }] };
    const result = applyAutoTaps(state, 10_000, mulberry32(1));
    // 20 тапов по 1 энергии, выработка 10 за интервал, ёмкость 100: 350 − 20 = 330, накопление сверх ёмкости не добавляется.
    expect(result.state.energy).toBe(330);
  });
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `npm test`
Expected: FAIL — модуль `../src/sim/base` не найден.

- [ ] **Step 3: Написать `shared/src/sim/base.ts`**

```ts
import {
  ALL_COLORS,
  AUTOTAP_ENERGY,
  CONTRIBUTION_RATE,
  DRILL_RECEIVE_ENERGY,
  MIN_CONTRIBUTION_PER_SEND,
  OFFLINE_AUTOTAP_CAP_MS,
  ORE_LEVELS,
  REACTOR_CAPACITY,
  REACTOR_GEN,
  STRUCTURE_COLOR,
  STRUCTURE_COST,
  TELEPORT_ENERGY_PER_UNIT,
  TELEPORT_MAX_SEND
} from '../config';
import type { Rng } from '../rng';
import type { BaseColor, OreLevel, PlayerState, StructureId } from '../types';
import { applyTap, autoTapRate, oreKey, rollTap, storageCapacity, storageUsed } from './mining';

// STRUCTURE_COST[0] не используется: текущий уровень 1..4 даёт стоимость, значит максимум — длина таблицы.
const MAX_STRUCTURE_LEVEL = STRUCTURE_COST.length;

export function energyCapacity(state: PlayerState): number {
  return REACTOR_CAPACITY[state.structures.reactor];
}

export function accrueEnergy(state: PlayerState, now: number): PlayerState {
  const seconds = Math.max(0, (now - state.energyAt) / 1000);
  const gained = seconds * REACTOR_GEN[state.structures.reactor];
  // Ёмкость ограничивает только накопление: уже имеющаяся энергия (например, награда за приказ) не сгорает.
  const room = Math.max(0, energyCapacity(state) - state.energy);
  return { ...state, energy: state.energy + Math.min(gained, room), energyAt: now };
}

function deduct(state: PlayerState, amount: number): PlayerState | null {
  if (!(state.energy >= amount)) return null;
  return { ...state, energy: state.energy - amount };
}

export function upgradeCost(state: PlayerState, id: StructureId): { level: OreLevel; color: BaseColor; amount: number } | null {
  const current = state.structures[id];
  if (current >= MAX_STRUCTURE_LEVEL) return null;
  return { level: current as OreLevel, color: STRUCTURE_COLOR[id], amount: STRUCTURE_COST[current] };
}

export function upgradeStructure(state: PlayerState, id: StructureId): PlayerState | null {
  const cost = upgradeCost(state, id);
  if (!cost) return null;
  const key = oreKey(cost.level, cost.color);
  if ((state.stock[key] ?? 0) < cost.amount) return null;
  return {
    ...state,
    stock: { ...state.stock, [key]: state.stock[key] - cost.amount },
    structures: { ...state.structures, [id]: state.structures[id] + 1 }
  };
}

export function contributionFor(units: number): number {
  return Math.max(MIN_CONTRIBUTION_PER_SEND, Math.floor(units * CONTRIBUTION_RATE));
}

/** Списывает руду из хранилища, начиная с младшего уровня. */
function takeFromStock(stock: Record<string, number>, units: number): Record<string, number> {
  const next = { ...stock };
  let left = units;
  for (const level of ORE_LEVELS) {
    for (const color of ALL_COLORS) {
      if (left <= 0) return next;
      const key = oreKey(level, color);
      const have = next[key] ?? 0;
      if (have === 0) continue;
      const taken = Math.min(have, left);
      next[key] = have - taken;
      left -= taken;
    }
  }
  return next;
}

export function sendOre(state: PlayerState, amount: number, now: number): PlayerState | null {
  if (!Number.isFinite(amount)) return null;
  const settled = accrueEnergy(state, now);
  const units = Math.min(Math.floor(amount), TELEPORT_MAX_SEND[settled.structures.teleport], storageUsed(settled));
  if (units <= 0) return null;
  const cost = units * TELEPORT_ENERGY_PER_UNIT[settled.structures.teleport];
  const paid = deduct(settled, cost);
  if (!paid) return null;
  return {
    ...paid,
    stock: takeFromStock(paid.stock, units),
    deposited: paid.deposited + units,
    contribution: paid.contribution + contributionFor(units)
  };
}

export function receiveDrill(state: PlayerState, now: number): PlayerState | null {
  if (state.pendingDrill <= state.drill) return null;
  const settled = accrueEnergy(state, now);
  const paid = deduct(settled, DRILL_RECEIVE_ENERGY[state.pendingDrill]);
  if (!paid) return null;
  return { ...paid, drill: state.pendingDrill, pendingDrill: 0 };
}

export function setAutoTap(state: PlayerState, on: boolean): PlayerState {
  return { ...state, autoTap: on };
}

/**
 * Авто-тапы за прошедшее время. Офлайн они идут на энергии, выработанной за этот интервал,
 * поэтому ёмкость аккумулятора их не ограничивает: пределы — хранилище, энергия и офлайн-потолок.
 */
export function applyAutoTaps(state: PlayerState, now: number, rng: Rng): { state: PlayerState; taps: number } {
  const elapsed = Math.min(Math.max(0, now - state.autoTapAt), OFFLINE_AUTOTAP_CAP_MS);
  const rate = state.autoTap ? autoTapRate(state) : 0;
  const wanted = Math.floor((elapsed / 1000) * rate);
  const generated = (elapsed / 1000) * REACTOR_GEN[state.structures.reactor];
  const available = state.energy + generated;
  const limit = Math.min(wanted, Math.floor(available / AUTOTAP_ENERGY));
  let next: PlayerState = { ...state, energy: available, energyAt: now };
  let taps = 0;
  for (let i = 0; i < limit; i++) {
    if (storageUsed(next) >= storageCapacity(next)) break;
    const paid = deduct(next, AUTOTAP_ENERGY);
    if (!paid) break;
    next = applyTap(paid, rollTap(paid, rng));
    taps++;
  }
  // Ёмкость ограничивает только накопление: уже имеющаяся энергия не сгорает, даже если она выше ёмкости.
  const spent = taps * AUTOTAP_ENERGY;
  const afterSpend = Math.max(0, state.energy - spent);
  return { state: { ...next, energy: Math.max(afterSpend, Math.min(energyCapacity(next), next.energy)), autoTapAt: now }, taps };
}
```

- [ ] **Step 4: Дополнить `shared/src/index.ts`**

```ts
export * from './sim/base';
```

- [ ] **Step 5: Запустить тесты**

Run: `npm test`
Expected: PASS.

- [ ] **Step 6: Коммит**

```bash
git add shared
git commit -m "feat: energy, structures, teleport and auto-tap simulator"
```
---

### Task 4: Усилители — переработка, слияние, слоты

**Files:**
- Create: `shared/src/sim/enhancers.ts`
- Modify: `shared/src/index.ts`
- Test: `shared/test/enhancers.test.ts`

**Interfaces:**
- Consumes: `oreKey`, `enhancerLevel`, `createPlayerState` из Task 2.
- Produces:
  - `slotCount(state): number`
  - `processChance(level, color): number`
  - `processOre(state, level, color, rng, newId): { state; enhancer }`
  - `mergeEnhancers(state, aId, bId): PlayerState | null`
  - `equipEnhancer(state, slot, id): PlayerState | null`
  - `unequipEnhancer(state, id): PlayerState | null`

- [ ] **Step 1: Написать падающий тест `shared/test/enhancers.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/rng';
import { equipEnhancer, mergeEnhancers, processChance, processOre, slotCount, unequipEnhancer } from '../src/sim/enhancers';
import { createPlayerState, oreKey, tapPower } from '../src/sim/mining';
import type { Enhancer, PlayerState } from '../src/types';

function player(): PlayerState {
  return createPlayerState('p1', 'Тест', 'crystal', 0);
}

function withStock(units: number): PlayerState {
  return { ...player(), stock: { [oreKey(1, 'red')]: units } };
}

describe('переработка', () => {
  it('шанс растёт с уровнем руды', () => {
    expect(processChance(1, 'red')).toBeCloseTo(0.14, 5);
    expect(processChance(5, 'red')).toBeCloseTo(0.22, 5);
    expect(processChance(3, 'rare')).toBeCloseTo(0.3, 5);
  });

  it('без 10 единиц руды попытка не проходит', () => {
    const result = processOre(withStock(9), 1, 'red', mulberry32(1), () => 'e1');
    expect(result.enhancer).toBeNull();
    expect(result.state.stock[oreKey(1, 'red')]).toBe(9);
  });

  it('списывает 10 единиц и иногда даёт усилитель цвета руды', () => {
    let made = 0;
    const rng = mulberry32(5);
    let state = withStock(1000);
    for (let i = 0; i < 50; i++) {
      const result = processOre(state, 1, 'red', rng, () => `e${i}`);
      state = result.state;
      if (result.enhancer) {
        made++;
        expect(result.enhancer.type).toBe('might');
        expect(result.enhancer.level).toBe(1);
      }
    }
    expect(state.stock[oreKey(1, 'red')]).toBe(500);
    expect(state.processed).toBe(500);
    expect(made).toBeGreaterThan(2);
    expect(made).toBeLessThan(14);
  });

  it('редкая руда даёт усилитель 2 уровня', () => {
    const state: PlayerState = { ...player(), stock: { [oreKey(2, 'rare')]: 1000 } };
    let found: Enhancer | null = null;
    const rng = mulberry32(3);
    for (let i = 0; i < 100 && !found; i++) found = processOre(state, 2, 'rare', rng, () => `r${i}`).enhancer;
    expect(found?.level).toBe(2);
  });
});

describe('слияние и слоты', () => {
  const two: Enhancer[] = [
    { id: 'a', type: 'might', level: 1, slot: null },
    { id: 'b', type: 'might', level: 1, slot: null },
    { id: 'c', type: 'flow', level: 1, slot: null }
  ];

  it('два одинаковых сливаются в уровень выше', () => {
    const next = mergeEnhancers({ ...player(), enhancers: two }, 'a', 'b')!;
    expect(next.enhancers).toHaveLength(2);
    expect(next.enhancers.find((e) => e.id === 'b')?.level).toBe(2);
  });

  it('разные типы и уровни не сливаются', () => {
    expect(mergeEnhancers({ ...player(), enhancers: two }, 'a', 'c')).toBeNull();
  });

  it('пятый уровень не сливается дальше', () => {
    const maxed: Enhancer[] = [
      { id: 'a', type: 'might', level: 5, slot: null },
      { id: 'b', type: 'might', level: 5, slot: null }
    ];
    expect(mergeEnhancers({ ...player(), enhancers: maxed }, 'a', 'b')).toBeNull();
  });

  it('слоты открываются по уровню бура', () => {
    expect(slotCount(player())).toBe(1);
    expect(slotCount({ ...player(), drill: 3 })).toBe(2);
    expect(slotCount({ ...player(), drill: 5 })).toBe(3);
  });

  it('надетый усилитель влияет на силу тапа, снятый — нет', () => {
    const state: PlayerState = { ...player(), drill: 1, enhancers: [{ id: 'a', type: 'might', level: 2, slot: null }] };
    expect(tapPower(state)).toBe(1);
    const equipped = equipEnhancer(state, 0, 'a')!;
    expect(tapPower(equipped)).toBe(3);
    expect(unequipEnhancer(equipped, 'a').enhancers[0].slot).toBeNull();
  });

  it('в закрытый слот поставить нельзя', () => {
    const state: PlayerState = { ...player(), drill: 1, enhancers: [{ id: 'a', type: 'might', level: 1, slot: null }] };
    expect(equipEnhancer(state, 1, 'a')).toBeNull();
  });
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `npm test`
Expected: FAIL — модуль `../src/sim/enhancers` не найден.

- [ ] **Step 3: Написать `shared/src/sim/enhancers.ts`**

```ts
import {
  BASE_COLORS,
  ENHANCER_BY_COLOR,
  MAX_ENHANCER_LEVEL,
  PROCESS_BASE_CHANCE,
  PROCESS_BATCH,
  PROCESS_CHANCE_PER_LEVEL,
  PROCESS_RARE_CHANCE,
  PROCESS_RARE_LEVEL,
  SLOT_UNLOCK_DRILL
} from '../config';
import type { Rng } from '../rng';
import type { Enhancer, EnhancerType, OreColor, OreLevel, PlayerState } from '../types';
import { oreKey } from './mining';

export function slotCount(state: PlayerState): number {
  return SLOT_UNLOCK_DRILL.filter((drill) => state.drill >= drill).length;
}

export function processChance(level: OreLevel, color: OreColor): number {
  if (color === 'rare') return PROCESS_RARE_CHANCE;
  return PROCESS_BASE_CHANCE + PROCESS_CHANCE_PER_LEVEL * level;
}

export function processOre(
  state: PlayerState,
  level: OreLevel,
  color: OreColor,
  rng: Rng,
  newId: () => string
): { state: PlayerState; enhancer: Enhancer | null } {
  const key = oreKey(level, color);
  const have = state.stock[key] ?? 0;
  if (have < PROCESS_BATCH) return { state, enhancer: null };
  const spent: PlayerState = {
    ...state,
    stock: { ...state.stock, [key]: have - PROCESS_BATCH },
    processed: state.processed + PROCESS_BATCH
  };
  if (rng.next() >= processChance(level, color)) return { state: spent, enhancer: null };
  const type: EnhancerType =
    color === 'rare' ? ENHANCER_BY_COLOR[BASE_COLORS[Math.floor(rng.next() * BASE_COLORS.length)]] : ENHANCER_BY_COLOR[color];
  const enhancer: Enhancer = { id: newId(), type, level: color === 'rare' ? PROCESS_RARE_LEVEL : 1, slot: null };
  return { state: { ...spent, enhancers: [...spent.enhancers, enhancer] }, enhancer };
}

export function mergeEnhancers(state: PlayerState, aId: string, bId: string): PlayerState | null {
  if (aId === bId) return null;
  const a = state.enhancers.find((e) => e.id === aId);
  const b = state.enhancers.find((e) => e.id === bId);
  if (!a || !b) return null;
  if (a.type !== b.type || a.level !== b.level) return null;
  if (a.level >= MAX_ENHANCER_LEVEL) return null;
  if (a.slot !== null || b.slot !== null) return null;
  const enhancers = state.enhancers
    .filter((e) => e.id !== a.id)
    .map((e) => (e.id === b.id ? { ...e, level: e.level + 1 } : e));
  return { ...state, enhancers };
}

export function equipEnhancer(state: PlayerState, slot: number, id: string): PlayerState | null {
  if (slot < 0 || slot >= slotCount(state)) return null;
  if (!state.enhancers.some((e) => e.id === id)) return null;
  const enhancers = state.enhancers.map((e) => {
    if (e.id === id) return { ...e, slot };
    if (e.slot === slot) return { ...e, slot: null };
    return e;
  });
  return { ...state, enhancers };
}

export function unequipEnhancer(state: PlayerState, id: string): PlayerState | null {
  if (!state.enhancers.some((e) => e.id === id)) return null;
  return { ...state, enhancers: state.enhancers.map((e) => (e.id === id ? { ...e, slot: null } : e)) };
}
```

- [ ] **Step 4: Дополнить `shared/src/index.ts`**

```ts
export * from './sim/enhancers';
```

- [ ] **Step 5: Запустить тесты**

Run: `npm test`
Expected: PASS.

- [ ] **Step 6: Коммит**

```bash
git add shared
git commit -m "feat: enhancers — processing, merging, drill slots"
```

---

### Task 5: Приказы со станции связи

**Files:**
- Create: `shared/src/sim/commands.ts`
- Modify: `shared/src/index.ts`, `shared/src/config.ts` (добавить `MIN_COMMAND_REWARD_CONTRIBUTION = 1`)
- Test: `shared/test/commands.test.ts`

**Interfaces:**
- Consumes: `oreKey`, `createPlayerState` из Task 2, `accrueEnergy` из Task 3.
- Produces:
  - `generateCommand(state, rng, now, newId): Command`
  - `acceptCommand(state, id, now): PlayerState | null`
  - `trackProgress(prev, next): PlayerState`
  - `claimCommand(state, id): PlayerState | null`
  - `expireCommands(state, now): PlayerState`
  - `commandIntervalMs(state): number`
  - `commandSlots(state): number`

Перед Step 3 добавь в `shared/src/config.ts` рядом с остальными константами приказов строку
`export const MIN_COMMAND_REWARD_CONTRIBUTION = 1;` — это минимальная награда за приказ в очках вклада.
Число обязано жить в конфиге (Global Constraints: все числа игры только в `shared/src/config.ts`).

- [ ] **Step 1: Написать падающий тест `shared/test/commands.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { COMMAND_TARGET_RANGE, COMMAND_TTL_MS } from '../src/config';
import { mulberry32 } from '../src/rng';
import { acceptCommand, claimCommand, commandIntervalMs, commandSlots, expireCommands, generateCommand, trackProgress } from '../src/sim/commands';
import { createPlayerState, oreKey } from '../src/sim/mining';
import type { Command, PlayerState } from '../src/types';

function player(): PlayerState {
  return createPlayerState('p1', 'Тест', 'crystal', 0);
}

describe('приказы', () => {
  it('генерируются с целью в заданном диапазоне и наградой', () => {
    const rng = mulberry32(11);
    for (let i = 0; i < 40; i++) {
      const command = generateCommand(player(), rng, 0, () => `c${i}`);
      const [min, max] = COMMAND_TARGET_RANGE[command.kind];
      expect(command.target).toBeGreaterThanOrEqual(min);
      expect(command.target).toBeLessThanOrEqual(max);
      expect(command.rewardContribution).toBeGreaterThanOrEqual(1);
      expect(command.rewardEnergy).toBeGreaterThanOrEqual(50);
      expect(command.rewardEnergy).toBeLessThanOrEqual(300);
      expect(command.expiresAt).toBe(COMMAND_TTL_MS);
      expect(command.accepted).toBe(false);
    }
    const later = generateCommand(player(), rng, 1_700_000_000, () => 'later');
    expect(later.expiresAt).toBe(1_700_000_000 + COMMAND_TTL_MS);
  });

  it('приём стоит 20 энергии', () => {
    const command = generateCommand(player(), mulberry32(1), 0, () => 'c1');
    const state: PlayerState = { ...player(), energy: 100, energyAt: 0, commands: [command] };
    const next = acceptCommand(state, 'c1', 0)!;
    expect(next.energy).toBe(80);
    expect(next.commands[0].accepted).toBe(true);
  });

  it('без энергии приказ не принять', () => {
    const command = generateCommand(player(), mulberry32(1), 0, () => 'c1');
    const state: PlayerState = { ...player(), energy: 5, energyAt: 0, commands: [command] };
    expect(acceptCommand(state, 'c1', 0)).toBeNull();
  });

  it('прогресс считается по приросту добычи после принятия', () => {
    const command: Command = {
      id: 'c1',
      kind: 'mine',
      color: 'red',
      oreLevel: 1,
      target: 10,
      progress: 0,
      rewardContribution: 5,
      rewardEnergy: 100,
      expiresAt: 1_000_000,
      accepted: true
    };
    const prev: PlayerState = { ...player(), commands: [command] };
    const next: PlayerState = { ...prev, mined: { [oreKey(1, 'red')]: 6 } };
    expect(trackProgress(prev, next).commands[0].progress).toBe(6);
  });

  it('одно действие не закрывает два приказа одного вида', () => {
    const first: Command = {
      id: 'c1',
      kind: 'deposit',
      color: null,
      oreLevel: 1,
      target: 100,
      progress: 0,
      rewardContribution: 5,
      rewardEnergy: 100,
      expiresAt: 1_000_000,
      accepted: true
    };
    const second: Command = { ...first, id: 'c2', target: 500 };
    const prev: PlayerState = { ...player(), deposited: 0, commands: [first, second] };
    const next: PlayerState = { ...prev, deposited: 500 };
    const tracked = trackProgress(prev, next);
    // 500 единиц делятся по порядку списка: первый приказ закрыт, второй получает остаток 400.
    expect(tracked.commands[0].progress).toBe(100);
    expect(tracked.commands[1].progress).toBe(400);
  });

  it('прогресс по переработке и редкой руде', () => {
    const process: Command = {
      id: 'c1',
      kind: 'process',
      color: null,
      oreLevel: 1,
      target: 50,
      progress: 0,
      rewardContribution: 5,
      rewardEnergy: 100,
      expiresAt: 1_000_000,
      accepted: true
    };
    const rare: Command = { ...process, id: 'c2', kind: 'mineRare', oreLevel: 2, target: 5 };
    const prev: PlayerState = { ...player(), processed: 0, mined: {}, commands: [process, rare] };
    const next: PlayerState = { ...prev, processed: 30, mined: { [oreKey(2, 'rare')]: 7 } };
    const tracked = trackProgress(prev, next);
    expect(tracked.commands[0].progress).toBe(30);
    expect(tracked.commands[1].progress).toBe(5);
  });

  it('слоты и интервал зависят от уровня станции связи', () => {
    const state = { ...player(), structures: { storage: 1, reactor: 1, comm: 3, teleport: 1 } };
    expect(commandSlots(state)).toBe(3);
    expect(commandIntervalMs(state)).toBe(15 * 60_000);
  });

  it('награда выдаётся один раз и только по выполненному приказу', () => {
    const command: Command = {
      id: 'c1',
      kind: 'mine',
      color: 'red',
      oreLevel: 1,
      target: 10,
      progress: 10,
      rewardContribution: 5,
      rewardEnergy: 100,
      expiresAt: 1_000_000,
      accepted: true
    };
    const state: PlayerState = { ...player(), energy: 0, energyAt: 0, commands: [command] };
    const claimed = claimCommand(state, 'c1')!;
    expect(claimed.contribution).toBe(5);
    expect(claimed.energy).toBe(100);
    expect(claimed.commands).toHaveLength(0);
    expect(claimCommand(claimed, 'c1')).toBeNull();
    const unfinished = { ...state, commands: [{ ...command, progress: 3 }] };
    expect(claimCommand(unfinished, 'c1')).toBeNull();
  });

  it('награда энергией выдаётся полностью, даже выше ёмкости', () => {
    const command: Command = {
      id: 'c1',
      kind: 'mine',
      color: 'red',
      oreLevel: 1,
      target: 10,
      progress: 10,
      rewardContribution: 5,
      rewardEnergy: 300,
      expiresAt: 1_000_000,
      accepted: true
    };
    const state: PlayerState = { ...player(), energy: 100, energyAt: 0, commands: [command] };
    const claimed = claimCommand(state, 'c1')!;
    expect(claimed.energy).toBe(400);
  });

  it('просроченный приказ освобождает слот', () => {
    const command = { ...generateCommand(player(), mulberry32(1), 0, () => 'c1'), expiresAt: 100 };
    const state: PlayerState = { ...player(), commands: [command] };
    expect(expireCommands(state, 200).commands).toHaveLength(0);
    expect(expireCommands(state, 50).commands).toHaveLength(1);
  });
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `npm test`
Expected: FAIL — модуль `../src/sim/commands` не найден.

- [ ] **Step 3: Написать `shared/src/sim/commands.ts`**

```ts
import {
  BASE_COLORS,
  COMMAND_ENERGY_COST,
  COMMAND_REWARD_CONTRIBUTION_RATE,
  COMMAND_REWARD_ENERGY,
  COMMAND_TARGET_RANGE,
  COMMAND_TTL_MS,
  COMM_INTERVAL_MIN,
  COMM_SLOTS,
  MIN_COMMAND_REWARD_CONTRIBUTION,
  ORE_LEVELS
} from '../config';
import type { Rng } from '../rng';
import type { Command, CommandKind, OreLevel, PlayerState } from '../types';
import { accrueEnergy } from './base';
import { oreKey } from './mining';

const KINDS: CommandKind[] = ['mine', 'mineRare', 'process', 'deposit'];

function between(rng: Rng, [min, max]: [number, number]): number {
  return Math.floor(min + rng.next() * (max - min + 1));
}

export function commandIntervalMs(state: PlayerState): number {
  return COMM_INTERVAL_MIN[state.structures.comm] * 60_000;
}

export function commandSlots(state: PlayerState): number {
  return COMM_SLOTS[state.structures.comm];
}

export function generateCommand(state: PlayerState, rng: Rng, now: number, newId: () => string): Command {
  const kind = KINDS[Math.floor(rng.next() * KINDS.length)];
  const target = between(rng, COMMAND_TARGET_RANGE[kind]);
  const topLevel = Math.min(state.drill + 1, ORE_LEVELS.length) as OreLevel;
  const oreLevel = (1 + Math.floor(rng.next() * topLevel)) as OreLevel;
  const color = kind === 'mine' ? BASE_COLORS[Math.floor(rng.next() * BASE_COLORS.length)] : null;
  const rate =
    COMMAND_REWARD_CONTRIBUTION_RATE[0] +
    rng.next() * (COMMAND_REWARD_CONTRIBUTION_RATE[1] - COMMAND_REWARD_CONTRIBUTION_RATE[0]);
  return {
    id: newId(),
    kind,
    color,
    oreLevel,
    target,
    progress: 0,
    rewardContribution: Math.max(MIN_COMMAND_REWARD_CONTRIBUTION, Math.floor(target * rate)),
    rewardEnergy: between(rng, COMMAND_REWARD_ENERGY),
    expiresAt: now + COMMAND_TTL_MS,
    accepted: false
  };
}

export function acceptCommand(state: PlayerState, id: string, now: number): PlayerState | null {
  const command = state.commands.find((c) => c.id === id);
  if (!command || command.accepted) return null;
  const settled = accrueEnergy(state, now);
  if (settled.energy < COMMAND_ENERGY_COST) return null;
  return {
    ...settled,
    energy: settled.energy - COMMAND_ENERGY_COST,
    commands: settled.commands.map((c) => (c.id === id ? { ...c, accepted: true } : c))
  };
}

/** Ключ источника прогресса: переработка, сдача или конкретная руда. */
function poolKey(command: Command): string {
  if (command.kind === 'process') return 'process';
  if (command.kind === 'deposit') return 'deposit';
  const color = command.kind === 'mineRare' ? 'rare' : command.color;
  return `mined:${oreKey(command.oreLevel ?? 1, color ?? 'rare')}`;
}

/**
 * Начисляет прогресс принятым приказам по разнице между двумя состояниями.
 * Каждая единица прироста считается один раз: приказы одного вида делят прирост
 * в порядке списка, приказы разных видов и разной руды не мешают друг другу.
 */
export function trackProgress(prev: PlayerState, next: PlayerState): PlayerState {
  if (next.commands.length === 0) return next;
  const pools = new Map<string, number>();
  pools.set('process', Math.max(0, next.processed - prev.processed));
  pools.set('deposit', Math.max(0, next.deposited - prev.deposited));
  for (const key of new Set([...Object.keys(prev.mined), ...Object.keys(next.mined)])) {
    const amount = (next.mined[key] ?? 0) - (prev.mined[key] ?? 0);
    if (amount > 0) pools.set(`mined:${key}`, amount);
  }
  const commands = next.commands.map((command) => {
    if (!command.accepted) return command;
    const key = poolKey(command);
    const available = pools.get(key) ?? 0;
    const gain = Math.min(available, command.target - command.progress);
    if (gain <= 0) return command;
    pools.set(key, available - gain);
    return { ...command, progress: command.progress + gain };
  });
  return { ...next, commands };
}

export function claimCommand(state: PlayerState, id: string): PlayerState | null {
  const command = state.commands.find((c) => c.id === id);
  if (!command || !command.accepted || command.progress < command.target) return null;
  return {
    ...state,
    // Награда выдаётся полностью и может превысить ёмкость энергоустановки.
    energy: state.energy + command.rewardEnergy,
    contribution: state.contribution + command.rewardContribution,
    commands: state.commands.filter((c) => c.id !== id)
  };
}

export function expireCommands(state: PlayerState, now: number): PlayerState {
  const commands = state.commands.filter((c) => c.expiresAt > now);
  return commands.length === state.commands.length ? state : { ...state, commands };
}
```

- [ ] **Step 4: Дополнить `shared/src/index.ts`**

```ts
export * from './sim/commands';
```

- [ ] **Step 5: Запустить тесты**

Run: `npm test`
Expected: PASS.

- [ ] **Step 6: Коммит**

```bash
git add shared
git commit -m "feat: faction commands — generation, acceptance, progress, rewards"
```

---

### Task 6: Сервер — база данных и репозиторий состояния

**Files:**
- Create: `apps/server/package.json`, `apps/server/tsconfig.json`, `apps/server/src/db.ts`, `apps/server/src/repo.ts`
- Test: `apps/server/test/repo.test.ts`

**Interfaces:**
- Consumes: `PlayerState`, `createPlayerState` из `@novus/shared`.
- Produces:
  - `openDb(path: string): Db`
  - `createPlayer(db, id, platform, platformUid, name, faction, now): PlayerState`
  - `findPlayerId(db, platform, platformUid): string | null`
  - `load(db, id): PlayerState`
  - `save(db, state): void`
  - `createSession(db, token, playerId, now): void`
  - `playerIdByToken(db, token): string | null`
  - `newId(): string`

- [ ] **Step 1: Создать `apps/server/package.json` и `apps/server/tsconfig.json`**

```json
{
  "name": "@novus/server",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/index.ts",
    "start": "tsx src/index.ts"
  },
  "dependencies": {
    "@novus/shared": "*",
    "better-sqlite3": "^11.7.0",
    "express": "^4.21.2",
    "ws": "^8.18.0"
  },
  "devDependencies": {
    "@types/better-sqlite3": "^7.6.12",
    "@types/express": "^4.17.21",
    "@types/supertest": "^6.0.2",
    "@types/ws": "^8.5.13",
    "supertest": "^7.0.0"
  }
}
```

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { "noEmit": true },
  "include": ["src", "test"]
}
```

- [ ] **Step 2: Написать падающий тест `apps/server/test/repo.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { createPlayerState, oreKey, type Enhancer, type PlayerState } from '@novus/shared';
import { openDb } from '../src/db';
import { createPlayer, createSession, findPlayerId, load, playerIdByToken, save } from '../src/repo';

describe('репозиторий', () => {
  it('создаёт игрока и читает его обратно', () => {
    const db = openDb(':memory:');
    const created = createPlayer(db, 'p1', 'dev', 'uid1', 'Старатель', 'vortex', 1000);
    expect(load(db, 'p1')).toEqual(created);
    expect(findPlayerId(db, 'dev', 'uid1')).toBe('p1');
    expect(findPlayerId(db, 'vk', 'uid1')).toBeNull();
  });

  it('сохраняет руду, сооружения, усилители, приказы и оружие', () => {
    const db = openDb(':memory:');
    createPlayer(db, 'p1', 'dev', 'uid1', 'Старатель', 'crystal', 0);
    const enhancer: Enhancer = { id: 'e1', type: 'might', level: 2, slot: 0 };
    const state: PlayerState = {
      ...createPlayerState('p1', 'Старатель', 'crystal', 0),
      drill: 2,
      pendingDrill: 3,
      mined: { [oreKey(1, 'red')]: 150 },
      stock: { [oreKey(1, 'red')]: 50 },
      energy: 42.5,
      structures: { storage: 2, reactor: 3, comm: 1, teleport: 4 },
      enhancers: [enhancer],
      commands: [
        { id: 'c1', kind: 'mine', color: 'red', oreLevel: 1, target: 100, progress: 20, rewardContribution: 5, rewardEnergy: 100, expiresAt: 5000, accepted: true }
      ],
      contribution: 17,
      processed: 30,
      deposited: 200,
      weapons: ['crystal-cutter'],
      autoTap: false
    };
    save(db, state);
    expect(load(db, 'p1')).toEqual(state);
  });

  it('сессия связывает токен с игроком', () => {
    const db = openDb(':memory:');
    createPlayer(db, 'p1', 'dev', 'uid1', 'Старатель', 'shadow', 0);
    createSession(db, 'tok', 'p1', 0);
    expect(playerIdByToken(db, 'tok')).toBe('p1');
    expect(playerIdByToken(db, 'nope')).toBeNull();
  });
});
```

- [ ] **Step 3: Запустить тест и убедиться, что он падает**

Run: `npm install && npm test`
Expected: FAIL — модуль `../src/db` не найден.

- [ ] **Step 4: Написать `apps/server/src/db.ts`**

```ts
import Database from 'better-sqlite3';

export type Db = Database.Database;

export function openDb(path: string): Db {
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE IF NOT EXISTS players (
      id TEXT PRIMARY KEY,
      platform TEXT NOT NULL,
      platform_uid TEXT NOT NULL,
      name TEXT NOT NULL,
      faction TEXT NOT NULL,
      drill INTEGER NOT NULL DEFAULT 0,
      pending_drill INTEGER NOT NULL DEFAULT 0,
      energy REAL NOT NULL DEFAULT 0,
      energy_at INTEGER NOT NULL,
      auto_tap_at INTEGER NOT NULL,
      last_command_at INTEGER NOT NULL,
      auto_tap INTEGER NOT NULL DEFAULT 1,
      contribution INTEGER NOT NULL DEFAULT 0,
      processed INTEGER NOT NULL DEFAULT 0,
      deposited INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      UNIQUE (platform, platform_uid)
    );
    CREATE TABLE IF NOT EXISTS ore (
      player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      level INTEGER NOT NULL,
      color TEXT NOT NULL,
      mined INTEGER NOT NULL DEFAULT 0,
      stock INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (player_id, level, color)
    );
    CREATE TABLE IF NOT EXISTS structures (
      player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      structure TEXT NOT NULL,
      level INTEGER NOT NULL,
      PRIMARY KEY (player_id, structure)
    );
    CREATE TABLE IF NOT EXISTS enhancers (
      id TEXT PRIMARY KEY,
      player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      level INTEGER NOT NULL,
      slot INTEGER
    );
    CREATE TABLE IF NOT EXISTS commands (
      id TEXT PRIMARY KEY,
      player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      color TEXT,
      ore_level INTEGER,
      target INTEGER NOT NULL,
      progress INTEGER NOT NULL,
      reward_contribution INTEGER NOT NULL,
      reward_energy INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      accepted INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS weapons (
      player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      weapon_id TEXT NOT NULL,
      PRIMARY KEY (player_id, weapon_id)
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS factions (
      id TEXT PRIMARY KEY,
      pot INTEGER NOT NULL DEFAULT 0,
      season_score INTEGER NOT NULL DEFAULT 0,
      drill5_count INTEGER NOT NULL DEFAULT 0,
      score_reached_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS season (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      state TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      ended_at INTEGER
    );
    -- В Task 10 таблица season меняется: добавляется created_at, а started_at
    -- становится nullable (сезон начинается с первой ЧВ, а не с запуска сервера).
    CREATE TABLE IF NOT EXISTS chipwars (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ran_at INTEGER NOT NULL
    );
  `);
  const insertFaction = db.prepare('INSERT OR IGNORE INTO factions (id) VALUES (?)');
  for (const faction of ['crystal', 'vortex', 'shadow']) insertFaction.run(faction);
  return db;
}
```

- [ ] **Step 5: Написать `apps/server/src/repo.ts`**

```ts
import { randomUUID } from 'node:crypto';
import {
  ALL_COLORS,
  ORE_LEVELS,
  STRUCTURES,
  createPlayerState,
  oreKey,
  type Command,
  type Enhancer,
  type FactionId,
  type PlayerState
} from '@novus/shared';
import type { Db } from './db';

export function newId(): string {
  return randomUUID();
}

export function findPlayerId(db: Db, platform: string, platformUid: string): string | null {
  const row = db.prepare('SELECT id FROM players WHERE platform = ? AND platform_uid = ?').get(platform, platformUid) as { id: string } | undefined;
  return row?.id ?? null;
}

export function createPlayer(
  db: Db,
  id: string,
  platform: string,
  platformUid: string,
  name: string,
  faction: FactionId,
  now: number
): PlayerState {
  const state = createPlayerState(id, name, faction, now);
  db.transaction(() => {
    db.prepare(
      `INSERT INTO players (id, platform, platform_uid, name, faction, energy_at, auto_tap_at, last_command_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, platform, platformUid, name, faction, now, now, now, now);
    save(db, state);
  })();
  return state;
}

export function load(db: Db, id: string): PlayerState {
  const row = db.prepare('SELECT * FROM players WHERE id = ?').get(id) as any;
  if (!row) throw new Error(`player not found: ${id}`);
  const mined: Record<string, number> = {};
  const stock: Record<string, number> = {};
  for (const ore of db.prepare('SELECT level, color, mined, stock FROM ore WHERE player_id = ?').all(id) as any[]) {
    mined[oreKey(ore.level, ore.color)] = ore.mined;
    stock[oreKey(ore.level, ore.color)] = ore.stock;
  }
  const structures = { storage: 1, reactor: 1, comm: 1, teleport: 1 };
  for (const s of db.prepare('SELECT structure, level FROM structures WHERE player_id = ?').all(id) as any[]) {
    structures[s.structure as keyof typeof structures] = s.level;
  }
  const enhancers: Enhancer[] = (db.prepare('SELECT id, type, level, slot FROM enhancers WHERE player_id = ?').all(id) as any[]).map((e) => ({
    id: e.id,
    type: e.type,
    level: e.level,
    slot: e.slot ?? null
  }));
  const commands: Command[] = (db.prepare('SELECT * FROM commands WHERE player_id = ?').all(id) as any[]).map((c) => ({
    id: c.id,
    kind: c.kind,
    color: c.color ?? null,
    oreLevel: c.ore_level ?? null,
    target: c.target,
    progress: c.progress,
    rewardContribution: c.reward_contribution,
    rewardEnergy: c.reward_energy,
    expiresAt: c.expires_at,
    accepted: Boolean(c.accepted)
  }));
  const weapons = (db.prepare('SELECT weapon_id FROM weapons WHERE player_id = ?').all(id) as any[]).map((w) => w.weapon_id as string);
  return {
    id: row.id,
    name: row.name,
    faction: row.faction,
    drill: row.drill,
    pendingDrill: row.pending_drill,
    mined,
    stock,
    energy: row.energy,
    energyAt: row.energy_at,
    autoTapAt: row.auto_tap_at,
    lastCommandAt: row.last_command_at,
    structures,
    enhancers,
    commands,
    contribution: row.contribution,
    processed: row.processed,
    deposited: row.deposited,
    weapons,
    autoTap: Boolean(row.auto_tap)
  };
}

export function save(db: Db, state: PlayerState): void {
  db.transaction(() => {
    db.prepare(
      `UPDATE players SET name = ?, drill = ?, pending_drill = ?, energy = ?, energy_at = ?, auto_tap_at = ?, last_command_at = ?,
       auto_tap = ?, contribution = ?, processed = ?, deposited = ? WHERE id = ?`
    ).run(
      state.name,
      state.drill,
      state.pendingDrill,
      state.energy,
      state.energyAt,
      state.autoTapAt,
      state.lastCommandAt,
      state.autoTap ? 1 : 0,
      state.contribution,
      state.processed,
      state.deposited,
      state.id
    );
    db.prepare('DELETE FROM ore WHERE player_id = ?').run(state.id);
    const insertOre = db.prepare('INSERT INTO ore (player_id, level, color, mined, stock) VALUES (?, ?, ?, ?, ?)');
    for (const level of ORE_LEVELS) {
      for (const color of ALL_COLORS) {
        const key = oreKey(level, color);
        const mined = state.mined[key] ?? 0;
        const stock = state.stock[key] ?? 0;
        if (mined > 0 || stock > 0) insertOre.run(state.id, level, color, mined, stock);
      }
    }
    db.prepare('DELETE FROM structures WHERE player_id = ?').run(state.id);
    const insertStructure = db.prepare('INSERT INTO structures (player_id, structure, level) VALUES (?, ?, ?)');
    for (const structure of STRUCTURES) insertStructure.run(state.id, structure, state.structures[structure]);
    db.prepare('DELETE FROM enhancers WHERE player_id = ?').run(state.id);
    const insertEnhancer = db.prepare('INSERT INTO enhancers (id, player_id, type, level, slot) VALUES (?, ?, ?, ?, ?)');
    for (const e of state.enhancers) insertEnhancer.run(e.id, state.id, e.type, e.level, e.slot);
    db.prepare('DELETE FROM commands WHERE player_id = ?').run(state.id);
    const insertCommand = db.prepare(
      `INSERT INTO commands (id, player_id, kind, color, ore_level, target, progress, reward_contribution, reward_energy, expires_at, accepted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const c of state.commands) {
      insertCommand.run(c.id, state.id, c.kind, c.color, c.oreLevel, c.target, c.progress, c.rewardContribution, c.rewardEnergy, c.expiresAt, c.accepted ? 1 : 0);
    }
    db.prepare('DELETE FROM weapons WHERE player_id = ?').run(state.id);
    const insertWeapon = db.prepare('INSERT INTO weapons (player_id, weapon_id) VALUES (?, ?)');
    for (const weapon of state.weapons) insertWeapon.run(state.id, weapon);
  })();
}

export function createSession(db: Db, token: string, playerId: string, now: number): void {
  db.prepare('INSERT INTO sessions (token, player_id, created_at) VALUES (?, ?, ?)').run(token, playerId, now);
}

export function playerIdByToken(db: Db, token: string): string | null {
  const row = db.prepare('SELECT player_id FROM sessions WHERE token = ?').get(token) as { player_id: string } | undefined;
  return row?.player_id ?? null;
}
```

- [ ] **Step 6: Запустить тесты**

Run: `npm test`
Expected: PASS.

- [ ] **Step 7: Коммит**

```bash
git add apps/server package.json package-lock.json
git commit -m "feat: sqlite schema and player state repository"
```

---

### Task 7: Сервер — авторизация VK, Telegram и режим разработки

**Files:**
- Create: `apps/server/src/auth.ts`, `apps/server/src/config.ts`
- Test: `apps/server/test/auth.test.ts`

**Interfaces:**
- Consumes: `repo` из Task 6.
- Produces:
  - `ServerConfig { tgBotToken; vkAppSecret; desantSecret; secondGameUrl; allowDevAuth }`
  - `configFromEnv(env): ServerConfig`
  - `verifyTelegram(initData, botToken, now): { id; name } | null` — `now` в миллисекундах
  - `verifyVk(params, secret, now): { id; name } | null` — `now` в миллисекундах
  - `authenticate(db, config, payload, now): { token; state; isNew }`

- [ ] **Step 1: Написать падающий тест `apps/server/test/auth.test.ts`**

```ts
import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { authenticate, verifyTelegram, verifyVk } from '../src/auth';
import { configFromEnv, type ServerConfig } from '../src/config';
import { openDb } from '../src/db';

const config: ServerConfig = { tgBotToken: 'bot-token', vkAppSecret: 'vk-secret', desantSecret: 'desant', secondGameUrl: '', allowDevAuth: true };
/** Момент запуска в параметрах тестов (auth_date = vk_ts = 1700000000 с). */
const NOW = 1_700_000_000_000;

function telegramInitData(botToken: string, user: object, authDate = 1700000000): string {
  const fields = new URLSearchParams({ auth_date: String(authDate), query_id: 'q1', user: JSON.stringify(user) });
  const dataCheck = [...fields.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = createHmac('sha256', secret).update(dataCheck).digest('hex');
  fields.set('hash', hash);
  return fields.toString();
}

describe('telegram', () => {
  it('принимает корректную подпись', () => {
    const initData = telegramInitData(config.tgBotToken, { id: 42, first_name: 'Иван', last_name: 'Петров' });
    expect(verifyTelegram(initData, config.tgBotToken, NOW)).toEqual({ id: '42', name: 'Иван Петров' });
  });

  it('отклоняет чужую подпись', () => {
    const initData = telegramInitData('other-token', { id: 42, first_name: 'Иван' });
    expect(verifyTelegram(initData, config.tgBotToken, NOW)).toBeNull();
  });

  it('отклоняет устаревшие параметры запуска', () => {
    const initData = telegramInitData(config.tgBotToken, { id: 42, first_name: 'Иван' });
    expect(verifyTelegram(initData, config.tgBotToken, NOW + 25 * 3600 * 1000)).toBeNull();
  });
});

describe('vk', () => {
  it('принимает корректную подпись', () => {
    const params = new URLSearchParams({ vk_app_id: '51800000', vk_is_app_user: '1', vk_language: 'ru', vk_user_id: '777', vk_ts: '1700000000' });
    const query = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
    const sign = createHmac('sha256', config.vkAppSecret).update(query).digest('base64url');
    params.set('sign', sign);
    expect(verifyVk(params, config.vkAppSecret, NOW)).toEqual({ id: '777', name: 'Игрок 777' });
  });

  it('отклоняет подпись с чужим секретом', () => {
    const params = new URLSearchParams({ vk_app_id: '1', vk_user_id: '5' });
    params.set('sign', createHmac('sha256', 'wrong').update('vk_app_id=1&vk_user_id=5').digest('base64url'));
    expect(verifyVk(params, config.vkAppSecret, NOW)).toBeNull();
  });

  it('отклоняет устаревшие параметры запуска', () => {
    const params = new URLSearchParams({ vk_app_id: '51800000', vk_user_id: '777', vk_ts: '1700000000' });
    const query = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
    params.set('sign', createHmac('sha256', config.vkAppSecret).update(query).digest('base64url'));
    expect(verifyVk(params, config.vkAppSecret, NOW + 25 * 3600 * 1000)).toBeNull();
  });
});

describe('вход', () => {
  it('создаёт игрока при первом входе и выдаёт токен', () => {
    const db = openDb(':memory:');
    const first = authenticate(db, config, { platform: 'dev', devUid: 'dev-1', name: 'Разраб', faction: 'crystal' }, 0);
    expect(first.isNew).toBe(true);
    expect(first.state.faction).toBe('crystal');
    const second = authenticate(db, config, { platform: 'dev', devUid: 'dev-1', name: 'Разраб', faction: 'vortex' }, 0);
    expect(second.isNew).toBe(false);
    expect(second.state.id).toBe(first.state.id);
    expect(second.state.faction).toBe('crystal');
  });

  it('без ALLOW_DEV_AUTH вход разработчика отклоняется', () => {
    const db = openDb(':memory:');
    const locked: ServerConfig = { ...config, allowDevAuth: false };
    expect(() => authenticate(db, locked, { platform: 'dev', devUid: 'dev-1', name: 'Разраб', faction: 'crystal' }, 0)).toThrow('unauthorized');
  });

  it('неизвестная фракция отклоняется', () => {
    const db = openDb(':memory:');
    expect(() => authenticate(db, config, { platform: 'dev', devUid: 'dev-2', name: 'Разраб', faction: 'hacked' as any }, 0)).toThrow('invalid faction');
  });
});

describe('конфигурация', () => {
  it('вход разработчика включается только значением 1', () => {
    expect(configFromEnv({ ALLOW_DEV_AUTH: '1' } as any).allowDevAuth).toBe(true);
    expect(configFromEnv({ ALLOW_DEV_AUTH: 'true' } as any).allowDevAuth).toBe(false);
    expect(configFromEnv({} as any).allowDevAuth).toBe(false);
  });
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `npm test`
Expected: FAIL — модуль `../src/auth` не найден.

- [ ] **Step 3: Написать `apps/server/src/config.ts` и `apps/server/src/auth.ts`**

```ts
// apps/server/src/config.ts
export interface ServerConfig {
  tgBotToken: string;
  vkAppSecret: string;
  desantSecret: string;
  secondGameUrl: string;
  /** Вход без подписи платформы (platform: 'dev') — только для локальной разработки. */
  allowDevAuth: boolean;
}

export function configFromEnv(env: NodeJS.ProcessEnv): ServerConfig {
  return {
    tgBotToken: env.TG_BOT_TOKEN ?? '',
    vkAppSecret: env.VK_APP_SECRET ?? '',
    desantSecret: env.DESANT_SECRET ?? '',
    secondGameUrl: env.SECOND_GAME_URL ?? '',
    allowDevAuth: env.ALLOW_DEV_AUTH === '1'
  };
}

/** Сколько живут параметры запуска: старые подписи не принимаются, чтобы перехваченную ссылку нельзя было переиграть. */
export const AUTH_MAX_AGE_MS = 24 * 3600 * 1000;
```

```ts
// apps/server/src/auth.ts
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { FACTIONS, type FactionId, type PlayerState } from '@novus/shared';
import { AUTH_MAX_AGE_MS, type ServerConfig } from './config';
import type { Db } from './db';
import { createPlayer, createSession, findPlayerId, load, newId } from './repo';

export interface AuthPayload {
  platform: 'tg' | 'vk' | 'dev';
  initData?: string;
  vkParams?: string;
  devUid?: string;
  name?: string;
  faction?: FactionId;
}

export interface Identity {
  id: string;
  name: string;
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function verifyTelegram(initData: string, botToken: string, now: number): Identity | null {
  if (!botToken) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;
  params.delete('hash');
  const dataCheck = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expected = createHmac('sha256', secret).update(dataCheck).digest('hex');
  if (!safeEqual(hash, expected)) return null;
  // Параметры запуска живут сутки: перехваченную ссылку нельзя переиграть бесконечно.
  const authDate = Number(params.get('auth_date'));
  if (!Number.isFinite(authDate) || now - authDate * 1000 > AUTH_MAX_AGE_MS) return null;
  const user = params.get('user');
  if (!user) return null;
  let parsed: { id?: number | string; first_name?: string; last_name?: string } | null;
  try {
    parsed = JSON.parse(user);
  } catch {
    return null;
  }
  if (!parsed || (typeof parsed.id !== 'number' && typeof parsed.id !== 'string')) return null;
  const name = [parsed.first_name, parsed.last_name].filter(Boolean).join(' ').trim();
  return { id: String(parsed.id), name: name || `Игрок ${parsed.id}` };
}

export function verifyVk(params: URLSearchParams, secret: string, now: number): Identity | null {
  if (!secret) return null;
  const sign = params.get('sign');
  const userId = params.get('vk_user_id');
  if (!sign || !userId) return null;
  // VK подписывает только параметры, начинающиеся с vk_.
  const query = [...params.entries()]
    .filter(([key]) => key !== 'sign' && key.startsWith('vk_'))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join('&');
  const expected = createHmac('sha256', secret).update(query).digest('base64url');
  if (!safeEqual(sign, expected)) return null;
  const ts = Number(params.get('vk_ts'));
  if (!Number.isFinite(ts) || now - ts * 1000 > AUTH_MAX_AGE_MS) return null;
  return { id: userId, name: `Игрок ${userId}` };
}

export function authenticate(
  db: Db,
  config: ServerConfig,
  payload: AuthPayload,
  now: number
): { token: string; state: PlayerState; isNew: boolean } {
  let identity: Identity | null = null;
  if (payload.platform === 'tg') identity = payload.initData ? verifyTelegram(payload.initData, config.tgBotToken, now) : null;
  else if (payload.platform === 'vk') identity = payload.vkParams ? verifyVk(new URLSearchParams(payload.vkParams), config.vkAppSecret, now) : null;
  else if (payload.platform === 'dev' && config.allowDevAuth && payload.devUid) {
    identity = { id: payload.devUid, name: payload.name?.trim() || 'Старатель' };
  }
  if (!identity) throw new Error('unauthorized');

  const platform = payload.platform;
  let playerId = findPlayerId(db, platform, identity.id);
  let isNew = false;
  if (!playerId) {
    const faction = payload.faction;
    if (!faction) throw new Error('faction required');
    if (!FACTIONS.includes(faction)) throw new Error('invalid faction');
    playerId = newId();
    createPlayer(db, playerId, platform, identity.id, identity.name, faction, now);
    isNew = true;
  }
  const token = randomBytes(32).toString('hex');
  createSession(db, token, playerId, now);
  return { token, state: load(db, playerId), isNew };
}
```

- [ ] **Step 4: Запустить тесты**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add apps/server
git commit -m "feat: vk, telegram and dev authentication"
```
---

### Task 8: Сервер — приложение, /api/state и /api/mine

**Files:**
- Create: `apps/server/src/app.ts`, `apps/server/src/actions.ts`, `apps/server/src/limiter.ts`, `apps/server/src/index.ts`
- Test: `apps/server/test/mine.test.ts`

**Interfaces:**
- Consumes: `repo` (Task 6), `authenticate` (Task 7), симулятор (Tasks 2–5).
- Produces:
  - `createApp(ctx: AppContext): express.Express`
  - `AppContext { db; config; rng; now; hub; limiter }`
  - `Hub { broadcast(message): void; add(token, socket): void }`
  - `TokenBucket.take(key, requested, now): number`
  - `settle(state, now, rng): PlayerState` — авто-тапы, истечение приказов, прогресс, ожидающий бур
  - HTTP: `POST /api/auth`, `GET /api/state`, `POST /api/mine`

- [ ] **Step 1: Написать падающий тест `apps/server/test/mine.test.ts`**

```ts
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { mulberry32 } from '@novus/shared';
import { createApp } from '../src/app';
import { openDb } from '../src/db';
import { TokenBucket } from '../src/limiter';
import { load, playerIdByToken, save } from '../src/repo';

function setup() {
  const db = openDb(':memory:');
  let clock = 0;
  const app = createApp({
    db,
    config: { tgBotToken: '', vkAppSecret: '', desantSecret: 's', secondGameUrl: '', allowDevAuth: true },
    rng: mulberry32(123),
    now: () => clock,
    hub: { broadcast() {}, add() {} },
    limiter: new TokenBucket(20)
  });
  return { app, db, tick: (ms: number) => { clock += ms; } };
}

async function login(app: any) {
  const res = await request(app).post('/api/auth').send({ platform: 'dev', devUid: 'dev-1', name: 'Тест', faction: 'crystal' });
  expect(res.status).toBe(200);
  return res.body.token as string;
}

describe('вход и состояние', () => {
  it('без токена /api/state отвечает 401', async () => {
    const { app } = setup();
    expect((await request(app).get('/api/state')).status).toBe(401);
  });

  it('после входа отдаёт состояние игрока', async () => {
    const { app } = setup();
    const token = await login(app);
    const res = await request(app).get('/api/state').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.player.faction).toBe('crystal');
    expect(res.body.player.structures.storage).toBe(1);
  });

  it('первый вход без фракции отклоняется', async () => {
    const { app } = setup();
    const res = await request(app).post('/api/auth').send({ platform: 'dev', devUid: 'new', name: 'Тест' });
    expect(res.status).toBe(400);
  });
});

describe('добыча', () => {
  it('пачка тапов возвращает добычу и пополняет хранилище', async () => {
    const { app } = setup();
    const token = await login(app);
    const res = await request(app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 10 });
    expect(res.status).toBe(200);
    expect(res.body.drops.length).toBeGreaterThanOrEqual(10);
    expect(res.body.accepted).toBe(10);
    const total = Object.values(res.body.player.stock as Record<string, number>).reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThanOrEqual(10);
  });

  it('больше 20 тапов в секунду отклоняется', async () => {
    const { app } = setup();
    const token = await login(app);
    const res = await request(app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 30 });
    expect(res.status).toBe(429);
  });

  it('ручные тапы продвигают принятый приказ', async () => {
    const { app, db, tick } = setup();
    const token = await login(app);
    const state = load(db, playerIdByToken(db, token)!);
    save(db, {
      ...state,
      commands: [
        { id: 'c1', kind: 'mine', color: 'red', oreLevel: 1, target: 5, progress: 0, rewardContribution: 5, rewardEnergy: 100, expiresAt: 1_000_000, accepted: true }
      ]
    });
    await request(app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 20 });
    tick(1000);
    const res = await request(app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 20 });
    expect(res.status).toBe(200);
    const command = res.body.player.commands.find((c: { id: string }) => c.id === 'c1');
    // 40 тапов руды +1 разных цветов: красной руды +1 точно больше нуля, приказ считает только её.
    expect(command.progress).toBeGreaterThan(0);
  });

  it('после секунды ожидания лимит восстанавливается', async () => {
    const { app, tick } = setup();
    const token = await login(app);
    await request(app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 20 });
    tick(1000);
    const res = await request(app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 20 });
    expect(res.status).toBe(200);
  });
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `npm test`
Expected: FAIL — модуль `../src/app` не найден.

- [ ] **Step 3: Написать `apps/server/src/limiter.ts`**

```ts
export class TokenBucket {
  private readonly buckets = new Map<string, { tokens: number; at: number }>();

  constructor(private readonly ratePerSecond: number) {}

  /** Сколько тапов можно принять сейчас. Если меньше запрошенного — запрос отклоняется. */
  take(key: string, requested: number, now: number): number {
    const current = this.buckets.get(key) ?? { tokens: this.ratePerSecond, at: now };
    const refilled = Math.min(this.ratePerSecond, current.tokens + ((now - current.at) / 1000) * this.ratePerSecond);
    const available = Math.floor(refilled);
    if (requested > available) {
      this.buckets.set(key, { tokens: refilled, at: now });
      return available;
    }
    this.buckets.set(key, { tokens: refilled - requested, at: now });
    return requested;
  }
}
```

- [ ] **Step 4: Написать `apps/server/src/actions.ts`**

```ts
import { applyAutoTaps, expireCommands, syncPendingDrill, trackProgress, type PlayerState, type Rng } from '@novus/shared';

/** Приводит состояние к текущему моменту: энергия, авто-тапы, истёкшие приказы, ожидающий бур. */
export function settle(state: PlayerState, now: number, rng: Rng): PlayerState {
  const auto = applyAutoTaps(state, now, rng);
  const expired = expireCommands(auto.state, now);
  return syncPendingDrill(trackProgress(state, expired));
}
```

- [ ] **Step 5: Написать `apps/server/src/app.ts`**

```ts
import express, { type Request, type Response } from 'express';
import { MAX_TAP_BATCH, applyTap, rollTap, syncPendingDrill, trackProgress, type PlayerState, type Rng, type TapDrop } from '@novus/shared';
import { settle } from './actions';
import { authenticate, type AuthPayload } from './auth';
import type { ServerConfig } from './config';
import type { Db } from './db';
import { TokenBucket } from './limiter';
import { load, playerIdByToken, save } from './repo';

export interface Hub {
  broadcast(message: object): void;
  add(token: string, socket: unknown): void;
}

export interface AppContext {
  db: Db;
  config: ServerConfig;
  rng: Rng;
  now: () => number;
  hub: Hub;
  limiter: TokenBucket;
}

export function createApp(ctx: AppContext): express.Express {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.post('/api/auth', (req: Request, res: Response) => {
    try {
      const result = authenticate(ctx.db, ctx.config, req.body as AuthPayload, ctx.now());
      res.json({ token: result.token, player: result.state, isNew: result.isNew });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'error';
      res.status(message === 'faction required' || message === 'invalid faction' ? 400 : 401).json({ error: message });
    }
  });

  app.use('/api', (req: Request, res: Response, next) => {
    const header = req.header('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    const playerId = token ? playerIdByToken(ctx.db, token) : null;
    if (!playerId) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
    (req as any).playerId = playerId;
    (req as any).token = token;
    next();
  });

  app.get('/api/state', (req: Request, res: Response) => {
    const state = settle(load(ctx.db, (req as any).playerId), ctx.now(), ctx.rng);
    save(ctx.db, state);
    res.json({ player: state, serverTime: ctx.now() });
  });

  app.post('/api/mine', (req: Request, res: Response) => {
    const playerId = (req as any).playerId as string;
    const now = ctx.now();
    const requested = Math.floor(Number(req.body?.taps ?? 0));
    if (!Number.isFinite(requested) || requested <= 0 || requested > MAX_TAP_BATCH) {
      res.status(400).json({ error: 'bad taps' });
      return;
    }
    let state = settle(load(ctx.db, playerId), now, ctx.rng);
    const allowed = ctx.limiter.take(playerId, requested, now);
    if (allowed < requested) {
      save(ctx.db, state);
      res.status(429).json({ error: 'rate limit', allowed });
      return;
    }
    const beforeTaps = state;
    const drops: TapDrop[] = [];
    for (let i = 0; i < allowed; i++) {
      const result = rollTap(state, ctx.rng);
      state = applyTap(state, result);
      drops.push(result.base);
      if (result.rare) drops.push(result.rare);
    }
    // Ручные тапы тоже продвигают принятые приказы: прирост считается от состояния до тапов.
    state = syncPendingDrill(trackProgress(beforeTaps, state));
    save(ctx.db, state);
    res.json({ player: state, drops, accepted: allowed });
  });

  return app;
}
```

- [ ] **Step 6: Написать `apps/server/src/index.ts`**

```ts
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { TAP_RATE_LIMIT, mulberry32 } from '@novus/shared';
import { createApp, type AppContext } from './app';
import { configFromEnv } from './config';
import { openDb } from './db';
import { TokenBucket } from './limiter';

const dbPath = process.env.DB_PATH ?? 'data/novus.sqlite';
mkdirSync(dirname(dbPath), { recursive: true });

const ctx: AppContext = {
  db: openDb(dbPath),
  config: configFromEnv(process.env),
  rng: mulberry32(Date.now()),
  now: () => Date.now(),
  hub: { broadcast() {}, add() {} },
  limiter: new TokenBucket(TAP_RATE_LIMIT)
};

const app = createApp(ctx);
const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => console.log(`novus server on :${port}`));
```

- [ ] **Step 7: Запустить тесты**

Run: `npm test`
Expected: PASS.

- [ ] **Step 8: Коммит**

```bash
git add apps/server
git commit -m "feat: express app with auth, state and mining endpoints"
```

---

### Task 9: Сервер — база, телепорт, переработка, усилители, приказы

**Files:**
- Create: `apps/server/src/chipwar.ts`
- Modify: `apps/server/src/app.ts`
- Test: `apps/server/test/base.test.ts`

**Interfaces:**
- Consumes: всё из Tasks 3–5 и 8.
- Produces:
  - `isDepositWindow(now): boolean`, `nextChipWarAt(from): number`
  - `act(req, res, apply)` — общий обработчик действий
  - маршруты `POST /api/upgrade`, `POST /api/teleport/send`, `POST /api/teleport/receive-drill`, `POST /api/process`, `POST /api/merge`, `POST /api/equip`, `POST /api/unequip`, `GET /api/commands`, `POST /api/commands/accept`, `POST /api/commands/claim`, `POST /api/autotap`, `POST /api/buy-weapon`

- [ ] **Step 1: Написать падающий тест `apps/server/test/base.test.ts`**

```ts
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { mulberry32, oreKey, type PlayerState } from '@novus/shared';
import { createApp } from '../src/app';
import { openDb } from '../src/db';
import { TokenBucket } from '../src/limiter';
import { load, save } from '../src/repo';

function setup() {
  const db = openDb(':memory:');
  let clock = 0;
  const app = createApp({
    db,
    config: { tgBotToken: '', vkAppSecret: '', desantSecret: 's', secondGameUrl: '', allowDevAuth: true },
    rng: mulberry32(5),
    now: () => clock,
    hub: { broadcast() {}, add() {} },
    limiter: new TokenBucket(20)
  });
  return { app, db, tick: (ms: number) => { clock += ms; } };
}

async function login(app: any, db: any, patch: Partial<PlayerState> = {}) {
  const res = await request(app).post('/api/auth').send({ platform: 'dev', devUid: 'dev-1', name: 'Тест', faction: 'crystal' });
  const player = load(db, res.body.player.id);
  save(db, { ...player, ...patch });
  return res.body.token as string;
}

describe('база и телепорт', () => {
  it('прокачка хранилища списывает чёрную руду', async () => {
    const { app, db } = setup();
    const token = await login(app, db, { stock: { [oreKey(1, 'black')]: 120 } });
    const res = await request(app).post('/api/upgrade').set('Authorization', `Bearer ${token}`).send({ structure: 'storage' });
    expect(res.status).toBe(200);
    expect(res.body.player.structures.storage).toBe(2);
  });

  it('без руды прокачка отвечает 400', async () => {
    const { app, db } = setup();
    const token = await login(app, db);
    const res = await request(app).post('/api/upgrade').set('Authorization', `Bearer ${token}`).send({ structure: 'storage' });
    expect(res.status).toBe(400);
  });

  it('приём бура работает за энергию', async () => {
    const { app, db } = setup();
    const token = await login(app, db, { pendingDrill: 1, energy: 150 });
    const res = await request(app).post('/api/teleport/receive-drill').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.player.drill).toBe(1);
  });

  it('отправка руды вне окна ЧВ отвечает 403', async () => {
    const { app, db } = setup();
    const token = await login(app, db, { stock: { [oreKey(1, 'red')]: 100 }, energy: 500 });
    const res = await request(app).post('/api/teleport/send').set('Authorization', `Bearer ${token}`).send({ amount: 100 });
    expect(res.status).toBe(403);
  });

  it('авто-тап выключается и включается', async () => {
    const { app, db } = setup();
    const token = await login(app, db);
    const off = await request(app).post('/api/autotap').set('Authorization', `Bearer ${token}`).send({ on: false });
    expect(off.body.player.autoTap).toBe(false);
  });
});

describe('усилители и приказы', () => {
  it('переработка списывает руду и иногда даёт усилитель', async () => {
    const { app, db } = setup();
    const token = await login(app, db, { stock: { [oreKey(1, 'red')]: 500 } });
    let made = 0;
    for (let i = 0; i < 20; i++) {
      const res = await request(app).post('/api/process').set('Authorization', `Bearer ${token}`).send({ level: 1, color: 'red' });
      expect(res.status).toBe(200);
      if (res.body.enhancer) made++;
    }
    expect(made).toBeGreaterThan(0);
  });

  it('приказ принимается, выполняется и награда выдаётся', async () => {
    const { app, db } = setup();
    const token = await login(app, db, {
      energy: 100,
      commands: [
        { id: 'c1', kind: 'process', color: null, oreLevel: null, target: 20, progress: 0, rewardContribution: 5, rewardEnergy: 100, expiresAt: 10_000_000, accepted: false }
      ],
      stock: { [oreKey(1, 'red')]: 100 }
    });
    const accepted = await request(app).post('/api/commands/accept').set('Authorization', `Bearer ${token}`).send({ id: 'c1' });
    expect(accepted.status).toBe(200);
    await request(app).post('/api/process').set('Authorization', `Bearer ${token}`).send({ level: 1, color: 'red' });
    await request(app).post('/api/process').set('Authorization', `Bearer ${token}`).send({ level: 1, color: 'red' });
    const claimed = await request(app).post('/api/commands/claim').set('Authorization', `Bearer ${token}`).send({ id: 'c1' });
    expect(claimed.status).toBe(200);
    expect(claimed.body.player.contribution).toBe(5);
    expect(claimed.body.player.commands).toHaveLength(0);
  });

  it('покупка оружия списывает вклад', async () => {
    const { app, db } = setup();
    const token = await login(app, db, { contribution: 150 });
    const res = await request(app).post('/api/buy-weapon').set('Authorization', `Bearer ${token}`).send({ weaponId: 'crystal-cutter' });
    expect(res.status).toBe(200);
    expect(res.body.player.weapons).toContain('crystal-cutter');
    expect(res.body.player.contribution).toBe(50);
  });

  it('чужое оружие купить нельзя', async () => {
    const { app, db } = setup();
    const token = await login(app, db, { contribution: 1000 });
    const res = await request(app).post('/api/buy-weapon').set('Authorization', `Bearer ${token}`).send({ weaponId: 'vortex-blade' });
    expect(res.status).toBe(400);
  });
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `npm test`
Expected: FAIL — маршруты отвечают 404.

- [ ] **Step 3: Создать `apps/server/src/chipwar.ts`**

```ts
import { CHIPWAR_HOUR_UTC, CHIPWAR_MINUTE_UTC, DEPOSIT_WINDOW_MS } from '@novus/shared';

/** Момент ближайшей ЧВ после `from`. */
export function nextChipWarAt(from: number): number {
  const date = new Date(from);
  const candidate = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), CHIPWAR_HOUR_UTC, CHIPWAR_MINUTE_UTC, 0, 0);
  return candidate > from ? candidate : candidate + 24 * 3600 * 1000;
}

/** Окно сдачи открыто за 3 часа до ЧВ. */
export function isDepositWindow(now: number): boolean {
  const next = nextChipWarAt(now);
  return now >= next - DEPOSIT_WINDOW_MS && now < next;
}
```

- [ ] **Step 4: Добавить в `apps/server/src/app.ts` обработчик действий и маршруты**

Добавить импорты в начало файла:

```ts
import {
  ALL_COLORS,
  MAX_TAP_BATCH,
  ORE_LEVELS,
  STRUCTURES,
  WEAPONS,
  acceptCommand,
  applyTap,
  claimCommand,
  commandIntervalMs,
  commandSlots,
  equipEnhancer,
  generateCommand,
  mergeEnhancers,
  processOre,
  receiveDrill,
  rollTap,
  sendOre,
  setAutoTap,
  syncPendingDrill,
  trackProgress,
  unequipEnhancer,
  upgradeStructure,
  type OreColor,
  type OreLevel,
  type PlayerState,
  type Rng,
  type StructureId,
  type TapDrop
} from '@novus/shared';
import { isDepositWindow, nextChipWarAt } from './chipwar';
import { newId } from './repo';
```

Добавить перед `return app;`:

```ts
  /** Общий обработчик: загрузить, привести к текущему моменту, применить действие, сохранить. */
  function act(
    req: Request,
    res: Response,
    apply: (state: PlayerState, body: any, now: number) => PlayerState | { state: PlayerState; data: object } | null
  ): void {
    const playerId = (req as any).playerId as string;
    const now = ctx.now();
    const before = settle(load(ctx.db, playerId), now, ctx.rng);
    const result = apply(before, req.body ?? {}, now);
    if (!result) {
      save(ctx.db, before);
      res.status(400).json({ error: 'invalid action' });
      return;
    }
    const isWrapped = typeof result === 'object' && 'state' in result;
    const state = isWrapped ? (result as { state: PlayerState }).state : (result as PlayerState);
    const data = isWrapped ? (result as { data: object }).data : {};
    // Действие тоже продвигает принятые приказы: прирост считается от состояния до действия.
    const tracked = syncPendingDrill(trackProgress(before, state));
    save(ctx.db, tracked);
    res.json({ player: tracked, ...data });
  }

  app.post('/api/upgrade', (req, res) =>
    act(req, res, (state, body) => {
      if (!STRUCTURES.includes(body.structure as StructureId)) return null;
      return upgradeStructure(state, body.structure as StructureId);
    })
  );

  app.post('/api/teleport/send', (req, res) => {
    if (!isDepositWindow(ctx.now())) {
      res.status(403).json({ error: 'deposit window closed' });
      return;
    }
    act(req, res, (state, body, now) => sendOre(state, Number(body.amount ?? 0), now));
  });

  app.post('/api/teleport/receive-drill', (req, res) => act(req, res, (state, _body, now) => receiveDrill(state, now)));

  app.post('/api/process', (req, res) =>
    act(req, res, (state, body) => {
      const level = Number(body.level);
      const color = body.color as OreColor;
      if (!ORE_LEVELS.includes(level as OreLevel) || !ALL_COLORS.includes(color)) return null;
      const result = processOre(state, level as OreLevel, color, ctx.rng, newId);
      return { state: result.state, data: { enhancer: result.enhancer } };
    })
  );

  app.post('/api/merge', (req, res) => act(req, res, (state, body) => mergeEnhancers(state, String(body.a), String(body.b))));
  app.post('/api/equip', (req, res) =>
    act(req, res, (state, body) => {
      const slot = Number(body.slot);
      if (!Number.isInteger(slot)) return null;
      return equipEnhancer(state, slot, String(body.id));
    })
  );
  app.post('/api/unequip', (req, res) => act(req, res, (state, body) => unequipEnhancer(state, String(body.id))));
  app.post('/api/autotap', (req, res) => act(req, res, (state, body) => setAutoTap(state, Boolean(body.on))));

  app.get('/api/commands', (req, res) => {
    const playerId = (req as any).playerId as string;
    const now = ctx.now();
    let state = settle(load(ctx.db, playerId), now, ctx.rng);
    if (state.commands.length < commandSlots(state) && now - state.lastCommandAt >= commandIntervalMs(state)) {
      state = { ...state, lastCommandAt: now, commands: [...state.commands, generateCommand(state, ctx.rng, now, newId)] };
    }
    save(ctx.db, state);
    res.json({ player: state, commands: state.commands, slots: commandSlots(state) });
  });

  app.post('/api/commands/accept', (req, res) => act(req, res, (state, body, now) => acceptCommand(state, String(body.id), now)));
  app.post('/api/commands/claim', (req, res) => act(req, res, (state, body) => claimCommand(state, String(body.id))));

  app.post('/api/buy-weapon', (req, res) =>
    act(req, res, (state, body) => {
      const weapon = WEAPONS.find((w) => w.id === body.weaponId && w.faction === state.faction);
      if (!weapon) return null;
      if (state.weapons.includes(weapon.id) || state.contribution < weapon.cost) return null;
      return { ...state, weapons: [...state.weapons, weapon.id], contribution: state.contribution - weapon.cost };
    })
  );
```

- [ ] **Step 5: Запустить тесты**

Run: `npm test`
Expected: PASS.

- [ ] **Step 6: Коммит**

```bash
git add apps/server
git commit -m "feat: base, teleport, processing, enhancers, commands and weapons endpoints"
```

---

### Task 10: Сервер — фракции, ЧВ, сезон, жетон десанта, WebSocket

**Files:**
- Create: `apps/server/src/factions.ts`, `apps/server/src/season.ts`, `apps/server/src/desant.ts`, `apps/server/src/ws.ts`
- Modify: `apps/server/src/db.ts`, `apps/server/src/app.ts`, `apps/server/src/index.ts`
- Test: `apps/server/test/season.test.ts`

**Interfaces:**
- Consumes: `chipwar.ts` (Task 9), `repo`, `AppContext`.
- Produces:
  - `addToPot(db, faction, units): void`, `read(db): FactionRow[]`
  - `start(db, now)`, `readSeason(db)`, `ranking(db): RankRow[]`, `runChipWar(db, now)`, `checkFinal(db, now)`
  - `makeDesantToken(player, rank, season, secret, now): string`, `verifyDesantToken(token, secret): DesantPayload | null`
  - `createHub(server): Hub`
  - HTTP: `GET /api/faction`, `GET /api/season`, `GET /api/desant`

- [ ] **Step 1: Написать падающий тест `apps/server/test/season.test.ts`**

```ts
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { SEASON_DRILL5_TARGET, SEASON_MAX_DAYS, createPlayerState, mulberry32, oreKey } from '@novus/shared';
import { createApp } from '../src/app';
import { nextChipWarAt } from '../src/chipwar';
import { makeDesantToken, verifyDesantToken } from '../src/desant';
import { openDb } from '../src/db';
import { addToPot, read } from '../src/factions';
import { TokenBucket } from '../src/limiter';
import { load, save } from '../src/repo';
import { checkFinal, ranking, readSeason, runChipWar, start } from '../src/season';

const DAY = 24 * 3600 * 1000;

function setup(desantSecret = 'secret') {
  const db = openDb(':memory:');
  let clock = Date.UTC(2026, 0, 1, 12, 0, 0);
  const app = createApp({
    db,
    config: { tgBotToken: '', vkAppSecret: '', desantSecret, secondGameUrl: '', allowDevAuth: true },
    rng: mulberry32(5),
    now: () => clock,
    hub: { broadcast() {}, add() {} },
    limiter: new TokenBucket(20)
  });
  return { app, db, setClock: (ms: number) => { clock = ms; }, clock: () => clock };
}

describe('чип-война и сезон', () => {
  it('до первой ЧВ котёл не переносится, сезон не начат и мест нет', () => {
    const { db, clock } = setup();
    start(db, clock());
    addToPot(db, 'crystal', 100);
    expect(runChipWar(db, clock()).ran).toBe(false);
    expect(read(db).find((f) => f.id === 'crystal')?.pot).toBe(100);
    expect(readSeason(db).state).toBe('pending');
    expect(readSeason(db).startedAt).toBeNull();
    expect(ranking(db)).toEqual([]);
  });

  it('первая ЧВ начинает сезон, переносит котёл в зачёт и обнуляет котёл', () => {
    const { db, clock, setClock } = setup();
    start(db, clock());
    addToPot(db, 'crystal', 500);
    addToPot(db, 'vortex', 200);
    const first = nextChipWarAt(clock());
    setClock(first);
    const result = runChipWar(db, clock());
    expect(result.ran).toBe(true);
    expect(readSeason(db).state).toBe('active');
    expect(readSeason(db).startedAt).toBe(first);
    expect(read(db).find((f) => f.id === 'crystal')?.seasonScore).toBe(500);
    expect(read(db).find((f) => f.id === 'crystal')?.pot).toBe(0);
  });

  it('повторный запуск в тот же день ничего не делает', () => {
    const { db, clock, setClock } = setup();
    start(db, clock());
    addToPot(db, 'crystal', 100);
    setClock(nextChipWarAt(clock()));
    runChipWar(db, clock());
    expect(runChipWar(db, clock()).ran).toBe(false);
  });

  it('рейтинг расставляет места и множители', () => {
    const { db, clock, setClock } = setup();
    start(db, clock());
    addToPot(db, 'shadow', 900);
    addToPot(db, 'crystal', 500);
    addToPot(db, 'vortex', 100);
    setClock(nextChipWarAt(clock()));
    runChipWar(db, clock());
    const table = ranking(db);
    expect(table.map((r) => [r.faction, r.place, r.multiplier])).toEqual([
      ['shadow', 1, 1.5],
      ['crystal', 2, 1.2],
      ['vortex', 3, 1.0]
    ]);
  });

  it('при равном зачёте выше место у фракции с большим числом игроков с буром 5', () => {
    const { db, clock, setClock } = setup();
    start(db, clock());
    addToPot(db, 'crystal', 10);
    setClock(nextChipWarAt(clock()));
    runChipWar(db, clock());
    db.prepare('UPDATE factions SET season_score = 500, drill5_count = 1, score_reached_at = 1000').run();
    db.prepare('UPDATE factions SET drill5_count = 2 WHERE id = ?').run('vortex');
    expect(ranking(db).map((r) => r.faction)).toEqual(['vortex', 'crystal', 'shadow']);
  });

  it('при равном зачёте и числе игроков с буром 5 выше место у достигшей зачёта раньше', () => {
    const { db, clock, setClock } = setup();
    start(db, clock());
    addToPot(db, 'crystal', 10);
    setClock(nextChipWarAt(clock()));
    runChipWar(db, clock());
    db.prepare('UPDATE factions SET season_score = 500, drill5_count = 2, score_reached_at = 2000').run();
    db.prepare('UPDATE factions SET score_reached_at = 1000 WHERE id = ?').run('shadow');
    // Ожидаемый порядок не совпадает с порядком вставки: иначе тест прошёл бы и без тай-брейка.
    expect(ranking(db).map((r) => r.faction)).toEqual(['shadow', 'crystal', 'vortex']);
  });

  it('предохранитель считает 60 суток от первой ЧВ', () => {
    const { db, clock, setClock } = setup();
    start(db, clock());
    const first = nextChipWarAt(clock());
    setClock(first);
    runChipWar(db, clock());
    setClock(first + SEASON_MAX_DAYS * DAY - 60_000);
    expect(checkFinal(db, clock()).ended).toBe(false);
    expect(readSeason(db).state).toBe('active');
    setClock(first + SEASON_MAX_DAYS * DAY);
    expect(checkFinal(db, clock()).ended).toBe(true);
    expect(readSeason(db).state).toBe('ended');
    expect(readSeason(db).endedAt).toBe(first + SEASON_MAX_DAYS * DAY);
    expect(runChipWar(db, clock() + DAY).ran).toBe(false);
  });

  it('сезон закрывается, когда все фракции набрали порог игроков с буром 5', () => {
    const { db, clock, setClock } = setup();
    start(db, clock());
    setClock(nextChipWarAt(clock()));
    runChipWar(db, clock());
    db.prepare('UPDATE factions SET drill5_count = ?').run(SEASON_DRILL5_TARGET);
    expect(checkFinal(db, clock()).ended).toBe(true);
    expect(readSeason(db).state).toBe('ended');
    expect(readSeason(db).endedAt).toBe(clock());
  });

  it('checkFinal не закрывает сезон, который ещё не начался', () => {
    const { db, clock } = setup();
    start(db, clock());
    db.prepare('UPDATE factions SET drill5_count = ?').run(SEASON_DRILL5_TARGET);
    expect(checkFinal(db, clock()).ended).toBe(false);
    expect(readSeason(db).state).toBe('pending');
  });
});

describe('жетон десанта', () => {
  it('подписывается и проверяется', () => {
    const state = createPlayerState('p1', 'Тест', 'crystal', 0);
    const token = makeDesantToken(state, { place: 2, multiplier: 1.2, score: 500 }, { id: 77, final: false }, 'secret', 1000);
    const parsed = verifyDesantToken(token, 'secret')!;
    expect(parsed.faction).toBe('crystal');
    expect(parsed.place).toBe(2);
    expect(parsed.multiplier).toBe(1.2);
    expect(parsed.season).toBe(77);
    expect(parsed.final).toBe(false);
    expect(verifyDesantToken(token, 'other')).toBeNull();
  });
});

describe('маршруты', () => {
  it('до первой ЧВ мест нет и жетон не выдаётся', async () => {
    const { app, db, clock } = setup();
    start(db, clock());
    const auth = await request(app).post('/api/auth').send({ platform: 'dev', devUid: 'd1', name: 'Тест', faction: 'vortex' });
    const token = auth.body.token as string;
    const season = await request(app).get('/api/season').set('Authorization', `Bearer ${token}`);
    expect(season.body.season.state).toBe('pending');
    expect(season.body.ranking).toEqual([]);
    const desant = await request(app).get('/api/desant').set('Authorization', `Bearer ${token}`);
    expect(desant.status).toBe(409);
    expect(desant.body.error).toBe('season not started');
    expect(typeof desant.body.nextChipWarAt).toBe('number');
  });

  it('после первой ЧВ отдаёт фракцию, сезон и жетон', async () => {
    const { app, db, clock, setClock } = setup();
    start(db, clock());
    addToPot(db, 'vortex', 300);
    const auth = await request(app).post('/api/auth').send({ platform: 'dev', devUid: 'd1', name: 'Тест', faction: 'vortex' });
    const token = auth.body.token as string;
    setClock(nextChipWarAt(clock()));
    runChipWar(db, clock());
    const faction = await request(app).get('/api/faction').set('Authorization', `Bearer ${token}`);
    expect(faction.status).toBe(200);
    expect(faction.body.factions).toHaveLength(3);
    expect(faction.body.ranking).toHaveLength(3);
    const season = await request(app).get('/api/season').set('Authorization', `Bearer ${token}`);
    expect(season.body.season.state).toBe('active');
    expect(season.body.ranking).toHaveLength(3);
    const desant = await request(app).get('/api/desant').set('Authorization', `Bearer ${token}`);
    expect(desant.status).toBe(200);
    expect(typeof desant.body.token).toBe('string');
    expect(desant.body.place).toBe(1);
    expect(desant.body.final).toBe(false);
    expect(verifyDesantToken(desant.body.token, 'secret')?.season).toBe(readSeason(db).startedAt);
  });

  it('без настроенного секрета жетон не выдаётся', async () => {
    const { app, db, clock } = setup('');
    start(db, clock());
    const auth = await request(app).post('/api/auth').send({ platform: 'dev', devUid: 'd1', name: 'Тест', faction: 'vortex' });
    const desant = await request(app).get('/api/desant').set('Authorization', `Bearer ${auth.body.token}`);
    expect(desant.status).toBe(503);
  });

  it('отправка руды в окно ЧВ пополняет котёл фракции', async () => {
    const { app, db, clock, setClock } = setup();
    start(db, clock());
    const auth = await request(app).post('/api/auth').send({ platform: 'dev', devUid: 'd1', name: 'Тест', faction: 'vortex' });
    const player = load(db, auth.body.player.id);
    save(db, { ...player, stock: { [oreKey(1, 'red')]: 100 }, energy: 1000 });
    setClock(nextChipWarAt(clock()) - 60_000);
    const res = await request(app).post('/api/teleport/send').set('Authorization', `Bearer ${auth.body.token}`).send({ amount: 100 });
    expect(res.status).toBe(200);
    expect(read(db).find((f) => f.id === 'vortex')?.pot).toBe(100);
  });
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `npm test`
Expected: FAIL — модули `../src/factions`, `../src/season`, `../src/desant` не найдены.

- [ ] **Step 3: Написать `apps/server/src/factions.ts`**

```ts
import type { FactionId } from '@novus/shared';
import type { Db } from './db';

export interface FactionRow {
  id: FactionId;
  pot: number;
  seasonScore: number;
  drill5Count: number;
  scoreReachedAt: number;
}

export function read(db: Db): FactionRow[] {
  return (db.prepare('SELECT * FROM factions').all() as any[]).map((row) => ({
    id: row.id,
    pot: row.pot,
    seasonScore: row.season_score,
    drill5Count: row.drill5_count,
    scoreReachedAt: row.score_reached_at
  }));
}

export function addToPot(db: Db, faction: FactionId, units: number): void {
  db.prepare('UPDATE factions SET pot = pot + ? WHERE id = ?').run(units, faction);
}
```

- [ ] **Step 4: Схема сезона в `apps/server/src/db.ts` и `apps/server/src/season.ts`**

Сезон начинается с первой ЧВ после запуска, поэтому строка сезона появляется заранее
со статусом `pending`, а `started_at` заполняется только первой ЧВ. Время запуска
(`created_at`) нужно как якорь для первой ЧВ: без него первая ЧВ прошла бы сразу
при старте сервера, а не в ближайшие 20:00 МСК.

В `apps/server/src/db.ts` заменить таблицу `season`:

```sql
    CREATE TABLE IF NOT EXISTS season (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      state TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      started_at INTEGER,
      ended_at INTEGER
    );
```

Локальная база, созданная до этой правки (файл `apps/server/data/novus.sqlite`), со старой
таблицей `season` несовместима — файл нужно удалить; в репозиторий он не попадает.

```ts
// apps/server/src/season.ts
import { FACTIONS, PLACE_MULTIPLIER, SEASON_DRILL5_TARGET, SEASON_MAX_DAYS, type FactionId } from '@novus/shared';
import { nextChipWarAt } from './chipwar';
import type { Db } from './db';
import { read } from './factions';

export type SeasonState = 'pending' | 'active' | 'ended';

export interface SeasonRow {
  state: SeasonState;
  /** Время запуска сервера — якорь для первой ЧВ. */
  createdAt: number;
  /** Время первой ЧВ; null, пока сезон не начался. */
  startedAt: number | null;
  endedAt: number | null;
}

export interface RankRow {
  faction: FactionId;
  place: number;
  score: number;
  multiplier: number;
}

export function readSeason(db: Db): SeasonRow {
  const row = db.prepare('SELECT * FROM season WHERE id = 1').get() as any;
  if (!row) return { state: 'pending', createdAt: 0, startedAt: null, endedAt: null };
  return { state: row.state, createdAt: row.created_at, startedAt: row.started_at ?? null, endedAt: row.ended_at ?? null };
}

/** Создаёт строку сезона. Сам сезон начинается не здесь, а с первой ЧВ. */
export function start(db: Db, now: number): void {
  db.prepare(`INSERT OR IGNORE INTO season (id, state, created_at) VALUES (1, 'pending', ?)`).run(now);
}

/** Места назначаются только после первой ЧВ: до неё сезон не начат. */
export function ranking(db: Db): RankRow[] {
  if (readSeason(db).state === 'pending') return [];
  const rows = read(db).sort((a, b) => {
    if (b.seasonScore !== a.seasonScore) return b.seasonScore - a.seasonScore;
    if (b.drill5Count !== a.drill5Count) return b.drill5Count - a.drill5Count;
    return a.scoreReachedAt - b.scoreReachedAt;
  });
  return rows.map((row, index) => ({
    faction: row.id,
    place: index + 1,
    score: row.seasonScore,
    multiplier: PLACE_MULTIPLIER[index] ?? 1
  }));
}

/** Переносит котлы в сезонный зачёт. Первая ЧВ после запуска начинает сезон. */
export function runChipWar(db: Db, now: number): { ran: boolean; ranking: RankRow[] } {
  const season = readSeason(db);
  if (season.state === 'ended' || season.createdAt === 0) return { ran: false, ranking: ranking(db) };
  const last = db.prepare('SELECT MAX(ran_at) AS last FROM chipwars').get() as { last: number | null };
  const anchor = last.last ?? season.createdAt;
  if (now < nextChipWarAt(anchor)) return { ran: false, ranking: ranking(db) };
  db.transaction(() => {
    db.prepare(`UPDATE season SET state = 'active', started_at = ? WHERE id = 1 AND state = 'pending'`).run(now);
    db.prepare('UPDATE factions SET season_score = season_score + pot, score_reached_at = ? WHERE pot > 0').run(now);
    db.prepare('UPDATE factions SET pot = 0').run();
    db.prepare(
      'UPDATE factions SET drill5_count = (SELECT COUNT(*) FROM players WHERE faction = factions.id AND drill = 5)'
    ).run();
    db.prepare('INSERT INTO chipwars (ran_at) VALUES (?)').run(now);
  })();
  checkFinal(db, now);
  return { ran: true, ranking: ranking(db) };
}

export function checkFinal(db: Db, now: number): { ended: boolean } {
  const season = readSeason(db);
  if (season.state === 'ended') return { ended: true };
  if (season.state !== 'active' || season.startedAt === null) return { ended: false };
  const rows = read(db);
  const everyone = FACTIONS.every((faction) => (rows.find((r) => r.id === faction)?.drill5Count ?? 0) >= SEASON_DRILL5_TARGET);
  const expired = now >= season.startedAt + SEASON_MAX_DAYS * 24 * 3600 * 1000;
  if (!everyone && !expired) return { ended: false };
  db.prepare(`UPDATE season SET state = 'ended', ended_at = ? WHERE id = 1`).run(now);
  return { ended: true };
}
```

- [ ] **Step 5: Написать `apps/server/src/desant.ts` и `apps/server/src/ws.ts`**

```ts
// apps/server/src/desant.ts
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Enhancer, FactionId } from '@novus/shared';

export interface DesantPayload {
  v: 1;
  player: string;
  faction: FactionId;
  place: number;
  multiplier: number;
  seasonScore: number;
  contribution: number;
  weapons: string[];
  drill: number;
  enhancers: Enhancer[];
  /** Номер сезона — время первой ЧВ сезона в миллисекундах. */
  season: number;
  /** true, если сезон завершён и жетон финальный. */
  final: boolean;
  issuedAt: number;
}

export interface DesantPlayer {
  id: string;
  faction: FactionId;
  drill: number;
  contribution: number;
  weapons: string[];
  enhancers: Enhancer[];
}

export interface DesantSeason {
  id: number;
  final: boolean;
}

export function makeDesantToken(
  player: DesantPlayer,
  rank: { place: number; multiplier: number; score: number },
  season: DesantSeason,
  secret: string,
  now: number
): string {
  const payload: DesantPayload = {
    v: 1,
    player: player.id,
    faction: player.faction,
    place: rank.place,
    multiplier: rank.multiplier,
    seasonScore: rank.score,
    contribution: player.contribution,
    weapons: player.weapons,
    drill: player.drill,
    enhancers: player.enhancers,
    season: season.id,
    final: season.final,
    issuedAt: now
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${signature}`;
}

export function verifyDesantToken(token: string, secret: string): DesantPayload | null {
  const [body, signature] = token.split('.');
  if (!body || !signature) return null;
  const expected = createHmac('sha256', secret).update(body).digest('base64url');
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as DesantPayload;
}
```

```ts
// apps/server/src/ws.ts
import type { Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import type { Hub } from './app';

export function createHub(server: Server): Hub {
  const wss = new WebSocketServer({ server, path: '/ws' });
  const clients = new Set<WebSocket>();
  wss.on('connection', (socket) => {
    clients.add(socket);
    socket.on('close', () => clients.delete(socket));
  });
  return {
    broadcast(message) {
      const text = JSON.stringify(message);
      for (const socket of clients) if (socket.readyState === 1) socket.send(text);
    },
    add() {}
  };
}
```

- [ ] **Step 6: Добавить маршруты и планировщик**

В `apps/server/src/app.ts` добавить импорты:

```ts
import { makeDesantToken } from './desant';
import { addToPot, read as readFactions } from './factions';
import { ranking, readSeason } from './season';
```

Заменить маршрут `app.post('/api/teleport/send', ...)` из Task 9 на версию, которая пополняет котёл фракции:

```ts
  app.post('/api/teleport/send', (req, res) => {
    const now = ctx.now();
    if (!isDepositWindow(now)) {
      res.status(403).json({ error: 'deposit window closed' });
      return;
    }
    const before = settle(load(ctx.db, (req as any).playerId), now, ctx.rng);
    const after = sendOre(before, Number(req.body?.amount ?? 0), now);
    if (!after) {
      save(ctx.db, before);
      res.status(400).json({ error: 'invalid action' });
      return;
    }
    const units = after.deposited - before.deposited;
    addToPot(ctx.db, after.faction, units);
    // Сдача тоже продвигает принятые приказы: прирост считается от состояния до отправки.
    const tracked = syncPendingDrill(trackProgress(before, after));
    save(ctx.db, tracked);
    const pot = readFactions(ctx.db).find((f) => f.id === tracked.faction)?.pot ?? 0;
    ctx.hub.broadcast({ type: 'faction', faction: tracked.faction, pot });
    res.json({ player: tracked, sent: units });
  });

  app.get('/api/faction', (_req, res) => {
    res.json({ factions: readFactions(ctx.db), ranking: ranking(ctx.db) });
  });

  app.get('/api/season', (_req, res) => {
    res.json({
      season: readSeason(ctx.db),
      ranking: ranking(ctx.db),
      nextChipWarAt: nextChipWarAt(ctx.now()),
      depositOpen: isDepositWindow(ctx.now())
    });
  });

  app.get('/api/desant', (req, res) => {
    if (!ctx.config.desantSecret) {
      res.status(503).json({ error: 'desant secret not configured' });
      return;
    }
    const season = readSeason(ctx.db);
    if (season.state === 'pending' || season.startedAt === null) {
      res.status(409).json({ error: 'season not started', nextChipWarAt: nextChipWarAt(ctx.now()) });
      return;
    }
    const state = load(ctx.db, (req as any).playerId);
    const rank = ranking(ctx.db).find((r) => r.faction === state.faction)!;
    const final = season.state === 'ended';
    res.json({
      token: makeDesantToken(state, rank, { id: season.startedAt, final }, ctx.config.desantSecret, ctx.now()),
      place: rank.place,
      multiplier: rank.multiplier,
      final,
      secondGameUrl: ctx.config.secondGameUrl
    });
  });
```

В `apps/server/src/index.ts` заменить `app.listen(...)` на запуск через `http.createServer` с хабом и планировщиком ЧВ:

```ts
import { createServer } from 'node:http';
import { runChipWar, start as startSeason } from './season';
import { createHub } from './ws';

const server = createServer(app);
const hub = createHub(server);
ctx.hub = hub;
startSeason(ctx.db, Date.now());
setInterval(() => {
  const result = runChipWar(ctx.db, Date.now());
  if (result.ran) hub.broadcast({ type: 'chipwar', ranking: result.ranking });
}, 30_000);
server.listen(port, () => console.log(`novus server on :${port}`));
```

- [ ] **Step 7: Запустить тесты**

Run: `npm test`
Expected: PASS.

- [ ] **Step 8: Коммит**

```bash
git add apps/server
git commit -m "feat: factions, chip war scheduler, season ranking, desant token, websocket hub"
```
---

### Task 11: Клиент — каркас, платформа, API, стор

**Files:**
- Create: `apps/client/package.json`, `apps/client/tsconfig.json`, `apps/client/vite.config.ts`, `apps/client/index.html`, `apps/client/src/main.ts`, `apps/client/src/platform.ts`, `apps/client/src/api.ts`, `apps/client/src/store.ts`, `apps/client/src/styles.css`
- Modify: `vitest.config.ts`
- Test: `apps/client/test/store.test.ts`

**Interfaces:**
- Consumes: `@novus/shared` (типы и симулятор), HTTP API из Tasks 8–10.
- Produces:
  - `detect(): Platform` с полями `kind`, `initData?`, `vkParams?`, `devUid`, `ready()`, `haptic()`
  - `request<T>(method, path, body?): Promise<T>` (при ошибке бросает `ApiError` со `status` и `data`), `setToken(token)`
  - `store` с `player`, `drops`, `subscribe(fn)`, `setPlayer(state)`, `refresh()`, `tap()`, `run(path, body)`

- [ ] **Step 1: Создать `apps/client/package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`**

```json
{
  "name": "@novus/client",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "preview": "vite preview"
  },
  "dependencies": {
    "@novus/shared": "*",
    "phaser": "^3.87.0"
  },
  "devDependencies": {
    "vite": "^8.0.0",
    "vite-plugin-singlefile": "^2.3.0"
  }
}
```

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { "noEmit": true, "lib": ["ES2022", "DOM", "DOM.Iterable"], "types": [] },
  "include": ["src"]
}
```

```ts
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
  build: { target: 'es2020', chunkSizeWarningLimit: 4000 },
  server: { proxy: { '/api': 'http://localhost:3000', '/ws': { target: 'ws://localhost:3000', ws: true } } }
});
```

```html
<!doctype html>
<html lang="ru">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
    <title>Новус-9</title>
  </head>
  <body>
    <div id="app">
      <canvas id="stage"></canvas>
      <div id="ui"></div>
    </div>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
```

- [ ] **Step 2: Написать `apps/client/src/platform.ts`**

```ts
declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        initData: string;
        ready(): void;
        expand(): void;
        HapticFeedback?: { impactOccurred(style: string): void };
      };
    };
  }
}

export interface Platform {
  kind: 'tg' | 'vk' | 'dev';
  initData?: string;
  vkParams?: string;
  devUid: string;
  ready(): void;
  haptic(): void;
}

const DEV_UID_KEY = 'novus-dev-uid';

function devUid(): string {
  let uid = localStorage.getItem(DEV_UID_KEY);
  if (!uid) {
    uid = `dev-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(DEV_UID_KEY, uid);
  }
  return uid;
}

export function detect(): Platform {
  const query = new URLSearchParams(location.search);
  const tg = window.Telegram?.WebApp;
  const isVk = [...query.keys()].some((key) => key.startsWith('vk_'));
  if (tg?.initData) {
    return {
      kind: 'tg',
      initData: tg.initData,
      devUid: devUid(),
      ready: () => {
        tg.ready();
        tg.expand();
      },
      haptic: () => tg.HapticFeedback?.impactOccurred('light')
    };
  }
  if (isVk) {
    return { kind: 'vk', vkParams: location.search.slice(1), devUid: devUid(), ready: () => {}, haptic: () => {} };
  }
  return { kind: 'dev', devUid: devUid(), ready: () => {}, haptic: () => {} };
}
```

- [ ] **Step 3: Написать `apps/client/src/api.ts` и `apps/client/src/store.ts`**

```ts
// apps/client/src/api.ts
let token = '';

export function setToken(value: string): void {
  token = value;
}

/** Ошибка ответа сервера: статус и разобранное тело (например, allowed при 429). */
export class ApiError extends Error {
  constructor(readonly status: number, readonly data: any) {
    super(data?.error ?? `http ${status}`);
  }
}

export async function request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, data);
  return data as T;
}
```

```ts
// apps/client/src/store.ts
import { OFFLINE_TAP_BACKLOG, TAP_RATE_LIMIT, applyTap, mulberry32, rollTap, syncPendingDrill, type PlayerState, type TapDrop } from '@novus/shared';
import { ApiError, request } from './api';

type Listener = (player: PlayerState) => void;

/** Сколько последних добытых порций держим для всплывающих надписей. */
const MAX_LOCAL_DROPS = 50;

class Store {
  player: PlayerState | null = null;
  drops: TapDrop[] = [];
  private readonly listeners = new Set<Listener>();
  private readonly rng = mulberry32(Date.now());
  private pendingTaps = 0;
  private batchCap = TAP_RATE_LIMIT;
  private timer: number | null = null;
  private flushing = false;

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  setPlayer(player: PlayerState): void {
    this.player = player;
    for (const listener of this.listeners) listener(player);
  }

  async refresh(): Promise<void> {
    const data = await request<{ player: PlayerState }>('GET', '/api/state');
    this.setPlayer(data.player);
  }

  /** Мгновенно показывает добычу локальным броском и копит тапы для отправки. */
  tap(): void {
    if (!this.player) return;
    const result = rollTap(this.player, this.rng);
    const next = syncPendingDrill(applyTap(this.player, result));
    this.drops.push(result.base);
    if (result.rare) this.drops.push(result.rare);
    if (this.drops.length > MAX_LOCAL_DROPS) this.drops.splice(0, this.drops.length - MAX_LOCAL_DROPS);
    this.pendingTaps = Math.min(this.pendingTaps + 1, OFFLINE_TAP_BACKLOG);
    this.setPlayer(next);
    if (this.timer === null) this.timer = window.setTimeout(() => void this.flush(), 1000);
  }

  private async flush(): Promise<void> {
    this.timer = null;
    if (this.flushing || this.pendingTaps === 0) return;
    this.flushing = true;
    // Сервер отклоняет пачку целиком, если она больше доступных токенов (не больше TAP_RATE_LIMIT в секунду),
    // поэтому за раз отправляем не больше лимита, а не MAX_TAP_BATCH.
    const taps = Math.min(this.pendingTaps, this.batchCap);
    this.pendingTaps -= taps;
    try {
      const data = await request<{ player: PlayerState; drops: TapDrop[] }>('POST', '/api/mine', { taps });
      this.batchCap = TAP_RATE_LIMIT;
      this.drops = data.drops;
      this.setPlayer(data.player);
    } catch (error) {
      this.pendingTaps = Math.min(this.pendingTaps + taps, OFFLINE_TAP_BACKLOG);
      if (error instanceof ApiError && error.status === 429) {
        // Сервер сообщил, сколько тапов можно принять сейчас: следующую пачку уменьшаем.
        this.batchCap = Math.max(1, Math.min(TAP_RATE_LIMIT, Number(error.data?.allowed ?? 0)));
      }
    } finally {
      this.flushing = false;
      if (this.pendingTaps > 0) this.timer = window.setTimeout(() => void this.flush(), 2000);
    }
  }

  async run(path: string, body: unknown): Promise<any> {
    const data = await request<{ player: PlayerState }>('POST', path, body);
    this.setPlayer(data.player);
    return data;
  }
}

export const store = new Store();
```
- [ ] **Step 3a: Тест очереди тапов `apps/client/test/store.test.ts`**

Очередь тапов — место, где клиент и сервер связаны числом: сервер отклоняет пачку целиком,
если она больше доступных токенов (`TAP_RATE_LIMIT` в секунду). Тест ловит случай, когда
клиент накопил больше лимита и больше не может отправить накопленное.

В `vitest.config.ts` добавить клиентские тесты в `include`:

```ts
    include: ['shared/test/**/*.test.ts', 'apps/server/test/**/*.test.ts', 'apps/client/test/**/*.test.ts'],
```

```ts
// apps/client/test/store.test.ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TAP_RATE_LIMIT, createPlayerState } from '@novus/shared';

interface FakeServer {
  fetch: ReturnType<typeof vi.fn>;
  accepted: number[];
  offline: boolean;
  /** Сколько токенов остаётся перед каждым запросом (конкурент забрал остальное). */
  competitorTokens: number | null;
}

/** Сервер как в /api/mine: пачка больше доступных токенов отклоняется целиком с 429. */
function fakeServer(): FakeServer {
  const server: FakeServer = { fetch: vi.fn(), accepted: [], offline: false, competitorTokens: null };
  let tokens = TAP_RATE_LIMIT;
  let at = Date.now();
  server.fetch.mockImplementation(async (_url: string, init?: RequestInit) => {
    if (server.offline) throw new TypeError('network');
    const { taps } = JSON.parse(String(init?.body)) as { taps: number };
    const now = Date.now();
    tokens = Math.min(TAP_RATE_LIMIT, tokens + ((now - at) / 1000) * TAP_RATE_LIMIT);
    at = now;
    if (server.competitorTokens !== null) tokens = Math.min(tokens, server.competitorTokens);
    const available = Math.floor(tokens);
    if (taps > available) {
      return new Response(JSON.stringify({ error: 'rate limit', allowed: available }), { status: 429 });
    }
    tokens -= taps;
    server.accepted.push(taps);
    return new Response(JSON.stringify({ player: createPlayerState('p1', 'Тест', 'crystal', now), drops: [] }), { status: 200 });
  });
  return server;
}

async function freshStore() {
  vi.resetModules();
  (globalThis as any).window = globalThis;
  const { setToken } = await import('../src/api');
  const { store } = await import('../src/store');
  setToken('token');
  store.setPlayer(createPlayerState('p1', 'Тест', 'crystal', Date.now()));
  return store;
}

describe('очередь тапов', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('пачка больше лимита осушается за несколько запросов по TAP_RATE_LIMIT', async () => {
    const server = fakeServer();
    vi.stubGlobal('fetch', server.fetch);
    const store = await freshStore();
    for (let i = 0; i < 60; i++) store.tap();
    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(2000);
    await vi.advanceTimersByTimeAsync(2000);
    expect(server.accepted).toEqual([TAP_RATE_LIMIT, TAP_RATE_LIMIT, TAP_RATE_LIMIT]);
  });

  it('после обрыва связи накопленные тапы досылаются', async () => {
    const server = fakeServer();
    vi.stubGlobal('fetch', server.fetch);
    const store = await freshStore();
    server.offline = true;
    let tapped = 0;
    for (let second = 0; second < 5; second++) {
      for (let i = 0; i < 8; i++) {
        store.tap();
        tapped++;
      }
      await vi.advanceTimersByTimeAsync(1000);
    }
    server.offline = false;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(server.accepted.reduce((sum, n) => sum + n, 0)).toBe(tapped);
  });

  it('при 429 следующая пачка уменьшается до allowed', async () => {
    const server = fakeServer();
    vi.stubGlobal('fetch', server.fetch);
    const store = await freshStore();
    server.competitorTokens = 5;
    for (let i = 0; i < 20; i++) store.tap();
    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(2000);
    await vi.advanceTimersByTimeAsync(2000);
    await vi.advanceTimersByTimeAsync(2000);
    expect(server.accepted).toEqual([5, 5]);
  });
});
```

- [ ] **Step 4: Написать `apps/client/src/main.ts` и `apps/client/src/styles.css`**

```ts
import './styles.css';
import type { FactionId, PlayerState } from '@novus/shared';
import { request, setToken } from './api';
import { detect } from './platform';
import { store } from './store';

const platform = detect();
platform.ready();

async function boot(): Promise<void> {
  const ui = document.getElementById('ui')!;
  const payload = {
    platform: platform.kind,
    initData: platform.initData,
    vkParams: platform.vkParams,
    devUid: platform.devUid
  };
  // Сервер отвечает 400 «faction required», когда игрок ещё не выбрал фракцию.
  // Любая другая ошибка входа (подпись, сеть) — не повод показывать выбор фракции:
  // игрок выбрал бы фракцию, а вход всё равно не прошёл бы.
  const failure = await request<{ token: string; player: PlayerState }>('POST', '/api/auth', payload)
    .then((data) => {
      setToken(data.token);
      store.setPlayer(data.player);
      return null;
    })
    .catch((error: Error) => error.message);

  if (failure === null) return;

  if (failure !== 'faction required') {
    console.error('auth failed:', failure);
    ui.innerHTML = `
    <div class="screen onboarding">
      <h1>Новус-9</h1>
      <p>Не удалось войти. Перезапустите приложение и попробуйте снова.</p>
      <button data-action="retry">Попробовать снова</button>
    </div>`;
    ui.querySelector('[data-action="retry"]')?.addEventListener('click', () => location.reload());
    return;
  }

  ui.innerHTML = `
    <div class="screen onboarding">
      <h1>Новус-9</h1>
      <p>Выберите фракцию. Выбор нельзя изменить.</p>
      <button data-faction="crystal">Кристалл</button>
      <button data-faction="vortex">Вихрь</button>
      <button data-faction="shadow">Тень</button>
      <p id="auth-error" class="dim"></p>
    </div>`;
  ui.querySelectorAll<HTMLButtonElement>('button[data-faction]').forEach((button) => {
    button.addEventListener('click', async () => {
      try {
        const data = await request<{ token: string; player: PlayerState }>('POST', '/api/auth', {
          ...payload,
          faction: button.dataset.faction as FactionId
        });
        setToken(data.token);
        store.setPlayer(data.player);
      } catch (error) {
        console.error('auth failed:', error);
        ui.querySelector('#auth-error')!.textContent = 'Не удалось войти. Попробуйте ещё раз.';
      }
    });
  });
}

void boot();
```

```css
:root {
  --bg: #0b0f1a;
  --panel: #141b2d;
  --line: #2a3550;
  --text: #e6ecff;
  --dim: #8b97b8;
  --red: #ff5a4f;
  --blue: #4fa8ff;
  --green: #4fe38a;
  --black: #a9b4d0;
  --rare: #ffd24f;
  --accent: #5ce1ff;
  --font: 'Trebuchet MS', 'Segoe UI', system-ui, sans-serif;
}

* { box-sizing: border-box; }

html, body {
  margin: 0;
  height: 100%;
  background: var(--bg);
  color: var(--text);
  font-family: var(--font);
  overflow: hidden;
  user-select: none;
  -webkit-tap-highlight-color: transparent;
}

#app { position: fixed; inset: 0; display: flex; justify-content: center; }
#stage { position: absolute; inset: 0; width: 100%; height: 100%; }
#ui { position: absolute; inset: 0; display: flex; flex-direction: column; pointer-events: none; }
#ui > * { pointer-events: auto; }
```

- [ ] **Step 5: Проверить сборку и типы**

Run: `npm install && npx tsc -p apps/client/tsconfig.json --noEmit && npm test && npm run build`
Expected: без ошибок, тесты зелёные (в том числе `apps/client/test/store.test.ts`), `apps/client/dist/index.html` существует.

- [ ] **Step 6: Коммит**

```bash
git add apps/client package.json package-lock.json
git commit -m "feat: client scaffold with platform adapter, api client and state store"
```

---

### Task 12: Клиент — сцена шахты и HUD

**Files:**
- Create: `apps/client/src/scenes/MineScene.ts`, `apps/client/src/ui/hud.ts`, `apps/client/src/ui/format.ts`, `apps/client/src/ui/layout.ts`, `apps/client/src/assets.ts`
- Modify: `apps/client/src/main.ts`, `apps/client/src/styles.css`

**Interfaces:**
- Consumes: `store` (Task 11), `@novus/shared` (`quotaProgress`, `storageUsed`, `storageCapacity`, `energyCapacity`).
- Produces: `renderHud(root)`, `setNextChipWar(at)`, `formatNumber(n)`, `formatTime(ms)`, `levelBadge(level)`, `COLOR_NAMES`, `ASSETS`, `freeArea()`, `publishFreeArea(root)`, класс `MineScene`.

- [ ] **Step 1: Написать `apps/client/src/ui/format.ts` и `apps/client/src/assets.ts`**

```ts
// apps/client/src/ui/format.ts
export function formatNumber(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)} млн`;
  if (value >= 10_000) return `${(value / 1_000).toFixed(1)} тыс`;
  return String(Math.floor(value));
}

export function formatTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
}

export const COLOR_NAMES = { red: 'красная', blue: 'синяя', green: 'зелёная', black: 'чёрная', rare: 'редкая' } as const;

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];

/** Значок уровня: рамка с цветом уровня и римская цифра. */
export function levelBadge(level: number): string {
  return `<span class="lvl lvl-${level}">${ROMAN[level] ?? String(level)}</span>`;
}
```

```ts
// apps/client/src/assets.ts
/** Ключи ассетов. Пустой манифест означает процедурную отрисовку. */
export const ASSETS: Record<string, string> = {};
```

```ts
// apps/client/src/ui/layout.ts
/** Свободная область сцены: между верхними чипами HUD и панелью квоты. */
export interface FreeArea {
  top: number;
  bottom: number;
}

let current: FreeArea | null = null;
let root: HTMLElement | null = null;

export function freeArea(): FreeArea {
  return current ?? { top: 64, bottom: window.innerHeight * 0.7 };
}

function measure(element: HTMLElement): FreeArea {
  const chips = element.querySelector('.hud-top');
  const quota = element.querySelector('.hud-quota');
  return {
    top: chips ? chips.getBoundingClientRect().bottom : 64,
    bottom: quota ? quota.getBoundingClientRect().top : window.innerHeight - 56
  };
}

/**
 * Вызывается из renderHud после отрисовки: сообщает сцене, где кончается HUD.
 * Событие отправляется только когда границы изменились.
 */
export function publishFreeArea(element: HTMLElement): void {
  root = element;
  const { top, bottom } = measure(element);
  if (current && Math.abs(top - current.top) < 1 && Math.abs(bottom - current.bottom) < 1) return;
  current = { top, bottom };
  document.dispatchEvent(new CustomEvent('novus:layout'));
}

// Панель квоты прижата к низу, поэтому при изменении размера окна её границы сдвигаются
// без перерисовки HUD. Публикуем область заново, чтобы сцена пересчитала раскладку на resize.
window.addEventListener('resize', () => {
  if (root?.isConnected) publishFreeArea(root);
});
```

- [ ] **Step 2: Написать `apps/client/src/scenes/MineScene.ts`**

```ts
import Phaser from 'phaser';
import type { TapDrop } from '@novus/shared';
import { ASSETS } from '../assets';
import type { Platform } from '../platform';
import { store } from '../store';
import { freeArea } from '../ui/layout';

const ORE_COLORS = { red: 0xff5a4f, blue: 0x4fa8ff, green: 0x4fe38a, black: 0x8b97b8, rare: 0xffd24f };

/** Жилы относительно центра и радиуса астероида: [x, y] в долях радиуса. */
const SPOTS = [
  [-0.33, -0.54], [0.28, -0.74], [0, 0], [-0.47, 0.39], [0.44, 0.35], [-0.14, 0.84], [0.22, 0.94]
];

export class MineScene extends Phaser.Scene {
  private readonly veins: Phaser.GameObjects.Arc[] = [];
  private asteroid: Phaser.GameObjects.Graphics | Phaser.GameObjects.Image | null = null;
  private readonly onLayout = () => this.layout();

  constructor(private readonly platform: Platform) {
    super('mine');
  }

  preload(): void {
    for (const [key, url] of Object.entries(ASSETS)) this.load.image(key, url);
  }

  create(): void {
    this.layout();
    document.addEventListener('novus:layout', this.onLayout);
    this.scale.on('resize', this.onLayout);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      document.removeEventListener('novus:layout', this.onLayout);
      this.scale.off('resize', this.onLayout);
    });
  }

  /**
   * Поле рисуется в свободной области между чипами и панелью квоты. Высота панели
   * меняется (кнопка «Принять бур», предупреждение о полном хранилище), поэтому раскладка
   * пересчитывается по событию novus:layout и при изменении размера окна.
   */
  private layout(): void {
    const { width } = this.scale;
    const { top, bottom } = freeArea();
    const veinRadius = width * 0.045;
    const radius = Math.max(width * 0.2, Math.min(width * 0.36, (bottom - top) / 2 - veinRadius - 6));
    const centerX = width / 2;
    const centerY = (top + bottom) / 2;

    this.asteroid?.destroy();
    this.asteroid = null;
    for (const vein of this.veins) vein.destroy();
    this.veins.length = 0;

    if (this.textures.exists('asteroid')) {
      this.asteroid = this.add.image(centerX, centerY, 'asteroid').setDisplaySize(radius * 2, radius * 2);
    } else {
      this.asteroid = this.drawAsteroid(centerX, centerY, radius);
    }
    for (const [sx, sy] of SPOTS) {
      const vein = this.add.circle(centerX + sx * radius, centerY + sy * radius, veinRadius, 0x1b2440).setInteractive({ useHandCursor: true });
      vein.setStrokeStyle(2, 0x5ce1ff, 0.7);
      vein.on('pointerdown', (pointer: Phaser.Input.Pointer) => this.hit(vein, pointer));
      this.veins.push(vein);
    }
  }

  private drawAsteroid(x: number, y: number, radius: number): Phaser.GameObjects.Graphics {
    const graphics = this.add.graphics();
    graphics.fillStyle(0x2a3350, 1);
    graphics.fillCircle(x, y, radius);
    graphics.fillStyle(0x1b2238, 1);
    graphics.fillCircle(x - radius * 0.2, y + radius * 0.15, radius * 0.55);
    graphics.lineStyle(3, 0x3d4a70, 1);
    graphics.strokeCircle(x, y, radius);
    return graphics;
  }

  private hit(vein: Phaser.GameObjects.Arc, pointer: Phaser.Input.Pointer): void {
    this.platform.haptic();
    this.tweens.add({ targets: vein, scale: 0.86, duration: 60, yoyo: true });
    this.cameras.main.shake(60, 0.002);
    this.spawnSparks(pointer.x, pointer.y, 0x5ce1ff);
    store.tap();
    this.showDrops(store.drops.slice(-1));
  }

  private spawnSparks(x: number, y: number, color: number): void {
    for (let i = 0; i < 5; i++) {
      const spark = this.add.rectangle(x, y, 4, 4, color);
      const angle = Math.random() * Math.PI * 2;
      this.tweens.add({
        targets: spark,
        x: x + Math.cos(angle) * 40,
        y: y + Math.sin(angle) * 40,
        alpha: 0,
        duration: 320,
        onComplete: () => spark.destroy()
      });
    }
  }

  /** Показывает добычу всплывающими надписями над жилами. */
  showDrops(drops: TapDrop[]): void {
    drops.forEach((drop, index) => {
      const vein = this.veins[(this.veins.length - 1 - index) % this.veins.length];
      const label = this.add
        .text(vein.x, vein.y - 20, `+${drop.amount}`, {
          fontFamily: 'monospace',
          fontSize: '18px',
          color: `#${ORE_COLORS[drop.color].toString(16).padStart(6, '0')}`
        })
        .setOrigin(0.5);
      this.tweens.add({ targets: label, y: label.y - 46, alpha: 0, duration: 650, onComplete: () => label.destroy() });
    });
  }
}
```

- [ ] **Step 3: Написать `apps/client/src/ui/hud.ts`**

```ts
import { ORE_LEVELS, energyCapacity, quotaProgress, storageCapacity, storageUsed, type OreLevel } from '@novus/shared';
import { store } from '../store';
import { COLOR_NAMES, formatNumber, formatTime, levelBadge } from './format';
import { publishFreeArea } from './layout';

let nextChipWarAt = Date.now() + 3600_000;

export function setNextChipWar(at: number): void {
  nextChipWarAt = at;
}

export function renderHud(root: HTMLElement): void {
  const player = store.player;
  if (!player) return;
  const level = Math.min(player.drill + 1, ORE_LEVELS.length) as OreLevel;
  const full = storageUsed(player) >= storageCapacity(player);
  root.innerHTML = `
    <div class="hud">
      <div class="hud-top">
        <button class="chip" data-action="desant">ЧВ через <b id="chipwar-timer">${formatTime(nextChipWarAt - Date.now())}</b></button>
        <div class="chip">Энергия <b>${formatNumber(player.energy)}</b>/${formatNumber(energyCapacity(player))}</div>
        <div class="chip">Хранилище <b>${formatNumber(storageUsed(player))}</b>/${formatNumber(storageCapacity(player))}</div>
      </div>
      <div class="hud-quota">
        <div class="quota-title">Руда ${levelBadge(level)} · бур ${player.drill}</div>
        ${quotaProgress(player, level)
          .map(
            (p) =>
              `<div class="quota-row"><span>${COLOR_NAMES[p.color]}</span><i class="bar"><i style="width:${(p.have / p.need) * 100}%"></i></i><b>${p.have}/${p.need}</b></div>`
          )
          .join('')}
        ${player.pendingDrill > player.drill ? '<button class="drill-ready" data-action="receive">Принять бур через телепорт</button>' : ''}
        ${full ? '<div class="warn">Хранилище полно — добыча стоит</div>' : ''}
      </div>
    </div>`;
  root.querySelector('[data-action="receive"]')?.addEventListener('click', () => {
    void store.run('/api/teleport/receive-drill', {}).catch(() => {});
  });
  root.querySelector('[data-action="desant"]')?.addEventListener('click', () => {
    document.dispatchEvent(new CustomEvent('novus:open', { detail: 'desant' }));
  });
  publishFreeArea(root);
}
```

- [ ] **Step 4: Заменить `apps/client/src/main.ts` на версию со сценой и HUD**

```ts
import Phaser from 'phaser';
import './styles.css';
import type { FactionId, PlayerState } from '@novus/shared';
import { request, setToken } from './api';
import { detect } from './platform';
import { MineScene } from './scenes/MineScene';
import { store } from './store';
import { formatTime } from './ui/format';
import { renderHud, setNextChipWar } from './ui/hud';

const platform = detect();
platform.ready();

let chipWarAt = Date.now() + 3600_000;
let started = false;

/**
 * Phaser не выбирает рендерер сам, если canvas пришёл из разметки: CreateRenderer
 * требует явный renderType. Берём WebGL, когда он есть, иначе Canvas — сцена
 * рисуется процедурно и работает на обоих.
 */
function pickRenderType(): number {
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return gl ? Phaser.WEBGL : Phaser.CANVAS;
  } catch {
    return Phaser.CANVAS;
  }
}

function startGame(): void {
  if (started) return;
  started = true;
  const ui = document.getElementById('ui')!;
  ui.innerHTML = '';
  const hud = document.createElement('div');
  hud.className = 'hud-root';
  ui.appendChild(hud);
  store.subscribe(() => renderHud(hud));
  renderHud(hud);
  new Phaser.Game({
    canvas: document.getElementById('stage') as HTMLCanvasElement,
    type: pickRenderType(),
    scale: { mode: Phaser.Scale.RESIZE, autoCenter: Phaser.Scale.CENTER_BOTH },
    backgroundColor: '#0b0f1a',
    scene: [new MineScene(platform)]
  });
  window.setInterval(() => {
    const timer = document.getElementById('chipwar-timer');
    if (timer) timer.textContent = formatTime(chipWarAt - Date.now());
  }, 1000);
  void request<{ nextChipWarAt: number }>('GET', '/api/season')
    .then((data) => {
      chipWarAt = data.nextChipWarAt;
      setNextChipWar(data.nextChipWarAt);
    })
    .catch(() => {});
}

async function boot(): Promise<void> {
  const ui = document.getElementById('ui')!;
  const payload = {
    platform: platform.kind,
    initData: platform.initData,
    vkParams: platform.vkParams,
    devUid: platform.devUid
  };
  // Логика входа из Task 11 сохраняется: выбор фракции показывается только на
  // «faction required», любая другая ошибка входа ведёт на экран ошибки.
  const failure = await request<{ token: string; player: PlayerState }>('POST', '/api/auth', payload)
    .then((data) => {
      setToken(data.token);
      store.setPlayer(data.player);
      startGame();
      return null;
    })
    .catch((error: Error) => error.message);

  if (failure === null) return;

  if (failure !== 'faction required') {
    console.error('auth failed:', failure);
    ui.innerHTML = `
    <div class="screen onboarding">
      <h1>Новус-9</h1>
      <p>Не удалось войти. Перезапустите приложение и попробуйте снова.</p>
      <button data-action="retry">Попробовать снова</button>
    </div>`;
    ui.querySelector('[data-action="retry"]')?.addEventListener('click', () => location.reload());
    return;
  }

  ui.innerHTML = `
    <div class="screen onboarding">
      <h1>Новус-9</h1>
      <p>Выберите фракцию. Выбор нельзя изменить.</p>
      <button data-faction="crystal">Кристалл</button>
      <button data-faction="vortex">Вихрь</button>
      <button data-faction="shadow">Тень</button>
      <p id="auth-error" class="dim"></p>
    </div>`;
  ui.querySelectorAll<HTMLButtonElement>('button[data-faction]').forEach((button) => {
    button.addEventListener('click', async () => {
      try {
        const data = await request<{ token: string; player: PlayerState }>('POST', '/api/auth', {
          ...payload,
          faction: button.dataset.faction as FactionId
        });
        setToken(data.token);
        store.setPlayer(data.player);
        startGame();
      } catch (error) {
        console.error('auth failed:', error);
        ui.querySelector('#auth-error')!.textContent = 'Не удалось войти. Попробуйте ещё раз.';
      }
    });
  });
}

void boot();
```

- [ ] **Step 5: Добавить стили HUD в `styles.css`**

```css
.hud { position: absolute; inset: 0 0 56px 0; pointer-events: none; display: flex; flex-direction: column; justify-content: space-between; padding: 10px; }
.hud > * { pointer-events: auto; }
.hud-top { display: flex; gap: 6px; flex-wrap: wrap; }
.chip { background: rgba(20, 27, 45, 0.9); border: 1px solid var(--line); border-radius: 6px; padding: 4px 8px; font-size: 12px; color: var(--dim); font-family: inherit; }
.chip b { color: var(--text); }
.hud-quota { background: rgba(20, 27, 45, 0.92); border: 1px solid var(--line); border-radius: 8px; padding: 8px 10px; }
.quota-title { font-size: 13px; margin-bottom: 6px; color: var(--accent); }
.quota-row { display: grid; grid-template-columns: 64px 1fr 64px; align-items: center; gap: 8px; font-size: 12px; margin: 3px 0; }
.bar { display: block; height: 8px; background: #0b0f1a; border: 1px solid var(--line); border-radius: 4px; overflow: hidden; }
.bar > i { display: block; height: 100%; background: var(--accent); }
.warn { margin-top: 6px; color: var(--rare); font-size: 12px; }
.drill-ready { margin-top: 8px; width: 100%; padding: 8px; background: var(--accent); color: #06121f; border: 0; border-radius: 6px; font-weight: 700; }

/* Цвета уровней: рамка карточки и значка уровня. Палитра не повторяет цвета руды. */
:root {
  --lvl-1: #8b97b8;
  --lvl-2: #5ce1ff;
  --lvl-3: #b47cff;
  --lvl-4: #ff9f43;
  --lvl-5: #f4f8ff;
}
.lvl { display: inline-block; min-width: 24px; padding: 1px 5px; border: 2px solid var(--lvl-1); border-radius: 4px; font-size: 11px; font-weight: 700; line-height: 1.3; text-align: center; color: var(--text); vertical-align: middle; }
.lvl-1 { border-color: var(--lvl-1); }
.lvl-2 { border-color: var(--lvl-2); }
.lvl-3 { border-color: var(--lvl-3); }
.lvl-4 { border-color: var(--lvl-4); }
.lvl-5 { border-color: var(--lvl-5); }
```

- [ ] **Step 6: Проверить типы, тесты и сборку**

Run: `npx tsc -p apps/client/tsconfig.json --noEmit && npm test && npm run build`
Expected: без ошибок, тесты зелёные.

- [ ] **Step 7: Коммит**

```bash
git add apps/client
git commit -m "feat: mine scene with veins, tap handling and quota hud"
```

---

### Task 13: Клиент — экраны База, Бур, Связь, Профиль, Высадка

> Правки по итогам ревью раунда 1 внесены в шаги ниже: отклонённые действия показывают причину,
> числа в подписях берутся из конфига, кнопка сдачи подписана честно, добавлены тесты экранов.

**Files:**
- Create: `apps/client/src/live.ts`, `apps/client/src/ui/tabs.ts`, `apps/client/src/ui/screens.ts`, `apps/client/src/ui/nav.ts`, `apps/client/src/ui/toast.ts`
- Modify: `apps/client/src/main.ts`, `apps/client/src/styles.css`, `apps/client/src/ui/format.ts`, `shared/src/config.ts`, `apps/server/src/season.ts`
- Test: `apps/client/test/screens.test.ts`

**Interfaces:**
- Consumes: `store`, `request` (Task 11), `hud` (Task 12), симулятор из `@novus/shared`.
- Produces: `mountScreens(root)` — нижняя навигация и переключение экранов; `renderScreen(tab, root)`; `connectLive(onChipWar): () => void` — подписка на `/ws`.

- [ ] **Step 0: Вынести максимальный уровень бура в конфиг**

Уровень бура, достижение которого считает сезонный порог, — балансное число: ему место в конфиге.

`shared/src/config.ts`, перед `SEASON_DRILL5_TARGET`:

```ts
/** Максимальный уровень бура: его достижение считается в сезонном пороге. */
export const MAX_DRILL_LEVEL = 5;
```

`apps/server/src/season.ts`: добавить `MAX_DRILL_LEVEL` в импорт из `@novus/shared` и передать его параметром:

```ts
    db.prepare(
      'UPDATE factions SET drill5_count = (SELECT COUNT(*) FROM players WHERE faction = factions.id AND drill = ?)'
    ).run(MAX_DRILL_LEVEL);
```

- [ ] **Step 1: Написать `apps/client/src/ui/tabs.ts`**

```ts
import { FACTION_NAMES, STRUCTURES, WEAPONS, type CommandKind, type EnhancerType, type PlayerState } from '@novus/shared';

export const TABS = [
  { id: 'mine', label: 'Шахта' },
  { id: 'base', label: 'База' },
  { id: 'drill', label: 'Бур' },
  { id: 'comm', label: 'Связь' },
  { id: 'profile', label: 'Профиль' }
] as const;

export type TabId = (typeof TABS)[number]['id'] | 'desant';

export const STRUCTURE_NAMES = { storage: 'Хранилище', reactor: 'Энергоустановка', comm: 'Станция связи', teleport: 'Телепорт' } as const;
export const STRUCTURE_HINT = {
  storage: 'Вместимость руды',
  reactor: 'Выработка и ёмкость энергии',
  comm: 'Слоты и частота приказов',
  teleport: 'Объём передачи и цена энергии'
} as const;

export const ENHANCER_NAMES: Record<EnhancerType, string> = { might: 'Мощь', precision: 'Точность', flow: 'Поток', resonance: 'Резонанс' };
export const COMMAND_KIND_NAMES: Record<CommandKind, string> = { mine: 'Добыть', mineRare: 'Добыть редкую', process: 'Переработать', deposit: 'Сдать в котёл' };

export function factionName(player: PlayerState): string {
  return FACTION_NAMES[player.faction];
}

export function factionWeapons(player: PlayerState) {
  return WEAPONS.filter((w) => w.faction === player.faction);
}

export function structureList(player: PlayerState) {
  return STRUCTURES.map((id) => ({ id, name: STRUCTURE_NAMES[id], hint: STRUCTURE_HINT[id], level: player.structures[id] }));
}
```

- [ ] **Step 2: Написать `apps/client/src/ui/screens.ts`**

```ts
import {
  ALL_COLORS,
  COMMAND_ENERGY_COST,
  COMM_SLOTS,
  DEPOSIT_WINDOW_MS,
  FACTION_NAMES,
  MAX_DRILL_LEVEL,
  MAX_ENHANCER_LEVEL,
  ORE_LEVELS,
  PROCESS_BATCH,
  REACTOR_CAPACITY,
  REACTOR_GEN,
  SEASON_DRILL5_TARGET,
  STORAGE_CAPACITY,
  TELEPORT_ENERGY_PER_UNIT,
  TELEPORT_MAX_SEND,
  energyCapacity,
  oreKey,
  slotCount,
  storageUsed,
  upgradeCost,
  type FactionId,
  type OreColor,
  type OreLevel,
  type PlayerState,
  type StructureId
} from '@novus/shared';
import { request } from '../api';
import { store } from '../store';
import { COLOR_NAMES, errorText, escapeHtml, formatNumber, formatTime, levelBadge } from './format';
import { COMMAND_KIND_NAMES, ENHANCER_NAMES, factionName, factionWeapons, structureList, type TabId } from './tabs';
import { showToast } from './toast';

interface FactionRow {
  id: FactionId;
  pot: number;
  seasonScore: number;
  drill5Count: number;
}

interface RankRow {
  faction: FactionId;
  place: number;
  score: number;
  multiplier: number;
}

/** Данные экрана, которых нет в состоянии игрока: приходят с сервера. */
interface ScreenData {
  factions?: FactionRow[];
  ranking?: RankRow[];
  depositOpen?: boolean;
  seasonState?: string;
  nextChipWarAt?: number;
  token?: string;
  place?: number;
  multiplier?: number;
  final?: boolean;
  secondGameUrl?: string;
  gapText?: string;
}

/** Номер последнего рендера: устаревший ответ не должен перерисовывать экран. */
let renderSeq = 0;

const DEPOSIT_HOURS = Math.round(DEPOSIT_WINDOW_MS / 3_600_000);

function structureEffect(id: StructureId, level: number): string {
  if (id === 'storage') return `вместимость ${STORAGE_CAPACITY[level]}`;
  if (id === 'reactor') return `${REACTOR_GEN[level]}/с, ёмкость ${REACTOR_CAPACITY[level]}`;
  if (id === 'comm') return `слотов ${COMM_SLOTS[level]}`;
  return `${TELEPORT_MAX_SEND[level]} за передачу, ${TELEPORT_ENERGY_PER_UNIT[level]} энергии за единицу`;
}

/** Хватает ли руды на улучшение: только для показа кнопки, прогресс считает сервер. */
function canUpgrade(player: PlayerState, id: StructureId): boolean {
  const cost = upgradeCost(player, id);
  return cost !== null && (player.stock[oreKey(cost.level, cost.color)] ?? 0) >= cost.amount;
}

function firstFreeSlot(player: PlayerState): number | null {
  for (let slot = 0; slot < slotCount(player); slot++) {
    if (!player.enhancers.some((e) => e.slot === slot)) return slot;
  }
  return null;
}

export function html(player: PlayerState, tab: TabId, extra: ScreenData): string {
  if (tab === 'base') {
    const maxSend = TELEPORT_MAX_SEND[player.structures.teleport];
    const canSend = extra.depositOpen === true && storageUsed(player) > 0;
    return `
      <h2>База</h2>
      ${structureList(player)
        .map((s) => {
          const cost = upgradeCost(player, s.id);
          const costText = cost ? `${cost.amount} ${COLOR_NAMES[cost.color]} +${cost.level}` : 'максимум';
          return `<div class="card"><b>${s.name}</b> · ур. ${s.level}
            <div class="dim">${s.hint}: ${structureEffect(s.id, s.level)}</div>
            <button data-upgrade="${s.id}" ${canUpgrade(player, s.id) ? '' : 'disabled'}>Улучшить: ${costText}</button></div>`;
        })
        .join('')}
      <h3>Переработка</h3>
      <div class="card">
        <select id="process-level">${ORE_LEVELS.map((l) => `<option value="${l}">+${l}</option>`).join('')}</select>
        <select id="process-color">${ALL_COLORS.map((c) => `<option value="${c}">${COLOR_NAMES[c]}</option>`).join('')}</select>
        <button data-action="process">Переработать ${PROCESS_BATCH}</button>
        <div class="dim">Усилителей: ${player.enhancers.length}</div>
      </div>
      <h3>Телепорт</h3>
      <div class="card">
        <button data-action="send" ${canSend ? '' : 'disabled'}>Отправить до ${maxSend} руды в котёл</button>
        <div class="dim">${extra.depositOpen ? 'Окно сдачи открыто' : `Окно сдачи закрыто — откроется за ${DEPOSIT_HOURS} ч. до ЧВ`}</div>
      </div>`;
  }

  if (tab === 'drill') {
    const freeSlot = firstFreeSlot(player);
    return `
      <h2>Бур ${player.drill}</h2>
      <div class="card"><label><input type="checkbox" data-action="autotap" ${player.autoTap ? 'checked' : ''}/> Авто-тап</label></div>
      <h3>Слоты (${slotCount(player)})</h3>
      ${Array.from({ length: slotCount(player) }, (_, slot) => {
        const equipped = player.enhancers.find((e) => e.slot === slot);
        return `<div class="card${equipped ? ` item lvl-${equipped.level}` : ''}">Слот ${slot + 1}: ${equipped ? `${ENHANCER_NAMES[equipped.type]} ${levelBadge(equipped.level)} <button data-unequip="${equipped.id}">Снять</button>` : 'пусто'}</div>`;
      }).join('')}
      <h3>Усилители</h3>
      ${player.enhancers
        .filter((e) => e.slot === null)
        .map((e) => {
          const partner = player.enhancers.some((o) => o.id !== e.id && o.slot === null && o.type === e.type && o.level === e.level);
          const canMerge = partner && e.level < MAX_ENHANCER_LEVEL;
          return `<div class="card item lvl-${e.level}">${ENHANCER_NAMES[e.type]} ${levelBadge(e.level)}
          <button data-equip="${e.id}" ${freeSlot === null ? 'disabled' : ''}>Надеть</button>
          <button data-merge="${e.id}" ${canMerge ? '' : 'disabled'}>Слить</button></div>`;
        })
        .join('') || '<div class="dim">Нет свободных усилителей</div>'}`;
  }

  if (tab === 'comm') {
    return `
      <h2>Связь</h2>
      <div class="dim">Слотов: ${player.commands.length}/${COMM_SLOTS[player.structures.comm]} · энергия ${formatNumber(player.energy)}/${formatNumber(energyCapacity(player))}</div>
      ${player.commands
        .map((c) => {
          const action = !c.accepted
            ? `<button data-accept="${c.id}">Принять (${COMMAND_ENERGY_COST} энергии)</button>`
            : c.progress >= c.target
              ? `<button data-claim="${c.id}">Забрать</button>`
              : '<span class="dim">выполняется</span>';
          return `<div class="card"><b>${COMMAND_KIND_NAMES[c.kind]}</b> ${c.color ? COLOR_NAMES[c.color] : ''} ${c.oreLevel ? levelBadge(c.oreLevel) : ''}
            <div class="dim">${c.progress}/${c.target} · награда ${c.rewardContribution} вклада, ${c.rewardEnergy} энергии</div>
            ${action}</div>`;
        })
        .join('') || '<div class="dim">Приказов нет</div>'}`;
  }

  if (tab === 'profile') {
    const ranking = extra.ranking ?? [];
    return `
      <h2>${escapeHtml(player.name)}</h2>
      <div class="card">Фракция: ${factionName(player)}<br/>Вклад: ${player.contribution}<br/>Отправлено руды: ${player.deposited}</div>
      <h3>Фракции</h3>
      ${extra.factions
        ? extra.factions
            .map((f) => {
              const rank = ranking.find((r) => r.faction === f.id);
              return `<div class="card${f.id === player.faction ? ' mine' : ''}"><b>${FACTION_NAMES[f.id]}</b>${rank ? ` · ${rank.place} место` : ''}
                <div class="dim">Сезонный зачёт: ${f.seasonScore} · котёл: ${f.pot} · буров ${MAX_DRILL_LEVEL} ур.: ${f.drill5Count}/${SEASON_DRILL5_TARGET}</div></div>`;
            })
            .join('')
        : '<div class="dim">Нет данных</div>'}
      <h3>Оружие</h3>
      ${factionWeapons(player)
        .map(
          (w) => `<div class="card"><b>${w.name}</b> · ${w.cost} очков
            ${player.weapons.includes(w.id) ? '<span class="dim">куплено</span>' : `<button data-buy="${w.id}" ${player.contribution >= w.cost ? '' : 'disabled'}>Купить</button>`}</div>`
        )
        .join('')}
      <button data-action="desant">Высадка</button>`;
  }

  if (tab === 'desant') {
    if (extra.seasonState === 'pending') {
      return `
      <h2>Высадка</h2>
      <div class="card">Сезон начнётся с первой чип-войны.<br/>До неё места фракций не определяются, жетон десанта не выдаётся.</div>
      <div class="card">Ближайшая ЧВ через <b>${formatTime((extra.nextChipWarAt ?? 0) - Date.now())}</b></div>`;
    }
    return `
      <h2>Высадка</h2>
      <div class="card">Место фракции: <b>${extra.place ?? '—'}</b><br/>Множитель стартовых ресурсов: <b>×${extra.multiplier ?? 1}</b><br/>${extra.final ? 'Сезон завершён — жетон финальный' : 'Сезон идёт — жетон обновится после следующей ЧВ'}</div>
      <div class="card"><div class="dim">Отставание от следующего места</div><b>${extra.gapText ?? '—'}</b></div>
      <div class="card"><div class="dim">Прогресс сезона: игроки с буром ${MAX_DRILL_LEVEL}</div>
        ${(extra.factions ?? [])
          .map(
            (f) =>
              `<div class="quota-row"><span>${FACTION_NAMES[f.id]}</span><i class="bar"><i style="width:${Math.min(100, (f.drill5Count / SEASON_DRILL5_TARGET) * 100)}%"></i></i><b>${f.drill5Count}/${SEASON_DRILL5_TARGET}</b></div>`
          )
          .join('')}
      </div>
      <div class="card"><div class="dim">Жетон десанта</div><textarea readonly id="desant-token">${extra.token ?? ''}</textarea></div>
      ${extra.secondGameUrl ? `<a class="button" href="${extra.secondGameUrl}">Перейти во вторую игру</a>` : '<div class="dim">Вторая игра ещё не открыта</div>'}`;
  }

  return '';
}

export async function renderScreen(tab: TabId, root: HTMLElement): Promise<void> {
  const player = store.player;
  if (!player || tab === 'mine') return;
  const seq = ++renderSeq;
  const extra: ScreenData = {};
  if (tab === 'profile' || tab === 'desant') {
    const faction = await request<{ factions: FactionRow[]; ranking: RankRow[] }>('GET', '/api/faction');
    extra.factions = faction.factions;
    extra.ranking = faction.ranking;
  }
  if (tab === 'base') {
    const season = await request<{ depositOpen: boolean }>('GET', '/api/season');
    extra.depositOpen = season.depositOpen;
  }
  if (tab === 'desant') {
    const season = await request<{ season: { state: string }; nextChipWarAt: number }>('GET', '/api/season');
    extra.seasonState = season.season.state;
    extra.nextChipWarAt = season.nextChipWarAt;
    // До первой ЧВ мест нет и жетон не выдаётся (сервер отвечает 409).
    if (season.season.state !== 'pending') {
      const desant = await request<{ token: string; place: number; multiplier: number; final: boolean; secondGameUrl: string }>('GET', '/api/desant');
      extra.token = desant.token;
      extra.place = desant.place;
      extra.multiplier = desant.multiplier;
      extra.final = desant.final;
      extra.secondGameUrl = desant.secondGameUrl;
      const ranking = extra.ranking ?? [];
      const mine = ranking.find((r) => r.faction === player.faction);
      const above = mine ? ranking.find((r) => r.place === mine.place - 1) : undefined;
      extra.gapText = !mine || !above
        ? 'Фракция лидирует'
        : above.score > mine.score
          ? `${above.score - mine.score} руды до ${above.place} места`
          : `Равный зачёт — место решают буры ${MAX_DRILL_LEVEL} и время`;
    }
  }
  // Пока летел ответ, экран могли переключить или обновить ещё раз: устаревший ответ не рисуем.
  if (seq !== renderSeq) return;
  // Признак открытого экрана для проверок в браузере.
  root.dataset.tab = tab;
  root.innerHTML = html(player, tab, extra);
  bind(root, tab);
}

function bind(root: HTMLElement, tab: TabId): void {
  const player = store.player!;
  const rerender = () => renderScreen(tab, root).catch((error: unknown) => showToast(errorText(error)));
  const act = (path: string, body: unknown, done?: (data: any) => void) =>
    void store
      .run(path, body)
      .then((data) => {
        done?.(data);
        return rerender();
      })
      .catch((error: unknown) => {
        showToast(errorText(error));
        // Вернуть экран к состоянию сервера: например, тумблер авто-тапа после отказа.
        return rerender();
      });

  root.querySelectorAll<HTMLButtonElement>('[data-upgrade]').forEach((b) =>
    b.addEventListener('click', () => act('/api/upgrade', { structure: b.dataset.upgrade }))
  );
  root.querySelector('[data-action="process"]')?.addEventListener('click', () => {
    const level = Number((root.querySelector('#process-level') as HTMLSelectElement).value) as OreLevel;
    const color = (root.querySelector('#process-color') as HTMLSelectElement).value as OreColor;
    act('/api/process', { level, color });
  });
  root.querySelector('[data-action="send"]')?.addEventListener('click', () =>
    act('/api/teleport/send', { amount: 1_000_000 }, (data: { sent: number }) => showToast(`Отправлено руды: ${data.sent}`))
  );
  root.querySelector<HTMLInputElement>('[data-action="autotap"]')?.addEventListener('change', (event) =>
    act('/api/autotap', { on: (event.target as HTMLInputElement).checked })
  );
  root.querySelectorAll<HTMLButtonElement>('[data-equip]').forEach((b) =>
    b.addEventListener('click', () => {
      const slot = firstFreeSlot(player);
      if (slot !== null) act('/api/equip', { id: b.dataset.equip, slot });
    })
  );
  root.querySelectorAll<HTMLButtonElement>('[data-unequip]').forEach((b) =>
    b.addEventListener('click', () => act('/api/unequip', { id: b.dataset.unequip }))
  );
  root.querySelectorAll<HTMLButtonElement>('[data-merge]').forEach((b) =>
    b.addEventListener('click', () => {
      const source = player.enhancers.find((e) => e.id === b.dataset.merge);
      const partner = player.enhancers.find((e) => e.id !== source?.id && e.slot === null && e.type === source?.type && e.level === source?.level);
      if (source && partner) act('/api/merge', { a: source.id, b: partner.id });
    })
  );
  root.querySelectorAll<HTMLButtonElement>('[data-accept]').forEach((b) =>
    b.addEventListener('click', () => act('/api/commands/accept', { id: b.dataset.accept }))
  );
  root.querySelectorAll<HTMLButtonElement>('[data-claim]').forEach((b) =>
    b.addEventListener('click', () => act('/api/commands/claim', { id: b.dataset.claim }))
  );
  root.querySelectorAll<HTMLButtonElement>('[data-buy]').forEach((b) =>
    b.addEventListener('click', () => act('/api/buy-weapon', { weaponId: b.dataset.buy }))
  );
  root.querySelector('[data-action="desant"]')?.addEventListener('click', () => {
    document.dispatchEvent(new CustomEvent('novus:open', { detail: 'desant' }));
  });
}
```

- [ ] **Step 2b: Написать `apps/client/src/ui/toast.ts` и дополнить `apps/client/src/ui/format.ts`**

Отклонённое действие должно объяснять причину: сервер отвечает короткими кодами (`invalid action`,
`deposit window closed`), игроку нужен русский текст. Тост виден поверх любого экрана и не зависит от прокрутки.

```ts
/** Всплывающая строка над навигацией: причины отказов и подтверждения действий. */
const TOAST_MS = 4000;

let toast: HTMLElement | null = null;
let timer: number | null = null;

export function mountToast(root: HTMLElement): void {
  toast = document.createElement('div');
  toast.className = 'toast';
  toast.setAttribute('role', 'status');
  root.appendChild(toast);
}

export function showToast(message: string): void {
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('open');
  if (timer !== null) window.clearTimeout(timer);
  timer = window.setTimeout(() => toast?.classList.remove('open'), TOAST_MS);
}
```

В `apps/client/src/ui/format.ts` добавить импорты `DEPOSIT_WINDOW_MS` из `@novus/shared` и `ApiError` из `../api`,
а в конец файла — две функции:

```ts
const HTML_ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Экранирует пользовательский текст (имя игрока) перед вставкой в разметку. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => HTML_ENTITIES[ch]);
}

/** Причина отказа по-русски: сервер отвечает короткими кодами без текста для игрока. */
export function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 400) return 'Не хватает ресурсов или действие недоступно';
    if (error.status === 401) return 'Сессия истекла — перезапустите игру';
    if (error.status === 403) return `Окно сдачи закрыто — откроется за ${Math.round(DEPOSIT_WINDOW_MS / 3_600_000)} ч. до ЧВ`;
    if (error.status === 429) return 'Слишком много действий — подождите секунду';
    if (error.status >= 500) return 'Сервер недоступен — попробуйте позже';
  }
  return 'Не удалось выполнить действие — проверьте соединение';
}
```

- [ ] **Step 2a: Написать `apps/client/src/live.ts`**

Сервер шлёт в `/ws` два вида сообщений: `{ type: 'faction', faction, pot }` после каждой
отправки руды и `{ type: 'chipwar', ranking }` после ЧВ. Клиент не считает прогресс:
получив сообщение, он перерисовывает открытый экран, а после ЧВ переставляет таймер.

```ts
// apps/client/src/live.ts
export const LIVE_EVENT = 'novus:live';

export interface LiveMessage {
  type: 'faction' | 'chipwar';
  faction?: string;
  pot?: number;
  ranking?: unknown[];
}

/**
 * Подключается к /ws и переподключается через 5 секунд после обрыва.
 * Возвращает функцию, которая закрывает соединение.
 */
export function connectLive(onChipWar: () => void): () => void {
  let socket: WebSocket | null = null;
  let retry: number | null = null;
  let closed = false;

  const open = () => {
    if (closed) return;
    socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    socket.addEventListener('message', (event) => {
      let message: LiveMessage;
      try {
        message = JSON.parse(String(event.data)) as LiveMessage;
      } catch {
        return;
      }
      if (message.type === 'chipwar') onChipWar();
      document.dispatchEvent(new CustomEvent(LIVE_EVENT, { detail: message }));
    });
    socket.addEventListener('close', () => {
      if (!closed) retry = window.setTimeout(open, 5000);
    });
  };
  open();

  return () => {
    closed = true;
    if (retry !== null) window.clearTimeout(retry);
    socket?.close();
  };
}
```

- [ ] **Step 3: Написать `apps/client/src/ui/nav.ts` и подключить его в `main.ts`**

```ts
import { LIVE_EVENT } from '../live';
import { errorText } from './format';
import { renderScreen } from './screens';
import { TABS, type TabId } from './tabs';
import { mountToast, showToast } from './toast';

export function mountScreens(root: HTMLElement): void {
  mountToast(root);
  const panel = document.createElement('div');
  panel.className = 'panel';
  const nav = document.createElement('nav');
  nav.className = 'nav';
  nav.innerHTML = TABS.map((tab) => `<button data-tab="${tab.id}">${tab.label}</button>`).join('');

  let current: TabId = 'mine';
  const open = (tab: TabId) => {
    current = tab;
    // «Высадка» открывается поверх «Профиля»: подсвечиваем его.
    const active = tab === 'desant' ? 'profile' : tab;
    nav.querySelectorAll<HTMLButtonElement>('button').forEach((button) => {
      button.classList.toggle('active', button.dataset.tab === active);
    });
    if (tab === 'mine') {
      panel.classList.remove('open');
      return;
    }
    panel.classList.add('open');
    void renderScreen(tab, panel).catch((error: unknown) => showToast(errorText(error)));
  };

  nav.querySelectorAll<HTMLButtonElement>('button').forEach((button) => {
    button.addEventListener('click', () => open(button.dataset.tab as TabId));
  });
  document.addEventListener('novus:open', (event) => open((event as CustomEvent<TabId>).detail));
  // Котёл и рейтинг меняются на сервере: перерисовываем открытый экран.
  document.addEventListener(LIVE_EVENT, () => {
    if (current !== 'mine') void renderScreen(current, panel).catch((error: unknown) => showToast(errorText(error)));
  });
  root.append(panel, nav);
  open('mine');
}
```

В `apps/client/src/main.ts` добавить импорты `import { connectLive } from './live';` и
`import { mountScreens } from './ui/nav';`, вызвать `mountScreens(ui);` в `startGame()` сразу
после `ui.appendChild(hud);`, а разовый запрос `/api/season` заменить на функцию
`refreshSeason()` и подписку на WebSocket:

```ts
  const refreshSeason = () => {
    void request<{ nextChipWarAt: number }>('GET', '/api/season')
      .then((data) => {
        chipWarAt = data.nextChipWarAt;
        setNextChipWar(data.nextChipWarAt);
      })
      .catch(() => {});
  };
  refreshSeason();
  connectLive(refreshSeason);
```

Сообщение `chipwar` приходит после каждой ЧВ: `refreshSeason` переставляет таймер на следующую ЧВ.

- [ ] **Step 4: Добавить стили экранов в `styles.css`**

```css
.nav { position: absolute; left: 0; right: 0; bottom: 0; height: 56px; display: grid; grid-template-columns: repeat(5, 1fr); background: var(--panel); border-top: 1px solid var(--line); }
.nav button { background: none; border: 0; color: var(--dim); font-size: 12px; font-family: inherit; }
.nav button:active { color: var(--accent); }
.panel { position: absolute; left: 0; right: 0; top: 0; bottom: 56px; background: var(--bg); overflow-y: auto; padding: 12px; display: none; }
.panel.open { display: block; }
.panel h2 { margin: 0 0 10px; font-size: 18px; }
.panel h3 { margin: 14px 0 6px; font-size: 14px; color: var(--accent); }
.card { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 10px; margin-bottom: 8px; font-size: 13px; }
.card.item { border-width: 2px; }
.card.item.lvl-1 { border-color: var(--lvl-1); }
.card.item.lvl-2 { border-color: var(--lvl-2); }
.card.item.lvl-3 { border-color: var(--lvl-3); }
.card.item.lvl-4 { border-color: var(--lvl-4); }
.card.item.lvl-5 { border-color: var(--lvl-5); }
.card.mine { border-color: var(--accent); }
.card button { margin-top: 6px; margin-right: 6px; padding: 6px 10px; background: var(--line); color: var(--text); border: 0; border-radius: 6px; font-family: inherit; }
.card button:disabled { opacity: 0.4; }
.card select { background: #0b0f1a; color: var(--text); border: 1px solid var(--line); border-radius: 6px; padding: 6px; margin-right: 6px; }
.dim { color: var(--dim); font-size: 12px; margin-top: 4px; }
.button { display: block; text-align: center; padding: 10px; background: var(--accent); color: #06121f; border-radius: 6px; text-decoration: none; font-weight: 700; }
textarea { width: 100%; height: 90px; background: #0b0f1a; color: var(--dim); border: 1px solid var(--line); border-radius: 6px; font-family: monospace; font-size: 10px; }
.onboarding { margin: auto; padding: 20px; display: flex; flex-direction: column; gap: 10px; width: min(320px, 90vw); }
.onboarding button { padding: 12px; background: var(--panel); color: var(--text); border: 1px solid var(--line); border-radius: 8px; font-size: 16px; }
.nav button.active { color: var(--accent); }
.toast { position: absolute; left: 12px; right: 12px; bottom: 68px; z-index: 5; padding: 10px 12px; background: #2a1420; border: 1px solid #ff8a93; border-radius: 8px; color: #ffd9dd; font-size: 13px; display: none; }
.toast.open { display: block; }
```

- [ ] **Step 4a: Тесты экранов — `apps/client/test/screens.test.ts`**

`html()` — чистая функция, её ветки проверяются без браузера; `renderScreen` с подменённым
`request` кодирует правило «до первой ЧВ жетон не запрашивается».

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_DRILL_LEVEL, PROCESS_BATCH, TELEPORT_MAX_SEND, createPlayerState, type PlayerState } from '@novus/shared';

const { requests } = vi.hoisted(() => ({ requests: [] as string[] }));

vi.mock('../src/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/api')>();
  return {
    ...actual,
    request: vi.fn(async (_method: string, path: string) => {
      requests.push(path);
      if (path === '/api/faction') {
        return {
          factions: [
            { id: 'crystal', pot: 10, seasonScore: 0, drill5Count: 0 },
            { id: 'vortex', pot: 0, seasonScore: 0, drill5Count: 0 },
            { id: 'shadow', pot: 0, seasonScore: 0, drill5Count: 0 }
          ],
          ranking: []
        };
      }
      if (path === '/api/season') return { season: { state: 'pending' }, nextChipWarAt: Date.now() + 3_600_000, depositOpen: false };
      throw new actual.ApiError(404, { error: 'unexpected' });
    })
  };
});

import { ApiError } from '../src/api';
import { store } from '../src/store';
import { errorText } from '../src/ui/format';
import { html, renderScreen } from '../src/ui/screens';

function player(overrides: Partial<PlayerState> = {}): PlayerState {
  return { ...createPlayerState('p1', 'Тест', 'crystal', Date.now()), ...overrides };
}

/** Заглушка корня экрана: разметки нет, обработчикам нечего привязывать. */
function fakeRoot(): HTMLElement {
  return { dataset: {}, innerHTML: '', querySelector: () => null, querySelectorAll: () => [] } as unknown as HTMLElement;
}

beforeEach(() => {
  requests.length = 0;
});

describe('экраны', () => {
  it('до первой ЧВ на экране Высадки нет жетона', () => {
    const markup = html(player(), 'desant', { seasonState: 'pending', nextChipWarAt: Date.now() + 1000 });
    expect(markup).not.toContain('desant-token');
    expect(markup).toContain('Сезон начнётся с первой чип-войны');
  });

  it('до первой ЧВ экран Высадки не запрашивает жетон', async () => {
    store.setPlayer(player());
    await renderScreen('desant', fakeRoot());
    expect(requests).toContain('/api/faction');
    expect(requests).not.toContain('/api/desant');
  });

  it('пока в рейтинге нет мест, профиль не показывает место', () => {
    const markup = html(player(), 'profile', { factions: [{ id: 'crystal', pot: 10, seasonScore: 0, drill5Count: 0 }], ranking: [] });
    expect(markup).not.toContain('место');
    expect(markup).toContain(`буров ${MAX_DRILL_LEVEL} ур.`);
  });

  it('кнопка улучшения неактивна без руды и при максимуме', () => {
    expect(html(player(), 'base', { depositOpen: false })).toContain('data-upgrade="storage" disabled');
    const rich = player({ stock: { '1:black': 100 } });
    expect(html(rich, 'base', { depositOpen: false })).not.toContain('data-upgrade="storage" disabled');
    const maxed = player({ structures: { storage: 5, reactor: 1, comm: 1, teleport: 1 } });
    const markup = html(maxed, 'base', { depositOpen: false });
    expect(markup).toContain('data-upgrade="storage" disabled');
    expect(markup).toContain('максимум');
  });

  it('подписи берут числа из конфига', () => {
    const markup = html(player({ stock: { '1:red': 10 } }), 'base', { depositOpen: true });
    expect(markup).toContain(`Переработать ${PROCESS_BATCH}`);
    expect(markup).toContain(`Отправить до ${TELEPORT_MAX_SEND[1]} руды`);
  });

  it('сдача недоступна вне окна и с пустым хранилищем', () => {
    expect(html(player({ stock: { '1:red': 10 } }), 'base', { depositOpen: false })).toContain('data-action="send" disabled');
    expect(html(player(), 'base', { depositOpen: true })).toContain('data-action="send" disabled');
    expect(html(player({ stock: { '1:red': 10 } }), 'base', { depositOpen: true })).not.toContain('data-action="send" disabled');
  });

  it('имя игрока не ломает разметку', () => {
    const markup = html(player({ name: '<b>Вася</b>' }), 'profile', { factions: [], ranking: [] });
    expect(markup).toContain('&lt;b&gt;Вася&lt;/b&gt;');
    expect(markup).not.toContain('<b>Вася</b>');
  });

  it('без свободного слота «Надеть» неактивна', () => {
    const full = player({
      drill: 1,
      enhancers: [
        { id: 'e1', type: 'might', level: 1, slot: 0 },
        { id: 'e2', type: 'flow', level: 1, slot: null }
      ]
    });
    expect(html(full, 'drill', {})).toContain('data-equip="e2" disabled');
    const free = player({ drill: 1, enhancers: [{ id: 'e2', type: 'flow', level: 1, slot: null }] });
    expect(html(free, 'drill', {})).not.toContain('data-equip="e2" disabled');
  });

  it('текст отказа понятен игроку', () => {
    expect(errorText(new ApiError(403, { error: 'deposit window closed' }))).toContain('Окно сдачи закрыто');
    expect(errorText(new ApiError(400, { error: 'invalid action' }))).toContain('Не хватает ресурсов');
    expect(errorText(new TypeError('network'))).toContain('соединение');
  });
});
```

- [ ] **Step 5: Проверить типы, тесты и сборку**

Run: `npx tsc -p apps/client/tsconfig.json --noEmit && npm test && npm run build`
Expected: без ошибок, тесты зелёные.

- [ ] **Step 6: Коммит**

```bash
git add apps/client
git commit -m "feat: base, drill, comm, profile and desant screens with bottom navigation"
```
Коммит правок по итогам ревью (после первого коммита задачи):

```bash
git add apps/client shared apps/server
git commit -m "fix: screens report rejected actions, take numbers from config and label the teleport honestly"
```

---

### Task 14: Арт — генерация, нормализация, подключение

**Files:**
- Create: `art/prompts.md`, `art/requests/*.json`, `apps/client/src/assets/*.png`
- Modify: `apps/client/src/assets.ts`, `apps/client/src/scenes/MineScene.ts`, `apps/client/src/ui/hud.ts`, `apps/client/src/ui/screens.ts`, `apps/client/src/ui/nav.ts`, `apps/client/src/styles.css`, `.gitignore`

**Interfaces:**
- Consumes: `ASSETS` из Task 12, `normalize_sprite_strip.py` из плагина game-studio.
- Produces: PNG-файлы в `apps/client/src/assets/`, манифест `ASSETS`, собранный из файлов, и `icon(key, size)`.

Требуются навыки `image-generation:image-generation` и `mcode-tools-master`. Если генерация недоступна
или полоса получилась непригодной, игра остаётся на процедурной отрисовке и текстовых подписях:
`icon()` возвращает пустую строку для отсутствующего ключа, а сцена рисует астероид на канвасе.
Это рабочий вариант, а не заглушка.

Ассеты встраиваются в сборку (`import.meta.glob` с `?inline`), поэтому `dist` остаётся одним
`index.html` — как требует Global Constraints. Сырые генерации в `art/raw/` в репозиторий не
коммитятся (добавить `art/raw/` в `.gitignore`): их всегда можно получить заново из `art/requests/`.

- [ ] **Step 1: Записать промпты в `art/prompts.md`**

Все промпты — на английском, общий стиль: `crisp pixel art, limited palette, dark space sci-fi, no text, transparent background`.

| Файл | aspect_ratio | Запрос |
|---|---|---|
| `asteroid.png` | 1:1 | A single rocky asteroid with glowing mineral veins, top-down view, centered, crisp pixel art, dark space sci-fi, limited palette, transparent background, no text |
| `ore.png` | 5:1 | A horizontal strip of 5 separate ore chunk icons in a row, equal spacing: red, blue, green, dark grey, golden rare; crisp pixel art, limited palette, transparent background, no text, no frames |
| `enhancers.png` | 4:1 | A horizontal strip of 4 separate glowing crystal socket icons in a row: red power, blue precision, green flow, dark resonance; crisp pixel art, transparent background, no text |
| `structures.png` | 4:1 | A horizontal strip of 4 separate small base building icons in a row: storage silo, energy reactor, antenna station, teleporter pad; crisp pixel art, transparent background, no text |
| `drills.png` | 5:1 | A horizontal strip of 5 separate mining drill icons in a row, from simple to advanced; crisp pixel art, transparent background, no text |
| `weapons-crystal.png`, `weapons-vortex.png`, `weapons-shadow.png` | 3:1 | A horizontal strip of 3 separate sci-fi weapon icons in a row: blade, rifle, heavy cannon; [red industrial / blue sleek / green shadowy] style; crisp pixel art, transparent background, no text |
| `base-crystal.png`, `base-vortex.png`, `base-shadow.png` | 9:16 | Interior of a small asteroid base hall, [red industrial / blue sleek / green shadowy] faction style, dark, low contrast background, crisp pixel art, limited palette, no text, no characters |

Порядок кадров в полосе задан таблицей — он становится порядком ключей в Step 3.

- [ ] **Step 2: Сгенерировать изображения**

Для каждого запроса создать `art/requests/<name>.json`:

```json
{ "requests": [{ "prompt": "<текст запроса>", "aspect_ratio": "<из таблицы>", "output_file": "<имя файла>" }] }
```

и выполнить:

```bash
mcode-tools connector call connector__matrix__generate_image --args-file art/requests/<name>.json
```

Скачать результат через `mcode-tools get_asset_url <node_id>` в `art/raw/`. Каждую картинку
посмотреть глазами: полоса должна делиться на нужное число кадров, а кадры — идти в заданном
порядке. Если полоса непригодна, перегенерировать (до трёх попыток на файл); если после этого она
всё ещё непригодна — не подключать её (см. правило выше).

- [ ] **Step 3: Нормализовать полосы в кадры**

Скрипт плагина лежит в `/workspace/.plugin-cache/*/scripts/` (найти через
`ls -d /workspace/.plugin-cache/*/scripts`, брать тот каталог, где есть `normalize_sprite_strip.py`).
Для каждой полосы:

```bash
python3 "<plugin-root>/scripts/normalize_sprite_strip.py" \
  --input art/raw/ore.png \
  --out-dir /tmp/novus-art/ore \
  --frames 5 \
  --frame-size 32
```

Затем переименовать кадры по порядку полосы в `apps/client/src/assets/<key>.png` (имена файлов
после нормализации уточнить через `ls` каталога вывода). Ключи:

| Полоса | Кадры → ключи |
|---|---|
| `ore.png` | `ore-red`, `ore-blue`, `ore-green`, `ore-black`, `ore-rare` |
| `enhancers.png` | `enhancer-might`, `enhancer-precision`, `enhancer-flow`, `enhancer-resonance` |
| `structures.png` | `structure-storage`, `structure-reactor`, `structure-comm`, `structure-teleport` |
| `drills.png` | `drill-1` … `drill-5` |
| `weapons-crystal.png` | `weapon-crystal-cutter`, `weapon-crystal-carbine`, `weapon-crystal-rail` |
| `weapons-vortex.png` | `weapon-vortex-blade`, `weapon-vortex-rifle`, `weapon-vortex-rail` |
| `weapons-shadow.png` | `weapon-shadow-blade`, `weapon-shadow-needler`, `weapon-shadow-emitter` |

Астероид и фоны баз уменьшить без нарезки:

```bash
python3 - <<'PY'
from PIL import Image
jobs = [
    ('art/raw/asteroid.png', 'apps/client/src/assets/asteroid.png', (256, 256)),
    ('art/raw/base-crystal.png', 'apps/client/src/assets/base-crystal.png', (360, 640)),
    ('art/raw/base-vortex.png', 'apps/client/src/assets/base-vortex.png', (360, 640)),
    ('art/raw/base-shadow.png', 'apps/client/src/assets/base-shadow.png', (360, 640)),
]
for src, dst, size in jobs:
    Image.open(src).convert('RGBA').resize(size, Image.LANCZOS).save(dst)
PY
```

- [ ] **Step 4: Собрать манифест в `apps/client/src/assets.ts`**

```ts
/// <reference types="vite/client" />

const files = import.meta.glob('./assets/*.png', { eager: true, query: '?inline', import: 'default' }) as Record<string, string>;

/** Ключи ассетов. Пустой манифест означает процедурную отрисовку. */
export const ASSETS: Record<string, string> = Object.fromEntries(
  Object.entries(files).map(([path, url]) => [path.replace(/^.*\/assets\//, '').replace(/\.png$/, ''), url])
);

/** Иконка по ключу; пустая строка, если ассета нет — тогда остаётся текст. */
export function icon(key: string, size = 16): string {
  const src = ASSETS[key];
  return src ? `<img class="icon" src="${src}" width="${size}" height="${size}" alt="" aria-hidden="true">` : '';
}
```

Проверено пробной сборкой: `vite build` с `viteSingleFile()` даёт один `index.html` со встроенными
`data:image/png;base64`, `tsc` чист.

- [ ] **Step 5: Подключить иконки и фон**

`scenes/MineScene.ts` — сцена грузит только свой ассет, иначе Phaser скачает в текстуры все иконки:

```ts
  preload(): void {
    if (ASSETS.asteroid) this.load.image('asteroid', ASSETS.asteroid);
  }
```

`ui/hud.ts` — импорт `icon` из `../assets` и строка руды в панели квоты:

`ui/hud.ts` — кнопка «Принять бур через телепорт» показывает причину отказа (находка ревью Task 13,
перенесена сюда, потому что файл всё равно меняется): импорты `errorText` из `./format` и `showToast` из `./toast`,
и обработчик:

```ts
  root.querySelector('[data-action="receive"]')?.addEventListener('click', () => {
    void store.run('/api/teleport/receive-drill', {}).catch((error: unknown) => showToast(errorText(error)));
  });
```

```ts
              `<div class="quota-row"><span>${icon('ore-' + p.color, 12)}${COLOR_NAMES[p.color]}</span><i class="bar"><i style="width:${(p.have / p.need) * 100}%"></i></i><b>${p.have}/${p.need}</b></div>`
```

`ui/screens.ts` — импорт `icon` из `../assets` и четыре правки:

- База: `<b>${icon('structure-' + s.id, 20)}${s.name}</b>`;
- Бур: `<h2>${icon('drill-' + Math.max(1, player.drill), 20)}Бур ${player.drill}</h2>`;
- слот и свободный усилитель: `${icon('enhancer-' + equipped.type)}${ENHANCER_NAMES[equipped.type]}` и `${icon('enhancer-' + e.type)}${ENHANCER_NAMES[e.type]}`;
- оружие: `<b>${icon('weapon-' + w.id, 20)}${w.name}</b>`.

`ui/nav.ts` — импорты `ASSETS` из `../assets` и `store` из `../store`; в `open()` до
`panel.classList.add('open')`:

```ts
    const baseBg = tab === 'base' ? ASSETS[`base-${store.player?.faction ?? ''}`] : undefined;
    panel.style.backgroundImage = baseBg ? `url(${baseBg})` : '';
```

`styles.css` — в конец файла:

```css
.icon { image-rendering: pixelated; vertical-align: middle; margin-right: 4px; }
/* Тост ничего не нажимает: он висит над навигацией 4 секунды и не должен перекрывать кнопки под ним. */
#ui > .toast { pointer-events: none; }
.quota-row { grid-template-columns: 84px 1fr 64px; }
.panel { background-size: cover; background-position: top center; background-repeat: no-repeat; image-rendering: pixelated; }
.panel[data-tab="base"] .card { background: rgba(20, 27, 45, 0.86); }
```

- [ ] **Step 6: Проверить**

Run: `npx tsc -p apps/client/tsconfig.json --noEmit && npm test && npm run build`
Expected: без ошибок; в `apps/client/dist` один `index.html`, в нём есть `data:image/png;base64` и нет внешних URL.

Браузер (headless Chromium, dev-вход): шахта с астероидом и иконками руды в панели квоты; База с
иконками сооружений и фоном фракции; Бур с иконкой бура и усилителей; Профиль с иконками оружия.
Панель квоты не должна вырасти: зазор между нижней жилой и панелью на 360×640, 360×700 и 430×932
остаётся положительным во всех состояниях HUD (как в проверке Task 12). Скриншоты — в
`.superpowers/sdd/2026-12-14-novus9-implementation/shots/task-14/`, не удалять.

- [ ] **Step 7: Коммит**

```bash
git add art apps/client .gitignore
git commit -m "feat: generated pixel-art assets wired into the client"
```

---

### Task 15: Прогон в браузере, сборка и инструкция

**Files:**
- Create: `apps/server/test/e2e/smoke.mjs`, `README.md`
- Modify: `apps/server/src/index.ts`, `apps/client/src/scenes/MineScene.ts`

**Interfaces:**
- Consumes: собранный клиент (`apps/client/dist`), сервер из Tasks 8–10.
- Produces: `npm run e2e` — сценарий, который поднимает сервер, открывает игру в headless Chromium и проверяет цикл тапов.

> Реализация отличается от сниппета Step 1 (причины — в отчёте задачи): сервер запускается через
> `node --import tsx` одним процессом, и e2e дожидается его выхода (через `npx` оставался осиротевший процесс,
> державший stdout); вместо фиксированного ожидания 2500 мс — опрос `GET /api/season` до готовности; имена
> скриншотов включают высоту (два экрана шириной 360); перед проверкой перекрытия жил e2e ждёт
> `dataset.veins`; маршрут `app.get('/')` не нужен — `express.static` сам отдаёт `index.html`.
>
> Правки по итогам ревью: проверка «счётчики изменились» должна смотреть на состояние сервера — после
> тапов страница перезагружается и `.hud-quota` сравнивается с исходным, а сумма добытого по пяти строкам
> должна вырасти; открытие «Базы» проверяется по `.panel.open[data-tab="base"] h2`; готовность сервера —
> по ответу `401 {"error":"unauthorized"}` на `/api/season` и живому процессу; ожидание выхода ограничено
> таймаутом с `SIGKILL`; README описывает установку Playwright на чистой машине и точное место чтения
> `PORT`/`DB_PATH`.

- [ ] **Step 0: Открыть положение жил для проверок**

Высота панели квоты меняется вместе с HUD (кнопка «Принять бур», предупреждение о полном
хранилище, иконки руды из Task 14), а ручной замер зазора был единственной защитой от
перекрытия жил. Чтобы e2e проверял это сам, сцена публикует координаты жил на канвасе.

В `apps/client/src/scenes/MineScene.ts`, в `layout()` после создания жил:

```ts
    // Координаты жил для браузерных проверок: e2e убеждается, что панель квоты их не перекрывает.
    this.game.canvas.dataset.veins = JSON.stringify(this.veins.map((vein) => [Math.round(vein.x), Math.round(vein.y)]));
```

- [ ] **Step 1: Написать `apps/server/test/e2e/smoke.mjs`**

```js
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const CHROME = process.env.CHROMIUM_PATH ?? '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const PORT = 3999;
const BASE = `http://localhost:${PORT}`;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  if (!existsSync('apps/client/dist/index.html')) throw new Error('сначала выполните npm run build');
  const server = spawn('npx', ['tsx', 'apps/server/src/index.ts'], {
    // Вход без подписи платформы включается только здесь: без него /api/auth ответит 401.
    env: { ...process.env, PORT: String(PORT), DB_PATH: ':memory:', ALLOW_DEV_AUTH: '1' },
    stdio: 'inherit'
  });
  try {
    await wait(2500);
    const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
    for (const viewport of [{ width: 360, height: 640 }, { width: 360, height: 700 }, { width: 430, height: 932 }]) {
      const page = await browser.newPage({ viewport });
      await page.goto(BASE);
      await page.getByRole('button', { name: 'Кристалл' }).click();
      await page.waitForSelector('.quota-row');
      // Ни одна жила не должна оказаться под панелью квоты: в точке жилы лежит канвас.
      const covered = await page.evaluate(() => {
        const canvas = document.getElementById('stage');
        const veins = JSON.parse(canvas.dataset.veins ?? '[]');
        return veins.filter(([x, y]) => document.elementFromPoint(x, y) !== canvas).length;
      });
      if (covered > 0) throw new Error(`панель квоты перекрывает жил: ${covered} при ${viewport.width}x${viewport.height}`);
      const before = await page.locator('.hud-quota').innerText();
      // Центральная жила лежит в середине свободной области между чипами и панелью квоты (см. ui/layout.ts).
      const vein = await page.evaluate(() => {
        const chips = document.querySelector('.hud-top').getBoundingClientRect();
        const quota = document.querySelector('.hud-quota').getBoundingClientRect();
        return { x: window.innerWidth / 2, y: (chips.bottom + quota.top) / 2 };
      });
      for (let i = 0; i < 12; i++) await page.mouse.click(vein.x, vein.y);
      await wait(1500);
      const after = await page.locator('.hud-quota').innerText();
      if (before === after) throw new Error(`счётчики не изменились при ${viewport.width}x${viewport.height}`);
      await page.getByRole('button', { name: 'База' }).click();
      await page.waitForSelector('.panel.open h2');
      await page.screenshot({ path: `apps/server/test/e2e/shot-${viewport.width}.png` });
      await page.close();
    }
    await browser.close();
    console.log('e2e ok');
  } finally {
    server.kill();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
```

- [ ] **Step 2: Научить сервер отдавать собранный клиент**

В `apps/server/src/index.ts` перед `server.listen` добавить:

```ts
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';

// Путь считается от файла, а не от рабочего каталога: сервер можно запускать откуда угодно.
const dist = fileURLToPath(new URL('../../client/dist', import.meta.url));
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get('/', (_req, res) => res.sendFile(fileURLToPath(new URL('index.html', new URL('../../client/dist/', import.meta.url)))));
}
```

- [ ] **Step 3: Запустить прогон**

Run: `npm run build && NODE_PATH=/usr/local/lib/node_modules npm run e2e`
Expected: `e2e ok`, три скриншота в `apps/server/test/e2e/` (в `.gitignore` добавить `apps/server/test/e2e/*.png`, чтобы скриншоты не попадали в коммит).

- [ ] **Step 4: Написать `README.md`**

Содержимое: назначение проекта, структура каталогов, команды (`npm install`, `npm test`, `npm run dev:server`, `npm run dev:client`, `npm run build`, `npm run e2e` — для e2e нужен `NODE_PATH` с глобальным Playwright и при необходимости `CHROMIUM_PATH`), переменные окружения (`TG_BOT_TOKEN`, `VK_APP_SECRET`, `DESANT_SECRET`, `SECOND_GAME_URL`, `DB_PATH`, `PORT`, `ALLOW_DEV_AUTH` — вход без подписи платформы, включать только при локальной разработке), публикация в VK Mini Apps и Telegram WebApp: игра отдаётся тем же сервером, что и API (относительные пути `/api` и `/ws`), поэтому в настройках мини-приложения и Web App указывается HTTPS-адрес сервера; отдельный статический хостинг `dist` потребовал бы CORS и абсолютного адреса API — в MVP не поддерживается; настройка чисел в `shared/src/config.ts`; арт: `art/prompts.md` и `art/requests/*.json` — запросы генерации, `apps/client/src/assets/*.png` — нормализованные кадры, встроенные в сборку, `art/raw/` не коммитится; `apps/server/test/e2e/smoke.mjs` проверяет в том числе, что панель квоты не перекрывает жилы.

- [ ] **Step 5: Коммит**

```bash
git add README.md apps/server apps/client .gitignore
git commit -m "feat: browser smoke test, static hosting and readme"
```

---

## Правки по итогам финального ревью ветки

Финальное ревью (пакет `review-767dc77..e38e749.diff`) нашло разрыв, которого не видели пошаговые
ревью: приказы выдаются только в `GET /api/commands`, а клиент его не вызывает — механика приказов
недоступна целиком. Одна волна правок закрывает это и сопутствующие находки.

- [ ] **A. Приказы и свежее состояние.** Выдача приказа переносится в `settle()` (сервер), чтобы каждый
  ответ с расчётом состояния содержал свежие приказы; `GET /api/commands` сохраняется. Клиент: вкладка
  «Связь» запрашивает `GET /api/commands` и обновляет игрока перед отрисовкой; после входа и при
  `visibilitychange` вызывается `store.refresh()` (`GET /api/state`). Тесты: сервер — после
  интервала приказ приходит в `/api/state` и `/api/mine`; клиент — экран «Связь» делает запрос.
- [ ] **B. Котёл и игрок в одной транзакции.** `/api/teleport/send`: `addToPot` и `save` в одной
  `db.transaction`; тест, который падает без транзакции.
- [ ] **C. Переработка без руды.** `/api/process` отвечает 400, если руды выбранного уровня и цвета меньше
  `PROCESS_BATCH`; 200 с `enhancer: null` остаётся для неудачного броска. Клиент блокирует кнопку
  без руды и показывает тост по результату («усилитель получен» / «не получился»).
- [ ] **D. Тик ЧВ не роняет процесс.** Тело `setInterval` в `index.ts` обёрнуто в `try/catch` с логом.
- [ ] **E. JSON-ошибки.** Финальный обработчик ошибок в `createApp`: 400 `{ error: 'bad request' }` на битое
  тело, 500 `{ error: 'server error' }` без стека; тест.
- [ ] **F. e2e до бура 1 (спека §8).** Фикстура БД с выполненной квотой уровня 1, `pendingDrill = 1` и энергией
  на приём: браузер нажимает «Принять бур через телепорт», HUD показывает «бур 1» и «Руда II». Без тестовых
  эндпоинтов в проде.
- [ ] **G. Дешёвые правки.** `formatNumber` (999 999 → «1.0 млн»); кнопка «Высадка» в «Профиле» получает стиль
  кнопок панели; подложка под `h3` на экране «База»; квантование трёх фонов баз (бандл 3,17 МБ);
  `escapeHtml` для `secondGameUrl` и жетона; ник VK из `vk_first_name`/`vk_last_name`, если они есть
  в подписанных параметрах; полоса бура в HUD (не выше +10 px к панели квоты); таймер до ЧВ на экране
  «Высадка», когда вторая игра не открыта; строгая валидация `taps`, `slot`, `on`;
  `verifyDesantToken` возвращает `null` на не-JSON теле; `/api/season` не отдаёт `createdAt`;
  колонка 9:16 на широком контейнере (VK desktop) с проверкой, что канвас и UI в одной колонке.
## Self-Review

**Покрытие спеки:** руда и квоты — Task 2; бур и его приём — Tasks 2, 3, 9; шансы — Task 2; усилители — Task 4; база, энергия, хранилище, связь, телепорт — Tasks 3, 5, 9; фракции и оружие — Tasks 9, 10; ЧВ и сезон — Task 10; жетон — Task 10; экраны — Tasks 12, 13; арт — Task 14; тестирование и сборка — Task 15.

**Согласованность типов:** `PlayerState` определён в Task 1 и не меняется; `createPlayerState` — Task 2; `settle` — Task 8; маршруты используют те же имена полей, что и симулятор. Поле `lastCommandAt` добавлено в Task 1, заполняется в Task 2, хранится в Task 6, используется в Task 9.

**Что проверено:** маршрут `/api/teleport/send` из Task 9 заменяется версией из Task 10, которая пополняет котёл фракции. Тест жетона в Task 10 использует `createPlayerState`, а не загрузку из БД.
