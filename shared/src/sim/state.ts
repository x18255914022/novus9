import type { FactionId, PlayerState } from '../types';
import { STARTING_ENERGY } from '../config';
import { asteroidSeed } from '../asteroid';
import { createDailyState } from './daily';
import { startingVeins } from './veins';

export function createPlayerState(id: string, name: string, faction: FactionId, now: number): PlayerState {
  return {
    id,
    name,
    faction,
    drill: 0,
    pendingDrill: 0,
    mined: {},
    stock: {},
    energy: STARTING_ENERGY,
    energyAt: now,
    autoTapAt: now,
    lastCommandAt: now,
    structures: { storage: 1, reactor: 1, comm: 1, teleport: 1 },
    processor: { auto: 1, smelt: 1 },
    buildReadyAt: {},
    drillReadyAt: 0,
    autoProcess: null,
    autoProcessAt: now,
    daily: createDailyState(now, 0),
    radar: 1,
    enhancers: [],
    commands: [],
    contribution: 0,
    processed: 0,
    deposited: 0,
    weapons: [],
    autoTap: true,
    autoScan: true,
    veins: startingVeins(asteroidSeed(id)),
    megaVein: null
  };
}
