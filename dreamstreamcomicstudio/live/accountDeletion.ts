// Delete my account, as Stream Studio reads it (docs/features/account-deletion.md): the status, and Keep my account.
// The comic app's own client (services/accountDeletion) is not used here: it carries the model providers with it, which
// this page neither loads nor may reach (functions/_middleware.ts).
import { buildApiUrl } from '@/services/clientConfig';
import { parseDeletionStatus, type DeletionStatus } from '@/shared/accountDeletion';
import { accessToken } from './account';

/** The account a session token is for. */
function subject(token: string): string | undefined {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as { sub?: unknown };
    return typeof payload.sub === 'string' ? payload.sub : undefined;
  } catch {
    return undefined;
  }
}

/** Asks as `accountId` only: another tab may have signed somebody else in since. */
async function ask(accountId: string, path: string, method: 'GET' | 'POST'): Promise<unknown> {
  const token = await accessToken();
  if (!token || subject(token) !== accountId) throw new Error('Not signed in to this account');
  const res = await fetch(buildApiUrl(path), {
    method,
    headers: { authorization: `Bearer ${token}`, ...(method === 'POST' ? { 'content-type': 'application/json' } : {}) },
    ...(method === 'POST' ? { body: '{}' } : {}),
  });
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
  return res.json();
}

/** Null when there is no answer: the notice asks again at the next return to the tab. */
export const readDeletionStatus = (accountId: string): Promise<DeletionStatus | null> =>
  ask(accountId, '/api/account/deletion', 'GET').then(parseDeletionStatus, () => null);

/** The comics, share links and Library listings come back. Rejects with `status` 409 once the deletion has begun. */
export const keepAccount = async (accountId: string): Promise<DeletionStatus> =>
  parseDeletionStatus(await ask(accountId, '/api/account/deletion/cancel', 'POST')) ?? { available: true, state: 'none' };
