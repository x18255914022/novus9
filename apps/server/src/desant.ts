import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Enhancer, FactionId } from '@novus/shared';

export interface DesantPayload {
  v: 1;
  player: string;
  faction: FactionId;
  place: number;
  multiplier: number;
  seasonScore: number;
  contribution: number;
  weapons: string[];
  drill: number;
  enhancers: Enhancer[];
  /** Номер сезона — время первой ЧВ сезона в миллисекундах. */
  season: number;
  /** true, если сезон завершён и жетон финальный. */
  final: boolean;
  issuedAt: number;
}

export interface DesantPlayer {
  id: string;
  faction: FactionId;
  drill: number;
  contribution: number;
  weapons: string[];
  enhancers: Enhancer[];
}

export interface DesantSeason {
  id: number;
  final: boolean;
}

export function makeDesantToken(
  player: DesantPlayer,
  rank: { place: number; multiplier: number; score: number },
  season: DesantSeason,
  secret: string,
  now: number
): string {
  const payload: DesantPayload = {
    v: 1,
    player: player.id,
    faction: player.faction,
    place: rank.place,
    multiplier: rank.multiplier,
    seasonScore: rank.score,
    contribution: player.contribution,
    weapons: player.weapons,
    drill: player.drill,
    enhancers: player.enhancers,
    season: season.id,
    final: season.final,
    issuedAt: now
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${signature}`;
}

export function verifyDesantToken(token: string, secret: string): DesantPayload | null {
  const [body, signature] = token.split('.');
  if (!body || !signature) return null;
  const expected = createHmac('sha256', secret).update(body).digest('base64url');
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  // Подпись верна, но тело может быть чем угодно: битый JSON — это недействительный жетон, а не сбой.
  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as DesantPayload;
  } catch {
    return null;
  }
}
