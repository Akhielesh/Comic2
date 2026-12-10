// Signing back in during the 30 days (owner decision 29; docs/features/account-deletion.md): before anything else, the
// person sees "Your account is set to be deleted on <date>" with Keep my account (comics, links and listings come back) and
// Continue deleting (signed out again, nothing changes). It cannot be dismissed: the app behind it is the account that
// is being deleted, so the choice comes first. Once the permanent deletion has begun it says so, with Sign out.
//
// Loaded lazily by App for a signed-in person, and mounted afresh at every sign-in (App renders it only while signed in,
// keyed by the account). Each mount reads the status fresh, never from what this page load cached: the account may have
// been deleted from another tab, the iOS app or another device since, and signing back in here must still show the
// choice. One read per sign-in, never on a timer. A failed read shows nothing: a sleeping backend or a dropped
// connection is never an error here.
import React, { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { ApiError } from '../../services/apiClient';
import { fetchDeletionStatus, keepAccount } from '../../services/accountDeletion';
import { deletionDateLabel, keepAccountCopy, welcomeBackCopy, type DeletionStatus } from '../../shared/accountDeletion';
import { cn } from '../../lib/utils';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, toast } from '../ds';
import { RADIUS_CONTROL, STATUS_SURFACE, TONE_TEXT } from '../chat/studioDesign';

export interface AccountDeletionGateProps {
  /** Tests: a status instead of the read. */
  initialStatus?: DeletionStatus | null;
}

export default function AccountDeletionGate({ initialStatus }: AccountDeletionGateProps) {
  const { user, signOutAll } = useAuth();
  const [status, setStatus] = useState<DeletionStatus | null>(initialStatus ?? null);
  const [busy, setBusy] = useState<'keep' | 'leave' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user || initialStatus !== undefined) return;
    let live = true;
    void fetchDeletionStatus(user.id, { fresh: true }).then((s) => live && setStatus(s));
    return () => {
      live = false;
    };
  }, [user?.id, initialStatus]);

  if (!user || !status || status.state === 'none' || !status.purgeAfter) return null;
  const date = deletionDateLabel(status.purgeAfter);
  const copy = welcomeBackCopy(date, status.state, { keptPrivate: status.keptPrivate });
  const scheduled = status.state === 'scheduled';

  const keep = async () => {
    setBusy('keep');
    setError(null);
    try {
      const kept = await keepAccount(user.id);
      setStatus(kept);
      toast(keepAccountCopy(kept));
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setStatus({ ...status, state: 'purging' });
      } else {
        setError('Couldn’t reach DreamStream just now. Your account is still set to be deleted; try Keep my account again.');
      }
    } finally {
      setBusy(null);
    }
  };

  const leave = async () => {
    setBusy('leave');
    await signOutAll();
  };

  return (
    // Controlled and never closed from inside: Esc, the scrim and the back gesture leave the choice on screen.
    <Dialog open onOpenChange={() => undefined}>
      <DialogContent
        size="sm"
        hideClose
        onEscapeKeyDown={(e) => e.preventDefault()}
        onPointerDownOutside={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.body}</DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className={cn('flex items-start gap-2 border px-3 py-2 text-[length:var(--ds-text-base)] leading-6 text-[var(--ds-ink)]', RADIUS_CONTROL, STATUS_SURFACE.error)}>
            <AlertTriangle size={16} className={cn('mt-1 shrink-0', TONE_TEXT.danger)} aria-hidden="true" />
            <span>{error}</span>
          </p>
        )}
        <DialogFooter>
          {scheduled ? (
            <>
              <Button variant="outline" onClick={() => void leave()} disabled={busy !== null}>
                {busy === 'leave' ? 'Signing out…' : 'Continue deleting'}
              </Button>
              <Button onClick={() => void keep()} disabled={busy !== null} autoFocus>
                {busy === 'keep' ? 'Keeping your account…' : 'Keep my account'}
              </Button>
            </>
          ) : (
            <Button onClick={() => void leave()} disabled={busy !== null} autoFocus>
              {busy === 'leave' ? 'Signing out…' : 'Sign out'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
