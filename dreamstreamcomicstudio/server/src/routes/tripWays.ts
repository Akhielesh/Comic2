// POST /api/chat/trip-ways: the figures of a trip board that only a map service may tell, for the journeys somebody has
// on screen, and the way from the airport at the hour they land. The page asks once for each journey in a visit and keeps
// the answer in memory; nothing is stored here either.
import { Router } from 'express';
import { isClock } from '../../../shared/trip/landing.js';
import { MOST_LEGS, type LentAsk, type LentLeg } from '../../../shared/trip/lent.js';
import { firstWhen } from '../../../shared/trip/when.js';
import { sanitizeTripContext } from '../ai/trip/tripContext.js';
import { waysAgain, waysOpen } from '../ai/trip/waysAgain.js';
import { createRateLimit } from '../middleware/rateLimit.js';

/** One question is for the few journeys on screen and may ask the map service twice for each. Its allowance is one for the whole app. */
export const TRIP_WAYS_LIMITS = [
  { scope: 'trip_ways', windowMs: 60_000, maxRequests: 12 },
  { scope: 'trip_ways_day', windowMs: 24 * 60 * 60_000, maxRequests: 40 }
] as const;

const KEY = /^ground-[\p{L}\p{N}-]{1,120}$/u;
/** A journey is a key, or a key with the hour they land. */
const asksOf = (raw: unknown): LentAsk[] =>
  Array.isArray(raw)
    ? raw
        .map((r): LentAsk | null => {
          const { key, at, figures } = (typeof r === 'string' ? { key: r } : r ?? {}) as Record<string, unknown>;
          return typeof key === 'string' && KEY.test(key) ? { key, ...(isClock(at) ? { at } : {}), ...(figures === false ? { figures: false as const } : {}) } : null;
        })
        .filter((a): a is LentAsk => !!a)
        .slice(0, MOST_LEGS)
    : [];

export const tripWaysRouter = Router();
tripWaysRouter.post('/', ...TRIP_WAYS_LIMITS.map((limit) => createRateLimit(limit)), async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as { trip?: unknown; legs?: unknown };
    const trip = sanitizeTripContext(body.trip);
    const asks = asksOf(body.legs);
    if (!trip || !asks.length) return res.status(400).json({ error: { message: 'There is no journey to look at.', code: 'NO_JOURNEY' } });
    if (!waysOpen()) return res.status(503).json({ error: { message: 'Travel times cannot be looked up again just now. The links on the board open each journey, or try again later.', code: 'WAYS_BUSY' } });
    const legs: LentLeg[] = await waysAgain(trip.brief, trip.when ?? firstWhen(trip.brief), asks, new Date().toISOString().slice(0, 10));
    res.json({ legs });
  } catch (err) {
    next(err);
  }
});
