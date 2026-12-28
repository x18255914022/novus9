import {
  OFFLINE_TAP_BACKLOG,
  TAP_RATE_LIMIT,
  addDrops,
  addDropsCredited,
  applyTapCredited,
  consumeVein,
  dailyYield,
  megaVeinActive,
  megaVeinDrops,
  mulberry32,
  rollTap,
  storageCapacity,
  storageUsed,
  syncPendingDrill,
  type PlayerState,
  type TapDrop
} from '@novus/shared';
import { ApiError, request } from './api';
import { serverNow } from './clock';

/** Откуда пришло состояние: открытый экран перерисовывается не на каждое изменение. */
export type StateSource = 'boot' | 'tap' | 'flush' | 'refresh' | 'action' | 'screen';
type Listener = (player: PlayerState, source: StateSource) => void;

/** Сколько последних добытых порций держим для всплывающих надписей. */
const MAX_LOCAL_DROPS = 50;

/** Итог тапа: что показать игроку и что ушло в пачку на сервер. */
export interface TapOutcome {
  /** Только реально начисленная добыча: при полном хранилище список пуст. */
  drops: TapDrop[];
  /** Тап пришёлся по мега-жиле. */
  mega: boolean;
  /** Тап прошёл мимо мега-жилы: у неё минус один HP. */
  missed: boolean;
  /** Хранилище полно: руда не начислена, показывать «+N» нельзя. */
  blocked: boolean;
  /** Очередь неотправленных тапов переполнена: тап не начислен и не поставлен в очередь. */
  overflow: boolean;
  /** Тап по мега-жиле, которая уже истекла или исчерпана: начисления и отправки нет. */
  expired: boolean;
}

/** Неотправленный тап: что уже прибавлено к состоянию на экране. */
interface PendingTap {
  mega: boolean;
  /** Место жилы, по которой пришёлся обычный тап; null — удар по мега-жиле. */
  spot: number | null;
  /** Локально начисленная добыча: после ответа сервера накладывается заново. */
  drops: TapDrop[];
  /** Обычный тап рядом с мега-жилой снимает у неё HP. */
  missed: boolean;
}

class Store {
  player: PlayerState | null = null;
  drops: TapDrop[] = [];
  private readonly listeners = new Set<Listener>();
  private readonly rng = mulberry32(Date.now());
  /** Тапы, которые ещё не ушли на сервер, в порядке нажатий. */
  private readonly pending: PendingTap[] = [];
  private batchCap = TAP_RATE_LIMIT;
  private timer: number | null = null;
  private flushTask: Promise<void> | null = null;
  /** Очередь сетевых запросов: ответы приходят в порядке отправки и не обгоняют друг друга. */
  private chain: Promise<void> = Promise.resolve();
  // seq/appliedSeq — страховка на случай обхода очереди chain (она гарантирует FIFO):
  // запоздавший ответ не должен затереть более свежий.
  private seq = 0;
  private appliedSeq = 0;

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  setPlayer(player: PlayerState, source: StateSource = 'boot'): void {
    this.player = player;
    for (const listener of this.listeners) listener(player, source);
  }

  /** Нет ли неотправленных тапов: пока они есть, состояние с сервера не подтягиваем. */
  get idle(): boolean {
    return this.pending.length === 0 && this.flushTask === null && this.timer === null;
  }

  async refresh(): Promise<void> {
    await this.requestState<{ player: PlayerState }>('GET', '/api/state', undefined, 'refresh');
  }

  /** GET, который приносит состояние игрока вместе с данными экрана (например, приказы). */
  async fetchState<T extends { player: PlayerState }>(path: string): Promise<T> {
    const result = await this.requestState<T>('GET', path, undefined, 'screen');
    return result.data;
  }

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
      if (tap.mega) {
        if (!next.megaVein || !megaVeinActive(next.megaVein, serverNow())) continue;
        const credited = addDropsCredited(next, tap.drops);
        const vein = next.megaVein;
        const tapsLeft = vein.tapsLeft - 1;
        next = { ...credited.state, megaVein: tapsLeft > 0 ? { ...vein, tapsLeft } : null };
        continue;
      }
      // Жила на сервере могла кончиться раньше: тогда и добыча за этот тап не начисляется.
      const consumed = tap.spot === null ? null : consumeVein(next, tap.spot);
      if (!consumed) continue;
      next = syncPendingDrill(addDrops(consumed, tap.drops));
      if (tap.missed && next.megaVein && megaVeinActive(next.megaVein, serverNow())) {
        const hp = next.megaVein.hp - 1;
        next = { ...next, megaVein: hp > 0 ? { ...next.megaVein, hp } : null };
      }
    }
    return next;
  }

  /**
   * Мгновенно показывает добычу локальным броском и копит тапы для отправки.
   * mega = true — удар по мега-жиле: добыча гарантированная, цвет руды не бросается.
   * spot — место жилы, по которой пришёлся обычный тап: без жилы на этом месте тапа нет.
   */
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
      const now = serverNow();
      if (!vein || !megaVeinActive(vein, now)) {
        return { drops: [], mega: true, missed: false, blocked: false, overflow: false, expired: true };
      }
      const tapsLeft = vein.tapsLeft - 1;
      const credited = addDropsCredited(player, megaVeinDrops(player, now));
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
    const applied = applyTapCredited(consumed, rollTap(consumed, this.rng, vein.color, dailyYield(consumed), now));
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

  private pushDrops(drops: TapDrop[]): void {
    this.drops.push(...drops);
    if (this.drops.length > MAX_LOCAL_DROPS) this.drops.splice(0, this.drops.length - MAX_LOCAL_DROPS);
  }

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
}

export const store = new Store();
