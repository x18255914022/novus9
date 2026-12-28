import { STARTING_VEIN_COUNT } from '../config';
import { ASTEROID_MAP } from './map';
import type { AsteroidShape } from './types';

export type { AsteroidCrater, AsteroidNode, AsteroidRegion, AsteroidShape } from './types';

/**
 * Сид астероида игрока.
 *
 * FNV-1a, как в baseScene.ts: хэш без состояния, только от строки id. Тело
 * голограммы одно на всех, поэтому сид больше не меняет форму, но остаётся
 * частью контракта: он передаётся в asteroidShape и хранится в состоянии.
 */
export function asteroidSeed(playerId: string): number {
  let hash = 2166136261;
  for (let i = 0; i < playerId.length; i++) {
    hash ^= playerId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Форма астероида.
 *
 * Тело — изображение голограммы, поэтому форма одна для всех игроков: контур,
 * кратеры-месторождения и их области берутся из карты разметки (map.ts).
 * Рельеф не подмешивается: свет и объём уже нарисованы на изображении.
 */
export function asteroidShape(seed: number): AsteroidShape {
  return {
    seed,
    outline: ASTEROID_MAP.outline,
    craters: ASTEROID_MAP.craters,
    nodes: ASTEROID_MAP.nodes,
    regions: ASTEROID_MAP.regions,
    heightAt: () => 0
  };
}

/** Сколько узлов (мест для жил) на астероиде. */
export function asteroidNodeCount(seed: number): number {
  return asteroidShape(seed).nodes.length;
}

/**
 * Стартовые узлы: индексы первых узлов карты.
 *
 * Порядок мест один на всех, поэтому стартовые жилы стоят в кратерах topBig
 * и upperLeft у каждого игрока.
 */
export function asteroidStartingNodes(seed: number): number[] {
  const nodes = asteroidShape(seed).nodes;
  const count = Math.min(STARTING_VEIN_COUNT, nodes.length);
  return Array.from({ length: count }, (_, index) => index);
}
