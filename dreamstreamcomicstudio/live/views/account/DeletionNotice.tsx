// An account in its 30 days before deletion can still sign in here (one account for every studio), and signing in alone
// keeps nothing: Keep my account does. The other studios ask with a screen of their own (components/account/
// AccountDeletionGate); here it is a notice, because nothing may cover a stream or a nursery that is running. Read when
// the account is known and at each return to the tab until an answer arrives, never on a timer.
import { useEffect, useState } from 'react';
import { fetchDeletionStatus, keepAccount } from '@/services/accountDeletion';
import { deletionDateLabel, keepAccountCopy, welcomeBackCopy, type DeletionStatus } from '@/shared/accountDeletion';
import { useAccount } from '../../account';
import { Icon } from '../../ui/icons';
import { Btn, type PushToast } from '../../ui/primitives';

export function DeletionNotice({ push }: { push: PushToast }) {
  const account = useAccount();
  const userId = account.status === 'member' || account.status === 'needs_code' ? account.userId : undefined;
  const [status, setStatus] = useState<DeletionStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setStatus(null);
    setFailed(false);
    if (!userId) return;
    let live = true;
    let reading = false;
    const read = () => {
      if (reading || !live || document.visibilityState === 'hidden') return;
      reading = true;
      void fetchDeletionStatus(userId, { fresh: true }).then((answer) => {
        reading = false;
        if (!live || !answer) return;
        document.removeEventListener('visibilitychange', read);
        setStatus(answer);
      });
    };
    document.addEventListener('visibilitychange', read);
    read();
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', read);
    };
  }, [userId]);

  if (!userId || !status || status.state === 'none' || !status.purgeAfter) return null;
  const scheduled = status.state === 'scheduled';
  const copy = welcomeBackCopy(deletionDateLabel(status.purgeAfter), status.state, { keptPrivate: status.keptPrivate });

  const keep = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const kept = await keepAccount(userId);
      setStatus(kept);
      push(`${keepAccountCopy(kept).title}. ${keepAccountCopy(kept).message}`, { icon: 'check', duration: 8000 });
    } catch (err) {
      if ((err as { status?: unknown } | null)?.status === 409) setStatus({ ...status, state: 'purging' });
      else setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page" style={{ paddingBottom: 0 }}>
      <section className="banner warn" aria-labelledby="deletion-notice-title">
        <Icon name="info" size={15} />
        <div>
          <b id="deletion-notice-title">{copy.title}</b>
          <div>{scheduled ? 'Keep it and everything here carries on, and your comics and share links come back. Otherwise it’s deleted for good on that day.' : copy.body}</div>
          {failed && <div role="alert">Couldn’t reach DreamStream just now. Your account is still set to be deleted; try again.</div>}
          {scheduled && (
            <div style={{ marginTop: 8 }}>
              <Btn variant="solid" size="sm" onClick={() => void keep()} disabled={busy}>{busy ? 'Keeping your account…' : 'Keep my account'}</Btn>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
