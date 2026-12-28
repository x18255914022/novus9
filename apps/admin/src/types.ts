export interface SyncStateResponse {
  lastSyncAt: number;
  lastFullSyncAt: number;
  lastError: string | null;
  lastErrorAt: number;
  players: number;
  historySince: number | null;
}

export interface GameStateResponse {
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

export interface StatusResponse {
  sync: SyncStateResponse;
  historyDays: number;
  estimated: boolean;
  segments: Record<string, number>;
  game: GameStateResponse | null;
}

export interface FactionSummary {
  faction: string;
  name: string;
  players: number;
  active1d: number;
  active7d: number;
  mined: number;
  deposited: number;
  contribution: number;
  pot: number;
  seasonScore: number;
  drill5: number;
  place: number | null;
  multiplier: number;
  drillDistribution: { drill: number; count: number }[];
}

export interface OverviewResponse {
  kpi: {
    playersTotal: number;
    active1d: number;
    active7d: number;
    newToday: number;
    dormant7d: number;
    dormant30d: number;
    highRisk: number;
  };
  series: {
    day: number;
    date: string;
    active: number;
    new: number;
    mined: number;
    deposited: number;
    contribution: number;
    playersTotal: number;
  }[];
  drillDistribution: { drill: number; count: number }[];
  funnel: { step: string; count: number }[];
  factions: FactionSummary[];
}

export interface FactionsResponse {
  factions: FactionSummary[];
}

export interface FactionDetailResponse extends FactionSummary {
  topPlayers: {
    id: string;
    name: string;
    contribution: number;
    deposited: number;
    drill: number;
    segment: string;
  }[];
  potTimeline: { day: number; date: string; pot: number; seasonScore: number }[];
}

export interface PlayerRowResponse {
  id: string;
  name: string;
  platform: string;
  faction: string;
  createdAt: number;
  lastActiveAt: number;
  drill: number;
  radar: number;
  totalMined: number;
  totalStock: number;
  rareMined: number;
  processed: number;
  deposited: number;
  contribution: number;
  dailyStreak: number;
  ageDays: number;
  daysSinceLastSeen: number;
  activeDays30: number;
  drillPerDay: number;
  minedPerDay: number;
  depositedPerDay: number;
  progressIndex: number;
  churnRisk: number;
  segment: string;
  estimated: boolean;
}

export interface PlayersResponse {
  rows: PlayerRowResponse[];
  total: number;
  page: number;
  pageSize: number;
  segments: Record<string, number>;
  historyDays: number;
  estimated: boolean;
}

export interface PlayerDetailResponse {
  player: PlayerRowResponse & {
    pendingDrill: number;
    storage: number;
    reactor: number;
    comm: number;
    teleport: number;
    processorAuto: number;
    processorSmelt: number;
    dailyTaps: number;
    dailyMined: number;
    dailyProcessed: number;
    dailyDeposited: number;
    logins30d: number;
    minedByLevel: Record<string, number>;
    stockByLevel: Record<string, number>;
    weapons: string[];
    enhancerCount: number;
    enhancerPower: number;
  };
  daily: { day: number; date: string; drill: number; mined: number; deposited: number; active: boolean }[];
  faction: { faction: string; name: string; pot: number; seasonScore: number } | null;
}

export interface SegmentsResponse {
  segments: { id: string; label: string; count: number }[];
}
