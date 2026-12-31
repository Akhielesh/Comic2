import { NextFunction, Request, Response } from 'express';
import { parseV6 } from '../ai/tools/safeNet.js';
import { getRateLimitStore } from './rateLimitStore.js';

type RateLimitConfig = {
  maxRequests: number;
  scope: string;
  windowMs: number;
};

/**
 * Whom an address stands for. One line, at home or on a phone, has 2^64 addresses of IPv6 and can use a new one for every
 * request, so those count by the half that belongs to the line.
 */
export const requesterLine = (ip: string | undefined): string => {
  if (!ip?.includes(':')) return ip || 'unknown';
  const groups = parseV6(ip);
  if (!groups) return ip;
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) return [groups[6] >> 8, groups[6] & 255, groups[7] >> 8, groups[7] & 255].join('.');
  return `${groups.slice(0, 4).map((g) => g.toString(16)).join(':')}::/64`;
};

export const resolveRequesterKey = (req: Request) => {
  if (req.user?.id) {
    return `user:${req.user.id}`;
  }
  return `ip:${requesterLine(req.ip)}`;
};

/** How long to wait, for a person: whole seconds, minutes or hours. */
const waitFor = (seconds: number): string => {
  const [n, unit] = seconds < 90 ? [seconds, 'second'] : seconds < 5400 ? [Math.ceil(seconds / 60), 'minute'] : [Math.ceil(seconds / 3600), 'hour'];
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
};

const clampToPositive = (value: number) => Math.max(0, value);

// F2: counts live in a shared store (Redis when REDIS_URL is set, else in-memory — identical to
// the original behavior). This makes limits hold across instances instead of being per-process.
export const createRateLimit = ({ scope, windowMs, maxRequests }: RateLimitConfig) =>
  async (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const bucketKey = `${scope}:${resolveRequesterKey(req)}`;

    let count: number;
    let resetAt: number;
    try {
      const hit = await getRateLimitStore().hit(bucketKey, windowMs, maxRequests);
      count = hit.count;
      resetAt = hit.resetAt;
    } catch {
      // Fail open: a rate-limit store hiccup must never block legitimate traffic.
      next();
      return;
    }

    const remaining = clampToPositive(maxRequests - count);
    const retryAfterMs = clampToPositive(resetAt - now);
    const retryAfterSeconds = Math.max(1, Math.ceil(retryAfterMs / 1000));

    res.setHeader('X-RateLimit-Limit', String(maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.floor(resetAt / 1000)));
    res.setHeader('RateLimit-Policy', `${scope};w=${Math.floor(windowMs / 1000)};q=${maxRequests}`);

    if (count <= maxRequests) {
      next();
      return;
    }

    res.setHeader('Retry-After', String(retryAfterSeconds));
    res.status(429).json({
      error: {
        message: `Many requests in a short time. You can go on in ${waitFor(retryAfterSeconds)}.`,
        code: 'RATE_LIMITED',
        requestId: req.requestId,
        details: {
          scope,
          limit: maxRequests,
          windowMs,
          retryAfterMs,
          keyType: req.user?.id ? 'user' : 'ip'
        }
      }
    });
  };

type RateLimit = ReturnType<typeof createRateLimit>;

/**
 * One limit for some paths of a router, another for the rest. What a chat asks for by itself around an answer (a title,
 * the next questions, what to remember) is limited too, but does not use up the person's own requests: one question
 * used to count four times.
 */
export const limitByPath = (paths: readonly string[], limit: RateLimit, rest: RateLimit): RateLimit => {
  const own = new Set(paths);
  return (req, res, next) => (own.has(req.path) ? limit : rest)(req, res, next);
};
