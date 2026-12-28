# Генератор астероидов: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Заменить статичный спрайт астероида процедурным 2.5D-телом, форма которого выводится из id игрока, и перевести жилы с семи фиксированных мест на сгенерированные узлы этого тела.

**Architecture:** Генератор живёт в `shared/src/asteroid.ts` и считает форму по сиду (FNV-1a от `PlayerState.id`) через `mulberry32`. Форма — контур, кратеры, узлы жил и функция рельефа; сервер знает из неё только число узлов, клиент рисует тело на canvas 2D в offscreen-текстуру Phaser. `Vein.spot` меняет смысл с позиции в фиксированном списке на индекс узла; схема БД не меняется.

**Tech Stack:** TypeScript 5.9, Vitest 3, Phaser 3.87, Canvas 2D, better-sqlite3, Node.js 22+.

## Global Constraints

- Спека: `docs/superpowers/specs/2026-12-22-asteroid-generator-design.md`. План реализует её без расширения объёма.
- Случай — только `mulberry32` из `shared/src/rng.ts`. Порядок вызовов `rng.next()` в генераторе фиксирован: контур → кратеры → число узлов → узлы → фазы рельефа.
- Сид = FNV-1a от строки `PlayerState.id`, приводится к `uint32`. В БД не хранится, миграций схемы нет.
- Узлов на астероиде не меньше 9: прежних мест было 7, поэтому индексы жил старых игроков (0–6) остаются валидными.
- Цвета — только из `shared/src/palette.ts`. Ни одного hex-литерала вне палитры: это проверяет `apps/client/test/design-system.test.ts`.
- Тексты, комментарии и сообщения коммитов — по-русски, как принято в репозитории.
- `docs/wiki/` не редактируется вручную: вики перегенерируется отдельно (`node scripts/export-repowiki.mjs`).
- Команды проекта: `npm test`, `npm run build`, `npm run e2e`, `npm run dev:server`, `npm run dev:client`.
- Один коммит — одно логическое изменение; в коммит попадают только файлы этой задачи.

---

### Task 1: Генератор астероида в `shared/`

**Files:**
- Create: `shared/src/asteroid.ts`
- Create: `shared/test/asteroid.test.ts`
- Modify: `shared/src/config.ts` (новые константы)
- Modify: `shared/src/index.ts` (экспорт модуля)

**Interfaces:**
- Consumes: `mulberry32(seed: number): Rng` из `shared/src/rng.ts`.
- Produces:
  - `asteroidSeed(playerId: string): number`
  - `asteroidShape(seed: number): AsteroidShape`
  - `asteroidNodeCount(seed: number): number`
  - `asteroidStartingNodes(seed: number): number[]`
  - типы `AsteroidNode { x: number; y: number }`, `AsteroidCrater { x: number; y: number; r: number }`, `AsteroidShape { seed: number; outline: { angle: number; radius: number }[]; craters: AsteroidCrater[]; nodes: AsteroidNode[]; heightAt(x: number, y: number): number }`
  - константы в `shared/src/config.ts`: `ASTEROID_NODES_MIN`, `ASTEROID_NODES_MAX`, `ASTEROID_CRATERS_MIN`, `ASTEROID_CRATERS_MAX`, `ASTEROID_NODE_MIN_DISTANCE`, `ASTEROID_NODE_RADIUS`, `ASTEROID_CRATER_CLEARANCE`, `STARTING_VEIN_COUNT`

- [ ] **Step 1: Добавить константы генератора в `shared/src/config.ts`**

В файл `shared/src/config.ts` в блок жил (после строки с `export const VEIN_SPOTS`, перед комментарием `/** Шанс появления мега-жилы на один ручной тап`) вставить:

```ts
/** Сколько узлов (мест для жил) на астероиде: случайно из промежутка. */
export const ASTEROID_NODES_MIN = 9;
export const ASTEROID_NODES_MAX = 13;
/** Сколько кратеров на астероиде: случайно из промежутка. */
export const ASTEROID_CRATERS_MIN = 3;
export const ASTEROID_CRATERS_MAX = 5;
/** Минимальная дистанция между узлами, в долях радиуса. */
export const ASTEROID_NODE_MIN_DISTANCE = 0.2;
/** Насколько далеко от центра может стоять узел, в долях радиуса. */
export const ASTEROID_NODE_RADIUS = 0.74;
/** Во сколько раз узел должен быть дальше от центра кратера, чем его радиус. */
export const ASTEROID_CRATER_CLEARANCE = 1.4;
/** Сколько жил у нового игрока сразу. */
export const STARTING_VEIN_COUNT = 2;
```

- [ ] **Step 2: Написать падающий тест `shared/test/asteroid.test.ts`**

Создать файл `shared/test/asteroid.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import {
  ASTEROID_CRATERS_MAX,
  ASTEROID_CRATERS_MIN,
  ASTEROID_NODE_MIN_DISTANCE,
  ASTEROID_NODES_MAX,
  ASTEROID_NODES_MIN
} from '../src/config';
import { asteroidNodeCount, asteroidSeed, asteroidShape, asteroidStartingNodes } from '../src/asteroid';

/** Радиус контура в заданном угле: ближайшая по углу вершина. */
function outlineRadiusAt(outline: { angle: number; radius: number }[], angle: number): number {
  let best = outline[0].radius;
  let bestDelta = Infinity;
  for (const point of outline) {
    let delta = Math.abs(point.angle - angle);
    if (delta > Math.PI) delta = Math.PI * 2 - delta;
    if (delta < bestDelta) {
      bestDelta = delta;
      best = point.radius;
    }
  }
  return best;
}

describe('генератор астероида', () => {
  it('один сид даёт одну и ту же форму', () => {
    const seed = asteroidSeed('player-1');
    const first = asteroidShape(seed);
    const second = asteroidShape(seed);
    expect(first.outline).toEqual(second.outline);
    expect(first.craters).toEqual(second.craters);
    expect(first.nodes).toEqual(second.nodes);
    expect(first.heightAt(0.3, -0.2)).toBeCloseTo(second.heightAt(0.3, -0.2), 12);
  });

  it('разные игроки получают разные астероиды', () => {
    expect(asteroidSeed('player-1')).not.toBe(asteroidSeed('player-2'));
  });

  it('число узлов и кратеров в заданных пределах', () => {
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
      const shape = asteroidShape(asteroidSeed(id));
      expect(shape.nodes.length).toBeGreaterThanOrEqual(ASTEROID_NODES_MIN);
      expect(shape.nodes.length).toBeLessThanOrEqual(ASTEROID_NODES_MAX);
      expect(shape.craters.length).toBeGreaterThanOrEqual(ASTEROID_CRATERS_MIN);
      expect(shape.craters.length).toBeLessThanOrEqual(ASTEROID_CRATERS_MAX);
      expect(asteroidNodeCount(asteroidSeed(id))).toBe(shape.nodes.length);
    }
  });

  it('узлы не попадают в кратеры', () => {
    const shape = asteroidShape(asteroidSeed('player-42'));
    for (const node of shape.nodes) {
      for (const crater of shape.craters) {
        expect(Math.hypot(crater.x - node.x, crater.y - node.y)).toBeGreaterThanOrEqual(crater.r * 1.4 - 1e-9);
      }
    }
  });

  it('узлы стоят не ближе минимальной дистанции друг к другу', () => {
    const shape = asteroidShape(asteroidSeed('player-42'));
    for (let i = 0; i < shape.nodes.length; i++) {
      for (let j = i + 1; j < shape.nodes.length; j++) {
        const distance = Math.hypot(shape.nodes[i].x - shape.nodes[j].x, shape.nodes[i].y - shape.nodes[j].y);
        expect(distance).toBeGreaterThanOrEqual(ASTEROID_NODE_MIN_DISTANCE - 1e-9);
      }
    }
  });

  it('узлы лежат внутри контура', () => {
    const shape = asteroidShape(asteroidSeed('player-42'));
    for (const node of shape.nodes) {
      const limit = outlineRadiusAt(shape.outline, Math.atan2(node.y, node.x));
      expect(Math.hypot(node.x, node.y)).toBeLessThan(limit);
    }
  });

  it('стартовые узлы — два разных индекса', () => {
    const seed = asteroidSeed('player-42');
    const nodes = asteroidStartingNodes(seed);
    expect(nodes).toHaveLength(2);
    expect(new Set(nodes).size).toBe(2);
    expect(asteroidNodeCount(seed)).toBeGreaterThanOrEqual(2);
  });
});
```

- [ ] **Step 3: Запустить тест и убедиться, что он падает**

Run: `npx vitest run shared/test/asteroid.test.ts`
Expected: FAIL — `Failed to resolve import "../src/asteroid"`.

- [ ] **Step 4: Создать `shared/src/asteroid.ts`**

Создать файл `shared/src/asteroid.ts`:

```ts
import {
  ASTEROID_CRATERS_MAX,
  ASTEROID_CRATERS_MIN,
  ASTEROID_CRATER_CLEARANCE,
  ASTEROID_NODE_MIN_DISTANCE,
  ASTEROID_NODE_RADIUS,
  ASTEROID_NODES_MAX,
  ASTEROID_NODES_MIN,
  STARTING_VEIN_COUNT
} from './config';
import { mulberry32 } from './rng';

/** Узел астероида: место, где может стоять жила. Координаты — доли радиуса. */
export interface AsteroidNode {
  x: number;
  y: number;
}

/** Кратер: вмятина на верхней грани астероида. */
export interface AsteroidCrater {
  x: number;
  y: number;
  /** Радиус кратера в долях радиуса астероида. */
  r: number;
}

/** Форма астероида: всё, что нужно, чтобы нарисовать тело и расставить жилы. */
export interface AsteroidShape {
  seed: number;
  /** Контур тела: угол и радиус вершины. */
  outline: { angle: number; radius: number }[];
  craters: AsteroidCrater[];
  nodes: AsteroidNode[];
  /** Высота рельефа в точке верхней грани: значение от -1 до 1. */
  heightAt(x: number, y: number): number;
}

/** Сколько вершин в контуре астероида. */
const OUTLINE_POINTS = 22;

/**
 * Сид астероида игрока: одинаковый id — одинаковая форма.
 * FNV-1a, как в baseScene.ts: хэш без состояния, только от строки id.
 */
export function asteroidSeed(playerId: string): number {
  let hash = 2166136261;
  for (let i = 0; i < playerId.length; i++) {
    hash ^= playerId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Форма астероида по сиду.
 *
 * Порядок вызовов rng.next() — часть контракта: контур → кратеры → число узлов →
 * узлы → фазы рельефа. Перестановка шагов меняет форму астероида.
 */
export function asteroidShape(seed: number): AsteroidShape {
  const rng = mulberry32(seed);

  // Контур: неровные вершины вместо ровного круга.
  const outline: AsteroidShape['outline'] = [];
  for (let i = 0; i < OUTLINE_POINTS; i++) {
    const angle = (i / OUTLINE_POINTS) * Math.PI * 2 + (rng.next() - 0.5) * 0.14;
    const radius = 0.86 + rng.next() * 0.15;
    outline.push({ angle, radius });
  }

  // Кратеры: центр размазан по вертикали, чтобы вмятины легли на сплющенную грань.
  const craters: AsteroidCrater[] = [];
  const craterCount = ASTEROID_CRATERS_MIN + Math.floor(rng.next() * (ASTEROID_CRATERS_MAX - ASTEROID_CRATERS_MIN + 1));
  for (let i = 0; i < craterCount; i++) {
    const angle = rng.next() * Math.PI * 2;
    const distance = 0.16 + rng.next() * 0.48;
    craters.push({
      x: Math.cos(angle) * distance,
      y: Math.sin(angle) * distance * 0.78,
      r: 0.11 + rng.next() * 0.12
    });
  }

  // Узлы: места, где может стоять жила. Кратер и соседний узел — отказ.
  const nodes: AsteroidNode[] = [];
  const nodeCount = ASTEROID_NODES_MIN + Math.floor(rng.next() * (ASTEROID_NODES_MAX - ASTEROID_NODES_MIN + 1));
  let attempts = 0;
  while (nodes.length < nodeCount && attempts < 900) {
    attempts++;
    const angle = rng.next() * Math.PI * 2;
    const distance = Math.sqrt(rng.next()) * ASTEROID_NODE_RADIUS;
    const x = Math.cos(angle) * distance;
    const y = Math.sin(angle) * distance;
    const inCrater = craters.some((crater) => Math.hypot(crater.x - x, crater.y - y) < crater.r * ASTEROID_CRATER_CLEARANCE);
    const tooClose = nodes.some((node) => Math.hypot(node.x - x, node.y - y) < ASTEROID_NODE_MIN_DISTANCE);
    if (inCrater || tooClose) continue;
    nodes.push({ x, y });
  }

  // Фазы рельефа: гладкая поверхность, одинаковая на клиенте и сервере.
  const phaseA = rng.next() * Math.PI * 2;
  const phaseB = rng.next() * Math.PI * 2;

  return {
    seed,
    outline,
    craters,
    nodes,
    heightAt(x: number, y: number): number {
      return 0.55 * Math.sin(1.6 * x + phaseA) * Math.cos(1.25 * y + phaseB) + 0.25 * Math.sin(2.4 * (x + y) + phaseA);
    }
  };
}

/** Сколько узлов (мест для жил) на астероиде. */
export function asteroidNodeCount(seed: number): number {
  return asteroidShape(seed).nodes.length;
}

/** Стартовые узлы: первые два узла в порядке генерации. */
export function asteroidStartingNodes(seed: number): number[] {
  return asteroidShape(seed).nodes.slice(0, STARTING_VEIN_COUNT).map((_, index) => index);
}
```

- [ ] **Step 5: Экспортировать модуль из `shared/src/index.ts`**

В файле `shared/src/index.ts` добавить строку `export * from './asteroid';` сразу после `export * from './rng';`.

- [ ] **Step 6: Запустить тесты и убедиться, что они проходят**

Run: `npx vitest run shared/test/asteroid.test.ts`
Expected: PASS — 7 тестов.

Run: `npm test`
Expected: PASS — остальные тесты не задеты.

- [ ] **Step 7: Закоммитить**

```bash
git add shared/src/asteroid.ts shared/test/asteroid.test.ts shared/src/config.ts shared/src/index.ts
git commit -m "feat(shared): генератор астероида по сиду игрока"
```

---

### Task 2: Жилы-узлы в общей симуляции

**Files:**
- Modify: `shared/src/sim/veins.ts`
- Modify: `shared/src/sim/megavein.ts`
- Modify: `shared/src/sim/state.ts`
- Modify: `shared/src/types.ts` (комментарии к `Vein.spot` и `MegaVein.spot`)
- Modify: `shared/src/config.ts` (убрать `STARTING_VEIN_SPOTS`)
- Test: `shared/test/veins.test.ts`, `shared/test/megavein.test.ts`, `apps/server/test/mine.test.ts`, `apps/client/test/hud.test.ts`

**Interfaces:**
- Consumes: `asteroidSeed`, `asteroidNodeCount`, `asteroidStartingNodes` из Task 1.
- Produces:
  - `startingVeins(seed: number): Vein[]` (было без аргументов)
  - `freeVeinSpots(state: PlayerState): number[]` — теперь возвращает свободные узлы астероида
  - `createMegaVein(rng: Rng, now: number, id: string, allowedSpots: number[]): MegaVein` (параметр `spotCount` убран)
  - `rollMegaVein(state: PlayerState, taps: number, rng: Rng, now: number, newId: () => string): PlayerState` (параметр `spotCount` убран)

- [ ] **Step 1: Перевести жилы на узлы в `shared/src/sim/veins.ts`**

В файле `shared/src/sim/veins.ts`:
1. Добавить импорт `import { asteroidNodeCount, asteroidSeed, asteroidStartingNodes } from '../asteroid';` (после импорта `../config`, перед `../rng`).
2. Убрать из импорта `../config` константу `STARTING_VEIN_SPOTS` — её больше нет в конфиге.
3. Заменить функцию `startingVeins` на:

```ts
/** Стартовые жилы нового игрока: два узла астероида и одинаковый запас тапов. */
export function startingVeins(seed: number): Vein[] {
  return asteroidStartingNodes(seed).map((spot) => ({ spot, tapsLeft: STARTING_VEIN_TAPS, maxTaps: STARTING_VEIN_TAPS }));
}
```

4. Заменить функцию `freeVeinSpots` на:

```ts
/**
 * Свободные узлы астероида: место не занято найденной жилой и мега-жилой,
 * чтобы радар не поставил жилу под мега-жилой.
 */
export function freeVeinSpots(state: PlayerState): number[] {
  const busy = new Set(state.veins.map((vein) => vein.spot));
  if (state.megaVein) busy.add(state.megaVein.spot);
  const count = asteroidNodeCount(asteroidSeed(state.id));
  return Array.from({ length: count }, (_, index) => index).filter((index) => !busy.has(index));
}
```

- [ ] **Step 2: Убрать `spotCount` из мега-жилы в `shared/src/sim/megavein.ts`**

В файле `shared/src/sim/megavein.ts` заменить функцию `createMegaVein` на:

```ts
/**
 * Создаёт мега-жилу: случайное число тапов (5–15), свободный узел астероида и 5 HP.
 */
export function createMegaVein(rng: Rng, now: number, id: string, allowedSpots: number[]): MegaVein {
  const span = MEGA_VEIN_MAX_TAPS - MEGA_VEIN_MIN_TAPS + 1;
  const maxTaps = MEGA_VEIN_MIN_TAPS + Math.floor(rng.next() * span);
  const spot = allowedSpots[Math.min(allowedSpots.length - 1, Math.floor(rng.next() * allowedSpots.length))];
  return {
    id,
    spot,
    spawnAt: now,
    expiresAt: now + MEGA_VEIN_TTL_MS,
    tapsLeft: maxTaps,
    maxTaps,
    hp: MEGA_VEIN_HP,
    maxHp: MEGA_VEIN_HP
  };
}
```

и функцию `rollMegaVein` на:

```ts
/** Пытается поднять мега-жилу. Пока у игрока есть живая жила, новая не появляется. */
export function rollMegaVein(state: PlayerState, taps: number, rng: Rng, now: number, newId: () => string): PlayerState {
  if (state.megaVein || taps <= 0) return state;
  if (rng.next() >= megaVeinSpawnChance(taps)) return state;
  const spots = freeVeinSpots(state);
  if (spots.length === 0) return state;
  return { ...state, megaVein: createMegaVein(rng, now, newId(), spots) };
}
```

- [ ] **Step 3: Считать стартовые жилы из сида в `shared/src/sim/state.ts`**

В файле `shared/src/sim/state.ts`:
1. Добавить импорт `import { asteroidSeed } from '../asteroid';`.
2. Заменить строку `veins: startingVeins(),` на `veins: startingVeins(asteroidSeed(id)),`.

- [ ] **Step 4: Обновить комментарии в `shared/src/types.ts`**

В файле `shared/src/types.ts`:
1. В интерфейсе `Vein` заменить комментарий
   `/** Номер места на астероиде (индекс в VEIN_SPOTS). */`
   на
   `/** Номер узла астероида, на котором стоит жила. Узлы генерируются из сида игрока. */`.
2. В интерфейсе `MegaVein` заменить комментарий
   `/** Номер жилы на астероиде, на которой появилась мега-жила. */`
   на
   `/** Номер узла астероида, на котором появилась мега-жила. */`.

- [ ] **Step 5: Убрать `STARTING_VEIN_SPOTS` и переписать тесты `shared/test/veins.test.ts`**

В файле `shared/src/config.ts` удалить строку `export const STARTING_VEIN_SPOTS = [2, 4];` вместе с её комментарием
`/** Жилы, которые есть у нового игрока сразу: без них шахта стояла бы до первой энергии. */`.

В файле `shared/test/veins.test.ts`:
1. В импортах из `'../src/config'` убрать `STARTING_VEIN_SPOTS` и `VEIN_SPOTS`.
2. Добавить импорт: `import { asteroidNodeCount, asteroidSeed, asteroidStartingNodes } from '../src/asteroid';`.
3. Тест `'новый игрок получает стартовые жилы, чтобы тапать до первой энергии'` заменить на:

```ts
  it('новый игрок получает стартовые жилы, чтобы тапать до первой энергии', () => {
    const state = player();
    expect(state.veins).toEqual(startingVeins(asteroidSeed('p1')));
    expect(state.veins.map((v) => v.spot)).toEqual(asteroidStartingNodes(asteroidSeed('p1')));
    expect(veinTapsLeft(state)).toBeGreaterThan(0);
  });
```

4. Проверку `expect(VEIN_SPOTS.length).toBeGreaterThanOrEqual(MAX_VEINS + 1);` заменить на
   `expect(asteroidNodeCount(asteroidSeed('p1'))).toBeGreaterThanOrEqual(MAX_VEINS + 1);`.

- [ ] **Step 6: Переписать тесты `shared/test/megavein.test.ts`**

В файле `shared/test/megavein.test.ts`:
1. Убрать `VEIN_SPOTS` из импорта `'../src/config'`.
2. Добавить импорт `import { asteroidNodeCount, asteroidSeed } from '../src/asteroid';`.
3. В тесте `'мега-жила не появляется на месте обычной жилы'` заменить вызов
   `rollMegaVein(state, 100, rng, 0, 7, () => 'm2')` на `rollMegaVein(state, 100, rng, 0, () => 'm2')`.
4. Тест `'мега-жила не появляется, когда свободных мест нет'` заменить на:

```ts
  it('мега-жила не появляется, когда свободных узлов нет', () => {
    const state = {
      ...player(),
      veins: Array.from({ length: asteroidNodeCount(asteroidSeed('p1')) }, (_, spot) => ({ spot, tapsLeft: 10, maxTaps: 10 }))
    };
    const next = rollMegaVein(state, 100, fixed(0), 0, () => 'm2');
    expect(next).toBe(state);
  });
```

5. Тест `'мега-жила не выходит за пределы spotCount'` удалить и заменить тестом:

```ts
  it('мега-жила встаёт на свободный узел', () => {
    const state = {
      ...player(),
      veins: [{ spot: 0, tapsLeft: 10, maxTaps: 10 }]
    };
    const next = rollMegaVein(state, 100, fixed(0), 0, () => 'm2');
    expect(next.megaVein).not.toBeNull();
    expect(next.megaVein!.spot).not.toBe(0);
  });
```

- [ ] **Step 7: Поправить тесты сервера и клиента под стартовые узлы**

В файле `apps/server/test/mine.test.ts`:
1. В импортах из `'@novus/shared'` заменить `STARTING_VEIN_SPOTS` на `asteroidSeed` и `asteroidStartingNodes`.
2. В тесте, который проверяет стартовые жилы (около строки 283), заменить
   `expect(res.body.player.veins.map((v: any) => v.spot)).toEqual(STARTING_VEIN_SPOTS);`
   на:

```ts
    const id = playerIdByToken(db, token)!;
    expect(res.body.player.veins.map((v: any) => v.spot)).toEqual(asteroidStartingNodes(asteroidSeed(id)));
```

3. В тесте радара заменить
   `expect(STARTING_VEIN_SPOTS).not.toContain(found.spot);`
   на
   `expect(asteroidStartingNodes(asteroidSeed(playerIdByToken(db, token)!))).not.toContain(found.spot);`.

В файле `apps/client/test/hud.test.ts`:
1. В импортах из `'@novus/shared'` заменить `STARTING_VEIN_SPOTS` на `STARTING_VEIN_COUNT`.
2. Заменить `expect(root.innerHTML).toContain(\`Жилы: ${STARTING_VEIN_SPOTS.length}/${MAX_VEINS}\`);`
   на `expect(root.innerHTML).toContain(\`Жилы: ${STARTING_VEIN_COUNT}/${MAX_VEINS}\`);`.

- [ ] **Step 8: Запустить тесты и убедиться, что они проходят**

Run: `npm test`
Expected: PASS. Если падает `shared/test/veins.test.ts` с ошибкой про `startingVeins()` — в тесте остался старый вызов без аргумента.

- [ ] **Step 9: Закоммитить**

```bash
git add shared/src/sim/veins.ts shared/src/sim/megavein.ts shared/src/sim/state.ts shared/src/types.ts shared/src/config.ts shared/test/veins.test.ts shared/test/megavein.test.ts apps/server/test/mine.test.ts apps/client/test/hud.test.ts
git commit -m "feat(shared): жилы встают на узлы сгенерированного астероида"
```

---

### Task 3: Сервер принимает номера узлов

**Files:**
- Modify: `apps/server/src/app.ts` (валидация тапа и вызов `rollMegaVein`)
- Test: `apps/server/test/mine.test.ts`

**Interfaces:**
- Consumes: `asteroidSeed(playerId: string): number`, `asteroidNodeCount(seed: number): number` из Task 1; `rollMegaVein(state, taps, rng, now, newId)` из Task 2.
- Produces: HTTP-контракт `/api/mine` прежний: `veinTaps: [{ spot, count }]`, где `spot` — индекс узла.

- [ ] **Step 1: Написать падающий тест: номер узла за пределами старого списка мест принимается**

У астероида теперь минимум 9 узлов, поэтому номер 7 — валидный узел, хотя в старом списке было всего 7 мест (0–6). До правки сервер такой тап отклонял.

В файле `apps/server/test/mine.test.ts` в блок `describe('добыча', ...)` добавить:

```ts
  it('тап по узлу за пределами старого списка мест принимается', async () => {
    const { app } = setup();
    const token = await login(app);
    const res = await request(app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({
      taps: 1,
      veinTaps: [{ spot: 7, count: 1 }]
    });
    expect(res.status).toBe(200);
  });
```

Run: `npx vitest run apps/server/test/mine.test.ts`
Expected: FAIL — `expected 400 to be 200` (сервер пока сверяет номер с `VEIN_SPOTS.length` = 7).

- [ ] **Step 2: Заменить границу валидации в `apps/server/src/app.ts`**

В файле `apps/server/src/app.ts`:
1. В импортах из `'@novus/shared'` убрать `VEIN_SPOTS` и добавить `asteroidNodeCount`, `asteroidSeed`.
2. В обработчике `/api/mine` перед циклом разбора `rawVeinTaps` (сразу после строки `const rawVeinTaps = req.body?.veinTaps;`) добавить:

```ts
    // Сколько узлов на астероиде игрока: столько номеров жила принимает сервер.
    const nodeCount = asteroidNodeCount(asteroidSeed(playerId));
```

3. В проверке номера узла заменить
   `if (!Number.isInteger(spot) || (spot as number) < 0 || (spot as number) >= VEIN_SPOTS.length) {`
   на
   `if (!Number.isInteger(spot) || (spot as number) < 0 || (spot as number) >= nodeCount) {`.

4. Вызов `rollMegaVein` заменить:
   `state = rollMegaVein(state, performed, ctx.rng, now, VEIN_SPOTS.length, newId);`
   →
   `state = rollMegaVein(state, performed, ctx.rng, now, newId);`.

- [ ] **Step 3: Запустить серверные тесты**

Run: `npm test`
Expected: PASS.

- [ ] **Step 4: Закоммитить**

```bash
git add apps/server/src/app.ts apps/server/test/mine.test.ts
git commit -m "feat(server): номер жилы — это узел астероида игрока"
```

---

### Task 4: Клиент рисует 2.5D-тело астероида

**Files:**
- Create: `apps/client/src/scenes/asteroidBody.ts`
- Create: `apps/client/test/asteroidBody.test.ts`
- Modify: `apps/client/src/scenes/MineScene.ts`
- Modify: `shared/src/palette.ts` (экспорт `shadeHex` и `rgbaHex`)

**Interfaces:**
- Consumes: `asteroidSeed`, `asteroidShape`, тип `AsteroidShape` из Task 1.
- Produces:
  - `apps/client/src/scenes/asteroidBody.ts`: `ASTEROID_SQUASH = 0.55`, `ASTEROID_RELIEF = 0.1`, `ASTEROID_DEPTH = 0.2`, тип `Point { x: number; y: number }`, тип `AsteroidView { center: Point; outline: Point[]; nodes: Point[]; craters: { x: number; y: number; rx: number; ry: number }[] }`, функции `asteroidView(shape: AsteroidShape, cx: number, cy: number, radius: number): AsteroidView` и `drawAsteroidBody(ctx: CanvasRenderingContext2D, view: AsteroidView, radius: number): void`
  - `shared/src/palette.ts`: `shadeHex(hex: string, k: number): string`, `rgbaHex(hex: string, alpha: number): string`

- [ ] **Step 1: Вынести цветовые помощники в палитру**

В файл `shared/src/palette.ts` в конец файла добавить:

```ts
/** Осветление или затемнение цвета: k > 0 — к белому, k < 0 — к чёрному. */
export function shadeHex(hex: string, k: number): string {
  const value = Number.parseInt(hex.slice(1), 16);
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  const target = k >= 0 ? 255 : 0;
  const amount = Math.abs(k);
  const parts = [r, g, b].map((channel) => Math.round(channel + (target - channel) * amount));
  return `#${parts.map((part) => part.toString(16).padStart(2, '0')).join('')}`;
}

/** Полупрозрачный цвет для канваса: CSS-переменные тут не работают. */
export function rgbaHex(hex: string, alpha: number): string {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(value >> 16) & 255},${(value >> 8) & 255},${value & 255},${alpha})`;
}
```

- [ ] **Step 2: Написать падающий тест `apps/client/test/asteroidBody.test.ts`**

Создать файл `apps/client/test/asteroidBody.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { asteroidSeed, asteroidShape } from '@novus/shared';
import { asteroidView } from '../src/scenes/asteroidBody';

describe('проекция астероида', () => {
  it('узлы и контур переносятся в экранные координаты один в один', () => {
    const shape = asteroidShape(asteroidSeed('p1'));
    const view = asteroidView(shape, 100, 100, 50);
    expect(view.nodes).toHaveLength(shape.nodes.length);
    expect(view.outline).toHaveLength(shape.outline.length);
    expect(view.craters).toHaveLength(shape.craters.length);
    // Узел справа от центра стоит правее него.
    const index = shape.nodes.findIndex((node) => node.x > 0);
    expect(view.nodes[index].x).toBeGreaterThan(100);
  });

  it('тело сплющено по вертикали', () => {
    const shape = asteroidShape(asteroidSeed('p1'));
    const view = asteroidView(shape, 0, 0, 100);
    const xs = view.outline.map((point) => point.x);
    const ys = view.outline.map((point) => point.y);
    const width = Math.max(...xs) - Math.min(...xs);
    const height = Math.max(...ys) - Math.min(...ys);
    expect(height).toBeLessThan(width);
    expect(height / width).toBeLessThan(0.8);
  });

  it('стенка тела опускает контур вниз', () => {
    const shape = asteroidShape(asteroidSeed('p1'));
    const view = asteroidView(shape, 100, 100, 50);
    // Нижняя точка контура ниже центра: тело имеет толщину.
    const lowest = Math.max(...view.outline.map((point) => point.y));
    expect(lowest).toBeGreaterThan(100);
  });
});
```

- [ ] **Step 3: Запустить тест и убедиться, что он падает**

Run: `npx vitest run apps/client/test/asteroidBody.test.ts`
Expected: FAIL — `Failed to resolve import "../src/scenes/asteroidBody"`.

- [ ] **Step 4: Создать `apps/client/src/scenes/asteroidBody.ts`**

Создать файл `apps/client/src/scenes/asteroidBody.ts`:

```ts
import { TERMINAL_HEX, UI_COLORS, rgbaHex, shadeHex, type AsteroidShape } from '@novus/shared';

/** Сплющивание верхней грани: тело видно сверху и сбоку. */
export const ASTEROID_SQUASH = 0.55;
/** Амплитуда рельефа в долях радиуса. */
export const ASTEROID_RELIEF = 0.1;
/** Высота боковой стенки в долях радиуса. */
export const ASTEROID_DEPTH = 0.2;

/** Точка в экранных координатах. */
export interface Point {
  x: number;
  y: number;
}

/** Астероид, готовый к отрисовке: всё в экранных координатах. */
export interface AsteroidView {
  center: Point;
  outline: Point[];
  nodes: Point[];
  craters: { x: number; y: number; rx: number; ry: number }[];
}

/**
 * Проекция формы астероида в экранные координаты: верхняя грань сплющена,
 * рельеф поднимает точку вверх, узлы и кратеры переезжают вместе с гранью.
 */
export function asteroidView(shape: AsteroidShape, cx: number, cy: number, radius: number): AsteroidView {
  const project = (x: number, y: number): Point => ({
    x: cx + x * radius,
    y: cy + y * radius * ASTEROID_SQUASH - shape.heightAt(x, y) * radius * ASTEROID_RELIEF
  });
  return {
    center: { x: cx, y: cy },
    outline: shape.outline.map((point) => project(Math.cos(point.angle) * point.radius, Math.sin(point.angle) * point.radius)),
    nodes: shape.nodes.map((node) => project(node.x, node.y)),
    craters: shape.craters.map((crater) => {
      const point = project(crater.x, crater.y);
      return { x: point.x, y: point.y, rx: crater.r * radius, ry: crater.r * radius * ASTEROID_SQUASH };
    })
  };
}

/**
 * Тело астероида: тень, боковая стенка, верхняя грань, кратеры и ободок.
 * Цвета — из палитры: своих hex-литералов в клиенте нет.
 */
export function drawAsteroidBody(ctx: CanvasRenderingContext2D, view: AsteroidView, radius: number): void {
  const body = TERMINAL_HEX['asteroid-body'];
  const shade = TERMINAL_HEX['asteroid-shade'];
  const depth = radius * ASTEROID_DEPTH;

  // Тень под телом: камень висит в тёмном объёме, а не лежит на фоне.
  ctx.save();
  ctx.fillStyle = rgbaHex(UI_COLORS.letterbox, 0.55);
  ctx.beginPath();
  ctx.ellipse(view.center.x, view.center.y + depth * 0.6, radius * 0.92, radius * 0.92 * ASTEROID_SQUASH, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Боковая стенка: контур, сдвинутый вниз.
  ctx.beginPath();
  view.outline.forEach((point, index) => (index ? ctx.lineTo(point.x, point.y + depth) : ctx.moveTo(point.x, point.y + depth)));
  ctx.closePath();
  ctx.fillStyle = shade;
  ctx.fill();

  // Верхняя грань: свет сверху слева, тень снизу справа.
  ctx.beginPath();
  view.outline.forEach((point, index) => (index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y)));
  ctx.closePath();
  const face = ctx.createLinearGradient(
    view.center.x - radius,
    view.center.y - radius * ASTEROID_SQUASH,
    view.center.x + radius,
    view.center.y + radius * ASTEROID_SQUASH
  );
  face.addColorStop(0, shadeHex(body, 0.18));
  face.addColorStop(0.55, body);
  face.addColorStop(1, shadeHex(body, -0.22));
  ctx.fillStyle = face;
  ctx.fill();

  // Кратеры: тёмная вмятина с подсвеченным верхним краем.
  ctx.save();
  ctx.clip();
  for (const crater of view.craters) {
    const gradient = ctx.createRadialGradient(
      crater.x - crater.rx * 0.3,
      crater.y - crater.ry * 0.4,
      crater.rx * 0.1,
      crater.x,
      crater.y,
      crater.rx
    );
    gradient.addColorStop(0, shadeHex(shade, -0.35));
    gradient.addColorStop(0.8, shade);
    gradient.addColorStop(1, shadeHex(body, -0.1));
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.ellipse(crater.x, crater.y, crater.rx, crater.ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = rgbaHex(UI_COLORS.primary, 0.32);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(crater.x, crater.y, crater.rx, crater.ry, 0, Math.PI * 0.9, Math.PI * 1.8);
    ctx.stroke();
  }
  ctx.restore();

  // Ободок: холодная линия по контуру тела.
  ctx.strokeStyle = rgbaHex(UI_COLORS.primary, 0.75);
  ctx.lineWidth = 2;
  ctx.beginPath();
  view.outline.forEach((point, index) => (index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y)));
  ctx.closePath();
  ctx.stroke();
}
```

- [ ] **Step 5: Запустить тест и убедиться, что он проходит**

Run: `npx vitest run apps/client/test/asteroidBody.test.ts`
Expected: PASS — 3 теста.

- [ ] **Step 6: Перерисовать mine-сцену на процедурное тело**

В файле `apps/client/src/scenes/MineScene.ts`:
1. Убрать из импорта `'@novus/shared'` константу `VEIN_SPOTS`, добавить `asteroidSeed` и `asteroidShape`.
2. Добавить импорт: `import { asteroidView, drawAsteroidBody, ASTEROID_DEPTH, ASTEROID_RELIEF, ASTEROID_SQUASH, type AsteroidView } from './asteroidBody';`.
3. Удалить метод `preload()` целиком (спрайт астероида больше не грузится).
4. В классе заменить поле
   `private asteroid: Phaser.GameObjects.Graphics | Phaser.GameObjects.Image | null = null;`
   на два поля:

```ts
  /** Сгенерированное тело астероида: форма и её экранная проекция. */
  private asteroidView: AsteroidView | null = null;
  private asteroid: Phaser.GameObjects.Image | null = null;
  /** Id игрока, чей астероид сейчас нарисован: сменился — тело перестраивается. */
  private asteroidPlayerId: string | null = null;
```

5. В методе `layout()` заменить расчёт радиуса и центра на:

```ts
    const half = (bottom - top) / 2;
    this.veinRadius = width * 0.045;
    // Тело занимает по вертикали R * (SQUASH + RELIEF + DEPTH): радиус считается с запасом.
    this.radius = Math.max(
      width * 0.2,
      Math.min(width * 0.36, (half - this.veinRadius * BIG_VEIN_SCALE - 6) / (ASTEROID_SQUASH + ASTEROID_RELIEF + ASTEROID_DEPTH))
    );
    this.centerX = width / 2;
    this.centerY = (top + bottom) / 2 + this.radius * (ASTEROID_SQUASH + ASTEROID_RELIEF - ASTEROID_DEPTH) / 2;
```

6. В `layout()` заменить блок создания мест жил
   `VEIN_SPOTS.forEach(([sx, sy], index) => { this.spots.push(this.createSpot(this.centerX + sx * this.radius, this.centerY + sy * this.radius, index)); });`
   на:

```ts
    // Места жил — это узлы астероида: их число и положение задаёт сид игрока.
    this.asteroidView?.nodes.forEach((node, index) => {
      this.spots.push(this.createSpot(node.x, node.y, index));
    });
```

7. Метод `drawAsteroid()` заменить на:

```ts
  /**
   * Тело астероида: 2.5D-объём из сида игрока. Рисуется на canvas 2D в текстуру сцены,
   * живые объекты (жилы, мега-жила) остаются объектами Phaser поверх.
   */
  private drawAsteroid(): void {
    this.asteroid?.destroy();
    this.asteroid = null;
    this.asteroidView = null;
    // Без игрока тела нет: поле пустое, пока не пришло состояние.
    const playerId = store.player?.id;
    if (!playerId) return;
    const shape = asteroidShape(asteroidSeed(playerId));
    const view = asteroidView(shape, this.centerX, this.centerY, this.radius);
    this.asteroidView = view;
    const key = 'asteroid-body';
    const size = Math.ceil(this.radius * 2.4);
    const existing = this.textures.exists(key) ? (this.textures.get(key) as Phaser.Textures.CanvasTexture) : null;
    const texture = existing ?? this.textures.createCanvas(key, size, size);
    if (!texture) return;
    if (texture.width !== size || texture.height !== size) texture.setSize(size, size);
    const ctx = texture.context;
    ctx.clearRect(0, 0, size, size);
    // Тело рисуется в локальных координатах текстуры: центр в её середине.
    ctx.save();
    ctx.translate(size / 2 - this.centerX, size / 2 - this.centerY);
    drawAsteroidBody(ctx, view, this.radius);
    ctx.restore();
    texture.refresh();
    this.asteroid = this.add.image(this.centerX, this.centerY, key).setOrigin(0.5, 0.5);
  }

  /**
   * Астероид принадлежит игроку: сменился id — тело и места жил перестраиваются.
   * Пустой id означает, что состояние ещё не пришло: тогда поля нет вовсе.
   */
  private syncAsteroid(): void {
    const playerId = store.player?.id ?? null;
    if (playerId === this.asteroidPlayerId) return;
    this.asteroidPlayerId = playerId;
    this.layout();
  }
```

В методе `create()` подписка на состояние вызывает `syncAsteroid()` первой — тело и места жил должны существовать, прежде чем синхронизировать жилы:

```ts
    this.unsubscribe = store.subscribe(() => {
      this.syncAsteroid();
      this.syncFactionRing();
      this.syncVeins();
      this.syncMegaVein();
    });
```

8. Метод `drawScanner()` заменить на (кольца становятся эллипсами, пунктир — из хорд):

```ts
  /**
   * Кольца сканера вокруг астероида: сдержанная техническая рамка, как в каноне.
   * В 2.5D кольца — эллипсы, а пунктир Phaser не умеет, поэтому дальнее кольцо
   * собирается из хорд.
   */
  private drawScanner(): void {
    const graphics = this.add.graphics().setDepth(-20);
    const nearX = this.radius * SCANNER_NEAR;
    const nearY = nearX * ASTEROID_SQUASH;
    graphics.lineStyle(1, CANVAS_COLORS.primary, 0.1);
    graphics.strokeEllipse(this.centerX, this.centerY, nearX * 2, nearY * 2);
    graphics.lineStyle(1, CANVAS_COLORS.primary, 0.08);
    const segments = 48;
    const step = (Math.PI * 2) / segments;
    const farX = this.radius * SCANNER_FAR;
    const farY = farX * ASTEROID_SQUASH;
    for (let index = 0; index < segments; index++) {
      const from = index * step;
      const to = from + step * 0.55;
      graphics.lineBetween(
        this.centerX + Math.cos(from) * farX,
        this.centerY + Math.sin(from) * farY,
        this.centerX + Math.cos(to) * farX,
        this.centerY + Math.sin(to) * farY
      );
    }
    this.scanner = graphics;
  }
```

9. В `syncFactionRing()` заменить
   `this.factionRing = this.add.graphics().lineStyle(1, FACTION_RGB[faction], 0.85).strokeCircle(this.centerX, this.centerY, this.radius + 4);`
   на:

```ts
    const ring = this.radius + 4;
    this.factionRing = this.add
      .graphics()
      .lineStyle(1, FACTION_RGB[faction], 0.85)
      .strokeEllipse(this.centerX, this.centerY, ring * 2, ring * 2 * ASTEROID_SQUASH);
```

10. В `syncMegaVein()` и `createMegaVein()` заменить
    `const [sx, sy] = VEIN_SPOTS[vein.spot % VEIN_SPOTS.length];`
    `const x = this.centerX + sx * this.radius;`
    `const y = this.centerY + sy * this.radius;`
    на:

```ts
    const node = this.asteroidView?.nodes[vein.spot];
    if (!node) return;
    const x = node.x;
    const y = node.y;
```

- [ ] **Step 7: Запустить клиентские тесты и сборку**

Run: `npm test`
Expected: PASS.

Run: `npm run build`
Expected: сборка клиента проходит без ошибок TypeScript.

- [ ] **Step 8: Проверить сцену в браузере**

Run (в фоне): `npm run dev:server`
Run (в фоне): `npm run dev:client`
Открыть `http://localhost:5173`, зайти на экран «Шахта» и проверить:
- астероид объёмный: видна боковая стенка, кратеры, ободок;
- жилы стоят на узлах тела, а не по кольцу вокруг круга;
- тап по жиле даёт «+N», тап по пустому узлу ничего не делает;
- радар находит жив�� на свободном узле;
- кольца сканера и кольцо фракции — эллипсы, а не круги.

- [ ] **Step 9: Закоммитить**

```bash
git add apps/client/src/scenes/asteroidBody.ts apps/client/test/asteroidBody.test.ts apps/client/src/scenes/MineScene.ts shared/src/palette.ts
git commit -m "feat(client): процедурное 2.5D-тело астероида и жилы на узлах"
```

---

### Task 5: Убрать спрайт астероида и провести сквозную проверку

**Files:**
- Delete: `apps/client/src/assets/asteroid.png`
- Delete: `art/requests/asteroid.json`
- Modify: `art/prompts.md` (убрать строку про астероид)
- Modify: `shared/src/config.ts` (убрать `VEIN_SPOTS`)

**Interfaces:**
- Consumes: всё из Task 1–4.
- Produces: чистое состояние репозитория без спрайта астероида и без `VEIN_SPOTS`.

- [ ] **Step 1: Убрать `VEIN_SPOTS` из `shared/src/config.ts`**

В файле `shared/src/config.ts` удалить блок:

```ts
/**
 * Жилы на астероиде: [x, y] в долях радиуса. Список общий для клиента и сервера:
 * сервер выбирает номер жилы, на которой появилась мега-жила, а клиент рисует её там же.
 */
export const VEIN_SPOTS: [number, number][] = [
  [-0.33, -0.54], [0.28, -0.74], [0, 0], [-0.47, 0.39], [0.44, 0.35], [-0.14, 0.84], [0.22, 0.94]
];
```

- [ ] **Step 2: Удалить спрайт и его рецепт**

```bash
git rm apps/client/src/assets/asteroid.png
git rm art/requests/asteroid.json
```

- [ ] **Step 3: Убрать строку астероида из `art/prompts.md`**

В файле `art/prompts.md` удалить строку
`| \`asteroid.png\` | 1:1 | A single rocky asteroid with glowing mineral veins, top-down view, centered, crisp pixel art, dark space sci-fi, limited palette, transparent background, no text |`
и поправить фразу ниже (строка про уменьшение): «Астероид и фоны баз уменьшаются без нарезки» → «Фоны баз уменьшаются без нарезки».

- [ ] **Step 4: Проверить, что старый констант нигде не остался**

Run: `npx vitest run`
Expected: PASS. Если падает импорт `VEIN_SPOTS` — найти оставшееся использование:

```powershell
Get-ChildItem -Path 'shared','apps' -Recurse -Include *.ts,*.tsx -File | Select-String -Pattern 'VEIN_SPOTS|STARTING_VEIN_SPOTS'
```

Ожидаемый результат — только `apps/client/src/scenes/MineScene.ts` и `apps/server/src/app.ts` не должны содержать этих имён вовсе; в `shared/` и `apps/` совпадений быть не должно (`docs/` и `deliverables/` не трогаем).

- [ ] **Step 5: Собрать клиент**

Run: `npm run build`
Expected: PASS. Ассет-манифест собирается по glob, поэтому удалённый PNG просто исчезает из `ASSETS`.

- [ ] **Step 6: Прогнать браузерный e2e**

Run: `npm run e2e`
Expected: PASS, скриншоты mine-сцены перезаписаны: на них видно объёмное тело с узлами вместо плоского круга.

- [ ] **Step 7: Закоммитить**

```bash
git add shared/src/config.ts art/prompts.md
git commit -m "refactor: убрать спрайт астероида и список фиксированных мест"
```

---

## Карта файлов

| Файл | Действие | Задача |
|---|---|---|
| `shared/src/asteroid.ts` | создать | 1 |
| `shared/test/asteroid.test.ts` | создать | 1 |
| `shared/src/config.ts` | константы → удаление `STARTING_VEIN_SPOTS` → удаление `VEIN_SPOTS` | 1, 2, 5 |
| `shared/src/index.ts` | экспорт `./asteroid` | 1 |
| `shared/src/sim/veins.ts` | стартовые жилы и свободные узлы | 2 |
| `shared/src/sim/megavein.ts` | без `spotCount` | 2 |
| `shared/src/sim/state.ts` | стартовые жилы из сида | 2 |
| `shared/src/types.ts` | комментарии к `spot` | 2 |
| `shared/test/veins.test.ts`, `shared/test/megavein.test.ts` | правки | 2 |
| `apps/server/src/app.ts` | граница валидации узла | 3 |
| `apps/server/test/mine.test.ts` | стартовые узлы, граница узла | 2, 3 |
| `apps/client/test/hud.test.ts` | `STARTING_VEIN_COUNT` | 2 |
| `shared/src/palette.ts` | `shadeHex`, `rgbaHex` | 4 |
| `apps/client/src/scenes/asteroidBody.ts` | создать | 4 |
| `apps/client/test/asteroidBody.test.ts` | создать | 4 |
| `apps/client/src/scenes/MineScene.ts` | 2.5D-тело, узлы, эллипсы | 4 |
| `apps/client/src/assets/asteroid.png` | удалить | 5 |
| `art/requests/asteroid.json` | удалить | 5 |
| `art/prompts.md` | убрать строку астероида | 5 |
