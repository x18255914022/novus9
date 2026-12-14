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
