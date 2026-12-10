// Delete my account, the web app's side (docs/features/account-deletion.md): one status read per account per page
// load, shared by Settings and the welcome-back screen, and the two actions. Never on a timer: the status is read when
// a signed-in page opens and when Settings shows the row, so the backend stays sleepable. A failed read is quiet (no
// banner): the row simply isn't offered and no screen appears.
import { get, post } from './apiClient';
import { parseDeletionStatus, type DeletionStatus } from '../shared/accountDeletion';

const byAccount = new Map<string, Promise<DeletionStatus | null>>();

/** The account's deletion status, read once per page load (a failure is forgotten, so the next look tries again). */
export function fetchDeletionStatus(accountId: string, opts: { details?: boolean; fresh?: boolean } = {}): Promise<DeletionStatus | null> {
  const key = `${accountId}${opts.details ? ':details' : ''}`;
  const hit = !opts.fresh && byAccount.get(key);
  if (hit) return hit;
  const promise = get<unknown>(`/api/account/deletion${opts.details ? '?details=1' : ''}`, { expectedAccountId: accountId })
    .then((raw) => parseDeletionStatus(raw))
    .catch(() => {
      byAccount.delete(key);
      return null;
    });
  byAccount.set(key, promise);
  return promise;
}

const remember = (accountId: string, status: DeletionStatus) => {
  // Both cached reads now say the same thing (Settings asks with details, the app shell without).
  byAccount.set(accountId, Promise.resolve(status));
  byAccount.delete(`${accountId}:details`);
};

/** Ask for the account to be deleted. The typed word goes along: the server checks it too. */
export async function requestAccountDeletion(accountId: string, confirm: string): Promise<DeletionStatus> {
  const raw = await post<{ confirm: string }, unknown>('/api/account/deletion', { confirm }, { expectedAccountId: accountId });
  const status = parseDeletionStatus(raw);
  if (!status) throw new Error('Unexpected answer');
  remember(accountId, status);
  return status;
}

/** Keep my account: everything comes back as it was. */
export async function keepAccount(accountId: string): Promise<DeletionStatus> {
  const raw = await post<Record<string, never>, unknown>('/api/account/deletion/cancel', {}, { expectedAccountId: accountId });
  const status = parseDeletionStatus(raw) ?? { available: true, state: 'none' };
  remember(accountId, status);
  return status;
}

/** Tests only. */
export const __resetDeletionStatusForTests = (): void => byAccount.clear();
