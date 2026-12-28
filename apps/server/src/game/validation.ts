import { MAX_TAP_BATCH } from '@novus/shared';
import type { AuthPayload } from '../auth';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export const MAX_NAME_LENGTH = 64;
export const MAX_DEV_UID_LENGTH = 128;

export type ParsedAuth =
  | { ok: true; payload: AuthPayload }
  | { ok: false };

/**
 * Валидация тела /api/auth на границе HTTP: только строки ожидаемых типов.
 * Мусор (массив в vkParams/initData, число в name и т.п.) даёт { ok: false } → 400
 * вместо падения new URLSearchParams или name.trim() с 500.
 */
export function parseAuthPayload(raw: unknown): ParsedAuth {
  if (!isRecord(raw)) return { ok: false };
  const platform = raw.platform;
  if (platform !== 'tg' && platform !== 'vk' && platform !== 'dev') return { ok: false };

  let initData: string | undefined;
  if (raw.initData !== undefined) {
    if (typeof raw.initData !== 'string') return { ok: false };
    initData = raw.initData;
  }
  let vkParams: string | undefined;
  if (raw.vkParams !== undefined) {
    if (typeof raw.vkParams !== 'string') return { ok: false };
    vkParams = raw.vkParams;
  }
  let devUid: string | undefined;
  if (raw.devUid !== undefined) {
    if (typeof raw.devUid !== 'string') return { ok: false };
    if (raw.devUid.length > MAX_DEV_UID_LENGTH) return { ok: false };
    devUid = raw.devUid;
  }
  let name: string | undefined;
  if (raw.name !== undefined) {
    if (typeof raw.name !== 'string') return { ok: false };
    name = raw.name.slice(0, MAX_NAME_LENGTH);
  }
  let faction: AuthPayload['faction'];
  if (raw.faction !== undefined) {
    if (typeof raw.faction !== 'string') return { ok: false };
    faction = raw.faction as AuthPayload['faction'];
  }
  return { ok: true, payload: { platform, initData, vkParams, devUid, name, faction } };
}

export interface ParsedMineInput {
  taps: number;
  megaHits: number;
  /** Заявленные клиентом тапы по жилам; null — старый клиент без veinTaps. */
  claims: { spot: number; left: number }[] | null;
}

export type ParsedMine = { ok: true; input: ParsedMineInput } | { ok: false };

/**
 * Разбор и проверка пачки тапов POST /api/mine 1:1 с прежним кодом маршрута:
 * taps — целое 1..MAX_TAP_BATCH, megaHits — целое 0..taps, veinTaps — спот в
 * пределах узлов астероида, count > 0, сумма тапов по жилам и мега-жиле = taps.
 */
export function parseMineInput(raw: unknown, nodeCount: number): ParsedMine {
  if (!isRecord(raw)) return { ok: false };
  const taps = raw.taps;
  if (typeof taps !== 'number' || !Number.isInteger(taps) || taps <= 0 || taps > MAX_TAP_BATCH) return { ok: false };
  const requested = taps;

  let claimedMega = 0;
  const rawMega = raw.megaHits;
  if (rawMega !== undefined) {
    if (typeof rawMega !== 'number' || !Number.isInteger(rawMega) || rawMega < 0 || rawMega > requested) return { ok: false };
    claimedMega = rawMega;
  }

  let claims: { spot: number; left: number }[] | null = null;
  const rawVeinTaps = raw.veinTaps;
  if (rawVeinTaps !== undefined) {
    if (!Array.isArray(rawVeinTaps) || rawVeinTaps.length > requested) return { ok: false };
    let claimed = 0;
    const parsed: { spot: number; left: number }[] = [];
    for (const item of rawVeinTaps) {
      const spot = (item as { spot?: unknown } | null)?.spot;
      const count = (item as { count?: unknown } | null)?.count;
      if (typeof spot !== 'number' || !Number.isInteger(spot) || spot < 0 || spot >= nodeCount) return { ok: false };
      if (typeof count !== 'number' || !Number.isInteger(count) || count <= 0) return { ok: false };
      claimed += count;
      parsed.push({ spot, left: count });
    }
    // Каждый тап пачки — либо удар по мега-жиле, либо тап по конкретной жиле.
    if (claimed + claimedMega !== requested) return { ok: false };
    claims = parsed;
  }

  return { ok: true, input: { taps: requested, megaHits: claimedMega, claims } };
}
