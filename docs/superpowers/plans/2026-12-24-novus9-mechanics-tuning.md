# Правки механик «Новус-9» — план (итерация 2)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Довести три точечные правки механик после GDD-разбора 2026-12-24: резонанс работает на максимальном буре, EV-сторож считает реальные профили усилителей, «Поток» не тратит энергию (только жилы).

**Architecture:** Меняются чистые функции симуляции (`levelChance`, `applyAutoTaps`), константы и описания в `shared/src/config.ts`, одна строка-подсказка в клиенте (`screens.ts`), тесты и документы `docs/gdd`, `docs/superpowers/specs`. Сервер и схема БД не меняются: `equipEnhancer`/`act` уже отдают 400 на `null`.

**Tech Stack:** TypeScript ESM, Vitest, Phaser/DOM-клиент (Vite). Новых зависимостей нет.

**Spec:** `docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md` (цель темпа), `docs/gdd/01-core-loop-and-economy.md` §5–§6.

## Поправка к разбору (важно для ожиданий)

EV-модель в `shared/test/pacing-ev.test.ts` уже учитывает **цветные жилы**: 8.3% всех тапов (12% сканов × 10 тапов из 13) дают руду верхнего уровня `бур+1` и своего цвета. Поэтому цифры прошлого ответа без цветных жил были завышены. Строгая EV-оценка по текущим константам (модель из `pacing-ev.test.ts`, реактор по стадии, радар 2, 2 полные сессии/день):

| Профиль | Мощь / Точность / Резонанс / оружие | Тапов на квоту L5 | Дней всего (L1..L5) |
|---|---|---:|---:|
| none | 0 / 0 / 0 / нет | 106 209 | **32.79** |
| might | 5 / 0 / 0 / нет | 106 209 | **32.79** |
| mid | 2 / 2 / 2 / нет | 73 998 | **22.76** |
| max | 5 / 5 / 5 / +сила 1, +редкая 5% | 39 628 | **13.06** |

Вывод: кривая 30–35 дней — это намеренная цель спеки, а не баг; редкая квота при `tapPower > 1` становится единственным узким местом, из-за чего одна лишь «Мощь» не меняет срок (строка `might` = `none`).

## Что в план НЕ входит и почему

| Правка из разбора | Решение | Причина |
|---|---|---|
| `RARE_DROP_AMOUNT = tapPower` (редкая ∝ силе) | Отклонено | EV с полным масштабированием: mid ≈ 11.6 дн, max ≈ 6.2 дн — ломает цель 30–35 дней |
| Поднять `LEVEL_BASE_CHANCE` (4: 0.07, 5: 0.04), снизить квоты | Отклонено | Даёт 27.7 дн вместо 32.8 при P=1 и 10.8 дн с резонансом 5 — ломает `pacing-ev` и спеку |
| Не резать редкую дневным лимитом | Требует решения | Спека §6 сознательно режет редкую и жилы ×0.5/×0.25; менять — отдельным решением |
| Контракт «сдать» засчитывает приказ (`commandsClaimed × 300`) | Оставить | Спека §6: «1 приказ **или** 300 ед. в котёл» |
| `STARTING_ENERGY` 300 → 500 | Оставить | Спека §3 фиксирует 300; бур-1 берётся в первый день и при 300 |
| Фидбек редкой руды, чип «Лимит 100%» | Уже есть | `MineScene.ts` искры в цвет руды; `hud.ts:69` чип лимита |
| Фракционные линии оружия | Открытое решение | Все 3 фракции зеркальны; нужен отдельный спек с ценами и весами |

## Global Constraints

- Все числа баланса — только в `shared/src/config.ts`; симуляция — чистые функции с внедряемым `rng`/`now`.
- Никаких новых зависимостей; `shared` без рантайм-зависимостей.
- Текст интерфейса и документации — на русском.
- **Не редактировать `docs/wiki/**`** — это сгенерированная вики. Источники правок: `docs/gdd/**`, `docs/superpowers/**`.
- Тесты: `node_modules/.bin/vitest run <path>` (один файл), `node_modules/.bin/vitest run` (всё), сборка `npm run build`.
- Коммитить только файлы, перечисленные в `git add` задачи.

## Карта файлов

| Файл | Ответственность |
|---|---|
| `shared/src/sim/mining.ts` | `levelChance`: резонанс на верхнем открытом уровне (E11) |
| `shared/src/config.ts` | описание резонанса и потока; удаление `AUTOTAP_ENERGY` (E11, E13) |
| `shared/src/sim/base.ts` | `applyAutoTaps`: авто-тапы не тратят энергию, только жилы (E13) |
| `apps/client/src/ui/screens.ts` | подсказка авто-тапа без «энергии за тап» (E13) |
| `shared/test/mining.test.ts` | тест резонанса на буре-5 (E11) |
| `shared/test/pacing-ev.test.ts` | профили усилителей и их кривые (E12) |
| `shared/test/base.test.ts` | ожидания авто-тапа без списания энергии (E13) |
| `docs/gdd/01-core-loop-and-economy.md`, `docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md` | синхронизация чисел и правил |

---

### Task 1: E11 — резонанс действует на верхний открытый уровень (включая бур-5)

**Files:**
- Modify: `shared/src/sim/mining.ts:57-63`
- Modify: `shared/src/config.ts:54-56`
- Test: `shared/test/mining.test.ts`

**Interfaces:**
- Consumes: `enhancerLevel(state, 'resonance')`, `LEVEL_BASE_CHANCE`, `DRILL_LEVEL_BONUS`, `ORE_LEVELS`, `ENHANCER_RESONANCE_PER_LEVEL`.
- Produces: `levelChance(state, level)` — множитель резонанса применяется к `top = min(drill + 1, 5)`, а не только к `drill + 1`. На буре 0..4 поведение не меняется; на буре 5 множитель наконец действует на руду 5 уровня.

- [ ] **Step 1: Написать падающий тест**

В `shared/test/mining.test.ts` добавить `DRILL_LEVEL_BONUS` в импорт из `'../src/config'` и в `describe('каскад уровней', ...)` добавить:

```ts
  it('на максимальном буре резонанс ускоряет верхний уровень', () => {
    const maxed: PlayerState = { ...player(), drill: 5 };
    expect(levelChance(maxed, 5)).toBeCloseTo(0.015 + DRILL_LEVEL_BONUS, 5);
    const resonating: PlayerState = {
      ...maxed,
      enhancers: [{ id: 'r', type: 'resonance', level: 2, slot: 0 }]
    };
    expect(levelChance(resonating, 5)).toBeCloseTo(
      (0.015 + DRILL_LEVEL_BONUS) * (1 + 2 * ENHANCER_RESONANCE_PER_LEVEL),
      5
    );
  });
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node_modules/.bin/vitest run shared/test/mining.test.ts`
Expected: FAIL — `0.165` вместо `0.2475`.

- [ ] **Step 3: Реализовать правило**

В `shared/src/sim/mining.ts` заменить `levelChance` на:

```ts
export function levelChance(state: PlayerState, level: OreLevel): number {
  if (level > state.drill + 1) return 0;
  const top = Math.min(state.drill + 1, ORE_LEVELS.length) as OreLevel;
  let chance = LEVEL_BASE_CHANCE[level];
  if (level === state.drill) chance += DRILL_LEVEL_BONUS;
  if (level === top) chance *= 1 + enhancerLevel(state, 'resonance') * ENHANCER_RESONANCE_PER_LEVEL;
  return Math.min(1, chance);
}
```

В `shared/src/config.ts` заменить описание:

```ts
  resonance: `Шанс руды верхнего открытого уровня бура +${percent(ENHANCER_RESONANCE_PER_LEVEL)} к базовому за уровень.`
```

Ожидаемые значения: бур-5 без резонанса `0.165`; резонанс 2 → `0.2475`; резонанс 5 → `0.37125`; бур-4 (top = 5) `0.015 × 2.25 = 0.03375` — без изменений.

- [ ] **Step 4: Прогнать тесты**

Run: `node_modules/.bin/vitest run shared/test/mining.test.ts shared/test/enhancers.test.ts shared/test/pacing-ev.test.ts`
Expected: PASS. EV-сторож не меняется: стадии квот считаются при `бур = L − 1 ≤ 4`, где `top == drill + 1`.

- [ ] **Step 5: Коммит**

```bash
git add shared/src/sim/mining.ts shared/src/config.ts shared/test/mining.test.ts
git commit -m "fix(shared): резонанс действует на верхний открытый уровень бура"
```

---

### Task 2: E12 — EV-сторож считает профили усилителей

**Files:**
- Modify: `shared/test/pacing-ev.test.ts`
- Modify: `docs/gdd/01-core-loop-and-economy.md` §5.1, §5.4, §6

**Interfaces:**
- Consumes: `RARE_BASE_CHANCE`, `RARE_DROP_AMOUNT`, `ENHANCER_POWER_PER_LEVEL`, `ENHANCER_RARE_PER_LEVEL`, `ENHANCER_RESONANCE_PER_LEVEL`, `LEVEL_BASE_CHANCE`, `QUOTA_BY_LEVEL`, `REACTOR_CAPACITY`, `REACTOR_SESSION_SHARE`, `SESSION_TAPS_PER_ENERGY`, `DAILY_FULL_SESSIONS`, `DRILL_BUILD_MS`, `DAY_MS`, `BIG_VEIN_*`, `COLORED_VEIN_CHANCE`, `VEIN_TAPS_*`, `RADAR_SCAN_COST`.
- Produces: `stageDays(level, profile)` и `totalDays(profile)`; константа `PROFILES` с профилями `none`, `might`, `mid`, `max`.

- [ ] **Step 1: Расширить модель**

В `shared/test/pacing-ev.test.ts` добавить импорты констант усилителей/редкой руды и заменить `stageDays` на:

```ts
interface Profile {
  label: string;
  might: number;
  precision: number;
  resonance: number;
  weaponPower: number;
  weaponRare: number;
}

const PROFILES: Record<'none' | 'might' | 'mid' | 'max', Profile> = {
  none:  { label: 'без усилителей', might: 0, precision: 0, resonance: 0, weaponPower: 0, weaponRare: 0 },
  might: { label: 'только Мощь 5', might: 5, precision: 0, resonance: 0, weaponPower: 0, weaponRare: 0 },
  mid:   { label: 'Мощь 2 / Точность 2 / Резонанс 2', might: 2, precision: 2, resonance: 2, weaponPower: 0, weaponRare: 0 },
  max:   { label: 'Мощь 5 + оружие / Точность 5 + оружие / Резонанс 5', might: 5, precision: 5, resonance: 5, weaponPower: 1, weaponRare: 0.05 }
};

function stageDays(level: 1 | 2 | 3 | 4 | 5, profile: Profile = PROFILES.none): number {
  const tapPower = 1 + profile.might * ENHANCER_POWER_PER_LEVEL + profile.weaponPower;
  const rareChance = Math.min(1, RARE_BASE_CHANCE + profile.precision * ENHANCER_RARE_PER_LEVEL + profile.weaponRare);
  const nextChance = Math.min(1, LEVEL_BASE_CHANCE[level] * (1 + profile.resonance * ENHANCER_RESONANCE_PER_LEVEL));
  const perColor = (nextChance / 4 + coloredShare / 4) * tapPower;
  const rare = rareChance * (nextChance + coloredShare) * RARE_DROP_AMOUNT;
  const baseQuota = Math.max(...BASE_COLORS.map((c) => QUOTA_BY_LEVEL[level][c]));
  const rareQuota = QUOTA_BY_LEVEL[level].rare;
  const taps = Math.max(baseQuota / perColor, rareQuota / rare);
  const reactor = REACTOR_BY_STAGE[level];
  const tapsPerDay = (REACTOR_CAPACITY[reactor] / REACTOR_SESSION_SHARE) * tapsPerEnergy * DAILY_FULL_SESSIONS;
  return taps / tapsPerDay + DRILL_BUILD_MS[level] / DAY_MS;
}

const totalDays = (profile: Profile) =>
  ([1, 2, 3, 4, 5] as const).reduce((sum, level) => sum + stageDays(level, profile), 0);
```

Ожидаемые значения (совпадают с текущими константами, `coloredShare = 0.08308`):
- `none`: L5 `17.84` дн, сумма `32.79`;
- `might`: L5 `17.84`, сумма `32.79` (редкая руда не масштабируется `tapPower`);
- `mid`: L5 `12.88`, сумма `22.76`;
- `max`: L5 `7.60`, сумма `13.06`.

- [ ] **Step 2: Переписать тесты `describe('кривая прогрессии (EV-оценка)')`**

```ts
  it('профиль без усилителей: этап 4→5 занимает 16–18 дней, сумма 30–35', () => {
    expect(stageDays(5, PROFILES.none)).toBeGreaterThanOrEqual(16);
    expect(stageDays(5, PROFILES.none)).toBeLessThanOrEqual(18);
    expect(totalDays(PROFILES.none)).toBeGreaterThanOrEqual(30);
    expect(totalDays(PROFILES.none)).toBeLessThanOrEqual(35);
  });

  it('кривая ускоряется с усилителями, но остаётся многонедельной', () => {
    expect(totalDays(PROFILES.mid)).toBeGreaterThanOrEqual(20);
    expect(totalDays(PROFILES.mid)).toBeLessThanOrEqual(28);
    expect(totalDays(PROFILES.max)).toBeGreaterThanOrEqual(11);
    expect(totalDays(PROFILES.max)).toBeLessThanOrEqual(16);
    expect(totalDays(PROFILES.mid)).toBeLessThan(totalDays(PROFILES.none));
    expect(totalDays(PROFILES.max)).toBeLessThan(totalDays(PROFILES.mid));
  });

  it('одна лишь Мощь не ускоряет квоту: редкая руда не масштабируется силой', () => {
    expect(totalDays(PROFILES.might)).toBeCloseTo(totalDays(PROFILES.none), 5);
    expect(stageDays(5, PROFILES.might)).toBeCloseTo(stageDays(5, PROFILES.none), 5);
  });
```

- [ ] **Step 3: Прогнать тест**

Run: `node_modules/.bin/vitest run shared/test/pacing-ev.test.ts`
Expected: PASS.

- [ ] **Step 4: Обновить GDD**

В `docs/gdd/01-core-loop-and-economy.md`:
- §5.1 — добавить определения профилей и формулы `tapPower`, `rareChance`, `nextChance`, `perColor`, `rare` из шага 1;
- §5.4 — таблицу кривой по профилям (`none 32.8`, `mid 22.8`, `max 13.1` дней) и строку, что «Мощь» не масштабирует редкую руду (характеризация закрыта тестом);
- §6 — запись: «E12: EV-сторож расширен профилями усилителей; масштабирование редкой от `tapPower` отклонено (mid 11.6 / max 6.2 дн)».

- [ ] **Step 5: Коммит**

```bash
git add shared/test/pacing-ev.test.ts docs/gdd/01-core-loop-and-economy.md
git commit -m "test(shared): EV-сторож кривой с профилями усилителей и обновление GDD"
```

---

### Task 3: E13 — «Поток» ускоряет авто-тап без списания энергии

**Решение:** ускоренные авто-тапы стоят только жил (как и базовые). Сейчас поток платит `AUTOTAP_ENERGY = 1` за тап **и** расходует жилу (≈0.77 энергии через радар-2), то есть в ~2.3 раза дороже ручного тапа за ту же руду. После правки поток сжимает сессию по времени, но не ухудшает КПД; предел по-прежнему задают жилы/радар, хранилище и дневная отдача.

**Files:**
- Modify: `shared/src/sim/base.ts:1-20, 99-146`
- Modify: `shared/src/config.ts:51-54, 125`
- Modify: `apps/client/src/ui/screens.ts:3, 134-154`
- Test: `shared/test/base.test.ts`, `shared/test/enhancers.test.ts`, `apps/client/test/screens.test.ts`

**Interfaces:**
- Consumes: `autoTapRate`, `consumeAnyVein`, `rollTap`, `applyTapCredited`, `dailyYield`, `storageUsed/storageCapacity`, `reactorGenPerSecond`, `energyCapacity`.
- Produces: `applyAutoTaps(state, now, rng)` — то же `{ state, taps }`; энергия только накапливается (`Math.max(state.energy, Math.min(energyCapacity(next), available))`), не списывается; `AUTOTAP_ENERGY` удалён из `config.ts`.

- [ ] **Step 1: Обновить тесты авто-тапа (падающие)**

В `shared/test/base.test.ts` в `describe('авто-тап', ...)`:
1. «тратит энергию и добывает руду» → «не тратит энергию, но тапает быстрее»: оставить `expect(result.taps).toBe(30)`, заменить проверку энергии на `expect(result.state.energy).toBeCloseTo(100 + 10 * (240 / 3600), 5)`.
2. «тратит жилы и останавливается, когда жилы кончились»: `expect(result.state.energy).toBeCloseTo(50 + 10 * (240 / 3600), 5)`.
3. «быстрее выработки — ускорение ограничено энергией» заменить на:

```ts
  it('Поток не тратит энергию: ускорение ограничено только жилами', () => {
    const state = {
      ...player(0),
      energy: 0,
      veins: [{ spot: 0, tapsLeft: 1000, maxTaps: 1000 }],
      enhancers: [{ id: 'e1', type: 'flow' as const, level: 5, slot: 0 }]
    };
    const result = applyAutoTaps(state, 10_000, mulberry32(1));
    // 1 база + 5 потока = 6 тапов/с; 10 с = 60 тапов; энергия только копится.
    expect(result.taps).toBe(60);
    expect(result.state.energy).toBeCloseTo(10 * (240 / 3600), 5);
  });
```

4. «энергия выше ёмкости переживает авто-тап»: `expect(result.state.energy).toBe(6500)`.
5. Остальные тесты блока проверяют `taps`, жилы, хранилище и дневной лимит — их ожидания не меняются; проверить, что нигде не осталось `- 20` / `- 5` в энергиях.

- [ ] **Step 2: Убедиться, что тесты падают**

Run: `node_modules/.bin/vitest run shared/test/base.test.ts`
Expected: FAIL на обновлённых ожиданиях энергии.

- [ ] **Step 3: Переписать `applyAutoTaps`**

В `shared/src/sim/base.ts` убрать импорт `AUTOTAP_ENERGY` и заменить тело `applyAutoTaps` на:

```ts
export function applyAutoTaps(state: PlayerState, now: number, rng: Rng): { state: PlayerState; taps: number } {
  const sinceTap = Math.max(0, now - state.autoTapAt);
  const elapsed = Math.min(sinceTap, OFFLINE_AUTOTAP_CAP_MS);
  const seconds = elapsed / 1000;
  const rate = state.autoTap ? autoTapRate(state) : 0;
  const wanted = Math.floor(seconds * rate);
  // Энергия копится за всё прошедшее время; ёмкость ограничивает только начисление.
  const energySeconds = Math.max(0, now - state.energyAt) / 1000;
  const generated = energySeconds * reactorGenPerSecond(state);
  const available = state.energy + generated;
  const energy = Math.max(state.energy, Math.min(energyCapacity(state), available));
  let next: PlayerState = { ...state, energy, energyAt: now };
  let taps = 0;
  let minedGain = 0;
  // Пределы авто-тапа: жилы (их не больше MAX_VEINS × BIG_VEIN_TAPS_MAX), хранилище и окно времени.
  for (let i = 0; i < wanted; i++) {
    if (storageUsed(next) >= storageCapacity(next)) break;
    const tapped = consumeAnyVein(next);
    if (!tapped) break;
    const yieldMul = dailyYield({ ...next, daily: { ...next.daily, taps: state.daily.taps + taps } });
    const applied = applyTapCredited(tapped.state, rollTap(tapped.state, rng, tapped.vein.color, yieldMul));
    next = applied.state;
    minedGain += applied.drops.reduce((sum, drop) => sum + drop.amount, 0);
    taps++;
  }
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
      autoTapAt: nextAutoTapAt,
      daily: { ...next.daily, taps: next.daily.taps + taps, mined: next.daily.mined + minedGain }
    },
    taps
  };
}
```

В `shared/src/config.ts` удалить `export const AUTOTAP_ENERGY = 1;` (строка 125) и заменить описание потока:

```ts
  flow: `Авто-тап +${ENHANCER_AUTOTAP_PER_LEVEL} в секунду за уровень: шахта тапает чаще, пока есть жилы.`,
```

- [ ] **Step 4: Поправить подсказку в клиенте**

В `apps/client/src/ui/screens.ts`: убрать `AUTOTAP_ENERGY` из импорта; в `autoTapWhy` ветку `extra > 0` заменить на:

```ts
  const extra = rate - BASE_AUTOTAP_RATE;
  return extra > 0
    ? `${rate} в секунду: ${BASE_AUTOTAP_RATE} базовая, ещё ${extra} от «${ENHANCER_NAMES.flow}» — тратится только жила`
    : `${rate} в секунду, энергии не тратит`;
```

`apps/client/test/screens.test.ts` уже проверяет `2 в секунду`, полный склад, выключенный тумблер и отсутствие жил — ожидания не меняются; при падении из-за текста обновить строку проверки на новый текст.

- [ ] **Step 5: Прогнать тесты**

Run: `node_modules/.bin/vitest run shared/test/base.test.ts shared/test/enhancers.test.ts shared/test/daily-limits.test.ts apps/client/test/screens.test.ts shared/test/pacing-ev.test.ts`
Expected: PASS. `enhancers.test.ts` проверяет `ENHANCER_DESCRIPTIONS.flow` на `+1` — новый текст содержит `+1`.

- [ ] **Step 6: Коммит**

```bash
git add shared/src/sim/base.ts shared/src/config.ts apps/client/src/ui/screens.ts shared/test/base.test.ts apps/client/test/screens.test.ts
git commit -m "feat(shared): Поток ускоряет авто-тап без списания энергии"
```

---

### Task 4: Синхронизация документов и финальная проверка

**Files:**
- Modify: `docs/gdd/01-core-loop-and-economy.md` §1.1, §3.1, §4.5, §6
- Modify: `docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md` (раздел-дополнение «Итерация 2»)

- [ ] **Step 1: Дописать документы**

- GDD §1.1 и §3.1: «Поток» и оружие ускоряют авто-тап, энергия за это не списывается — расходуются только жилы (строка стока «Ускорение Потоком и оружием» → «жила за тап, энергия — только радар/сдача/приказы/приём бура»).
- GDD §4.5: описание резонанса — «верхний открытый уровень бура (включая бур-5)».
- GDD §6: статус E11 (резонанс на буре-5), E13 (поток без энергии), значения профилей из Task 2.
- Спека: в конец добавить раздел «Дополнение 2026-12-24 (итерация 2)»: резонанс на верхнем уровне; поток не тратит энергию; цель темпа 30–35 дней на профиле без усилителей остаётся, профили mid/max — 22.8 / 13.1 дней (сторож `pacing-ev`). Историю не переписывать.

- [ ] **Step 2: Полный прогон и сборка**

```bash
node_modules/.bin/vitest run
npm run build
```

Expected: все тесты зелёные, сборка без ошибок.

- [ ] **Step 3: Коммит**

```bash
git add docs/gdd/01-core-loop-and-economy.md docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md
git commit -m "docs: синхронизировать GDD и спеку с итерацией 2"
```

---

## Открытые решения (не входят в этот план)

1. **Редкая руда и «Мощь».** Оставить как есть (рекомендуется: Сила ускоряет обычную руду для строек, переработки и сдачи; редкую качают Точность/Резонанс) или перекалибровать: например `RARE_DROP_AMOUNT = 1 + floor((tapPower − 1) / 2)` и поднять квоты/снизить `RARE_BASE_CHANCE` так, чтобы mid снова попадал в 25–35 дней. Без перекалибровки mid падает до ≈13 дн, max — до ≈6 дн.
2. **Дневной лимит и редкая руда.** Спека §6 режет `rareChance` и шансы цветной/большой жилы ×0.5/×0.25. Если редкую нужно вывести из-под лимита — отдельное решение, правка `rollTap`/`scanVein` и тестов `daily-limits.test.ts`.
3. **Фракционное оружие.** Сейчас три фракции имеют зеркальные наборы (+1 сила, +5% редкая, +2 авто). Развести линии (Кристалл — сила, Вихрь — авто-тап, Тень — редкая/резонанс) с отдельным спеком и EV-оценкой.
4. **Приказы против сдачи.** Приказы дают 10–40% цели вкладом за 20 энергии и закрывают контракт «сдать». Если сдача в котёл должна быть основным путём — менять `COMMAND_REWARD_CONTRIBUTION_RATE` или условие контракта отдельным решением.
