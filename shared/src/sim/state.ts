import type { FactionId, PlayerState } from '../types';

export function createPlayerState(id: string, name: string, faction: FactionId, now: number): PlayerState {
  return {
    id,
    name,
    faction,
    drill: 0,
    pendingDrill: 0,
    mined: {},
    stock: {},
    energy: 0,
    energyAt: now,
    autoTapAt: now,
    lastCommandAt: now,
    structures: { storage: 1, reactor: 1, comm: 1, teleport: 1 },
    enhancers: [],
    commands: [],
    contribution: 0,
    processed: 0,
    deposited: 0,
    weapons: [],
    autoTap: true
  };
}
