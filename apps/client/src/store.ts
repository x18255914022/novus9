import {
  MAX_TAP_BATCH,
  OFFLINE_TAP_BACKLOG,
  applyTap,
  mulberry32,
  rollTap,
  syncPendingDrill,
  type PlayerState,
  type TapDrop
} from '@novus/shared';
import { request } from './api';

type Listener = (player: PlayerState) => void;

/** Сколько последних добытых порций держим для всплывающих надписей. */
const MAX_LOCAL_DROPS = 50;

class Store {
  player: PlayerState | null = null;
  drops: TapDrop[] = [];
  private readonly listeners = new Set<Listener>();
  private readonly rng = mulberry32(Date.now());
  private pendingTaps = 0;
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
    // Сервер отклоняет запрос длиннее MAX_TAP_BATCH, поэтому отправляем не больше одной пачки за раз.
    const taps = Math.min(this.pendingTaps, MAX_TAP_BATCH);
    this.pendingTaps -= taps;
    try {
      const data = await request<{ player: PlayerState; drops: TapDrop[] }>('POST', '/api/mine', { taps });
      this.drops = data.drops;
      this.setPlayer(data.player);
    } catch {
      this.pendingTaps = Math.min(this.pendingTaps + taps, OFFLINE_TAP_BACKLOG);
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
