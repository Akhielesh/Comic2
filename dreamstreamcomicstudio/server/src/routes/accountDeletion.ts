// Delete my account (docs/features/account-deletion.md). Mounted at /api/account/deletion after requireAuth, so every
// route acts on the signed-in account only; the iOS app calls the same three (docs/ios/README.md § 2).
//
//   GET  /api/account/deletion[?details=1]  → DeletionStatus (`available: false` until the SQL is applied)
//   POST /api/account/deletion {confirm}    → DeletionStatus (scheduled); the typed word is checked here too
//   POST /api/account/deletion/cancel       → { available, state: 'none' } — Keep my account
//
// A per-account limiter sits on top of the account group's for the two POSTs: deleting is never something to repeat
// quickly. The status read stays under the group's limiter only: the welcome-back screen reads it at sign-in, and
// again on each return until it gets an answer, and the deletion limiter must never be what keeps that screen away.

import { Router, type RequestHandler } from 'express';
import { isDeletionConfirmed } from '../../../shared/accountDeletion.js';
import { createRateLimit } from '../middleware/rateLimit.js';
import { logger } from '../lib/logger.js';
import {
  cancelDeletion,
  defaultDeps,
  DeletionConflict,
  DeletionUnavailable,
  deletionStatus,
  requestDeletion,
  type DeletionDeps
} from '../services/accountDeletion.js';

const bearer = (header: unknown): string | undefined => {
  if (typeof header !== 'string') return undefined;
  const token = header.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  return token || undefined;
};

const UNAVAILABLE = { message: 'Deleting an account isn’t available yet. Contact support and we’ll do it for you.', code: 'NOT_AVAILABLE' };

export function createAccountDeletionRouter(opts: { deps?: () => DeletionDeps; limiter?: RequestHandler } = {}): Router {
  const deps = opts.deps ?? defaultDeps;
  const router = Router();
  const changes = opts.limiter ?? createRateLimit({ scope: 'account-deletion', windowMs: 10 * 60_000, maxRequests: 20 });

  router.get('/', async (req, res) => {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: { message: 'User not authenticated' } });
    try {
      res.set('Cache-Control', 'no-store');
      res.json(await deletionStatus(userId, { details: req.query.details === '1' }, deps()));
    } catch (err) {
      logger.warn('account_deletion_status_failed', { message: (err as Error)?.message });
      res.status(503).json({ error: { message: 'Couldn’t check your account right now. Try again shortly.', code: 'UNAVAILABLE' } });
    }
  });

  router.post('/', changes, async (req, res) => {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: { message: 'User not authenticated' } });
    if (!isDeletionConfirmed(req.body?.confirm)) {
      return res.status(400).json({ error: { message: 'Type DELETE to confirm.', code: 'CONFIRM_REQUIRED' } });
    }
    try {
      const status = await requestDeletion({ userId, email: req.user?.email, jwt: bearer(req.headers.authorization) }, deps());
      res.json(status);
    } catch (err) {
      if (err instanceof DeletionUnavailable) return res.status(503).json({ error: UNAVAILABLE });
      logger.warn('account_deletion_request_failed', { message: (err as Error)?.message });
      res.status(503).json({ error: { message: 'Your account wasn’t deleted: we couldn’t reach it. Try again shortly.', code: 'UNAVAILABLE' } });
    }
  });

  router.post('/cancel', changes, async (req, res) => {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: { message: 'User not authenticated' } });
    try {
      res.json(await cancelDeletion(userId, deps()));
    } catch (err) {
      if (err instanceof DeletionConflict) {
        return res.status(409).json({ error: { message: 'The 30 days have passed and your account is already being deleted.', code: 'PURGING' } });
      }
      if (err instanceof DeletionUnavailable) return res.status(503).json({ error: UNAVAILABLE });
      logger.warn('account_deletion_cancel_failed', { message: (err as Error)?.message });
      res.status(503).json({ error: { message: 'Couldn’t reach your account just now. Try again.', code: 'UNAVAILABLE' } });
    }
  });

  return router;
}

export const accountDeletionRouter = createAccountDeletionRouter();
