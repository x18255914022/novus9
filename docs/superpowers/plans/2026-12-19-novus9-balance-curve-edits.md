# Правки кривых механик «Новус-9» — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Применить правки кривых P0–P2 из GDD (§6, E1–E10): убрать эксплойт стекинга усилителей, вернуть темп «бур 5 на 30–33-й день» при 2 сессиях/день, привести цены и контракты в соответствие.

**Architecture:** Меняются только константы `shared/src/config.ts`, две чистые функции симуляции (`equipEnhancer`, `levelChance`), один участок разметки экрана «Бур» в клиенте и тесты/доки. Сервер не меняется: `equipEnhancer` → `null` уже отдаёт 400 через `act`. Расчёт баланса проверяется EV-тестом `shared/test/pacing-ev.test.ts`.

**Tech Stack:** TypeScript ESM, Vitest, Phaser/DOM-клиент (Vite). Новых зависимостей нет.

**Spec:** `docs/gdd/01-core-loop-and-economy.md` §5–§6 (правки E1–E10), `docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md` (цель темпа).

## Global Constraints

- Все числа баланса — только в `shared/src/config.ts`; симуляция — чистые функции с внедряемым `rng`/`now`, без `Date.now()`/`Math.random()`.
- Никаких новых зависимостей; `shared` без рантайм-зависимостей.
- Текст интерфейса и документации — на русском; форматтер чисел/времени — из `apps/client/src/ui/format.ts`.
- Тесты: `node_modules/.bin/vitest run <path>` (один файл), `node_modules/.bin/vitest run` (всё), сборка `npm run build`.
- Ветка `feat/month-pacing`; в рабочем дереве уже есть незакоммиченные `DESIGN.md`, `README.md`, `art/prompts.md`, `docs/gdd/`, `docs/players/`. Коммитить только файлы, перечисленные в шаге `git add` задачи.
- Буквальное значение правок: E1 запрет дубля типа усилителя в слоте; E2 резонанс относительный `base × (1 + 0.25 × ур.)`; E3 `RARE_BASE_CHANCE 0.12`; E4 квота 5 = 2500/1250; E5 таймер бура 4→5 = 36 ч; E6 `COLORED_VEIN_CHANCE 0.12`; E7 решение «оставить как есть» (только документ); E8 верхняя ступень лестницы `main 800 → 600`; E9 цели контракта «переработать» = `[100,150,250,350,450]`; E10 решение «не менять» (только документ).

## Карта файлов

| Файл | Ответственность |
|---|---|
| `shared/src/sim/enhancers.ts` | `equipEnhancer`: запрет второго усилителя того же типа в другом слоте (E1) |
| `shared/src/sim/mining.ts` | `levelChance`: резонанс умножает базовый шанс следующего уровня (E2) |
| `shared/src/config.ts` | константы E2, E3, E4, E5, E6, E8, E9 |
| `apps/client/src/ui/screens.ts` | экран «Бур»: кнопка «Надеть» и причина отказа для однотипного усилителя (E1) |
| `shared/test/enhancers.test.ts`, `mining.test.ts`, `config.test.ts`, `daily.test.ts`, `veins.test.ts` | обновление ожиданий под новые константы и поведение |
| `apps/client/test/screens.test.ts` | тест причины отказа на экране «Бур» |
| `shared/test/pacing-ev.test.ts` | новый EV-сторож кривой 30–35 дней |
| `docs/gdd/01-core-loop-and-economy.md`, `docs/players/*.md` | синхронизация чисел, исправление ошибки про переплавку, статусы E7/E10 |

---

### Task 1: E1 — запрет двух усилителей одного типа в слотах (shared)

**Files:**
- Modify: `shared/src/sim/enhancers.ts:64-73`
- Test: `shared/test/enhancers.test.ts`

**Interfaces:**
- Consumes: `slotCount(state)`, `PlayerState.enhancers` (`Enhancer { id, type, level, slot: number | null }`).
- Produces: `equipEnhancer(state, slot, id)` — то же, что раньше, плюс `null`, если усилитель того же типа уже надет в другом слоте.

- [ ] **Step 1: Написать падающий тест**

В `shared/test/enhancers.test.ts` внутри `describe('слияние и слоты', ...)` после теста «в закрытый слот поставить нельзя» добавить:

```ts
  it('усилитель того же типа нельзя надеть во второй слот', () => {
    const state: PlayerState = {
      ...player(),
      drill: 3,
      enhancers: [
        { id: 'a', type: 'might', level: 1, slot: 0 },
        { id: 'b', type: 'might', level: 3, slot: null }
      ]
    };
    expect(equipEnhancer(state, 1, 'b')).toBeNull();
    // Замена в том же слоте разрешена: старый Might снимается.
    const replaced = equipEnhancer(state, 0, 'b')!;
    expect(replaced.enhancers.find((e) => e.id === 'b')?.slot).toBe(0);
    expect(replaced.enhancers.find((e) => e.id === 'a')?.slot).toBeNull();
  });
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node_modules/.bin/vitest run shared/test/enhancers.test.ts`
Expected: FAIL — `expected { ... } to be null` (сейчас второй `might` надевается во второй слот).

- [ ] **Step 3: Реализовать запрет**

В `shared/src/sim/enhancers.ts` заменить `equipEnhancer` на:

```ts
export function equipEnhancer(state: PlayerState, slot: number, id: string): PlayerState | null {
  if (slot < 0 || slot >= slotCount(state)) return null;
  const target = state.enhancers.find((e) => e.id === id);
  if (!target) return null;
  const sameTypeConflict = state.enhancers.some(
    (e) => e.id !== id && e.slot !== null && e.slot !== slot && e.type === target.type
  );
  if (sameTypeConflict) return null;
  const enhancers = state.enhancers.map((e) => {
    if (e.id === id) return { ...e, slot };
    if (e.slot === slot) return { ...e, slot: null };
    return e;
  });
  return { ...state, enhancers };
}
```

- [ ] **Step 4: Прогнать тесты**

Run: `node_modules/.bin/vitest run shared/test/enhancers.test.ts`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add shared/src/sim/enhancers.ts shared/test/enhancers.test.ts
git commit -m "fix(shared): запретить два усилителя одного типа в слотах"
```

---

### Task 2: E1 — экран «Бур» показывает причину отказа

**Files:**
- Modify: `apps/client/src/ui/screens.ts:392-405`
- Test: `apps/client/test/screens.test.ts:232-242`

**Interfaces:**
- Consumes: `PlayerState.enhancers`, `slotCount` (как в текущем `html()` экрана `drill`), `firstFreeSlot(player)`.
- Produces: для карточки усилителя переменные `sameType` и `equipWhy`; разметка кнопки `data-equip` и строка `.why`.

- [ ] **Step 1: Написать падающий тест**

В `apps/client/test/screens.test.ts` рядом с тестом «без свободного слота «Надеть» неактивна» добавить:

```ts
  it('однотипный усилитель второй раз не надеть', () => {
    const state = makePlayer({
      drill: 3,
      enhancers: [
        { id: 'e1', type: 'might', level: 1, slot: 0 },
        { id: 'e2', type: 'might', level: 2, slot: null }
      ]
    });
    const markup = html(state, 'drill', {});
    expect(markup).toContain('data-equip="e2" disabled');
    expect(markup).toContain('Такой усилитель уже надет');
  });
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node_modules/.bin/vitest run apps/client/test/screens.test.ts`
Expected: FAIL — кнопка `data-equip="e2"` без `disabled`, строки «Такой усилитель уже надет» нет.

- [ ] **Step 3: Поправить разметку**

В `apps/client/src/ui/screens.ts` в ветке `tab === 'drill'` блок `.map((e) => { ... })` заменить так:

```ts
        .map((e) => {
          const partner = player.enhancers.some((o) => o.id !== e.id && o.slot === null && o.type === e.type && o.level === e.level);
          const canMerge = partner && e.level < MAX_ENHANCER_LEVEL;
          const mergeWhy = e.level >= MAX_ENHANCER_LEVEL ? 'Максимальный уровень' : partner ? '' : 'Нужен второй такой же усилитель';
          const sameType = player.enhancers.some((o) => o.slot !== null && o.type === e.type);
          const equipWhy = sameType ? 'Такой усилитель уже надет' : freeSlot === null ? 'Нет свободного слота' : '';
          return `<div class="card item lvl-${e.level}">${icon(`enhancer-${e.type}-${e.level}`)}${ENHANCER_NAMES[e.type]} ${levelBadge(e.level)}
          <div class="dim">${ENHANCER_DESCRIPTIONS[e.type]}</div>
          <button data-equip="${e.id}" ${equipWhy ? 'disabled' : ''}>Надеть</button>
          <button data-merge="${e.id}" ${canMerge ? '' : 'disabled'}>Слить</button>
          ${equipWhy ? `<div class="dim why">${equipWhy}</div>` : ''}
          ${mergeWhy ? `<div class="dim why">${mergeWhy}</div>` : ''}</div>`;
        })
```

- [ ] **Step 4: Прогнать тесты клиента**

Run: `node_modules/.bin/vitest run apps/client/test/screens.test.ts`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add apps/client/src/ui/screens.ts apps/client/test/screens.test.ts
git commit -m "fix(client): объяснить запрет второго усилителя того же типа"
```

---

### Task 3: E2 — относительный резонанс

**Files:**
- Modify: `shared/src/config.ts:38`, `shared/src/config.ts:54`
- Modify: `shared/src/sim/mining.ts:57-63`
- Test: `shared/test/mining.test.ts`

**Interfaces:**
- Consumes: `ENHANCER_RESONANCE_PER_LEVEL` (становится долей от базового шанса), `enhancerLevel(state, 'resonance')`.
- Produces: `levelChance(state, level)` — для `level === drill + 1` возвращает `min(1, LEVEL_BASE_CHANCE[level] × (1 + резонанс × ENHANCER_RESONANCE_PER_LEVEL))`; для остальных уровней без изменений.

- [ ] **Step 1: Написать падающий тест**

В `shared/test/mining.test.ts` добавить импорт `ENHANCER_RESONANCE_PER_LEVEL` из `'../src/config'` и в `describe('каскад уровней', ...)` тест:

```ts
  it('резонанс повышает шанс следующего уровня относительно базового', () => {
    const base = { ...player(), drill: 2 };
    const resonating: PlayerState = {
      ...base,
      enhancers: [{ id: 'r', type: 'resonance', level: 2, slot: 0 }]
    };
    expect(levelChance(resonating, 3)).toBeCloseTo(0.1 * (1 + 2 * ENHANCER_RESONANCE_PER_LEVEL), 5);
    expect(levelChance(resonating, 2)).toBeCloseTo(0.4, 5);
    expect(ENHANCER_RESONANCE_PER_LEVEL).toBe(0.25);
  });
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node_modules/.bin/vitest run shared/test/mining.test.ts`
Expected: FAIL — `levelChance` даёт `0.16` (аддитивные `+0.03×2`), а тест ждёт `0.15`; константа `0.03 ≠ 0.25`.

- [ ] **Step 3: Перевести резонанс на относительную формулу**

`shared/src/config.ts:38` заменить на:

```ts
/** Насколько резонанс повышает шанс руды следующего уровня: доля от базового шанса за уровень. */
export const ENHANCER_RESONANCE_PER_LEVEL = 0.25;
```

`shared/src/config.ts:54` (описание) заменить на:

```ts
  resonance: `Шанс руды следующего уровня бура +${percent(ENHANCER_RESONANCE_PER_LEVEL)} к базовому за уровень.`
```

В `shared/src/sim/mining.ts` в `levelChance` строку

```ts
  if (level === state.drill + 1) chance += enhancerLevel(state, 'resonance') * ENHANCER_RESONANCE_PER_LEVEL;
```

заменить на:

```ts
  if (level === state.drill + 1) chance *= 1 + enhancerLevel(state, 'resonance') * ENHANCER_RESONANCE_PER_LEVEL;
```

- [ ] **Step 4: Прогнать тесты**

Run: `node_modules/.bin/vitest run shared/test/mining.test.ts shared/test/enhancers.test.ts`
Expected: PASS (в `enhancers.test.ts` проверка описания берёт процент из константы — станет `25%`).

- [ ] **Step 5: Коммит**

```bash
git add shared/src/config.ts shared/src/sim/mining.ts shared/test/mining.test.ts
git commit -m "fix(shared): резонанс повышает шанс следующего уровня относительно базы"
```

---

### Task 4: E3 — шанс редкой руды 12%

**Files:**
- Modify: `shared/src/config.ts:21`
- Test: `shared/test/mining.test.ts:72-85`

**Interfaces:**
- Consumes: `RARE_BASE_CHANCE` (используется в `rareChance`, `mining.ts:47-49`).
- Produces: `rareChance(state)` без усилителей = `0.12` (насыщение `Math.min(1, ...)` сохраняется).

- [ ] **Step 1: Обновить падающий тест**

В `shared/test/mining.test.ts` заменить тест «редкая руда выпадает примерно в 10% тапов…» на:

```ts
  it('редкая руда выпадает примерно в 12% тапов и не заменяет базовую', () => {
    const state = player();
    const rng = mulberry32(99);
    let rare = 0;
    const total = 20000;
    for (let i = 0; i < total; i++) {
      const result = rollTap(state, rng);
      expect(result.base.color).not.toBe('rare');
      if (result.rare) rare++;
    }
    expect(rare / total).toBeGreaterThan(0.105);
    expect(rare / total).toBeLessThan(0.135);
  });
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node_modules/.bin/vitest run shared/test/mining.test.ts`
Expected: FAIL — доля ≈ 0.10 < 0.105.

- [ ] **Step 3: Поднять константу**

В `shared/src/config.ts:21`:

```ts
export const RARE_BASE_CHANCE = 0.12;
```

- [ ] **Step 4: Прогнать тесты**

Run: `node_modules/.bin/vitest run shared/test/mining.test.ts shared/test/daily-limits.test.ts`
Expected: PASS (в `daily-limits.test.ts` порог `0.09` остаётся между `0.12 × 0.5 = 0.06` и `0.12`).

- [ ] **Step 5: Коммит**

```bash
git add shared/src/config.ts shared/test/mining.test.ts
git commit -m "fix(shared): шанс редкой руды 10% -> 12% под квоты 4-5 уровня"
```

---

### Task 5: E4 — квота 5 уровня 2500 / 1250

**Files:**
- Modify: `shared/src/config.ts:12`
- Test: `shared/test/config.test.ts:30-35`

**Interfaces:**
- Consumes: `QUOTA_BY_LEVEL`, `quotaFor(level, color)`.
- Produces: `QUOTA_BY_LEVEL[5] = { red: 2500, blue: 2500, green: 2500, black: 2500, rare: 1250 }`, итого 11 250.

- [ ] **Step 1: Обновить падающий тест**

В `shared/test/config.test.ts` заменить тест квот на:

```ts
  it('квоты по уровням: 450 / 1125 / 2700 / 6300 / 11250', () => {
    const totals = ([1, 2, 3, 4, 5] as const).map((level) => Object.values(QUOTA_BY_LEVEL[level]).reduce((s, n) => s + n, 0));
    expect(totals).toEqual([450, 1125, 2700, 6300, 11250]);
    expect(quotaFor(2, 'red')).toBe(250);
    expect(quotaFor(5, 'red')).toBe(2500);
    expect(quotaFor(5, 'rare')).toBe(1250);
  });
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node_modules/.bin/vitest run shared/test/config.test.ts`
Expected: FAIL — итог 12150, `quotaFor(5, 'rare') = 1350`.

- [ ] **Step 3: Обновить квоту 5 уровня**

В `shared/src/config.ts:12`:

```ts
  5: { red: 2500, blue: 2500, green: 2500, black: 2500, rare: 1250 }
```

- [ ] **Step 4: Прогнать тесты**

Run: `node_modules/.bin/vitest run shared/test/config.test.ts shared/test/mining.test.ts`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add shared/src/config.ts shared/test/config.test.ts
git commit -m "fix(shared): квота 5 уровня 2500/1250 под темп 30-33 дня"
```

---

### Task 6: E5 — установка бура 4→5 длится 36 часов

**Files:**
- Modify: `shared/src/config.ts:98`
- Test: `shared/test/config.test.ts:50-53`

**Interfaces:**
- Consumes: `DRILL_BUILD_MS` (индекс = номер нового бура, `timers.ts:71-78`).
- Produces: `DRILL_BUILD_MS[5] = 36 * 3_600_000`; остальные элементы без изменений.

- [ ] **Step 1: Обновить падающий тест**

В `shared/test/config.test.ts` строку ожидания `DRILL_BUILD_MS` заменить на:

```ts
    expect(DRILL_BUILD_MS).toEqual([0, 15 * 60_000, 2 * 3_600_000, 8 * 3_600_000, 24 * 3_600_000, 36 * 3_600_000]);
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node_modules/.bin/vitest run shared/test/config.test.ts`
Expected: FAIL — последний элемент `172800000` (48 ч).

- [ ] **Step 3: Сократить таймер**

В `shared/src/config.ts:98`:

```ts
export const DRILL_BUILD_MS = [0, 15 * 60_000, 2 * 3_600_000, 8 * 3_600_000, 24 * 3_600_000, 36 * 3_600_000];
```

- [ ] **Step 4: Прогнать тесты**

Run: `node_modules/.bin/vitest run shared/test/config.test.ts shared/test/timers.test.ts`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add shared/src/config.ts shared/test/config.test.ts
git commit -m "fix(shared): установка бура 4->5 36 часов вместо 48"
```

---

### Task 7: E6 — шанс цветной жилы 12%

**Files:**
- Modify: `shared/src/config.ts:212-213`
- Test: `shared/test/config.test.ts`

**Interfaces:**
- Consumes: `COLORED_VEIN_CHANCE` (используется в `scanVein`, `veins.ts:73-91`, как `COLORED_VEIN_CHANCE × yieldMul`).
- Produces: `COLORED_VEIN_CHANCE = 0.12`. `SESSION_TAPS_PER_ENERGY` **не меняется**: цветная жила заменяет обычную с тем же диапазоном 6–14 тапов, среднее тапов на скан остаётся 13.

- [ ] **Step 1: Написать падающий тест**

В `shared/test/config.test.ts` добавить импорт `COLORED_VEIN_CHANCE` и тест:

```ts
  it('шанс цветной жилы — 12%', () => {
    expect(COLORED_VEIN_CHANCE).toBe(0.12);
  });
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node_modules/.bin/vitest run shared/test/config.test.ts`
Expected: FAIL — `0.1` вместо `0.12`.

- [ ] **Step 3: Поднять константу**

В `shared/src/config.ts:212-213`:

```ts
/** Шанс, что радар найдёт цветную жилу вместо обычной (12%). */
export const COLORED_VEIN_CHANCE = 0.12;
```

- [ ] **Step 4: Прогнать тесты**

Run: `node_modules/.bin/vitest run shared/test/config.test.ts shared/test/veins.test.ts shared/test/daily-limits.test.ts`
Expected: PASS (`veins.test.ts` сравнивает с импортированной константой).

- [ ] **Step 5: Коммит**

```bash
git add shared/src/config.ts shared/test/config.test.ts
git commit -m "fix(shared): шанс цветной жилы 10% -> 12%"
```

---

### Task 8: E8 — верхняя ступень лестницы цен 600

**Files:**
- Modify: `shared/src/config.ts:86-91`
- Test: `shared/test/config.test.ts:37-48`

**Interfaces:**
- Consumes: `STRUCTURE_UPGRADE_COSTS` (индекс = текущий уровень − 1, `timers.ts:22-31`).
- Produces: шаги `100 / 200+50 / 400+100 / 600+200`; `upgradeCostFor(..., level 4)` даёт `main.amount = 600`.

- [ ] **Step 1: Обновить падающий тест**

В `shared/test/config.test.ts` заменить тест лестницы на:

```ts
  it('лестница цен зданий: 100 → 200+50 → 400+100 → 600+200', () => {
    expect(STRUCTURE_UPGRADE_COSTS).toEqual([
      { main: 100, secondary: 0 }, { main: 200, secondary: 50 },
      { main: 400, secondary: 100 }, { main: 600, secondary: 200 }
    ]);
    expect(STRUCTURE_SECONDARY_COLOR).toEqual({
      storage: 'red', reactor: 'green', comm: 'black', teleport: 'blue',
      'processor-auto': 'red', 'processor-smelt': 'red'
    });
    expect(MAX_BUILD_LEVEL['processor-auto']).toBe(5);
    expect(MAX_BUILD_LEVEL['processor-smelt']).toBe(4);
  });
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node_modules/.bin/vitest run shared/test/config.test.ts`
Expected: FAIL — `main: 800` вместо `600`.

- [ ] **Step 3: Снизить верхнюю ступень**

В `shared/src/config.ts:86-91` заменить последний элемент `STRUCTURE_UPGRADE_COSTS`:

```ts
  { main: 600, secondary: 200 }
```

- [ ] **Step 4: Прогнать тесты**

Run: `node_modules/.bin/vitest run shared/test/config.test.ts shared/test/timers.test.ts`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add shared/src/config.ts shared/test/config.test.ts
git commit -m "fix(shared): верхняя ступень цен зданий 600 вместо 800"
```

---

### Task 9: E9 — цели контракта «Переработать руду»

**Files:**
- Modify: `shared/src/config.ts:222`
- Test: `shared/test/daily.test.ts:32-37`

**Interfaces:**
- Consumes: `DAILY_CONTRACT_TARGETS.process` (индекс = бур 0..4, `daily.ts:13-23`).
- Produces: `DAILY_CONTRACT_TARGETS.process = [100, 150, 250, 350, 450]`.

- [ ] **Step 1: Обновить падающий тест**

В `shared/test/daily.test.ts` в тесте «цели контрактов зависят от бура» строку для бура 2 заменить на:

```ts
    const c2 = createDailyState(0, 2);
    expect(c2.contracts.map((c) => c.target)).toEqual([2000, 250, 300]);
```

и добавить проверку старших буров:

```ts
    const c4 = createDailyState(0, 4);
    expect(c4.contracts.map((c) => c.target)).toEqual([4000, 450, 300]);
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node_modules/.bin/vitest run shared/test/daily.test.ts`
Expected: FAIL — `[2000, 300, 300]`, `[4000, 500, 300]`.

- [ ] **Step 3: Обновить цели**

В `shared/src/config.ts:222`:

```ts
  process: [100, 150, 250, 350, 450],
```

- [ ] **Step 4: Прогнать тесты**

Run: `node_modules/.bin/vitest run shared/test/daily.test.ts`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add shared/src/config.ts shared/test/daily.test.ts
git commit -m "fix(shared): цели контракта переработки 100-150-250-350-450"
```

---

### Task 10: EV-сторож кривой прогрессии

**Files:**
- Create: `shared/test/pacing-ev.test.ts`

**Interfaces:**
- Consumes: константы `config.ts` (`BIG_VEIN_CHANCE`, `COLORED_VEIN_CHANCE`, `RARE_BASE_CHANCE`, `LEVEL_BASE_CHANCE`, `ENHANCER_RESONANCE_PER_LEVEL`, `QUOTA_BY_LEVEL`, `REACTOR_CAPACITY`, `REACTOR_SESSION_SHARE`, `SESSION_TAPS_PER_ENERGY`, `DAILY_FULL_SESSIONS`, `DRILL_BUILD_MS`, `DAY_MS`, `VEIN_TAPS_MIN/MAX`, `BIG_VEIN_TAPS_MIN/MAX`).
- Produces: тест-коридор `stageDays(level)` — ожидаемые дни этапа при реакторе 1/1/2/3/4 для квот 1..5, без резонанса и переплавки (переплавка в квоты не идёт: `mined` не растёт).

- [ ] **Step 1: Создать тест**

Создать файл `shared/test/pacing-ev.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import {
  BIG_VEIN_CHANCE, BIG_VEIN_TAPS_MAX, BIG_VEIN_TAPS_MIN, COLORED_VEIN_CHANCE,
  DAILY_FULL_SESSIONS, DAY_MS, DRILL_BUILD_MS, ENHANCER_RESONANCE_PER_LEVEL,
  LEVEL_BASE_CHANCE, QUOTA_BY_LEVEL, RARE_BASE_CHANCE, REACTOR_CAPACITY,
  REACTOR_SESSION_SHARE, SESSION_TAPS_PER_ENERGY, VEIN_TAPS_MAX, VEIN_TAPS_MIN
} from '../src/config';

const avg = (min: number, max: number) => (min + max) / 2;
const tapsPerScan = BIG_VEIN_CHANCE * avg(BIG_VEIN_TAPS_MIN, BIG_VEIN_TAPS_MAX)
  + (1 - BIG_VEIN_CHANCE) * avg(VEIN_TAPS_MIN, VEIN_TAPS_MAX);
const coloredShare = ((1 - BIG_VEIN_CHANCE) * COLORED_VEIN_CHANCE * avg(VEIN_TAPS_MIN, VEIN_TAPS_MAX)) / tapsPerScan;

const REACTOR_BY_STAGE = [0, 1, 1, 2, 3, 4] as const;

function stageDays(level: 1 | 2 | 3 | 4 | 5, resonance = 0): number {
  const nextChance = level === 1 ? 1 : LEVEL_BASE_CHANCE[level] * (1 + resonance * ENHANCER_RESONANCE_PER_LEVEL);
  const perColor = level === 1 ? 0.25 : nextChance / 4 + coloredShare / 4;
  const rare = level === 1 ? RARE_BASE_CHANCE : RARE_BASE_CHANCE * (nextChance + coloredShare);
  const taps = Math.max(QUOTA_BY_LEVEL[level].red / perColor, QUOTA_BY_LEVEL[level].rare / rare);
  const reactor = REACTOR_BY_STAGE[level];
  const tapsPerDay = (REACTOR_CAPACITY[reactor] / REACTOR_SESSION_SHARE) * SESSION_TAPS_PER_ENERGY * DAILY_FULL_SESSIONS;
  return taps / tapsPerDay + DRILL_BUILD_MS[level] / DAY_MS;
}

describe('кривая прогрессии (EV-оценка)', () => {
  it('этап 4→5 занимает 16–20 дней при реакторе 4', () => {
    expect(stageDays(5)).toBeGreaterThanOrEqual(16);
    expect(stageDays(5)).toBeLessThanOrEqual(20);
  });

  it('сумма этапов укладывается в 30–35 дней', () => {
    const total = ([1, 2, 3, 4, 5] as const).reduce((sum, level) => sum + stageDays(level), 0);
    expect(total).toBeGreaterThanOrEqual(30);
    expect(total).toBeLessThanOrEqual(35);
  });

  it('резонанс ускоряет, но не обнуляет кривую', () => {
    expect(stageDays(5, 5)).toBeLessThan(stageDays(5));
    expect(stageDays(5, 5)).toBeGreaterThan(stageDays(5) * 0.8);
  });
});
```

Ожидаемые значения при новых константах: этапы ≈ 0.14 / 1.09 / 3.62 / 10.11 / 17.84 дня, сумма ≈ 32.80.

- [ ] **Step 2: Прогнать тест**

Run: `node_modules/.bin/vitest run shared/test/pacing-ev.test.ts`
Expected: PASS (3 теста).

- [ ] **Step 3: Коммит**

```bash
git add shared/test/pacing-ev.test.ts
git commit -m "test(shared): EV-сторож кривой 30-35 дней до бура 5"
```

---

### Task 11: Синхронизация документов (GDD, гайд игрока)

**Files:**
- Modify: `docs/gdd/01-core-loop-and-economy.md` (§3.2, §4.1–§4.6, §5, §6, §9.2, §9.4)
- Modify: `docs/players/mining.md`, `docs/players/base.md`, `docs/players/faction.md`

**Interfaces:**
- Consumes: итоговые константы после Task 1–10.
- Produces: документы, совпадающие с кодом; исправленная ошибка §5 GDD (переплавка не идёт в квоты — `smelt` не меняет `mined`).

- [ ] **Step 1: Поправить GDD — кривые (§3.2, §4)**

В `docs/gdd/01-core-loop-and-economy.md` заменить значения:
- §3.2 и §4.6: «8 200 основной + 1 900 второстепенной» → «7 200 основной + 1 900 второстепенной»; в таблице §4.6 строка 4→5: `| 4→5 | 600 +4 | 200 +3 | 4 000 (5 целей: у smelt макс. 4 ур.) |`.
- §4.1: строка уровня 5 → `| 5 (4→5) | 2 500 | 1 250 | 11 250 | ×1.79 |`; сумма забега → «~21 800 ед.».
- §4.2: «и `+0.03 · резонанс` к следующему» → «и `× (1 + 0.25 · резонанс)` к базовому шансу следующего уровня»; добавить «редкая: `RARE_BASE_CHANCE = 0.12`».
- §4.3 таблицу таймеров заменить на:

```markdown
| Цель | 1 | 2 | 3 | 4 | 5 |
|---|---:|---:|---:|---:|---:|
| Сооружение / ветка (уровень) | — | 15 мин | 1 ч | 4 ч | 12 ч |
| Установка бура (новый бур) | 15 мин | 2 ч | 8 ч | 24 ч | 36 ч |
```

- §4.4 без изменений (реактор не менялся).

- [ ] **Step 2: Исправить §5 (переплавка не идёт в квоты) и числа**

В §5.1 строку про переплавку заменить на:
«- Переплавка в квоты не идёт: `smelt` меняет только `stock`, `mined` не растёт (`processor.ts:65-77`), поэтому в EV квот не входит.»
Также в §5.1 цветная доля: «6.92%» → «8.31% (цветная жила заменяет обычную с тем же диапазоном тапов — 13 тапов/скан не меняется)».

Таблицу §5.2 заменить на:

```markdown
| Квота | Уровень бура | Базовый цвет: EV/тап → тапов | Редкая: EV/тап → тапов | Что связывает |
|---|---|---|---|---|
| 1 (450) | 0 | 0.2500 → 400 | 0.1200 → 417 | редкая, 0.4 тыс. |
| 2 (1 125) | 1 | 0.0833 → 3 002 | 0.0400 → 3 127 | редкая, 3.1 тыс. |
| 3 (2 700) | 2 | 0.0458 → 13 109 | 0.0220 → 13 656 | редкая, 13.7 тыс. |
| 4 (6 300) | 3 | 0.0308 → 45 499 | 0.0148 → 47 396 | редкая, 47.4 тыс. |
| 5 (11 250) | 4 | 0.0245 → 101 961 | 0.0118 → 106 210 | редкая, 106.2 тыс. |
```

Абзац-вывод под таблицей заменить на: «Начиная с 4-й квоты редкая идёт вровень с базовыми цветами (L5: 106.2 тыс. против 102.0 тыс. тапов), а 85% поставки базового цвета дают **цветные жилы** (0.0208 из 0.0245 EV/тап) — темп поздней игры держится на 11% сканов.»

Таблицу §5.3 заменить на:

```markdown
| Сценарий | EV/тап на цвет | Тапов (редкая) | r3 (5 200/д) | r4 (6 500/д) | r5 (7 800/д) |
|---|---:|---:|---:|---:|---:|
| без резонанса | 0.0245 (редкая 0.0118) | 106 210 | 21.9 | 17.8 | 15.1 |
| + резонанс 1 (×1.25) | 0.0255 (редкая 0.0122) | 102 308 | 21.2 | 17.2 | 14.6 |
| + резонанс 2 (×1.50) | 0.0264 (редкая 0.0127) | 98 670 | 20.5 | 16.7 | 14.1 |
| 1 слот: резонанс 5 (×2.25) | 0.0292 (редкая 0.0140) | 89 165 | 18.6 | 15.2 | 12.9 |
| 3 слота × резонанс 5 | — | — | — | — | снято правкой E1 |
```

Таблицу §5.4 и абзац под ней заменить на:

```markdown
| Веха | Цель спеки | Оценка (EV, 2 сессии/день) | Статус |
|---|---|---|---|
| Бур 1 | день 1 | день 1 (0.4 тыс. тапов) | ✓ |
| Бур 2 | дни 2–4 | день 2 (3.1 тыс. тапов + 2 ч) | ✓ |
| Бур 3 | ≤ дня 7 | дни 5–6 (13.7 тыс. тапов при r2) | ✓ |
| Бур 4 | дни 8–15 | дни 14–16 (47.4 тыс. тапов при r3) | на грани |
| Бур 5 | дни 30–33 | день ~33 (EV-сумма 32.8 при r4; при r3 — ~37) | ✓ при реакторе 4 |

После правок E1–E6, E8, E9 EV-сумма этапов = 32.8 дня (0.14 / 1.09 / 3.62 / 10.11 / 17.84).
Без E4 (квота 5) было бы ~34.1; без E3 (редкая 0.10) — ~36.1; без E6 (цветная 0.10) — ~35.5.
Сторож коридора — `shared/test/pacing-ev.test.ts` (30–35 дней, этап 4→5 — 16–20 дней).
```

- [ ] **Step 3: Отметить статусы правок в §6**

В начале §6 добавить строку: «Статус: E1–E6, E8, E9 применены; E7 — решение: оставить (энергия — порог входа в сессию, не дефицитная валюта; зафиксировано); E10 — решение: не менять (`tapPower` остаётся целым; после E1 стек однотипных усилителей невозможен).» В строках E3/E4/E6 обновить эффекты: E3 «L4: 56.9k → 47.4k; L5: 127.4k → 106.2k»; E4 «итого 11 250 → EV-сумма 34.1 → 32.8 дня»; E6 «доля цветных тапов 6.92% → 8.31%, L5: 123.7k → 106.2k; `SESSION_TAPS_PER_ENERGY` остаётся 1.3». В §9.2 и §9.4 обновить числа синей талики: «EV квоты 5 растёт 0.0245 → 0.0287 (106.2k → 90.8k тапов)» и «0.0245 → 0.0276 (+13%), 106.2k → 94.2k тапов, −1.9 дня».

- [ ] **Step 4: Синхронизировать гайд игрока**

- `docs/players/mining.md`: в таблице квот строка V → `| V | 2 500 | 1 250 | 11 250 |`; в таблице установки строка 5 → `| 5 | 500 | 36 ч |`; абзац про резонанс → «усилитель «Резонанс» повышает шанс следующего уровня на **+25% к базовому** за уровень».
- `docs/players/base.md`: строка 4→5 лестницы → `| 4 → 5 | 600 +4 | 200 +3 |`; в таблице усилителей резонанс → «+25% к базовому шансу руды следующего уровня бура за уровень»; в списке после таблицы добавить «Один тип усилителя надевается только один раз: второй такой же в другой слот не ставится».
- `docs/players/faction.md`: цель контракта «Переработать руду» → `100 → 150 → 250 → 350 → 450 ед.`

- [ ] **Step 5: Коммит**

```bash
git add docs/gdd/01-core-loop-and-economy.md docs/players/mining.md docs/players/base.md docs/players/faction.md
git commit -m "docs: синхронизировать GDD и гайд с правками кривых"
```

---

### Task 12: Финальная проверка

**Files:** без изменений (только проверка).

- [ ] **Step 1: Полный прогон тестов**

Run: `node_modules/.bin/vitest run`
Expected: PASS, все наборы (`shared/test`, `apps/server/test`, `apps/client/test`).
Если падают серверные тесты — проверить, не завязаны ли они на старую квоту 5/лестницу 800/48 ч (по grep: нет; при падении исправить фикстуру теста, не константу).

- [ ] **Step 2: Сборка клиента**

Run: `npm run build`
Expected: успешно, `apps/client/dist/index.html` собран.

- [ ] **Step 3: Итог**

Run: `git status --short`
Expected: нет незакоммиченных изменений в `shared/`, `apps/`, `docs/gdd/`, `docs/players/`; посторонние файлы (`DESIGN.md`, `README.md`, `art/prompts.md`, `.tools/`) не добавлены в коммиты этого плана.
