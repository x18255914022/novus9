# План реализации рекомендаций финального ревью «Новус-9»

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Закрыть рекомендации и actionable Minor-замечания финального ревью ветки `fix/review-fixes`: убрать вводящий в заблуждение фидбек истёкшей мега-жилы, усилить валидацию хранимого JSON, компенсировать задержку часов, учитывать накопленную энергию в UI, добавить недостающие индексы и тесты, не меняя баланс и контракты игры.

**Architecture:** Точечные правки в существующих слоях. `shared` остаётся чистым: только фильтр мест мега-жилы по `spotCount` и комментарий. Сервер получает семантическую валидацию JSON и индексы SQLite. Клиент — флаг исхода тапа, синхронизацию часов по середине RTT и расчёт энергии через `accrueEnergy`. Модуль `seasonTick.ts` выделяет тик сезона из `index.ts`, чтобы условие broadcast покрывалось тестом.

**Tech Stack:** TypeScript, Vitest, better-sqlite3, Express, Phaser 3, Vite.

## Global Constraints

- Язык комментариев, интерфейса, сообщений коммитов и плана — русский.
- Правила игры — чистые функции в `shared/` с внедряемыми `rng`/`now`; сервер — источник истины, клиент отправляет намерения. В `shared/src` нельзя использовать `Date.now()` и `Math.random()`.
- Балансные константы не меняются; новые константы допустимы только там, где задача их явно вводит.
- Никаких новых зависимостей; `shared` не получает рантайм-зависимостей.
- `docs/wiki/` — производный экспорт, вручную его не редактируем.
- Не трогать несвязанные файлы; сохранять окончания строк CRLF.
- Тесты запускать из корня: `node node_modules/vitest/vitest.mjs run <пути>`. Типы: `npx tsc --noEmit -p shared/tsconfig.json`, `-p apps/server/tsconfig.json`, `-p apps/client/tsconfig.json`.

## Подготовка (рекомендация №8)

`docs/superpowers/plans/2026-12-21-review-fixes.md` и этот план пока не отслеживаются git. Чтобы не повторить замечание ревью и не потерять файлы при создании worktree, закоммитьте оба плана в основном checkout до начала задач:

```bash
git add docs/superpowers/plans/2026-12-21-review-fixes.md docs/superpowers/plans/2026-12-22-review-recommendations.md
git commit -m "docs: закрепить планы ревью в репозитории"
```

---

### Task 1: Инертный тап по истёкшей мега-жиле и комментарий FIFO

**Files:**
- Modify: `apps/client/src/store.ts`
- Modify: `apps/client/src/scenes/MineScene.ts`
- Test: `apps/client/test/store.test.ts`

**Interfaces:**
- Consumes: `TapOutcome`, `megaVeinActive`, `store.tap(true)`.
- Produces: `TapOutcome.expired: boolean` — `true` только когда удар по мега-жиле пришёл по отсутствующей, истёкшей или исчерпанной жиле. При `expired` сцена не играет звук, вибрацию, тряску и искры и не показывает «+N». Комментарий у `seq`/`appliedSeq` фиксирует инвариант FIFO.

- [ ] **Step 1: Написать падающий тест**

В `apps/client/test/store.test.ts` в тесте «истёкшая мега-жила не принимает удар на клиенте» заменить блок проверок после `const outcome = store.tap(true);` на:

```ts
    expect(outcome.drops).toEqual([]);
    expect(outcome.expired).toBe(true);
    expect(outcome.blocked).toBe(false);
    expect(outcome.overflow).toBe(false);
    expect(store.player!.megaVein!.tapsLeft).toBe(5);
    expect(store.idle).toBe(true);
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node node_modules/vitest/vitest.mjs run apps/client/test/store.test.ts`
Expected: FAIL — `outcome.expired` равен `undefined`, а не `true`.

- [ ] **Step 3: Реализовать флаг и инертный фидбек**

В `apps/client/src/store.ts` в интерфейс `TapOutcome` после поля `overflow` добавить:

```ts
  /** Тап по мега-жиле, которая уже истекла или исчерпана: начисления и отправки нет. */
  expired: boolean;
```

Заменить метод `tap` целиком (все возвраты получают `expired`, и только мёртвая мега-жила — `true`):

```ts
  tap(mega: boolean, spot: number | null = null): TapOutcome {
    if (!this.player) return { drops: [], mega, missed: false, blocked: false, overflow: false, expired: false };
    const player = this.player;
    // Полное хранилище: руда не начисляется, а жилу и мега-жилу тап не тратит —
    // в очередь такой тап не ставим, иначе на сервере он списал бы жилу впустую.
    if (storageUsed(player) >= storageCapacity(player)) {
      return { drops: [], mega, missed: false, blocked: true, overflow: false, expired: false };
    }
    // Очередь неотправленного ограничена: сверх лимита тап не начисляем, чтобы на экране
    // не появилась руда, которую сервер уже не примет.
    if (this.pending.length >= OFFLINE_TAP_BACKLOG) {
      return { drops: [], mega, missed: false, blocked: false, overflow: true, expired: false };
    }
    if (mega) {
      const vein = player.megaVein;
      if (!vein || !megaVeinActive(vein, serverNow())) {
        return { drops: [], mega: true, missed: false, blocked: false, overflow: false, expired: true };
      }
      const tapsLeft = vein.tapsLeft - 1;
      const credited = addDropsCredited(player, megaVeinDrops(player));
      const next: PlayerState = {
        ...credited.state,
        megaVein: tapsLeft > 0 ? { ...vein, tapsLeft } : null
      };
      this.pending.push({ mega: true, spot: null, drops: credited.drops, missed: false });
      this.pushDrops(credited.drops);
      this.setPlayer(next, 'tap');
      this.scheduleFlush();
      return { drops: credited.drops, mega: true, missed: false, blocked: credited.drops.length === 0, overflow: false, expired: false };
    }
    // Тап по пустому месту ничего не делает: жила на нём уже кончилась.
    const vein = spot === null ? null : player.veins.find((v) => v.spot === spot) ?? null;
    const consumed = vein ? consumeVein(player, vein.spot) : null;
    if (!vein || !consumed) return { drops: [], mega: false, missed: false, blocked: false, overflow: false, expired: false };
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
    this.pending.push({ mega: false, spot, drops, missed });
    this.setPlayer(next, 'tap');
    this.scheduleFlush();
    return { drops, mega: false, missed, blocked: drops.length === 0, overflow: false, expired: false };
  }
```

В `apps/client/src/store.ts` у полей `seq`/`appliedSeq` добавить комментарий об инварианте FIFO:

```ts
  // seq/appliedSeq — страховка на случай обхода очереди chain (она гарантирует FIFO):
  // запоздавший ответ не должен затереть более свежий.
  private seq = 0;
  private appliedSeq = 0;
```

В `apps/client/src/scenes/MineScene.ts`:
- в `hitMega` добавить ранний выход до ветки `blocked || overflow`;
- обновить комментарии у `blockedAt`, `hit`, `hitMega` и `showBlocked`, чтобы они говорили о блокировке тапа вообще (хранилище или очередь), а не только о полном хранилище.

```ts
  /** Когда последний раз показывали подсказку о блокировке тапа: не чаще раза в секунду. */
  private blockedAt = -10_000;
```

```ts
    // Хранилище полно или очередь тапов переполнена: руда не начислена, поэтому ни искр,
    // ни тряски, ни «+N» — иначе игрок видит добычу, которой нет.
    if (outcome.blocked || outcome.overflow) {
```

```ts
  /** Удар по мега-жиле: гарантированная добыча всех базовых руд; по истёкшей жиле тап инертный. */
  private hitMega(pointer: Phaser.Input.Pointer): void {
    const outcome = store.tap(true);
    // Истёкшая мега-жила ещё видна до ближайшего опроса: не играем звук, вибрацию,
    // тряску и искры, иначе игрок видит успех без добычи.
    if (outcome.expired) return;
    if (outcome.blocked || outcome.overflow) {
      play('blocked');
      this.showBlocked(pointer.x, pointer.y, outcome.overflow ? 'Очередь тапов переполнена' : 'Хранилище полно');
      return;
    }
    this.haptic();
    play('mega');
    // Мега-жила — событие редкое и значимое: здесь тряска уместна.
    this.shake(80, 0.003);
    this.spawnSparks(pointer.x, pointer.y, outcome.drops);
    this.showDrops(pointer.x, pointer.y, outcome.drops);
  }
```

```ts
  /** Подсказка о блокировке тапа (полное хранилище или переполненная очередь): не чаще раза в секунду. */
  private showBlocked(x: number, y: number, text = 'Хранилище полно'): void {
```

Строки «Хранилище полно» в `hud.ts` и `screens.ts` не меняем: там речь именно о заполненном складе, а не о переполнении очереди.

- [ ] **Step 4: Прогнать тесты и типы**

Run: `node node_modules/vitest/vitest.mjs run apps/client/test/store.test.ts`
Expected: PASS.
Run: `npx tsc --noEmit -p apps/client/tsconfig.json`
Expected: exit 0.

- [ ] **Step 5: Коммит**

```bash
git add apps/client/src/store.ts apps/client/src/scenes/MineScene.ts apps/client/test/store.test.ts
git commit -m "fix(client): убрать ложный фидбек тапа по истёкшей мега-жиле"
```

---

### Task 2: Семантическая проверка JSON в `repo.ts` и предупреждение у `playerIdByToken`

**Files:**
- Modify: `apps/server/src/repo.ts`
- Test: `apps/server/test/repo.test.ts`

**Interfaces:**
- Consumes: `JSON.parse`, `ORE_LEVELS`, `ALL_COLORS`, `AutoProcessChoice`, `DailyContract`.
- Produces: `parseStored(raw, fallback, valid)` принимает значение только если предикат `valid` подтвердил форму; `isDailyContracts` требует массив, `isAutoProcessChoice` — `null`, `{ mode: 'auto' }` или `{ level, color }` с допустимыми значениями.

- [ ] **Step 1: Написать падающие тесты**

В `apps/server/test/repo.test.ts` после теста «битый JSON в дневных контрактах и авто-переработке не роняет загрузку» добавить:

```ts
  it('валидный JSON неверной формы заменяется значениями по умолчанию', () => {
    const db = openDb(':memory:');
    createPlayer(db, 'p1', 'dev', 'uid1', 'Старатель', 'crystal', 0);
    for (const raw of ['null', '123', '{}']) {
      db.prepare('UPDATE players SET daily_contracts = ?, auto_process = ? WHERE id = ?').run(raw, raw, 'p1');
      const loaded = load(db, 'p1');
      expect(loaded.daily.contracts, `raw=${raw}`).toEqual(generateContracts(0));
      expect(loaded.autoProcess, `raw=${raw}`).toBeNull();
    }
    db.prepare('UPDATE players SET auto_process = ? WHERE id = ?').run(JSON.stringify({ mode: 'auto' }), 'p1');
    expect(load(db, 'p1').autoProcess).toEqual({ mode: 'auto' });
  });
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node node_modules/vitest/vitest.mjs run apps/server/test/repo.test.ts`
Expected: FAIL — `daily.contracts` становится `null`/`123`/`{}`, а `autoProcess` — `123` или `{}`.

- [ ] **Step 3: Валидировать форму после `JSON.parse`**

В `apps/server/src/repo.ts` добавить в импорт из `@novus/shared` типы `DailyContract`, `OreColor`, `OreLevel`.

Заменить функцию `parseStored` на:

```ts
function isDailyContracts(value: unknown): value is DailyContract[] {
  return Array.isArray(value);
}

function isAutoProcessChoice(value: unknown): value is AutoProcessChoice | null {
  if (value === null) return true;
  if (typeof value !== 'object' || Array.isArray(value)) return false;
  if ('mode' in value) return (value as { mode?: unknown }).mode === 'auto';
  const { level, color } = value as { level?: unknown; color?: unknown };
  return (
    typeof level === 'number' &&
    ORE_LEVELS.includes(level as OreLevel) &&
    typeof color === 'string' &&
    ALL_COLORS.includes(color as OreColor)
  );
}

function parseStored<T>(raw: string | null | undefined, fallback: () => T, valid: (value: unknown) => value is T): T {
  if (!raw) return fallback();
  try {
    const parsed: unknown = JSON.parse(raw);
    return valid(parsed) ? parsed : fallback();
  } catch {
    return fallback();
  }
}
```

В `load` заменить вызовы `parseStored`:

```ts
    contracts: parseStored<DailyContract[]>(row.daily_contracts, () => generateContracts(row.drill), isDailyContracts),
```

```ts
    autoProcess: parseStored<AutoProcessChoice | null>(row.auto_process, () => null, isAutoProcessChoice),
```

Комментарий у `playerIdByToken` заменить на предупреждение:

```ts
/**
 * Ищет игрока по токену сессии. В рабочем коде now передаётся всегда: без него срок
 * жизни сессии не проверяется — так удобно только тестам и служебным вызовам.
 */
```

- [ ] **Step 4: Прогнать тесты и типы**

Run: `node node_modules/vitest/vitest.mjs run apps/server/test/repo.test.ts`
Expected: PASS.
Run: `npx tsc --noEmit -p apps/server/tsconfig.json`
Expected: exit 0.

- [ ] **Step 5: Коммит**

```bash
git add apps/server/src/repo.ts apps/server/test/repo.test.ts
git commit -m "fix(server): проверять форму сохранённого JSON и пояснить TTL сессий"
```

---

### Task 3: Синхронизация часов по середине задержки ответа

**Files:**
- Modify: `apps/client/src/clock.ts`
- Modify: `apps/client/src/api.ts`
- Test: `apps/client/test/clock.test.ts`

**Interfaces:**
- Consumes: `Date.now()`, `request()`, `serverTime` в JSON-ответах.
- Produces: `syncServerTimeFromResponse(serverTime: number, sentAt: number, receivedAt?: number): void` — сравнивает `serverTime` с `sentAt + (receivedAt - sentAt) / 2`; `request` запоминает момент отправки и прихода ответа и вызывает эту функцию.

- [ ] **Step 1: Написать падающие тесты**

Заменить `apps/client/test/clock.test.ts` на:

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import { serverNow, syncServerTime, syncServerTimeFromResponse } from '../src/clock';

describe('часы сервера', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('пересчитывает время по серверу и сохраняет расхождение', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    syncServerTime(5_000);
    expect(serverNow()).toBe(5_000);
    vi.setSystemTime(2_000);
    expect(serverNow()).toBe(6_000);
  });

  it('учитывает середину задержки ответа при синхронизации', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_200);
    syncServerTimeFromResponse(1_100, 1_000, 1_200);
    // serverTime снят сервером в середине RTT (1100), поэтому на момент получения часы сервера тоже 1200.
    expect(serverNow()).toBe(1_200);
  });

  it('request синхронизирует часы по середине задержки ответа', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        vi.setSystemTime(1_400);
        return new Response(JSON.stringify({ serverTime: 1_700 }), { status: 200 });
      })
    );
    const { request } = await import('../src/api');
    await request('GET', '/api/state');
    // sentAt=1000, receivedAt=1400, середина 1200; смещение 1700−1200=500; serverNow на 1400 = 1900.
    expect(serverNow()).toBe(1_900);
  });
});
```

- [ ] **Step 2: Убедиться, что тесты падают**

Run: `node node_modules/vitest/vitest.mjs run apps/client/test/clock.test.ts`
Expected: FAIL — `syncServerTimeFromResponse` не экспортируется.

- [ ] **Step 3: Вычислять смещение по середине RTT**

В `apps/client/src/clock.ts` после `syncServerTime` добавить:

```ts
/**
 * Синхронизирует часы по ответу сервера с учётом задержки: serverTime — время сервера
 * в момент обработки запроса, поэтому сравниваем его с серединой интервала отправки и приёма.
 */
export function syncServerTimeFromResponse(serverTime: number, sentAt: number, receivedAt = Date.now()): void {
  syncServerTime(serverTime, sentAt + (receivedAt - sentAt) / 2);
}
```

В `apps/client/src/api.ts` заменить импорт и тело `request`:

```ts
import { syncServerTimeFromResponse } from './clock';
```

```ts
export async function request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const sentAt = Date.now();
  const response = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const receivedAt = Date.now();
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, data);
  if (data && typeof data === 'object' && typeof (data as { serverTime?: unknown }).serverTime === 'number') {
    syncServerTimeFromResponse((data as { serverTime: number }).serverTime, sentAt, receivedAt);
  }
  return data as T;
}
```

- [ ] **Step 4: Прогнать тесты и типы**

Run: `node node_modules/vitest/vitest.mjs run apps/client/test/clock.test.ts apps/client/test/store.test.ts`
Expected: PASS.
Run: `npx tsc --noEmit -p apps/client/tsconfig.json`
Expected: exit 0.

- [ ] **Step 5: Коммит**

```bash
git add apps/client/src/clock.ts apps/client/src/api.ts apps/client/test/clock.test.ts
git commit -m "fix(client): синхронизировать часы по середине задержки ответа"
```

---

### Task 4: Кнопка сдачи руды учитывает накопленную энергию

**Files:**
- Modify: `apps/client/src/ui/screens.ts`
- Test: `apps/client/test/screens.test.ts`

**Interfaces:**
- Consumes: `accrueEnergy(state, now)`, `serverNow()`, `TELEPORT_ENERGY_PER_UNIT`, `TELEPORT_MAX_SEND`.
- Produces: `enoughEnergy` на экране «База» считается по `accrueEnergy(player, serverNow()).energy`, а не по устаревшему `player.energy`.

- [ ] **Step 1: Написать падающий тест**

В `apps/client/test/screens.test.ts` после теста «сдача недоступна без энергии на отправку» добавить:

```ts
  it('сдача учитывает энергию, накопленную до следующего опроса', () => {
    const markup = html(
      makePlayer({ stock: { '1:red': 100 }, energy: 1, energyAt: Date.now() - 3_600_000 }),
      'base',
      { depositOpen: true }
    );
    expect(markup).not.toContain('data-action="send" disabled');
    expect(markup).toContain('Окно сдачи открыто');
  });
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node node_modules/vitest/vitest.mjs run apps/client/test/screens.test.ts`
Expected: FAIL — кнопка остаётся `disabled`, потому что `player.energy` равен `1`.

- [ ] **Step 3: Считать энергию с накоплением**

В `apps/client/src/ui/screens.ts` добавить `accrueEnergy` в импорт из `@novus/shared` и заменить строку `enoughEnergy`:

```ts
    const sendEnergy = plannedSend * TELEPORT_ENERGY_PER_UNIT[player.structures.teleport];
    // Энергия копится непрерывно, а состояние приходит опросом: кнопка не должна отставать до 3 с.
    const enoughEnergy = accrueEnergy(player, serverNow()).energy >= sendEnergy;
```

- [ ] **Step 4: Прогнать тесты и типы**

Run: `node node_modules/vitest/vitest.mjs run apps/client/test/screens.test.ts`
Expected: PASS.
Run: `npx tsc --noEmit -p apps/client/tsconfig.json`
Expected: exit 0.

- [ ] **Step 5: Коммит**

```bash
git add apps/client/src/ui/screens.ts apps/client/test/screens.test.ts
git commit -m "fix(client): учитывать накопленную энергию на кнопке сдачи"
```

### Task 5: Кнопка приёма бура учитывает накопленную энергию

**Files:**
- Modify: `apps/client/src/ui/hud.ts`
- Test: `apps/client/test/hud.test.ts`

**Interfaces:**
- Consumes: `accrueEnergy(state, now)`, `serverNow()`, `DRILL_RECEIVE_ENERGY`.
- Produces: `canReceiveDrill` и `drillWhy` считают доступную энергию через `accrueEnergy(player, serverNow()).energy`; при нехватке показывается остаток с учётом накопления.

- [ ] **Step 1: Обновить существующий тест и написать падающий**

В `apps/client/test/hud.test.ts` заменить тест «приём бура показывает цену и блокируется без энергии» и добавить после него новый:

```ts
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
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node node_modules/vitest/vitest.mjs run apps/client/test/hud.test.ts`
Expected: FAIL — с `energyAt` 15 минут назад и `energy = cost - 50` кнопка всё ещё `disabled`, потому что код читает `player.energy`.

- [ ] **Step 3: Считать энергию с накоплением**

В `apps/client/src/ui/hud.ts` добавить `accrueEnergy` в импорт из `@novus/shared` и заменить блок `drillCost / canReceiveDrill / drillWhy`:

```ts
  const drillCost = DRILL_RECEIVE_ENERGY[player.pendingDrill] ?? 0;
  // Энергия копится непрерывно, а состояние приходит опросом: иначе кнопка отстаёт до 3 с.
  const energy = accrueEnergy(player, serverNow()).energy;
  const canReceiveDrill = player.pendingDrill > player.drill && energy >= drillCost;
  const drillWhy = canReceiveDrill
    ? `Стоимость: ${formatNumber(drillCost)} энергии`
    : `Нужно ${formatNumber(drillCost)} энергии — не хватает ${formatNumber(drillCost - energy)}`;
```

- [ ] **Step 4: Прогнать тесты и типы**

Run: `node node_modules/vitest/vitest.mjs run apps/client/test/hud.test.ts`
Expected: PASS.
Run: `npx tsc --noEmit -p apps/client/tsconfig.json`
Expected: exit 0.

- [ ] **Step 5: Коммит**

```bash
git add apps/client/src/ui/hud.ts apps/client/test/hud.test.ts
git commit -m "fix(client): учитывать накопленную энергию на кнопке приёма бура"
```

---

### Task 6: Индексы БД для подсчёта буров и очистки сессий

**Files:**
- Modify: `apps/server/src/db.ts`
- Test: `apps/server/test/repo.test.ts`

**Interfaces:**
- Consumes: `openDb`, таблицы `players` и `sessions`.
- Produces: индексы `idx_players_faction_drill` на `players (faction, drill)` и `idx_sessions_created_at` на `sessions (created_at)`, создаваемые через `CREATE INDEX IF NOT EXISTS` как для новых, так и для старых баз. `ranking()` продолжает читать кэш `factions.drill5_count` — его контракт и тесты не меняются; индексы ускоряют `checkFinal`/`refreshDrill5` и `createSession`.

- [ ] **Step 1: Написать падающий тест**

В `apps/server/test/repo.test.ts` добавить тест:

```ts
  it('создаёт индексы для подсчёта буров и очистки сессий', () => {
    const db = openDb(':memory:');
    const indexes = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all() as { name: string }[]).map(
      (row) => row.name
    );
    expect(indexes).toEqual(expect.arrayContaining(['idx_players_faction_drill', 'idx_sessions_created_at']));
  });
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node node_modules/vitest/vitest.mjs run apps/server/test/repo.test.ts`
Expected: FAIL — в списке индексов только автоматические `sqlite_autoindex_*`.

- [ ] **Step 3: Создать индексы в `openDb`**

В `apps/server/src/db.ts` внутри `db.exec` после создания таблицы `chipwars` добавить:

```sql
    -- Индексы для checkFinal/refreshDrill5 и очистки сессий в createSession.
    CREATE INDEX IF NOT EXISTS idx_players_faction_drill ON players (faction, drill);
    CREATE INDEX IF NOT EXISTS idx_sessions_created_at ON sessions (created_at);
```

- [ ] **Step 4: Прогнать тесты и типы**

Run: `node node_modules/vitest/vitest.mjs run apps/server/test/repo.test.ts apps/server/test/season.test.ts`
Expected: PASS.
Run: `npx tsc --noEmit -p apps/server/tsconfig.json`
Expected: exit 0.

- [ ] **Step 5: Коммит**

```bash
git add apps/server/src/db.ts apps/server/test/repo.test.ts
git commit -m "perf(server): добавить индексы для сезона и очистки сессий"
```

---

### Task 7: Границы `spotCount` и документация мега-жилы

**Files:**
- Modify: `shared/src/sim/megavein.ts`
- Test: `shared/test/megavein.test.ts`

**Interfaces:**
- Consumes: `freeVeinSpots(state)`, `createMegaVein(..., allowedSpots?)`.
- Produces: `rollMegaVein` выбирает места только из `freeVeinSpots(state).filter((spot) => spot < spotCount)`; если мест нет — возвращает исходное состояние. Комментарий `createMegaVein` описывает `allowedSpots` и `spotCount`.

- [ ] **Step 1: Написать падающий тест**

В `shared/test/megavein.test.ts` добавить `VEIN_SPOTS` в импорт из `../src/config` и в конец `describe('мега-жила: правила', ...)` добавить:

```ts
  it('мега-жила не появляется, когда свободных мест нет', () => {
    const state = {
      ...player(),
      veins: Array.from({ length: VEIN_SPOTS.length }, (_, spot) => ({ spot, tapsLeft: 10, maxTaps: 10 }))
    };
    const next = rollMegaVein(state, 100, fixed(0), 0, VEIN_SPOTS.length, () => 'm2');
    expect(next).toBe(state);
  });

  it('мега-жила не выходит за пределы spotCount', () => {
    const state = {
      ...player(),
      veins: [
        { spot: 0, tapsLeft: 10, maxTaps: 10 },
        { spot: 1, tapsLeft: 10, maxTaps: 10 }
      ]
    };
    // Свободные места 2..6 не входят в spotCount=2 — ставить жилу некуда.
    const next = rollMegaVein(state, 100, fixed(0), 0, 2, () => 'm2');
    expect(next).toBe(state);
  });
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node node_modules/vitest/vitest.mjs run shared/test/megavein.test.ts`
Expected: FAIL — тест «не выходит за пределы spotCount» получает мега-жилу на месте 2; тест «свободных мест нет» фиксирует уже существующую ветку.

- [ ] **Step 3: Отфильтровать места и обновить комментарий**

В `shared/src/sim/megavein.ts` заменить комментарий и `rollMegaVein`:

```ts
/**
 * Создаёт мега-жилу: случайное число тапов (5–15), место из allowedSpots
 * (или из 0..spotCount−1, если список не передан) и 5 HP.
 */
```

```ts
  // Свободные места ограничены размером карты: при другом spotCount жила не выйдет за его пределы.
  const spots = freeVeinSpots(state).filter((spot) => spot < spotCount);
  if (spots.length === 0) return state;
  return { ...state, megaVein: createMegaVein(rng, now, spotCount, newId(), spots) };
```

- [ ] **Step 4: Прогнать тесты и типы**

Run: `node node_modules/vitest/vitest.mjs run shared/test/megavein.test.ts`
Expected: PASS.
Run: `npx tsc --noEmit -p shared/tsconfig.json`
Expected: exit 0.

- [ ] **Step 5: Коммит**

```bash
git add shared/src/sim/megavein.ts shared/test/megavein.test.ts
git commit -m "fix(shared): ограничить место мега-жилы размером карты"
```

---

### Task 8: Офлайн дольше TTL приказов и комментарий про анти-абуз

**Files:**
- Modify: `apps/server/src/actions.ts`
- Test: `apps/server/test/commands.test.ts`

**Interfaces:**
- Consumes: `COMMAND_TTL_MS`, `COMM_INTERVAL_MIN`, `settle`.
- Produces: тест фиксирует, что после офлайна дольше TTL пропущенные истёкшие приказы не занимают слоты, все выданные приказы живые, а остаток TTL первого приказа не превышает интервал выдачи. Поведение не меняется; комментарий в `actions.ts` явно закрепляет анти-абуз.

- [ ] **Step 1: Написать тест**

В `apps/server/test/commands.test.ts`:
- добавить `COMMAND_TTL_MS` в импорт из `@novus/shared`;
- в `setup` вернуть `now: () => clock` (вместе с `app`, `db`, `tick`);
- после теста «после долгого офлайна заполняет свободные слоты связи» добавить:

```ts
  it('после офлайна дольше TTL не выдаёт истёкшие приказы', async () => {
    const { app, db, tick, now } = setup();
    const auth = await request(app)
      .post('/api/auth')
      .send({ platform: 'dev', devUid: 'dev-1', name: 'Тест', faction: 'crystal' });
    const token = auth.body.token as string;
    const player = load(db, auth.body.player.id);
    save(db, { ...player, structures: { ...player.structures, comm: 3 } });
    const interval = COMM_INTERVAL_MIN[3] * 60_000;
    tick(COMMAND_TTL_MS + interval + 60_000);
    const res = await request(app).get('/api/state').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    const commands = res.body.player.commands as { expiresAt: number }[];
    expect(commands).toHaveLength(3);
    for (const command of commands) expect(command.expiresAt).toBeGreaterThan(now());
    // Первый живой приказ получил остаток TTL = интервал − 1 мин: истёкшие пачки пропущены.
    expect(commands[0].expiresAt).toBe(now() + interval - 60_000);
  });
```

- [ ] **Step 2: Прогнать тест**

Run: `node node_modules/vitest/vitest.mjs run apps/server/test/commands.test.ts`
Expected: PASS — формула уже реализована Task 17 прошлого плана; тест закрепляет ветку офлайн > `COMMAND_TTL_MS` от регрессии.

- [ ] **Step 3: Зафиксировать намерение в комментарии**

В `apps/server/src/actions.ts` заменить комментарий перед пропуском истёкших приказов:

```ts
  // Приказы, выданные раньше now - TTL, уже истекли: пропускаем их пачкой, не занимая слоты.
  // Остаток TTL первого догоняющего приказа не больше интервала — это намеренный анти-абуз:
  // офлайн не должен приносить полные 12 часов жизни приказов.
  if (dueAt + COMMAND_TTL_MS <= now) {
```

- [ ] **Step 4: Прогнать тесты и типы**

Run: `node node_modules/vitest/vitest.mjs run apps/server/test/commands.test.ts`
Expected: PASS.
Run: `npx tsc --noEmit -p apps/server/tsconfig.json`
Expected: exit 0.

- [ ] **Step 5: Коммит**

```bash
git add apps/server/src/actions.ts apps/server/test/commands.test.ts
git commit -m "test(server): закрепить пропуск истёкших приказов после офлайна"
```

---

### Task 9: Тесты дневного лимита 50% → 25% (shared и сервер)

**Files:**
- Test: `shared/test/base.test.ts`
- Test: `apps/server/test/mine.test.ts`

**Interfaces:**
- Consumes: `dailyYield`, `applyAutoTaps`, `rollTap`, `/api/mine`.
- Produces: регрессионные тесты на переход 0.5 → 0.25 внутри одной пачки (включая смешанные бесплатные/платные авто-тапы и ручные тапы через API).

- [ ] **Step 1: Добавить тесты**

В `shared/test/base.test.ts` после теста «дневной лимит снижается по ходу пачки авто-тапов» добавить:

```ts
  it('дневной лимит снижается с 50% до 25% по ходу пачки', () => {
    const state = {
      ...player(0),
      energy: 10_000,
      energyAt: 0,
      enhancers: [{ id: 'e1', type: 'flow' as const, level: 5, slot: 0 }],
      daily: { ...player(0).daily, taps: 4675 }
    };
    const result = applyAutoTaps(state, 5000, { next: () => 0.04 });
    expect(result.taps).toBe(30);
    // Порог 0.5→0.25 — 4680 тапов: 0.04 < 0.12 × 0.5, но 0.04 ≥ 0.12 × 0.25.
    expect(result.state.stock[oreKey(1, 'rare')] ?? 0).toBe(5);
  });
```

В `apps/server/test/mine.test.ts` после теста «дневной лимит применяется к каждому тапу пачки» добавить:

```ts
  it('дневной лимит 50%→25% применяется к каждому тапу пачки', async () => {
    const { app, db } = setup({ next: () => 0.04 });
    const token = await login(app);
    const state = load(db, playerIdByToken(db, token)!);
    save(db, { ...state, daily: { ...state.daily, taps: 4675 }, energy: 1000 });
    const res = await request(app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 10 });
    expect(res.status).toBe(200);
    const rare = res.body.drops.filter((d: { color: string }) => d.color === 'rare');
    expect(rare).toHaveLength(5);
  });
```

- [ ] **Step 2: Прогнать тесты**

Run: `node node_modules/vitest/vitest.mjs run shared/test/base.test.ts apps/server/test/mine.test.ts`
Expected: PASS — поведение уже реализовано Task 3 прошлого плана; тесты закрывают пробел 0.5→0.25 и смешанной пачки (5 бесплатных тапов на 50% и 25 платных на 25%).

- [ ] **Step 3: Коммит**

```bash
git add shared/test/base.test.ts apps/server/test/mine.test.ts
git commit -m "test: покрыть переход дневного лимита 50%→25%"
```

---

### Task 10: Тест частичного выхода `runAutoProcess`

**Files:**
- Test: `shared/test/processor.test.ts`

**Interfaces:**
- Consumes: `runAutoProcess`, `setAutoProcess`, `autoProcessIntervalMs`.
- Produces: тест фиксирует: если руды хватило не на все положенные попытки (`left > 0`), `autoProcessAt` сбрасывается на `now`, а остаток интервала не сохраняется.

- [ ] **Step 1: Добавить тест**

В `shared/test/processor.test.ts` в `describe('авто-переработка', ...)` после теста «без руды попытка пропускается, таймер сбрасывается» добавить:

```ts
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
```

- [ ] **Step 2: Прогнать тест**

Run: `node node_modules/vitest/vitest.mjs run shared/test/processor.test.ts`
Expected: PASS — поведение уже реализовано Task 4 прошлого плана; тест закрывает ветку частичного выхода.

- [ ] **Step 3: Коммит**

```bash
git add shared/test/processor.test.ts
git commit -m "test(shared): покрыть частичный выход авто-переработки"
```

---

### Task 11: Тесты ранней остановки, потолка и `rate > 1` в `applyAutoTaps`

**Files:**
- Test: `shared/test/base.test.ts`

**Interfaces:**
- Consumes: `applyAutoTaps`, `OFFLINE_AUTOTAP_CAP_MS`, `storageUsed`, `storageCapacity`.
- Produces: тесты фиксируют три ветки Task 5 прошлого плана: при ранней остановке анкор сбрасывается на `now`; офлайн-потолок не банкует время даже при неполном складе; при скорости больше одного тапа в секунду дробная часть не теряется между частыми вызовами.

- [ ] **Step 1: Добавить тесты**

В `shared/test/base.test.ts` в `describe('авто-тап', ...)` после теста «частые запросы не теряют дробную часть авто-тапа» добавить:

```ts
  it('ранняя остановка не сохраняет время авто-тапа', () => {
    const state = {
      ...player(0),
      veins: [{ spot: 0, tapsLeft: 15, maxTaps: 15 }],
      energy: 50,
      enhancers: [{ id: 'e1', type: 'flow' as const, level: 2, slot: 0 }]
    };
    const result = applyAutoTaps(state, 10_000, mulberry32(1));
    expect(result.taps).toBe(15);
    expect(result.state.autoTapAt).toBe(10_000);
  });

  it('офлайн-потолок не копит время, даже если склад не полон', () => {
    const state = {
      ...player(0),
      structures: { storage: 5, reactor: 1, comm: 1, teleport: 1 },
      energy: 0,
      autoTap: true,
      veins: [{ spot: 0, tapsLeft: 100_000, maxTaps: 100_000 }]
    };
    const noRare = { next: () => 0.99 };
    const twoHours = applyAutoTaps(state, 2 * 3600 * 1000, noRare);
    const threeHours = applyAutoTaps(state, 3 * 3600 * 1000, noRare);
    expect(twoHours.taps).toBe(7200);
    expect(threeHours.taps).toBe(7200);
    expect(threeHours.state.autoTapAt).toBe(3 * 3600 * 1000);
    expect(storageUsed(threeHours.state)).toBeLessThan(storageCapacity(threeHours.state));
  });

  it('частые запросы сохраняют дробную часть при скорости больше одного тапа в секунду', () => {
    let state = {
      ...player(0),
      energy: 100,
      autoTap: true,
      enhancers: [{ id: 'e1', type: 'flow' as const, level: 2, slot: 0 }],
      veins: [{ spot: 0, tapsLeft: 1000, maxTaps: 1000 }]
    };
    state = applyAutoTaps(state, 500, mulberry32(1)).state;
    state = applyAutoTaps(state, 1000, mulberry32(1)).state;
    // 3 тапа/с: за первые 0,5 с — 1 тап (анкор 333 мс, дробь сохранена), к 1 с — ещё 2.
    // При сбросе autoTapAt на now каждый вызов давал бы только по 1 тапу (всего 2).
    expect(state.veins[0].tapsLeft).toBe(997);
    expect(state.autoTapAt).toBeCloseTo(1000, 5);
  });
```

- [ ] **Step 2: Прогнать тесты**

Run: `node node_modules/vitest/vitest.mjs run shared/test/base.test.ts`
Expected: PASS — ветки уже реализованы Task 5 прошлого плана; тесты закрывают пробелы.

- [ ] **Step 3: Коммит**

```bash
git add shared/test/base.test.ts
git commit -m "test(shared): покрыть раннюю остановку и дробный авто-тап"
```

---

### Task 12: Happy-path `localStorage` в `detect()`

**Files:**
- Test: `apps/client/test/platform.test.ts`

**Interfaces:**
- Consumes: `detect()`, `localStorage.getItem`/`setItem`.
- Produces: тест проверяет, что при доступном `localStorage` `devUid` сохраняется под ключом `novus-dev-uid` и переиспользуется при следующем `detect()`.

- [ ] **Step 1: Добавить тест**

В `apps/client/test/platform.test.ts` после теста про недоступный `localStorage` добавить:

```ts
  it('detect сохраняет dev-uid в localStorage и переиспользует его', () => {
    vi.stubGlobal('location', { search: '' });
    vi.stubGlobal('window', {});
    const data = new Map<string, string>();
    const getItem = vi.fn((key: string) => data.get(key) ?? null);
    const setItem = vi.fn((key: string, value: string) => {
      data.set(key, value);
    });
    vi.stubGlobal('localStorage', { getItem, setItem });

    const first = detect().devUid;
    expect(first).toMatch(/^dev-/);
    expect(data.get('novus-dev-uid')).toBe(first);

    const second = detect().devUid;
    expect(second).toBe(first);
    expect(setItem).toHaveBeenCalledTimes(1);
  });
```

- [ ] **Step 2: Прогнать тест**

Run: `node node_modules/vitest/vitest.mjs run apps/client/test/platform.test.ts`
Expected: PASS — happy-path уже реализован Task 18 прошлого плана.

- [ ] **Step 3: Коммит**

```bash
git add apps/client/test/platform.test.ts
git commit -m "test(client): покрыть сохранение dev-uid в localStorage"
```

---

### Task 13: Вынести тик сезона и покрыть условие broadcast

**Files:**
- Create: `apps/server/src/seasonTick.ts`
- Modify: `apps/server/src/index.ts`
- Test: `apps/server/test/seasonTick.test.ts`

**Interfaces:**
- Consumes: `runChipWar(db, now)`, `RankRow`, `Db`.
- Produces: `runSeasonTick(db, now, broadcast, onError?)` вызывает `runChipWar` и отправляет `{ type: 'chipwar', ranking }` только при `result.ran || result.ended`; ошибки уходят в `onError` (по умолчанию `console.error`) и не роняют тик. `index.ts` использует `runSeasonTick` в `setInterval`.

- [ ] **Step 1: Написать падающий тест**

Создать `apps/server/test/seasonTick.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { SEASON_MAX_DAYS } from '@novus/shared';
import { nextChipWarAt } from '../src/chipwar';
import { openDb, type Db } from '../src/db';
import { readSeason, start } from '../src/season';
import { runSeasonTick } from '../src/seasonTick';

const DAY = 24 * 3600 * 1000;

describe('тик сезона', () => {
  it('рассылает chipwar при ЧВ и завершении сезона, но молчит на пустом тике', () => {
    const db = openDb(':memory:');
    const startedAt = Date.UTC(2026, 0, 1, 12, 0, 0);
    start(db, startedAt);
    const messages: unknown[] = [];
    const errors: unknown[] = [];
    const broadcast = (message: unknown): void => {
      messages.push(message);
    };
    const onError = (error: unknown): void => {
      errors.push(error);
    };

    // До первой ЧВ сезон ещё pending: тик молчит.
    runSeasonTick(db, startedAt + 1000, broadcast, onError);
    expect(messages).toEqual([]);

    // Первая ЧВ начинает сезон и рассылает рейтинг.
    const first = nextChipWarAt(startedAt);
    runSeasonTick(db, first, broadcast, onError);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ type: 'chipwar', ranking: expect.any(Array) });

    // Тик между ЧВ ничего не рассылает.
    runSeasonTick(db, first + 1000, broadcast, onError);
    expect(messages).toHaveLength(1);

    // Дедлайн сезона закрывает его: тик снова рассылает сообщение.
    runSeasonTick(db, first + SEASON_MAX_DAYS * DAY, broadcast, onError);
    expect(messages).toHaveLength(2);
    expect(readSeason(db).state).toBe('ended');

    // Ошибка внутри тика не всплывает и уходит в onError.
    const broken = {
      prepare() {
        throw new Error('db down');
      }
    } as unknown as Db;
    runSeasonTick(broken, first + SEASON_MAX_DAYS * DAY + 1000, broadcast, onError);
    expect(errors).toHaveLength(1);
    expect(messages).toHaveLength(2);
  });
});
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node node_modules/vitest/vitest.mjs run apps/server/test/seasonTick.test.ts`
Expected: FAIL — модуль `../src/seasonTick` не найден.

- [ ] **Step 3: Создать `seasonTick.ts` и подключить в `index.ts`**

Создать `apps/server/src/seasonTick.ts`:

```ts
import type { Db } from './db';
import { runChipWar, type RankRow } from './season';

export interface ChipWarMessage {
  type: 'chipwar';
  ranking: RankRow[];
}

/** Один тик сезона: запускает ЧВ и рассылает рейтинг, если ЧВ прошла или сезон закрылся. */
export function runSeasonTick(
  db: Db,
  now: number,
  broadcast: (message: ChipWarMessage) => void,
  onError: (error: unknown) => void = (error) => console.error('chip war tick failed:', error)
): void {
  try {
    const result = runChipWar(db, now);
    if (result.ran || result.ended) broadcast({ type: 'chipwar', ranking: result.ranking });
  } catch (error) {
    onError(error);
  }
}
```

В `apps/server/src/index.ts` заменить `import { runChipWar, start as startSeason } from './season';` на `import { start as startSeason } from './season';`, добавить `import { runSeasonTick } from './seasonTick';` и заменить `setInterval` на:

```ts
setInterval(() => {
  runSeasonTick(ctx.db, Date.now(), (message) => hub.broadcast(message));
}, 30_000);
```

- [ ] **Step 4: Прогнать тесты и типы**

Run: `node node_modules/vitest/vitest.mjs run apps/server/test/seasonTick.test.ts apps/server/test/season.test.ts`
Expected: PASS.
Run: `npx tsc --noEmit -p apps/server/tsconfig.json`
Expected: exit 0.

- [ ] **Step 5: Коммит**

```bash
git add apps/server/src/seasonTick.ts apps/server/src/index.ts apps/server/test/seasonTick.test.ts
git commit -m "refactor(server): вынести тик сезона и покрыть broadcast тестом"
```

---

## Финальная проверка

После всех задач выполнить из корня:

```bash
node node_modules/vitest/vitest.mjs run
npx tsc --noEmit -p shared/tsconfig.json
npx tsc --noEmit -p apps/server/tsconfig.json
npx tsc --noEmit -p apps/client/tsconfig.json
npm run build
```

Expected: все тесты passed; три `tsc` — exit 0; сборка успешна. Ожидаемый stderr `disk I/O error` из намеренной фикстуры `apps/server/test/base.test.ts` не означает падения теста.


