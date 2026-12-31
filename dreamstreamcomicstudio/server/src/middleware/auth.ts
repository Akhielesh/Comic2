
import { Request, Response, NextFunction } from 'express';
import { supabase } from '../services/supabase.js';
import type {} from '../types/requestUser.js';

/** The token optionalAuth already verified on this same request; it is never kept between requests. */
const verifiedOn = new WeakMap<Request, string>();

export const requireAuth = async (req: Request, res: Response, next: NextFunction) => {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
        res.status(401).json({ error: { message: 'Missing Authorization header' } });
        return;
    }
    // Asked of the auth provider a moment ago, further up this request's own chain.
    if (req.user?.id && verifiedOn.get(req) === token) {
        next();
        return;
    }

    try {
        const user = await resolveAuthUser(token);
        if (!user) {
            // Its own code, so a client can renew its sign-in and ask once more: nothing was done with the request.
            res.status(401).json({ error: { message: 'Invalid or expired token', code: 'AUTH_TOKEN_EXPIRED' } });
            return;
        }

        req.user = {
            id: user.id,
            email: user.email
        };
        next();
    } catch (e: any) {
        // Upstream error detail stays in the server logs — echoing it to the
        // client leaks internal provider/infra information.
        console.error('[auth] provider unavailable:', e?.message || e);
        res.status(503).json({
            error: {
                message: 'Auth provider unavailable',
                code: 'AUTH_PROVIDER_UNAVAILABLE'
            }
        });
        return;
    }
};

export const optionalAuth = async (req: Request, _res: Response, next: NextFunction) => {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
        next();
        return;
    }

    try {
        const user = await resolveAuthUser(token);
        if (user) {
            req.user = {
                id: user.id,
                email: user.email
            };
            verifiedOn.set(req, token);
        }
    } catch {
        // Fail-open by design for optional auth routes; request proceeds as guest.
    }

    next();
};

const extractBearerToken = (authorizationHeader: unknown): string | null => {
    if (typeof authorizationHeader !== 'string') return null;
    const match = authorizationHeader.match(/^Bearer\s+(.+)$/i);
    const token = match?.[1]?.trim();
    return token || null;
};

const resolveAuthUser = async (token: string) => {
    const result = await supabase.auth.getUser(token);
    if (result.error || !result.data.user) return null;
    return result.data.user;
};
