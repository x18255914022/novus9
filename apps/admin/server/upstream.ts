import type { AdminConfig } from './config';

export interface AdminPlayerRow {
  id: string;
  name: string;
  platform: string;
  faction: string;
  createdAt: number;
  lastActiveAt: number;
  drill: number;
  pendingDrill: number;
  radar: number;
  processorAuto: number;
  processorSmelt: number;
  storage: number;
  reactor: number;
  comm: number;
  teleport: number;
  totalMined: number;
  totalStock: number;
  rareMined: number;
  minedByLevel: Record<string, number>;
  stockByLevel: Record<string, number>;
  processed: number;
  deposited: number;
  contribution: number;
  dailyStreak: number;
  dailyDay: number;
  dailyTaps: number;
  dailyMined: number;
  dailyProcessed: number;
  dailyDeposited: number;
  dailyCommands: number;
  enhancerCount: number;
  enhancerPower: number;
  weapons: string[];
  logins30d: number;
}

export interface SnapshotResponse {
  serverTime: number;
  since: number | null;
  total: number;
  players: AdminPlayerRow[];
}

export interface GameResponse {
  serverTime: number;
  season: { state: string; startedAt: number | null; endedAt: number | null };
  ranking: { faction: string; place: number; score: number; multiplier: number }[];
  factions: { id: string; pot: number; seasonScore: number; drill5Count: number; scoreReachedAt: number }[];
  chipwars: { ranAt: number }[];
  constants: {
    factionNames: Record<string, string>;
    quotaByLevel: Record<string, Record<string, number>>;
    maxDrillLevel: number;
  };
}

export class GameApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = 'GameApiError';
  }
}

export interface Upstream {
  game(): Promise<GameResponse>;
  /**
   * Снимок игроков окна (since, until]; limit и offset нужны, чтобы забрать всех
   * изменённых постранично. Окно фиксировано на весь обход страниц.
   */
  snapshot(since: number | null, until: number, limit?: number, offset?: number): Promise<SnapshotResponse>;
}

/** Клиент read-only админ-API игрового сервера. Токен живёт только на сервере дашборда. */
export function createUpstream(config: AdminConfig): Upstream {
  const headers = { Authorization: `Bearer ${config.adminToken}` };
  async function getJson<T>(path: string): Promise<T> {
    const response = await fetch(`${config.gameApiUrl}${path}`, { headers });
    if (!response.ok) {
      throw new GameApiError(response.status, await response.text());
    }
    return (await response.json()) as T;
  }
  return {
    game: () => getJson<GameResponse>('/api/admin/game'),
    snapshot: (since: number | null, until: number, limit = 5000, offset = 0) => {
      const params = new URLSearchParams({ limit: String(limit), offset: String(offset), until: String(until) });
      if (since !== null) params.set('since', String(since));
      return getJson<SnapshotResponse>(`/api/admin/snapshot?${params.toString()}`);
    }
  };
}
