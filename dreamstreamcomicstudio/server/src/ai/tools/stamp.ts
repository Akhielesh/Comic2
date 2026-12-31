// The "where from, how fresh" line of a market figure. One place decides what counts as live, late or closed, so no
// card can call an old price live.

import type { DataStamp, MarketState } from '../../../../apiTypes.js';

export { stampTogether } from '../../../../shared/dataStamp.js';

/** Younger than this, a price is called live; older while the market is open, it is late and says by how much. */
export const LIVE_WITHIN_MS = 2 * 60_000;

/**
 * A stamp for a price set at `at`. With an open market (or a market that never closes) the age decides between live and
 * delayed; with a closed one it is the last price of the session.
 */
export const stampAt = (
  p: { source: string; url?: string; at?: string; note?: string; market?: MarketState },
  now = Date.now()
): DataStamp => {
  const { source, url, at, note, market } = p;
  const base: DataStamp = { source, ...(url ? { url } : {}), ...(at ? { at } : {}), ...(note ? { note } : {}) };
  if (!at) return base;
  if (/^\d{4}-\d{2}-\d{2}$/.test(at)) return { ...base, timing: 'daily' };
  const age = now - Date.parse(at);
  if (!Number.isFinite(age)) return { source, ...(url ? { url } : {}), ...(note ? { note } : {}) };
  if (market && market !== 'open') return { ...base, timing: 'close' };
  if (age < LIVE_WITHIN_MS) return { ...base, timing: 'live' };
  // Nobody said the market is shut, and the last trade is hours old: it is a last price, not a slow one.
  if (!market && age > 60 * 60_000) return { ...base, timing: 'close' };
  return { ...base, timing: 'delayed', delayMin: Math.max(1, Math.round(age / 60_000)) };
};

/** The same figure when no source answered and this one was read earlier. */
export const keptStamp = (stamp: DataStamp): DataStamp => {
  const { delayMin: _late, ...rest } = stamp;
  return { ...rest, timing: 'kept' };
};

/** "2026-12-30 14:05 UTC" or the day: what the model reads and may repeat. */
export const stampWhen = (at: string | undefined): string => {
  if (!at) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(at)) return at;
  const t = Date.parse(at);
  return Number.isFinite(t) ? `${new Date(t).toISOString().slice(0, 16).replace('T', ' ')} UTC` : '';
};

/** The stamp in words, for the tool's text: "Source: Yahoo Finance, price from 2026-12-30 14:05 UTC, market open, 15 minutes behind." */
export const stampText = (stamp: DataStamp | undefined): string => {
  if (!stamp) return '';
  const when = stampWhen(stamp.at);
  const how =
    stamp.timing === 'live'
      ? 'live'
      : stamp.timing === 'delayed'
        ? `${stamp.delayMin} minutes behind the market`
        : stamp.timing === 'close'
          ? 'the last price, the market is closed'
          : stamp.timing === 'daily'
            ? 'published once a day'
            : stamp.timing === 'kept'
              ? 'no source answers right now, so this is the last figure read; say its time and that it may have moved'
              : '';
  return `Source: ${stamp.source}${when ? `, from ${when}` : ''}${how ? ` (${how})` : ''}${stamp.note ? `. ${stamp.note}` : ''}.`;
};
