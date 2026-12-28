# Исправление находок полного ревью «Новус-9» — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Устранить подтверждённые ревью дефекты правил, экономики, клиентской синхронизации и серверной устойчивости, не меняя балансные константы и не добавляя зависимостей.

**Architecture:** Сначала исправляются чистые правила в `shared/` и точечные серверные вызовы этих правил. Затем клиент получает серверные часы, безопасные предсказания и последовательную очередь сетевых запросов. В конце — серверная валидация, устойчивость загрузки из БД и гигиена фоновых структур. Каждая задача заканчивается отдельным коммитом и проверяется своим тестом.

**Tech Stack:** TypeScript ESM, Vitest, Express + better-sqlite3, Phaser 3 / Vite, Node.js 22. Новых зависимостей нет.

**Spec:** отчёт полного ревью кодовой базы (находки P1–P3); `docs/superpowers/specs/2026-12-14-novus9-idle-design.md` (офлайн-энергия), `docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md` (офлайн и автопереработка), `docs/gdd/01-core-loop-and-economy.md`.

## Global Constraints

- Правила игры — чистые функции в `shared/` с внедряемыми `rng`/`now`; сервер — источник истины, клиент отправляет намерения. Не использовать `Date.now()`/`Math.random()` внутри `shared/`.
- Балансные константы не менять. Новые константы допустимы только там, где задача их явно вводит (`SESSION_TTL_MS`).
- Язык комментариев, текста интерфейса и сообщений коммитов — русский. Форматирование чисел/времени на клиенте — из `apps/client/src/ui/format.ts`.
- Никаких новых зависимостей; `shared` не получает рантайм-зависимостей.
- Проверка одного файла: `node_modules/.bin/vitest run <path>`. Полный прогон: `node_modules/.bin/vitest run`. Типы: `npx tsc --noEmit -p shared/tsconfig.json`, `-p apps/server/tsconfig.json`, `-p apps/client/tsconfig.json`. Сборка: `npm run build`.
- Коммитить только файлы, перечисленные в шаге `git add` соответствующей задачи. Не смешивать задачи в одном коммите.
- `docs/wiki/` — производный экспорт Qoder, вручную его не редактировать.

## Карта файлов

| Файл | Ответственность |
|---|---|
| `shared/src/sim/base.ts` | офлайн-энергия, вклад телепорта, дневной лимит по тапам, дробный авто-тап |
| `shared/src/sim/processor.ts` | сохранение остатка таймера авто-переработки |
| `shared/src/sim/megavein.ts` | выбор свободного места для мега-жилы |
| `shared/test/base.test.ts`, `processor.test.ts`, `megavein.test.ts` | тесты правил `shared/` |
| `apps/server/src/actions.ts` | офлайн-догон приказов в `settle` |
| `apps/server/src/app.ts` | `serverTime`, строгий `megaHits`, ошибки входа/тела запроса, проверка срока сессии |
| `apps/server/src/repo.ts` | устойчивый `JSON.parse`, очистка и срок сессий |
| `apps/server/src/limiter.ts` | очистка неактивных бакетов |
| `apps/server/src/season.ts` | `checkFinal` на каждом тике, а не только после ЧВ |
| `apps/server/src/config.ts` | `SESSION_TTL_MS` |
| `apps/server/test/*.test.ts` | тесты серверных исправлений |
| `apps/client/src/clock.ts` (новый) | смещение часов клиента относительно сервера, `serverNow()` |
| `apps/client/src/api.ts` | синхронизация часов из `serverTime` ответа |
| `apps/client/src/store.ts` | предсказания с дневным лимитом, активность мега-жилы, очередь запросов, `run` после флеша |
| `apps/client/src/ui/screens.ts`, `ui/hud.ts`, `main.ts` | таймеры по `serverNow()`, проверка энергии в кнопках |
| `apps/client/src/scenes/MineScene.ts` | корректный фидбек переполнения очереди, остановка твина мега-жилы |
| `apps/client/src/platform.ts` | безопасный `localStorage` в `devUid` |
| `apps/client/test/*.test.ts` | тесты клиентских исправлений |

---

### Task 1: Офлайн-энергия копится за всё прошедшее время

**Files:**
- Modify: `shared/src/sim/base.ts:97-104`
- Test: `shared/test/base.test.ts`

**Interfaces:**
- Consumes: `PlayerState.energyAt`, `reactorGenPerSecond(state)`, `OFFLINE_AUTOTAP_CAP_MS`.
- Produces: поведение `applyAutoTaps(state, now, rng)`: `OFFLINE_AUTOTAP_CAP_MS` ограничивает только окно авто-тапов, а выработка энергии считается от `state.energyAt` до `now` и ограничивается только ёмкостью реактора.

- [ ] **Step 1: Написать падающий тест**

В `shared/test/base.test.ts` внутри `describe('авто-тап', ...)` после теста «офлайн: до 2 часов, дальше потолок» добавить:

```ts
  it('офлайн-энергия копится за всё время, а не только за 2 часа', () => {
    const state = {
      ...player(0),
      structures: { storage: 5, reactor: 1, comm: 1, teleport: 1 },
      energy: 0,
      energyAt: 0,
      autoTap: false
    };
    const tenHours = applyAutoTaps(state, 10 * 3600 * 1000, mulberry32(1));
    expect(tenHours.state.energy).toBeCloseTo(2400, 5);
    expect(tenHours.taps).toBe(0);
    const month = applyAutoTaps(state, 30 * 3600 * 1000, mulberry32(1));
    expect(month.state.energy).toBe(6000);
  });
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node_modules/.bin/vitest run shared/test/base.test.ts`
Expected: FAIL — `expected 480 to be close to 2400` (сейчас `elapsed` обрезается двумя часами до расчёта `generated`).

- [ ] **Step 3: Разделить выработку энергии и окно авто-тапов**

В `shared/src/sim/base.ts` заменить начало `applyAutoTaps`:

```ts
export function applyAutoTaps(state: PlayerState, now: number, rng: Rng): { state: PlayerState; taps: number } {
  const sinceTap = Math.max(0, now - state.autoTapAt);
  const elapsed = Math.min(sinceTap, OFFLINE_AUTOTAP_CAP_MS);
  const seconds = elapsed / 1000;
  const rate = state.autoTap ? autoTapRate(state) : 0;
  const wanted = Math.floor(seconds * rate);
  const free = Math.min(wanted, Math.floor(seconds * BASE_AUTOTAP_RATE));
  // Энергия копится за всё прошедшее время; офлайн-потолок ограничивает только авто-тапы.
  const energySeconds = Math.max(0, now - state.energyAt) / 1000;
  const generated = energySeconds * reactorGenPerSecond(state);
  const available = state.energy + generated;
  const paid = Math.min(wanted - free, Math.floor(available / AUTOTAP_ENERGY));
  const limit = free + paid;
  const yieldMul = dailyYield(state);
  let next: PlayerState = { ...state, energy: available, energyAt: now };
```

Остальную часть функции до конца задачи не менять (в частности, `autoTapAt` пока остаётся `now`; его изменит Task 5).

- [ ] **Step 4: Прогнать тесты**

Run: `node_modules/.bin/vitest run shared/test/base.test.ts`
Expected: PASS, включая старый тест «офлайн: до 2 часов, дальше потолок» (там склад всё равно заполняется, поэтому число тапов за 2 и 3 часа совпадает).

- [ ] **Step 5: Коммит**

```bash
git add shared/src/sim/base.ts shared/test/base.test.ts
git commit -m "fix(shared): копить офлайн-энергию за всё время"
```

---

### Task 2: Вклад телепорта без эксплойта дробления партий

**Files:**
- Modify: `shared/src/sim/base.ts:46-47, 80`
- Test: `shared/test/base.test.ts`

**Interfaces:**
- Consumes: `CONTRIBUTION_RATE`, `MIN_CONTRIBUTION_PER_SEND`, `PlayerState.deposited`.
- Produces: `contributionFor(0) === 0`; для положительных `contributionFor(units) = max(1, floor(units * 0.1))`. `sendOre` начисляет прирост `contributionFor(paid.deposited + units) - contributionFor(paid.deposited)`, поэтому суммарный вклад зависит от суммарно сданной руды, а не от числа запросов.

- [ ] **Step 1: Написать падающий тест**

В `shared/test/base.test.ts` внутри `describe('телепорт', ...)` добавить:

```ts
  it('дробление отправки на мелкие партии не увеличивает вклад', () => {
    const base = { ...player(0), stock: { [oreKey(1, 'red')]: 20 }, energy: 5000, energyAt: 0 };
    const bulk = sendOre(base, 10, 0)!;
    let split = base;
    for (let i = 0; i < 10; i++) split = sendOre(split, 1, 0)!;
    expect(bulk.contribution).toBe(1);
    expect(split.contribution).toBe(bulk.contribution);
    expect(split.deposited).toBe(bulk.deposited);
    expect(split.energy).toBe(bulk.energy);
  });

  it('contributionFor ничего не начисляет за ноль', () => {
    expect(contributionFor(0)).toBe(0);
  });
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node_modules/.bin/vitest run shared/test/base.test.ts`
Expected: FAIL — `expected 10 to be 1` (каждое отправление по 1 единице получает минимум 1).

- [ ] **Step 3: Считать вклад от накопленной сданной руды**

В `shared/src/sim/base.ts` заменить `contributionFor` и строку начисления в `sendOre`:

```ts
export function contributionFor(units: number): number {
  if (units <= 0) return 0;
  return Math.max(MIN_CONTRIBUTION_PER_SEND, Math.floor(units * CONTRIBUTION_RATE));
}
```

```ts
  return {
    ...paid,
    stock: takeFromStock(paid.stock, units),
    deposited: paid.deposited + units,
    contribution:
      paid.contribution + contributionFor(paid.deposited + units) - contributionFor(paid.deposited),
    daily: { ...paid.daily, deposited: paid.daily.deposited + units }
  };
```

- [ ] **Step 4: Прогнать тесты**

Run: `node_modules/.bin/vitest run shared/test/base.test.ts`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add shared/src/sim/base.ts shared/test/base.test.ts
git commit -m "fix(shared): убрать эксплойт дробления вклада телепорта"
```

---

### Task 3: Дневной лимит редкости проверяется на каждом тапе пачки

**Files:**
- Modify: `shared/src/sim/base.ts:107-130`, `apps/server/src/app.ts:171, 195-198`
- Test: `shared/test/base.test.ts`, `apps/server/test/mine.test.ts`

**Interfaces:**
- Consumes: `dailyYield(state)`, `state.daily.taps`, `performed` в `/api/mine`.
- Produces: `rollTap(..., yieldMul)` внутри пачки получает `yieldMul`, посчитанный с учётом уже сделанных в этой пачке тапов. Итоговое начисление `daily.taps/daily.mined` не меняется.

- [ ] **Step 1: Написать падающие тесты**

В `shared/test/base.test.ts` внутри `describe('авто-тап', ...)` добавить:

```ts
  it('дневной лимит снижается по ходу пачки авто-тапов', () => {
    const state = {
      ...player(0),
      energy: 10_000,
      energyAt: 0,
      enhancers: [{ id: 'e1', type: 'flow' as const, level: 5, slot: 0 }],
      daily: { ...player(0).daily, taps: 3115 }
    };
    const result = applyAutoTaps(state, 5000, { next: () => 0.065 });
    expect(result.taps).toBe(30);
    // Первые 5 тапов ещё на 100% (порог 3120 тапов), дальше 50%: 0.065 < 0.12, но 0.065 >= 0.12 * 0.5.
    expect(result.state.stock[oreKey(1, 'rare')] ?? 0).toBe(5);
  });
```

В `apps/server/test/mine.test.ts` внутри `describe('добыча', ...)` добавить:

```ts
  it('дневной лимит применяется к каждому тапу пачки', async () => {
    const { app, db } = setup({ next: () => 0.065 });
    const token = await login(app);
    const state = load(db, playerIdByToken(db, token)!);
    save(db, { ...state, daily: { ...state.daily, taps: 3115 }, energy: 1000 });
    const res = await request(app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 10 });
    expect(res.status).toBe(200);
    const rare = res.body.drops.filter((d: { color: string }) => d.color === 'rare');
    expect(rare).toHaveLength(5);
  });
```

- [ ] **Step 2: Убедиться, что тесты падают**

Run: `node_modules/.bin/vitest run shared/test/base.test.ts apps/server/test/mine.test.ts`
Expected: FAIL — получается 30 редких дропов в shared-тесте и 10 в серверном (лимит берётся один раз на всю пачку).

- [ ] **Step 3: Считать `dailyYield` перед каждым броском**

В `shared/src/sim/base.ts` внутри `applyAutoTaps` удалить строку `const yieldMul = dailyYield(state);`, а в цикле после успешного `consumeAnyVein(next)` (перед ветвлением `if (i < free)`) добавить:

```ts
    // Ступень дневного лимита может смениться внутри пачки: считаем её по уже сделанным тапам.
    const yieldMul = dailyYield({ ...next, daily: { ...next.daily, taps: state.daily.taps + taps } });
```

В обоих вызовах `rollTap(...)` внутри цикла оставить параметр `yieldMul`.

В `apps/server/src/app.ts` в `/api/mine` удалить строку `const yieldMul = dailyYield(state);` перед циклом, а перед обычным тапом заменить:

```ts
      // В ответ уходит только реально начисленное: при полном хранилище добыча не приходит.
      const rollState = { ...state, daily: { ...state.daily, taps: state.daily.taps + performed } };
      const applied = applyTapCredited(tapped, rollTap(tapped, ctx.rng, tappedColor, dailyYield(rollState)));
```

- [ ] **Step 4: Прогнать тесты**

Run: `node_modules/.bin/vitest run shared/test/base.test.ts apps/server/test/mine.test.ts`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add shared/src/sim/base.ts apps/server/src/app.ts shared/test/base.test.ts apps/server/test/mine.test.ts
git commit -m "fix: проверять дневной лимит на каждом тапе пачки"
```

---

### Task 4: Авто-переработка сохраняет остаток таймера

**Files:**
- Modify: `shared/src/sim/processor.ts:37-56`
- Test: `shared/test/processor.test.ts`

**Interfaces:**
- Consumes: `autoProcessIntervalMs(state)`, `AUTO_PROCESS_CATCHUP_MS`, `PlayerState.autoProcessAt`.
- Produces: `runAutoProcess(state, now, rng, newId)` при полном выполнении `due` попыток сдвигает `autoProcessAt` на `now - (elapsed % interval)`; при раннем выходе (нет руды/выбора) и при срабатывании офлайн-потолка — на `now`.

- [ ] **Step 1: Написать падающий тест**

В `shared/test/processor.test.ts` внутри `describe('авто-переработка', ...)` добавить:

```ts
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
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node_modules/.bin/vitest run shared/test/processor.test.ts`
Expected: FAIL — `autoProcessAt` становится `interval + 17m`, поэтому к `2 * interval` вторая попытка не успевает.

- [ ] **Step 3: Сохранять остаток интервала**

Заменить `runAutoProcess` в `shared/src/sim/processor.ts` на:

```ts
export function runAutoProcess(state: PlayerState, now: number, rng: Rng, newId: () => string): PlayerState {
  if (!state.autoProcess) return state;
  const anchor = state.autoProcessAt;
  const rawElapsed = Math.max(0, now - anchor);
  const elapsed = Math.min(rawElapsed, AUTO_PROCESS_CATCHUP_MS);
  const interval = autoProcessIntervalMs(state);
  let due = Math.floor(elapsed / interval);
  if (due <= 0) return state;
  let next = state;
  let left = due;
  while (left > 0) {
    const choice = next.autoProcess;
    if (!choice) break;
    const pick = 'mode' in choice ? pickAuto(next) : choice;
    if (!pick) break;
    const key = `${pick.level}:${pick.color}`;
    if ((next.stock[key] ?? 0) < PROCESS_BATCH) break;
    next = processOre(next, pick.level, pick.color, rng, newId).state;
    left--;
  }
  // Остаток сохраняем только если все положенные попытки выполнены и офлайн-потолок не сработал.
  const remainder = left === 0 && rawElapsed <= AUTO_PROCESS_CATCHUP_MS ? elapsed % interval : 0;
  return { ...next, autoProcessAt: now - remainder };
}
```

- [ ] **Step 4: Прогнать тесты**

Run: `node_modules/.bin/vitest run shared/test/processor.test.ts`
Expected: PASS, включая старые тесты про 24-часовой догон и сброс таймера без руды.

- [ ] **Step 5: Коммит**

```bash
git add shared/src/sim/processor.ts shared/test/processor.test.ts
git commit -m "fix(shared): сохранять остаток таймера авто-переработки"
```

---

### Task 5: Дробный авто-тап не теряется между частыми запросами

**Files:**
- Modify: `shared/src/sim/base.ts:97-146`
- Test: `shared/test/base.test.ts`

**Interfaces:**
- Consumes: `sinceTap`, `wanted`, `rate`, `OFFLINE_AUTOTAP_CAP_MS`.
- Produces: при включённом авто-тапе и полном выполнении `wanted` тапов `autoTapAt` сдвигается на время последнего целого тапа (`state.autoTapAt + (wanted / rate) * 1000`), сохраняя дробный остаток; при выключенном тумблере, ранней остановке, переполнении склада/жил или срабатывании офлайн-потолка — на `now`.

- [ ] **Step 1: Написать падающий тест**

В `shared/test/base.test.ts` внутри `describe('авто-тап', ...)` добавить:

```ts
  it('частые запросы не теряют дробную часть авто-тапа', () => {
    let state = { ...player(0), energy: 100, autoTap: true, veins: [{ spot: 0, tapsLeft: 1000, maxTaps: 1000 }] };
    for (let i = 1; i <= 10; i++) {
      state = applyAutoTaps(state, i * 500, mulberry32(1)).state;
    }
    // 5 секунд при 1 тапе/с — ровно 5 тапов, хотя settle вызывался каждые 0.5 с.
    expect(state.veins[0].tapsLeft).toBe(995);
    expect(state.autoTapAt).toBe(5000);
  });

  it('выключенный авто-тап не копит время для будущего включения', () => {
    const off = { ...player(0), autoTap: false, energy: 0 };
    const after = applyAutoTaps(off, 3600_000, mulberry32(1));
    const on = setAutoTap(after.state, true);
    const result = applyAutoTaps(on, 3600_000 + 1000, mulberry32(1));
    expect(result.taps).toBe(1);
  });
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node_modules/.bin/vitest run shared/test/base.test.ts`
Expected: FAIL — `veins[0].tapsLeft` равен `1000` (дробные полсекунды каждый раз сбрасывались в `autoTapAt: now`).

- [ ] **Step 3: Сдвигать `autoTapAt` на время последнего целого тапа**

В `shared/src/sim/base.ts` в `applyAutoTaps` использовать `sinceTap` из Task 1 и заменить конец функции:

```ts
  // Ёмкость ограничивает только накопление: уже имеющаяся энергия не сгорает, даже если она выше ёмкости.
  const spent = paidTaps * AUTOTAP_ENERGY;
  const afterSpend = Math.max(0, state.energy - spent);
  const completedWindow =
    state.autoTap &&
    rate > 0 &&
    taps === wanted &&
    sinceTap <= OFFLINE_AUTOTAP_CAP_MS &&
    now >= state.autoTapAt;
  const nextAutoTapAt = completedWindow ? state.autoTapAt + (wanted / rate) * 1000 : now;
  return {
    state: {
      ...next,
      energy: Math.max(afterSpend, Math.min(energyCapacity(next), next.energy)),
      autoTapAt: nextAutoTapAt,
      daily: { ...next.daily, taps: next.daily.taps + taps, mined: next.daily.mined + minedGain }
    },
    taps
  };
}
```

- [ ] **Step 4: Прогнать тесты**

Run: `node_modules/.bin/vitest run shared/test/base.test.ts`
Expected: PASS; проверить также, что старый тест «офлайн: до 2 часов, дальше потолок» всё ещё проходит.

- [ ] **Step 5: Коммит**

```bash
git add shared/src/sim/base.ts shared/test/base.test.ts
git commit -m "fix(shared): сохранять дробную часть авто-тапа"
```

---

### Task 6: Мега-жила не встаёт на место обычной жилы

**Files:**
- Modify: `shared/src/sim/megavein.ts:1-12, 33-43, 68-79`
- Test: `shared/test/megavein.test.ts`

**Interfaces:**
- Consumes: `freeVeinSpots(state)` из `shared/src/sim/veins.ts`.
- Produces: `createMegaVein(rng, now, spotCount, id, allowedSpots?)` — если передан непустой `allowedSpots`, место выбирается только из него; `rollMegaVein` передаёт туда свободные от обычных жил места и не создаёт мега-жилу, если свободных мест нет.

- [ ] **Step 1: Написать падающий тест**

В `shared/test/megavein.test.ts` внутри `describe('мега-жила: правила', ...)` добавить:

```ts
  it('мега-жила не появляется на месте обычной жилы', () => {
    const state = {
      ...player(),
      veins: [
        { spot: 2, tapsLeft: 10, maxTaps: 10 },
        { spot: 4, tapsLeft: 10, maxTaps: 10 }
      ]
    };
    // sequence: 0 — срабатывает шанс появления, 0 — maxTaps, 0.3 — старый выбор места 2 (занято).
    const values = [0, 0, 0.3];
    let index = 0;
    const rng: Rng = { next: () => values[index++] ?? 0 };
    const next = rollMegaVein(state, 100, rng, 0, 7, () => 'm2');
    expect(next.megaVein).not.toBeNull();
    const taken = new Set(state.veins.map((v) => v.spot));
    expect(taken.has(next.megaVein!.spot)).toBe(false);
  });
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node_modules/.bin/vitest run shared/test/megavein.test.ts`
Expected: FAIL — `spot` равен `2`, то есть занятому месту.

- [ ] **Step 3: Выбирать место только из свободных**

В `shared/src/sim/megavein.ts` добавить импорт:

```ts
import { freeVeinSpots } from './veins';
```

Заменить `createMegaVein` и `rollMegaVein`:

```ts
export function createMegaVein(
  rng: Rng,
  now: number,
  spotCount: number,
  id: string,
  allowedSpots?: number[]
): MegaVein {
  const span = MEGA_VEIN_MAX_TAPS - MEGA_VEIN_MIN_TAPS + 1;
  const maxTaps = MEGA_VEIN_MIN_TAPS + Math.floor(rng.next() * span);
  const spots =
    allowedSpots && allowedSpots.length > 0
      ? allowedSpots
      : Array.from({ length: Math.max(1, spotCount) }, (_, index) => index);
  return {
    id,
    spot: spots[Math.min(spots.length - 1, Math.floor(rng.next() * spots.length))],
    spawnAt: now,
    expiresAt: now + MEGA_VEIN_TTL_MS,
    tapsLeft: maxTaps,
    maxTaps,
    hp: MEGA_VEIN_HP,
    maxHp: MEGA_VEIN_HP
  };
}

export function rollMegaVein(
  state: PlayerState,
  taps: number,
  rng: Rng,
  now: number,
  spotCount: number,
  newId: () => string
): PlayerState {
  if (state.megaVein || taps <= 0) return state;
  if (rng.next() >= megaVeinSpawnChance(taps)) return state;
  const spots = freeVeinSpots(state);
  if (spots.length === 0) return state;
  return { ...state, megaVein: createMegaVein(rng, now, spotCount, newId(), spots) };
}
```

- [ ] **Step 4: Прогнать тесты**

Run: `node_modules/.bin/vitest run shared/test/megavein.test.ts`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add shared/src/sim/megavein.ts shared/test/megavein.test.ts
git commit -m "fix(shared): не ставить мега-жилу на занятое место"
```

### Task 7: Единые серверные часы для клиентских таймеров

**Files:**
- Create: `apps/client/src/clock.ts`
- Create: `apps/client/test/clock.test.ts`
- Modify: `apps/client/src/api.ts`, `apps/client/src/main.ts`, `apps/client/src/ui/hud.ts`, `apps/client/src/ui/screens.ts`
- Modify: `apps/server/src/app.ts` (ответы несут `serverTime`)
- Test: `apps/server/test/mine.test.ts`, `apps/client/test/store.test.ts`

**Interfaces:**
- Consumes: `serverTime: number` в JSON-ответах сервера.
- Produces: `syncServerTime(serverTime: number, clientTime?: number): void` и `serverNow(): number` из `apps/client/src/clock.ts`; `api.request` синхронизирует смещение при каждом ответе с числовым `serverTime`.

- [ ] **Step 1: Написать падающие тесты**

Создать `apps/client/test/clock.test.ts`:

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import { serverNow, syncServerTime } from '../src/clock';

describe('часы сервера', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('пересчитывает время по серверу и сохраняет расхождение', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    syncServerTime(5_000);
    expect(serverNow()).toBe(5_000);
    vi.setSystemTime(2_000);
    expect(serverNow()).toBe(6_000);
  });
});
```

В `apps/server/test/mine.test.ts` внутри `describe('вход и состояние', ...)` добавить:

```ts
  it('ответы возвращают serverTime сервера', async () => {
    const { app, tick } = setup();
    const token = await login(app);
    tick(1234);
    const state = await request(app).get('/api/state').set('Authorization', `Bearer ${token}`);
    expect(state.body.serverTime).toBe(1234);
    const mine = await request(app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 1 });
    expect(mine.body.serverTime).toBe(1234);
  });
```

В `apps/client/test/store.test.ts` внутри `describe('синхронизация состояния', ...)` добавить:

```ts
  it('ответ сервера синхронизирует часы клиента', async () => {
    const clientNow = Date.now();
    const serverTime = clientNow + 4000;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({ player: createPlayerState('p1', 'Тест', 'crystal', 0), serverTime }),
          { status: 200 }
        )
      )
    );
    const store = await freshStore();
    const { serverNow } = await import('../src/clock');
    await store.refresh();
    expect(serverNow()).toBe(serverTime);
  });
```

- [ ] **Step 2: Убедиться, что тесты падают**

Run: `node_modules/.bin/vitest run apps/client/test/clock.test.ts apps/client/test/store.test.ts apps/server/test/mine.test.ts`
Expected: FAIL — модуль `../src/clock` не найден, `serverTime` в ответах отсутствует.

- [ ] **Step 3: Добавить часы и `serverTime`**

Создать `apps/client/src/clock.ts`:

```ts
let offset = 0;

/** Запоминает расхождение часов сервера и клиента (serverTime - локальное время). */
export function syncServerTime(serverTime: number, clientTime = Date.now()): void {
  if (!Number.isFinite(serverTime)) return;
  offset = serverTime - clientTime;
}

/** Текущее время по часам сервера: от него считаются все игровые таймеры. */
export function serverNow(): number {
  return Date.now() + offset;
}
```

В `apps/client/src/api.ts` добавить импорт и синхронизацию после проверки статуса:

```ts
import { syncServerTime } from './clock';
```

```ts
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, data);
  if (data && typeof data === 'object' && typeof (data as { serverTime?: unknown }).serverTime === 'number') {
    syncServerTime((data as { serverTime: number }).serverTime);
  }
  return data as T;
```

В `apps/server/src/app.ts`:

```ts
  // /api/auth
  app.post('/api/auth', (req: Request, res: Response) => {
    const now = ctx.now();
    try {
      const result = authenticate(ctx.db, ctx.config, req.body as AuthPayload, now);
      res.json({ token: result.token, player: result.state, isNew: result.isNew, serverTime: now });
```

```ts
  // /api/state
  app.get('/api/state', (req: Request, res: Response) => {
    const now = ctx.now();
    const state = settle(load(ctx.db, (req as any).playerId), now, ctx.rng, newId);
    save(ctx.db, state);
    res.json({ player: state, serverTime: now });
  });
```

```ts
    // конец /api/mine
    res.json({ player: state, drops, accepted: allowed, serverTime: now });
```

```ts
    // общий act()
    res.json({ player: tracked, ...data, serverTime: now });
```

```ts
    // конец /api/teleport/send
    res.json({ player: tracked, sent: units, serverTime: now });
```

```ts
    // конец /api/radar
    res.json({ player: tracked, serverTime: now });
```

```ts
  // /api/commands
  app.get('/api/commands', (req: Request, res: Response) => {
    const playerId = (req as any).playerId as string;
    const now = ctx.now();
    const state = settle(load(ctx.db, playerId), now, ctx.rng, newId);
    save(ctx.db, state);
    res.json({ player: state, commands: state.commands, slots: commandSlots(state), serverTime: now });
  });
```

```ts
  // /api/season
  app.get('/api/season', (_req: Request, res: Response) => {
    const now = ctx.now();
    const season = readSeason(ctx.db);
    res.json({
      season: { state: season.state, startedAt: season.startedAt, endedAt: season.endedAt },
      ranking: ranking(ctx.db),
      nextChipWarAt: nextChipWarAt(now),
      depositOpen: isDepositWindow(now),
      serverTime: now
    });
  });
```

На клиенте заменить клиентские часы на `serverNow()`:

- В `apps/client/src/main.ts`: импортировать `serverNow` из `./clock`, заменить `let chipWarAt = Date.now() + 3600_000;` на `let chipWarAt = serverNow() + 3600_000;` и `chipWarAt - Date.now()` на `chipWarAt - serverNow()`.
- В `apps/client/src/ui/hud.ts`: импортировать `serverNow`, заменить `let nextChipWarAt = Date.now() + 3600_000;` на `let nextChipWarAt = serverNow() + 3600_000;`, а оба вычитания `Date.now()` (таймер ЧВ и таймер установки бура) — на `serverNow()`.
- В `apps/client/src/ui/screens.ts`: импортировать `serverNow` из `../clock` и заменить все `Date.now()` в строках 199, 275, 335, 411, 484, 504 на `serverNow()`.

- [ ] **Step 4: Прогнать тесты**

Run: `node_modules/.bin/vitest run apps/client/test/clock.test.ts apps/client/test/store.test.ts apps/client/test/screens.test.ts apps/client/test/hud.test.ts apps/server/test/mine.test.ts`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add apps/client/src/clock.ts apps/client/test/clock.test.ts apps/client/src/api.ts apps/client/src/main.ts apps/client/src/ui/hud.ts apps/client/src/ui/screens.ts apps/client/test/store.test.ts apps/server/src/app.ts apps/server/test/mine.test.ts
git commit -m "feat: синхронизировать клиентские таймеры с serverTime"
```

---

### Task 8: Клиентские предсказания учитывают дневной лимит и срок мега-жилы

**Files:**
- Modify: `apps/client/src/store.ts`
- Test: `apps/client/test/store.test.ts`

**Interfaces:**
- Consumes: `dailyYield(state)`, `megaVeinActive(vein, now)`, `serverNow()`.
- Produces: `tap(true)` и `withPending` не начисляют добычу по истёкшей/мёртвой мега-жиле; локальный `rollTap` получает `dailyYield(consumed)`.

- [ ] **Step 1: Написать падающие тесты и поправить часы тестовой мега-жилы**

В `apps/client/test/store.test.ts` в helper `veinState` заменить `expiresAt: 60_000` на актуальный срок (иначе с проверкой активности тесты 1970 года станут просроченными):

```ts
    store.setPlayer({
      ...store.player!,
      drill: 1,
      megaVein: { id: 'm1', spot: 0, spawnAt: Date.now(), expiresAt: Date.now() + 60_000, tapsLeft: 5, maxTaps: 5, hp: 5, maxHp: 5 }
    });
```

В `describe('мега-жила в клиенте', ...)` добавить:

```ts
  it('истёкшая мега-жила не принимает удар на клиенте', async () => {
    const server = fakeServer();
    vi.stubGlobal('fetch', server.fetch);
    const store = await freshStore();
    store.setPlayer({
      ...store.player!,
      megaVein: { id: 'm1', spot: 0, spawnAt: 0, expiresAt: Date.now() - 1, tapsLeft: 5, maxTaps: 5, hp: 5, maxHp: 5 }
    });
    const outcome = store.tap(true);
    expect(outcome.drops).toEqual([]);
    expect(store.player!.megaVein!.tapsLeft).toBe(5);
    expect(store.idle).toBe(true);
  });
```

В `describe('жилы в клиенте', ...)` добавить:

```ts
  it('локальный бросок учитывает дневной лимит', async () => {
    const server = fakeServer();
    vi.stubGlobal('fetch', server.fetch);
    const store = await freshStore();
    (store as any).rng = { next: () => 0.065 };
    const base = store.player!;
    store.setPlayer({
      ...base,
      daily: { ...base.daily, taps: 100_000 },
      veins: [{ spot: 0, tapsLeft: 10, maxTaps: 10 }]
    });
    const outcome = store.tap(false, 0);
    expect(outcome.drops.filter((drop) => drop.color === 'rare')).toHaveLength(0);
  });
```

- [ ] **Step 2: Убедиться, что тесты падают**

Run: `node_modules/.bin/vitest run apps/client/test/store.test.ts`
Expected: FAIL — просроченная мега-жила тратит тап и даёт добычу; при `taps: 100_000` локальный бросок всё ещё роняет редкую руду (0.065 < 0.12).

- [ ] **Step 3: Использовать `dailyYield` и `megaVeinActive`**

В `apps/client/src/store.ts` добавить в импорт из `@novus/shared`: `dailyYield`, `megaVeinActive`; добавить `import { serverNow } from './clock';`.

В `withPending` заменить блок мега-жилы и проверку промаха:

```ts
      if (tap.mega) {
        if (!next.megaVein || !megaVeinActive(next.megaVein, serverNow())) continue;
        const credited = addDropsCredited(next, tap.drops);
        const vein = next.megaVein;
        const tapsLeft = vein.tapsLeft - 1;
        next = { ...credited.state, megaVein: tapsLeft > 0 ? { ...vein, tapsLeft } : null };
        continue;
      }
```

```ts
      if (tap.missed && next.megaVein && megaVeinActive(next.megaVein, serverNow())) {
        const hp = next.megaVein.hp - 1;
        next = { ...next, megaVein: hp > 0 ? { ...next.megaVein, hp } : null };
      }
```

В `tap` заменить проверку мега-жилы:

```ts
    if (mega) {
      const vein = player.megaVein;
      if (!vein || !megaVeinActive(vein, serverNow())) return { drops: [], mega: true, missed: false, blocked: false };
```

И обычный бросок с промахом:

```ts
    const now = serverNow();
    const applied = applyTapCredited(consumed, rollTap(consumed, this.rng, vein.color, dailyYield(consumed)));
    let next = syncPendingDrill(applied.state);
    const drops = applied.drops;
    this.pushDrops(drops);
    // Промах мимо мега-жилы отнимает у неё HP, только пока она активна.
    let missed = false;
    if (next.megaVein && megaVeinActive(next.megaVein, now)) {
      missed = true;
      const hp = next.megaVein.hp - 1;
      next = { ...next, megaVein: hp > 0 ? { ...next.megaVein, hp } : null };
    }
```

- [ ] **Step 4: Прогнать тесты**

Run: `node_modules/.bin/vitest run apps/client/test/store.test.ts`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add apps/client/src/store.ts apps/client/test/store.test.ts
git commit -m "fix(client): учитывать дневной лимит и срок мега-жилы в предсказаниях"
```

---

### Task 9: Очередь синхронизации store и действия после флеша тапов

**Files:**
- Modify: `apps/client/src/store.ts:65-236`
- Test: `apps/client/test/store.test.ts`

**Interfaces:**
- Consumes: `pending: PendingTap[]`, `request<T>`.
- Produces: все запросы состояния идут через `enqueue` последовательно; пачка тапов остаётся в `pending` до успеха, а `withPending` пропускает уже подтверждённые `batch.length` тапов ответа `/api/mine`; `run(path, body)` сначала дожидается отправки накопленных тапов.

- [ ] **Step 1: Обновить старый тест и написать падающие тесты**

В `apps/client/test/store.test.ts` внутри `describe('синхронизация состояния', ...)` заменить тест «запоздавший ответ на старый запрос не затирает свежее состояние» на проверку последовательной очереди:

```ts
  it('следующий запрос ждёт предыдущий и не откатывает состояние', async () => {
    const base = createPlayerState('p1', 'Тест', 'crystal', Date.now());
    const stale = { ...base, stock: { '1:red': 100 } };
    const fresh = { ...base, stock: { '1:red': 90 } };
    const calls: string[] = [];
    const deferred: Array<() => void> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        calls.push(url);
        if (url === '/api/state') {
          return new Promise<Response>((resolve) => {
            deferred.push(() => resolve(new Response(JSON.stringify({ player: stale }), { status: 200 })));
          });
        }
        return Promise.resolve(new Response(JSON.stringify({ player: fresh }), { status: 200 }));
      })
    );
    const store = await freshStore();
    const slow = store.refresh();
    const action = store.run('/api/process', { level: 1, color: 'red' });
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toEqual(['/api/state']);
    deferred.shift()!();
    await slow;
    await action;
    expect(calls).toEqual(['/api/state', '/api/process']);
    // Переработка выполнилась после опроса: на экране свежее состояние, а не запоздавший ответ.
    expect(store.player!.stock['1:red']).toBe(90);
  });
```

Добавить туда же тесты:

```ts
  it('опрос, отправленный до пачки, не откатывает тапы в полёте', async () => {
    const base = createPlayerState('p1', 'Тест', 'crystal', Date.now());
    let resolveState!: (response: Response) => void;
    let resolveMine: ((response: Response) => void) | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url === '/api/state') return new Promise<Response>((resolve) => (resolveState = resolve));
        if (url === '/api/mine') return new Promise<Response>((resolve) => (resolveMine = resolve));
        return Promise.reject(new Error(`unexpected ${url}`));
      })
    );
    const store = await freshStore();
    const refresh = store.refresh();
    store.tap(false, 0);
    const optimistic = storageUsed(store.player!);
    await vi.advanceTimersByTimeAsync(1000);
    // /api/mine стоит в очереди за опросом и ещё не отправлен.
    expect(resolveMine).toBeUndefined();
    resolveState(new Response(JSON.stringify({ player: base }), { status: 200 }));
    await vi.advanceTimersByTimeAsync(0);
    // Ответ опроса применился, но неотправленный тап остался на экране.
    expect(storageUsed(store.player!)).toBe(optimistic);
    expect(typeof resolveMine).toBe('function');
    await refresh;
    resolveMine!(new Response(JSON.stringify({ player: store.player, drops: [] }), { status: 200 }));
    await vi.advanceTimersByTimeAsync(0);
    expect(storageUsed(store.player!)).toBe(optimistic);
  });

  it('действие сначала дожидается отправки накопленных тапов', async () => {
    const order: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        order.push(url);
        return new Response(
          JSON.stringify({ player: createPlayerState('p1', 'Тест', 'crystal', Date.now()), drops: [] }),
          { status: 200 }
        );
      })
    );
    const store = await freshStore();
    store.tap(false, 0);
    await store.run('/api/process', { level: 1, color: 'red' });
    expect(order).toEqual(['/api/mine', '/api/process']);
  });
```

- [ ] **Step 2: Убедиться, что тесты падают (или падает новый поведенческий тест)**

Run: `node_modules/.bin/vitest run apps/client/test/store.test.ts`
Expected: FAIL — запросы уходят параллельно; `/api/mine` в тесте порядка оказывается после `/api/process` (или не вызывается до него).

- [ ] **Step 3: Ввести последовательную очередь и удерживать пачку в `pending` до успеха**

В `apps/client/src/store.ts` заменить поля и `idle`:

```ts
  private batchCap = TAP_RATE_LIMIT;
  private timer: number | null = null;
  private flushTask: Promise<void> | null = null;
  /** Очередь сетевых запросов: ответы приходят в порядке отправки и не обгоняют друг друга. */
  private chain: Promise<void> = Promise.resolve();
  /** Номер запроса за состоянием: запоздавший ответ не должен затереть свежий. */
  private seq = 0;
  private appliedSeq = 0;
```

```ts
  get idle(): boolean {
    return this.pending.length === 0 && this.flushTask === null && this.timer === null;
  }
```

Заменить `requestState` и начало `withPending` на:

```ts
  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.chain.then(task, task);
    this.chain = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  /** Запрос, который уже выполняется внутри очереди: остальные ответы в это время не применяются. */
  private async requestNow<T extends { player: PlayerState }>(
    method: 'GET' | 'POST',
    path: string,
    body: unknown,
    source: StateSource,
    skipPending = 0
  ): Promise<{ data: T; applied: boolean }> {
    const seq = ++this.seq;
    const data = await request<T>(method, path, body);
    if (seq <= this.appliedSeq) return { data, applied: false };
    this.appliedSeq = seq;
    // skipPending нужен для ответа /api/mine: сервер уже учёл эту пачку, её нельзя накладывать второй раз.
    this.setPlayer(this.withPending(data.player, skipPending), source);
    return { data, applied: true };
  }

  private requestState<T extends { player: PlayerState }>(
    method: 'GET' | 'POST',
    path: string,
    body: unknown,
    source: StateSource
  ): Promise<{ data: T; applied: boolean }> {
    return this.enqueue(() => this.requestNow<T>(method, path, body, source));
  }

  /** Накладывает неотправленные тапы на состояние с сервера, пропуская первые skip уже подтверждённых. */
  private withPending(state: PlayerState, skip = 0): PlayerState {
    let next = state;
    for (const tap of this.pending.slice(skip)) {
```

Остальное тело `withPending` не меняется (кроме проверок из Task 8).

Заменить `scheduleFlush`, `flush` и `run` на:

```ts
  private scheduleFlush(): void {
    if (this.timer === null && this.flushTask === null) {
      this.timer = window.setTimeout(() => {
        this.timer = null;
        void this.flush();
      }, 1000);
    }
  }

  private flush(): Promise<void> {
    if (this.flushTask) return this.flushTask;
    if (this.pending.length === 0) return Promise.resolve();
    if (this.timer !== null) {
      window.clearTimeout(this.timer);
      this.timer = null;
    }
    const task = this.enqueue(async () => {
      if (this.pending.length === 0) return;
      // Сервер отклоняет пачку целиком, если она больше доступных токенов (не больше TAP_RATE_LIMIT в секунду),
      // поэтому за раз отправляем не больше лимита, а не MAX_TAP_BATCH.
      const taps = Math.min(this.pending.length, this.batchCap);
      const batch = this.pending.slice(0, taps);
      // Удары по мега-жиле едут отдельным счётчиком: сервер знает, сколько тапов было в неё.
      const megaHits = batch.filter((tap) => tap.mega).length;
      // Обычные тапы едут по жилам: сервер тратит тапы именно тех жил, по которым тапали.
      const bySpot = new Map<number, number>();
      for (const tap of batch) {
        if (tap.mega || tap.spot === null) continue;
        bySpot.set(tap.spot, (bySpot.get(tap.spot) ?? 0) + 1);
      }
      const veinTaps = [...bySpot].map(([spot, count]) => ({ spot, count }));
      try {
        const { data, applied } = await this.requestNow<{ player: PlayerState; drops: TapDrop[] }>(
          'POST',
          '/api/mine',
          { taps, megaHits, veinTaps },
          'flush',
          batch.length
        );
        // Успех: только теперь убираем подтверждённую пачку из очереди.
        this.pending.splice(0, batch.length);
        this.batchCap = TAP_RATE_LIMIT;
        this.drops = data.drops;
        if (!applied) void this.refresh().catch(() => {});
      } catch (error) {
        // Пачка остаётся в pending: при сети/429 она уйдёт следующей попыткой.
        if (this.pending.length > OFFLINE_TAP_BACKLOG) this.pending.length = OFFLINE_TAP_BACKLOG;
        if (error instanceof ApiError && error.status === 429) {
          // Сервер сообщил, сколько тапов можно принять сейчас: следующую пачку уменьшаем.
          this.batchCap = Math.max(1, Math.min(TAP_RATE_LIMIT, Number(error.data?.allowed ?? 0)));
        }
      }
    }).finally(() => {
      this.flushTask = null;
      if (this.pending.length > 0 && this.timer === null) {
        this.timer = window.setTimeout(() => {
          this.timer = null;
          void this.flush();
        }, 2000);
      }
    });
    this.flushTask = task;
    return task;
  }

  /** Отправляет все накопленные тапы перед действием, чтобы сервер видел актуальный склад. */
  private async flushPending(): Promise<void> {
    while (this.pending.length > 0) {
      const before = this.pending.length;
      await this.flush();
      if (this.pending.length >= before) break;
    }
  }

  async run(path: string, body: unknown): Promise<any> {
    await this.flushPending();
    const { data } = await this.requestState<{ player: PlayerState }>('POST', path, body, 'action');
    return data;
  }
```

Примечание: поле `flushing` удаляется; `flushTask` заменяет его в `idle` и защите от повторного запуска.

- [ ] **Step 4: Прогнать тесты**

Run: `node_modules/.bin/vitest run apps/client/test/store.test.ts`
Expected: PASS, включая старые тесты про 429, офлайн-досыл и «ответ на пачку не откатывает тапы в очереди».

- [ ] **Step 5: Коммит**

```bash
git add apps/client/src/store.ts apps/client/test/store.test.ts
git commit -m "fix(client): выстроить очередь синхронизации store"
```

---

### Task 10: Фидбек переполнения очереди и остановка твина мега-жилы

**Files:**
- Modify: `apps/client/src/store.ts`, `apps/client/src/scenes/MineScene.ts`
- Test: `apps/client/test/store.test.ts`

**Interfaces:**
- Consumes: `OFFLINE_TAP_BACKLOG`, `TapOutcome`, Phaser `tweens.killTweensOf`.
- Produces: `TapOutcome.overflow: boolean`; при переполнении очереди `tap` возвращает `drops: []` и `overflow: true`, сцена не проигрывает успешный звук/искры/тряску и показывает «Очередь тапов переполнена»; при исчезновении мега-жилы её бесконечный твин останавливается.

- [ ] **Step 1: Написать падающий тест**

В `apps/client/test/store.test.ts` добавить `OFFLINE_TAP_BACKLOG` в импорт из `@novus/shared` и внутри `describe('жилы в клиенте', ...)` добавить:

```ts
  it('переполнение очереди не показывает успешный тап', async () => {
    const server = fakeServer();
    vi.stubGlobal('fetch', server.fetch);
    const store = await freshStore();
    store.setPlayer({ ...store.player!, veins: [{ spot: 0, tapsLeft: 1000, maxTaps: 1000 }] });
    for (let i = 0; i < OFFLINE_TAP_BACKLOG; i++) store.tap(false, 0);
    const outcome = store.tap(false, 0);
    expect(outcome.drops).toEqual([]);
    expect(outcome.overflow).toBe(true);
    expect(store.player!.veins[0].tapsLeft).toBe(1000 - OFFLINE_TAP_BACKLOG);
  });
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node_modules/.bin/vitest run apps/client/test/store.test.ts`
Expected: FAIL — `outcome.overflow` равен `undefined`, а старый код возвращает `blocked: false`.

- [ ] **Step 3: Добавить `overflow` и корректную реакцию сцены**

В `apps/client/src/store.ts` в `TapOutcome` добавить поле:

```ts
  /** Очередь неотправленных тапов переполнена: тап не начислен и не поставлен в очередь. */
  overflow: boolean;
```

Во всех возвратах `tap` добавить `overflow` (для переполнения — `true`, для остальных — `false`):

```ts
    if (!this.player) return { drops: [], mega, missed: false, blocked: false, overflow: false };
    if (storageUsed(player) >= storageCapacity(player)) return { drops: [], mega, missed: false, blocked: true, overflow: false };
    if (this.pending.length >= OFFLINE_TAP_BACKLOG) return { drops: [], mega, missed: false, blocked: false, overflow: true };
    if (!vein || !megaVeinActive(vein, serverNow())) return { drops: [], mega: true, missed: false, blocked: false, overflow: false };
    // в ветке успешного удара по мега-жиле:
    return { drops: credited.drops, mega: true, missed: false, blocked: credited.drops.length === 0, overflow: false };
    if (!vein || !consumed) return { drops: [], mega: false, missed: false, blocked: false, overflow: false };
    // в конце обычного тапа:
    return { drops, mega: false, missed, blocked: drops.length === 0, overflow: false };
```

В `apps/client/src/scenes/MineScene.ts`:

```ts
  // hit()
    if (outcome.blocked || outcome.overflow) {
      play('blocked');
      this.showBlocked(pointer.x, pointer.y, outcome.overflow ? 'Очередь тапов переполнена' : 'Хранилище полно');
      if (outcome.missed) this.showMiss();
      return;
    }
```

```ts
  // hitMega()
    if (outcome.blocked || outcome.overflow) {
      play('blocked');
      this.showBlocked(pointer.x, pointer.y, outcome.overflow ? 'Очередь тапов переполнена' : 'Хранилище полно');
      return;
    }
```

```ts
  private showBlocked(x: number, y: number, text = 'Хранилище полно'): void {
    const now = this.time.now;
    if (now - this.blockedAt < 1000) return;
    this.blockedAt = now;
    const label = this.add
      .text(x, y - 16, text, {
```

```ts
  // syncMegaVein()
    if (id !== this.megaId) {
      if (this.megaVein) {
        this.tweens.killTweensOf(this.megaVein);
        this.megaVein.destroy();
      }
      this.megaLabel?.destroy();
      this.megaVein = null;
      this.megaLabel = null;
      this.megaId = id;
      if (vein) this.createMegaVein(vein);
    }
```

- [ ] **Step 4: Прогнать тесты и типы**

Run: `node_modules/.bin/vitest run apps/client/test/store.test.ts`
Run: `npx tsc --noEmit -p apps/client/tsconfig.json`
Expected: PASS; отдельного unit-теста Phaser-сцены нет — изменения сцены проверяются типами и существующим `npm run e2e` после сборки.

- [ ] **Step 5: Коммит**

```bash
git add apps/client/src/store.ts apps/client/src/scenes/MineScene.ts apps/client/test/store.test.ts
git commit -m "fix(client): показывать переполнение очереди и гасить твин мега-жилы"
```

---

### Task 11: Кнопки сдачи руды и приёма бура учитывают энергию

**Files:**
- Modify: `apps/client/src/ui/screens.ts:309-315, 371`, `apps/client/src/ui/hud.ts:78-82`
- Test: `apps/client/test/screens.test.ts`, `apps/client/test/hud.test.ts`

**Interfaces:**
- Consumes: `TELEPORT_ENERGY_PER_UNIT`, `TELEPORT_MAX_SEND`, `DRILL_RECEIVE_ENERGY`, `storageUsed`, `player.energy`.
- Produces: `canSend` требует `plannedSend * TELEPORT_ENERGY_PER_UNIT[teleport] <= player.energy`; `sendWhy` называет нехватку энергии. Кнопка «Принять бур» отключена при `player.energy < DRILL_RECEIVE_ENERGY[pendingDrill]`, а подпись показывает цену/нехватку.

- [ ] **Step 1: Написать падающие тесты**

В `apps/client/test/screens.test.ts` рядом с тестом «сдача недоступна вне окна и с пустым хранилищем» добавить:

```ts
  it('сдача недоступна без энергии на отправку', () => {
    const markup = html(makePlayer({ stock: { '1:red': 100 }, energy: 1 }), 'base', { depositOpen: true });
    expect(markup).toContain('data-action="send" disabled');
    expect(markup).toContain('Нужно 200 энергии');
  });
```

В `apps/client/test/hud.test.ts` импортировать `DRILL_RECEIVE_ENERGY` из `@novus/shared` и добавить:

```ts
  it('приём бура показывает цену и блокируется без энергии', () => {
    const base = createPlayerState('p1', 'Тест', 'crystal', 0);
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
```

- [ ] **Step 2: Убедиться, что тесты падают**

Run: `node_modules/.bin/vitest run apps/client/test/screens.test.ts apps/client/test/hud.test.ts`
Expected: FAIL — кнопки активны без энергии, причина/цена не показаны.

- [ ] **Step 3: Добавить проверку энергии**

В `apps/client/src/ui/screens.ts` заменить блок `canSend/sendWhy`:

```ts
    const maxSend = TELEPORT_MAX_SEND[player.structures.teleport];
    const plannedSend = Math.min(maxSend, storageUsed(player));
    const sendEnergy = plannedSend * TELEPORT_ENERGY_PER_UNIT[player.structures.teleport];
    const enoughEnergy = player.energy >= sendEnergy;
    const canSend = extra.depositOpen === true && plannedSend > 0 && enoughEnergy;
    // Отключённая кнопка объясняет, чего именно не хватает: иначе игрок гадает.
    const sendWhy = !extra.depositOpen
      ? `Окно сдачи закрыто — откроется за ${DEPOSIT_HOURS} ч. до ЧВ`
      : plannedSend === 0
        ? 'На складе нет руды'
        : !enoughEnergy
          ? `Нужно ${formatNumber(sendEnergy)} энергии на отправку ${plannedSend} руды`
          : 'Окно сдачи открыто';
```

В `apps/client/src/ui/hud.ts` добавить `DRILL_RECEIVE_ENERGY` в импорт из `@novus/shared`, вычислить перед `root.innerHTML`:

```ts
  const drillCost = DRILL_RECEIVE_ENERGY[player.pendingDrill] ?? 0;
  const canReceiveDrill = player.pendingDrill > player.drill && player.energy >= drillCost;
  const drillWhy = canReceiveDrill
    ? `Стоимость: ${formatNumber(drillCost)} энергии`
    : `Нужно ${formatNumber(drillCost)} энергии — не хватает ${formatNumber(drillCost - player.energy)}`;
```

И заменить ветку кнопки бура:

```ts
        ${player.drillReadyAt > 0
          ? `<button class="drill-ready" disabled>Установка бура · ${formatDuration(player.drillReadyAt - serverNow())}</button>`
          : player.pendingDrill > player.drill
            ? `<button class="drill-ready" data-action="receive" ${canReceiveDrill ? '' : 'disabled'}>Принять бур через телепорт</button><div class="dim why">${drillWhy}</div>`
            : ''}
```

- [ ] **Step 4: Прогнать тесты**

Run: `node_modules/.bin/vitest run apps/client/test/screens.test.ts apps/client/test/hud.test.ts`
Expected: PASS; старые тесты сдачи 10 руды при энергии 300 и приёма бура при энергии 300 продолжают проходить.

- [ ] **Step 5: Коммит**

```bash
git add apps/client/src/ui/screens.ts apps/client/src/ui/hud.ts apps/client/test/screens.test.ts apps/client/test/hud.test.ts
git commit -m "fix(client): проверять энергию на отправку руды и приём бура"
```

### Task 12: Серверная валидация `megaHits` и безопасные ответы об ошибках

**Files:**
- Modify: `apps/server/src/app.ts:80-91, 123-124, 450-458`
- Test: `apps/server/test/mine.test.ts`

**Interfaces:**
- Consumes: `authenticate(...)`, `express.json({ limit: '64kb' })`, `req.body.megaHits`.
- Produces: `/api/auth` отдаёт 400 только для `faction required`/`invalid faction`, 401 — для `unauthorized`, остальные исключения логирует и отдаёт 500 `{ error: 'server error' }`; `megaHits` принимается только строгим целым числом (`typeof === 'number'`); `entity.too.large` даёт 413 `{ error: 'payload too large' }`.

- [ ] **Step 1: Написать падающие тесты**

В `apps/server/test/mine.test.ts` добавить `vi` в импорт из `vitest` и внутри `describe('вход и состояние', ...)` / `describe('добыча', ...)` добавить:

```ts
  it('внутренняя ошибка входа не раскрывает текст исключения', async () => {
    const { app, db } = setup();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      db.close();
      const res = await request(app)
        .post('/api/auth')
        .send({ platform: 'dev', devUid: 'x', name: 'Тест', faction: 'crystal' });
      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: 'server error' });
    } finally {
      spy.mockRestore();
    }
  });

  it('слишком большое тело запроса даёт 413 и JSON', async () => {
    const { app } = setup();
    const token = await login(app);
    const res = await request(app)
      .post('/api/teleport/send')
      .set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ amount: 1, pad: 'x'.repeat(70_000) }));
    expect(res.status).toBe(413);
    expect(res.body).toEqual({ error: 'payload too large' });
  });

  it('megaHits принимается только строгим целым числом', async () => {
    const { app } = setup();
    const token = await login(app);
    for (const megaHits of ['1', true, null, 1.5, -1]) {
      const res = await request(app)
        .post('/api/mine')
        .set('Authorization', `Bearer ${token}`)
        .send({ taps: 1, megaHits });
      expect(res.status, `megaHits=${JSON.stringify(megaHits)}`).toBe(400);
    }
  });
```

- [ ] **Step 2: Убедиться, что тесты падают**

Run: `node_modules/.bin/vitest run apps/server/test/mine.test.ts`
Expected: FAIL — ошибка БД отдаётся как 401 с внутренним текстом, большое тело даёт 500, строки/булево в `megaHits` проходят.

- [ ] **Step 3: Исправить обработчики**

В `apps/server/src/app.ts` заменить `catch` в `/api/auth`:

```ts
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message === 'faction required' || message === 'invalid faction') {
        res.status(400).json({ error: message });
        return;
      }
      if (message === 'unauthorized') {
        res.status(401).json({ error: 'unauthorized' });
        return;
      }
      console.error('auth failed:', error);
      res.status(500).json({ error: 'server error' });
    }
```

Заменить проверку `megaHits` в `/api/mine`:

```ts
    const rawMega: unknown = req.body?.megaHits;
    let claimedMega = 0;
    if (rawMega !== undefined) {
      if (
        typeof rawMega !== 'number' ||
        !Number.isInteger(rawMega) ||
        rawMega < 0 ||
        rawMega > requested
      ) {
        res.status(400).json({ error: 'bad taps' });
        return;
      }
      claimedMega = rawMega;
    }
```

В финальном обработчике ошибок добавить ветку:

```ts
    if (type === 'entity.too.large') {
      res.status(413).json({ error: 'payload too large' });
      return;
    }
```

- [ ] **Step 4: Прогнать тесты**

Run: `node_modules/.bin/vitest run apps/server/test/mine.test.ts apps/server/test/auth.test.ts`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add apps/server/src/app.ts apps/server/test/mine.test.ts
git commit -m "fix(server): ужесточить валидацию и не раскрывать ошибки"
```

---

### Task 13: Загрузка игрока устойчива к битому JSON в БД

**Files:**
- Modify: `apps/server/src/repo.ts:3-12, 73-135`
- Test: `apps/server/test/repo.test.ts`

**Interfaces:**
- Consumes: `row.daily_contracts`, `row.auto_process`, `generateContracts(drill)`.
- Produces: повреждённые `daily_contracts` заменяются на `generateContracts(row.drill)`, повреждённый `auto_process` — на `null`; `load` не бросает исключение из `JSON.parse`.

- [ ] **Step 1: Написать падающий тест**

В `apps/server/test/repo.test.ts` добавить `generateContracts` в импорт из `@novus/shared` и внутри `describe('репозиторий', ...)` добавить:

```ts
  it('битый JSON в дневных контрактах и авто-переработке не роняет загрузку', () => {
    const db = openDb(':memory:');
    createPlayer(db, 'p1', 'dev', 'uid1', 'Старатель', 'crystal', 0);
    db.prepare("UPDATE players SET daily_contracts = '{битый', auto_process = '{битый' WHERE id = 'p1'").run();
    const loaded = load(db, 'p1');
    expect(loaded.daily.contracts).toEqual(generateContracts(0));
    expect(loaded.autoProcess).toBeNull();
  });
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node_modules/.bin/vitest run apps/server/test/repo.test.ts`
Expected: FAIL — `SyntaxError` из `JSON.parse`.

- [ ] **Step 3: Добавить безопасный парсер**

В `apps/server/src/repo.ts` перед `load` добавить:

```ts
function parseStored<T>(raw: string | null | undefined, fallback: () => T): T {
  if (!raw) return fallback();
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback();
  }
}
```

В `load` заменить обращения к JSON-полям:

```ts
    contracts: parseStored(row.daily_contracts, () => generateContracts(row.drill)),
```

```ts
    autoProcess: parseStored<AutoProcessChoice | null>(row.auto_process, () => null),
```

- [ ] **Step 4: Прогнать тесты**

Run: `node_modules/.bin/vitest run apps/server/test/repo.test.ts`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add apps/server/src/repo.ts apps/server/test/repo.test.ts
git commit -m "fix(server): не падать на битом JSON при загрузке игрока"
```

---

### Task 14: Очистка неактивных бакетов TokenBucket

**Files:**
- Modify: `apps/server/src/limiter.ts`
- Create: `apps/server/test/limiter.test.ts`

**Interfaces:**
- Consumes: `TokenBucket.take(key, requested, now)`.
- Produces: при размере `Map` ≥ 1000 и прошедшей минуте с прошлой чистки `take` удаляет бакеты, неактивные дольше 60 секунд.

- [ ] **Step 1: Написать падающий тест**

Создать `apps/server/test/limiter.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { TokenBucket } from '../src/limiter';

describe('TokenBucket', () => {
  it('чистит давно неактивные бакеты', () => {
    const limiter = new TokenBucket(20);
    for (let i = 0; i < 1_000; i++) limiter.take(`old-${i}`, 0, 0);
    limiter.take('fresh', 1, 120_000);
    const buckets = (limiter as unknown as { buckets: Map<string, unknown> }).buckets;
    expect(buckets.size).toBe(1);
    expect(buckets.has('fresh')).toBe(true);
  });
});
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node_modules/.bin/vitest run apps/server/test/limiter.test.ts`
Expected: FAIL — в `Map` остаются 1001 запись.

- [ ] **Step 3: Добавить периодическую чистку**

Заменить `apps/server/src/limiter.ts` на:

```ts
const PRUNE_THRESHOLD = 1_000;
const IDLE_MS = 60_000;

export class TokenBucket {
  private readonly buckets = new Map<string, { tokens: number; at: number }>();
  private prunedAt = 0;

  constructor(private readonly ratePerSecond: number) {}

  /** Сколько тапов можно принять сейчас. Если меньше запрошенного — запрос отклоняется. */
  take(key: string, requested: number, now: number): number {
    this.prune(now);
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

  /** Удаляет давно неактивные бакеты, чтобы Map не рос вместе с числом игроков. */
  private prune(now: number): void {
    if (this.buckets.size < PRUNE_THRESHOLD || now - this.prunedAt < IDLE_MS) return;
    this.prunedAt = now;
    const idleBefore = now - IDLE_MS;
    for (const [key, bucket] of this.buckets) {
      if (bucket.at < idleBefore) this.buckets.delete(key);
    }
  }
}
```

- [ ] **Step 4: Прогнать тесты**

Run: `node_modules/.bin/vitest run apps/server/test/limiter.test.ts apps/server/test/mine.test.ts`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add apps/server/src/limiter.ts apps/server/test/limiter.test.ts
git commit -m "fix(server): чистить неактивные бакеты лимитера"
```

---

### Task 15: Срок жизни сессий и очистка старых токенов

**Files:**
- Modify: `apps/server/src/config.ts`, `apps/server/src/repo.ts:212-222`, `apps/server/src/app.ts:96`
- Test: `apps/server/test/repo.test.ts`, `apps/server/test/mine.test.ts`

**Interfaces:**
- Consumes: `SESSION_TTL_MS`, `ctx.now()`.
- Produces: `createSession(db, token, playerId, now)` удаляет сессии старше `now - SESSION_TTL_MS`; `/api`-middleware вызывает `playerIdByToken(ctx.db, token, ctx.now())`, и токен старше TTL получает 401. Вызов без `now` оставлен для служебных тестов и срок не проверяет.

- [ ] **Step 1: Написать падающие тесты**

В `apps/server/src/config.ts` добавить константу (сначала тест использует её импорт; после шага реализации он скомпилируется):

```ts
/** Сколько живёт токен сессии: после этого срока нужен повторный вход. */
export const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;
```

В `apps/server/test/repo.test.ts` импортировать `SESSION_TTL_MS` из `../src/config` и добавить:

```ts
  it('просроченная сессия не принимается, а новая чистит старые', () => {
    const db = openDb(':memory:');
    createPlayer(db, 'p1', 'dev', 'uid1', 'Старатель', 'shadow', 0);
    createSession(db, 'old', 'p1', 0);
    expect(playerIdByToken(db, 'old', SESSION_TTL_MS)).toBe('p1');
    expect(playerIdByToken(db, 'old', SESSION_TTL_MS + 1)).toBeNull();
    createSession(db, 'new', 'p1', SESSION_TTL_MS + 1);
    expect(db.prepare('SELECT token FROM sessions ORDER BY token').all()).toEqual([{ token: 'new' }]);
  });
```

В `apps/server/test/mine.test.ts` импортировать `SESSION_TTL_MS` из `../src/config` и добавить:

```ts
  it('просроченный токен получает 401', async () => {
    const { app, tick } = setup();
    const token = await login(app);
    tick(SESSION_TTL_MS + 1);
    const res = await request(app).get('/api/state').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(401);
  });
```

- [ ] **Step 2: Убедиться, что тесты падают**

Run: `node_modules/.bin/vitest run apps/server/test/repo.test.ts apps/server/test/mine.test.ts`
Expected: FAIL — сессия не истекает, старые строки остаются, `/api/state` отвечает 200.

- [ ] **Step 3: Реализовать TTL и очистку**

В `apps/server/src/repo.ts` импортировать `SESSION_TTL_MS` из `./config` и заменить функции сессий:

```ts
export function createSession(db: Db, token: string, playerId: string, now: number): void {
  db.prepare('DELETE FROM sessions WHERE created_at < ?').run(now - SESSION_TTL_MS);
  db.prepare('INSERT INTO sessions (token, player_id, created_at) VALUES (?, ?, ?)').run(token, playerId, now);
}

/** Если now не передан (служебные вызовы и тесты), срок не проверяется. */
export function playerIdByToken(db: Db, token: string, now?: number): string | null {
  if (now === undefined) {
    const row = db.prepare('SELECT player_id FROM sessions WHERE token = ?').get(token) as { player_id: string } | undefined;
    return row?.player_id ?? null;
  }
  const row = db
    .prepare('SELECT player_id FROM sessions WHERE token = ? AND created_at >= ?')
    .get(token, now - SESSION_TTL_MS) as { player_id: string } | undefined;
  return row?.player_id ?? null;
}
```

В `apps/server/src/app.ts` в middleware `app.use('/api', ...)` заменить строку:

```ts
    const playerId = token ? playerIdByToken(ctx.db, token, ctx.now()) : null;
```

- [ ] **Step 4: Прогнать тесты**

Run: `node_modules/.bin/vitest run apps/server/test/repo.test.ts apps/server/test/mine.test.ts apps/server/test/auth.test.ts`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add apps/server/src/config.ts apps/server/src/repo.ts apps/server/src/app.ts apps/server/test/repo.test.ts apps/server/test/mine.test.ts
git commit -m "fix(server): ограничить срок сессий и чистить старые"
```

---

### Task 16: Сезон закрывается на каждом тике, а не только после ЧВ

**Files:**
- Modify: `apps/server/src/season.ts:52-69`
- Test: `apps/server/test/season.test.ts`

**Interfaces:**
- Consumes: `checkFinal(db, now)`, `readSeason(db)`.
- Produces: `runChipWar(db, now)` вызывает `checkFinal` до раннего возврата по расписанию ЧВ; если сезон закрылся, возвращает `{ ran: false, ranking }`.

- [ ] **Step 1: Написать падающий тест**

В `apps/server/test/season.test.ts` внутри `describe('чип-война и сезон', ...)` добавить:

```ts
  it('сезон закрывается тиком, не дожидаясь следующей ЧВ', () => {
    const { db, clock, setClock } = setup();
    start(db, clock());
    const first = nextChipWarAt(clock());
    setClock(first);
    runChipWar(db, clock());
    db.prepare('UPDATE factions SET drill5_count = ?').run(SEASON_DRILL5_TARGET);
    const tickAt = first + 1000;
    setClock(tickAt);
    expect(runChipWar(db, clock()).ran).toBe(false);
    expect(readSeason(db).state).toBe('ended');
    expect(readSeason(db).endedAt).toBe(tickAt);
  });
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node_modules/.bin/vitest run apps/server/test/season.test.ts`
Expected: FAIL — `runChipWar` возвращается раньше `checkFinal`, сезон остаётся `active`.

- [ ] **Step 3: Проверять финал до расписания ЧВ**

В `apps/server/src/season.ts` в начале `runChipWar` после проверки `ended/createdAt` добавить:

```ts
  // Сезон может закрыться между ЧВ: проверяем порог/дедлайн на каждом тике.
  checkFinal(db, now);
  if (readSeason(db).state === 'ended') return { ran: false, ranking: ranking(db) };
```

- [ ] **Step 4: Прогнать тесты**

Run: `node_modules/.bin/vitest run apps/server/test/season.test.ts`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add apps/server/src/season.ts apps/server/test/season.test.ts
git commit -m "fix(server): проверять завершение сезона на каждом тике"
```

---

### Task 17: Офлайн-догон приказов заполняет все свободные слоты

**Files:**
- Modify: `apps/server/src/actions.ts:1-19, 30-39`
- Test: `apps/server/test/commands.test.ts`

**Interfaces:**
- Consumes: `commandSlots`, `commandIntervalMs`, `generateCommand`, `COMMAND_TTL_MS`.
- Produces: `settle` выдаёт приказы за все пропущенные интервалы, пока есть свободные слоты; приказы, чей `expiresAt` уже истёк к `now`, пропускаются пачкой и не занимают слоты; `lastCommandAt` сдвигается на время последнего выданного/пропущенного интервала.

- [ ] **Step 1: Написать падающий тест**

В `apps/server/test/commands.test.ts`:

- импортировать `load, save` из `../src/repo`;
- в `setup` вернуть `{ app, db, tick }` (переменная `db` уже есть);
- добавить тест:

```ts
  it('после долгого офлайна заполняет свободные слоты связи', async () => {
    const { app, db, tick } = setup();
    const auth = await request(app)
      .post('/api/auth')
      .send({ platform: 'dev', devUid: 'dev-1', name: 'Тест', faction: 'crystal' });
    const token = auth.body.token as string;
    const player = load(db, auth.body.player.id);
    save(db, { ...player, structures: { ...player.structures, comm: 3 } });
    tick(50 * 60_000);
    const res = await request(app).get('/api/state').set('Authorization', `Bearer ${token}`);
    expect(res.body.player.commands).toHaveLength(3);
  });
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node_modules/.bin/vitest run apps/server/test/commands.test.ts`
Expected: FAIL — приходит только 1 приказ (станция 3 уровня имеет 3 слота, интервал 15 минут, прошло 50 минут).

- [ ] **Step 3: Генерировать приказы в цикле**

В `apps/server/src/actions.ts` добавить `COMMAND_TTL_MS` в импорт из `@novus/shared` и заменить конец `settle`:

```ts
  const expired = expireCommands(scanned, now);
  const tracked = syncPendingDrill(trackProgress(state, expired));
  const slots = commandSlots(tracked);
  if (tracked.commands.length >= slots) return tracked;
  const interval = commandIntervalMs(tracked);
  if (now - tracked.lastCommandAt < interval) return tracked;
  let next = tracked;
  let dueAt = next.lastCommandAt + interval;
  // Приказы, выданные раньше now - TTL, уже истекли: пропускаем их пачкой, не занимая слоты.
  if (dueAt + COMMAND_TTL_MS <= now) {
    const missed = Math.floor((now - COMMAND_TTL_MS - dueAt) / interval) + 1;
    dueAt += missed * interval;
    next = { ...next, lastCommandAt: dueAt - interval };
  }
  while (next.commands.length < slots && dueAt <= now) {
    next = {
      ...next,
      lastCommandAt: dueAt,
      commands: [...next.commands, generateCommand(next, rng, dueAt, newId)]
    };
    dueAt += interval;
  }
  return next;
}
```

- [ ] **Step 4: Прогнать тесты**

Run: `node_modules/.bin/vitest run apps/server/test/commands.test.ts`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add apps/server/src/actions.ts apps/server/test/commands.test.ts
git commit -m "fix(server): догонять пропущенные приказы в офлайне"
```

---

### Task 18: Безопасный `localStorage` в `detect()`

**Files:**
- Modify: `apps/client/src/platform.ts:25-30`
- Create: `apps/client/test/platform.test.ts`

**Interfaces:**
- Consumes: `localStorage`, `window.Telegram`, `location.search`.
- Produces: `devUid()` не бросает исключение при недоступном `localStorage` (приватный режим/sandbox) и возвращает временный `dev-…` uid.

- [ ] **Step 1: Написать падающий тест**

Создать `apps/client/test/platform.test.ts`:

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import { detect } from '../src/platform';

describe('платформа', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('detect не падает, если localStorage недоступен', () => {
    vi.stubGlobal('location', { search: '' });
    vi.stubGlobal('window', {});
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('SecurityError');
      }
    });
    const platform = detect();
    expect(platform.kind).toBe('dev');
    expect(platform.devUid).toMatch(/^dev-/);
  });
});
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node_modules/.bin/vitest run apps/client/test/platform.test.ts`
Expected: FAIL — `SecurityError` из `devUid` до возврата платформы.

- [ ] **Step 3: Обернуть доступ к `localStorage`**

В `apps/client/src/platform.ts` заменить `devUid`:

```ts
function devUid(): string {
  let uid: string | null = null;
  try {
    uid = localStorage.getItem(DEV_UID_KEY);
  } catch {
    // Приватный режим или sandbox: localStorage недоступен — генерируем временный uid.
  }
  if (!uid) {
    uid = `dev-${Math.random().toString(36).slice(2, 10)}`;
    try {
      localStorage.setItem(DEV_UID_KEY, uid);
    } catch {
      // Сохранить некуда — uid живёт до перезагрузки страницы.
    }
  }
  return uid;
}
```

- [ ] **Step 4: Прогнать тесты**

Run: `node_modules/.bin/vitest run apps/client/test/platform.test.ts`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add apps/client/src/platform.ts apps/client/test/platform.test.ts
git commit -m "fix(client): не падать при недоступном localStorage"
```


