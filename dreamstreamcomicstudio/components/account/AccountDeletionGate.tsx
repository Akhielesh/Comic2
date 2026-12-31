// Signing back in during the 30 days (owner decision 29; docs/features/account-deletion.md): before anything else, the
// person sees "Your account is set to be deleted on <date>" with Keep my account (comics, links and listings come back) and
// Continue deleting (signed out again, nothing changes). It cannot be dismissed: the app behind it is the account that
// is being deleted, so the choice comes first. Once the permanent deletion has begun it says so, with Sign out.
//
// Loaded lazily by App for a signed-in person, and mounted afresh at every sign-in (App renders it only while signed in,
// keyed by the account). Each mount reads the status fresh, never from what this page load cached: the account may have
// been deleted from another tab, the iOS app or another device since, and signing back in here must still show the
// choice. A failed read shows nothing (a sleeping backend or a dropped connection is never an error here), but it is
// still owed: this screen is the one thing that tells a person their account is going, so the read is tried again at
// the next moment the person does something (the tab or app shown again, the window focused, the connection back, a
// move to another view) until an answer arrives. Never on a timer; once answered, it listens no more.
//
// Inside an iOS app that owns the account (bridge v2 `embedded`; services/appBridge appOwnsAccount), Continue deleting
// and Sign out open the app's own Account sheet (`nav.account`), where signing out lives; if the app cannot, they sign
// out here as before. Keep my account is the web's own call and stays.
import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { ApiError } from '../../services/apiClient';
import { fetchDeletionStatus, keepAccount } from '../../services/accountDeletion';
import { inAppWebView, noteAppSignOut } from '../../services/appHost';
import { openAppAccount, useAppOwnsAccount } from '../../services/appBridge';
import { oweErase } from '../../services/deviceData/personal';
import { deletionDateLabel, keepAccountCopy, welcomeBackCopy, type DeletionStatus } from '../../shared/accountDeletion';
import { cn } from '../../lib/utils';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, toast } from '../ds';
import { MUTED, RADIUS_CONTROL, STATUS_SURFACE, TONE_TEXT } from '../chat/studioDesign';

export interface AccountDeletionGateProps {
  /** Tests: a status instead of the read. */
  initialStatus?: DeletionStatus | null;
  /** The view the app shows: moving to another one is a moment to try a failed read again. */
  view?: string;
  /** After Keep my account: what is on screen was read while the comics were hidden. */
  onKept?(): void;
}

export default function AccountDeletionGate({ initialStatus, view, onKept }: AccountDeletionGateProps) {
  const { user, signOutAll } = useAuth();
  const [status, setStatus] = useState<DeletionStatus | null>(initialStatus ?? null);
  const [busy, setBusy] = useState<'keep' | 'leave' | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Reads again while no answer has arrived (null once one has, or when there is nothing to read). */
  const readAgain = useRef<(() => void) | null>(null);
  const appAccount = useAppOwnsAccount();

  useEffect(() => {
    if (!user || initialStatus !== undefined) return;
    const accountId = user.id;
    let live = true;
    let reading = false;
    const onShown = () => {
      if (document.visibilityState === 'visible') read();
    };
    const stopListening = () => {
      readAgain.current = null;
      document.removeEventListener('visibilitychange', onShown);
      window.removeEventListener('focus', read);
      window.removeEventListener('online', read);
    };
    function read() {
      if (reading || !live) return;
      reading = true;
      void fetchDeletionStatus(accountId, { fresh: true }).then((answer) => {
        reading = false;
        if (!live || !answer) return; // Failed: still owed, tried again at the next return, focus or move.
        stopListening();
        setStatus(answer);
      });
    }
    readAgain.current = read;
    document.addEventListener('visibilitychange', onShown);
    window.addEventListener('focus', read);
    window.addEventListener('online', read);
    read();
    return () => {
      live = false;
      stopListening();
    };
  }, [user?.id, initialStatus]);

  // A move to another view while the read is still owed.
  useEffect(() => {
    readAgain.current?.();
  }, [view]);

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
      onKept?.();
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
    // The app's Account sheet, where signing out lives when the app owns the account; this screen stays until then.
    if (appAccount && (await openAppAccount()) === 'app') {
      setBusy(null);
      return;
    }
    // Signing in to decide brought the account's things back to this browser: they go again, as they did at the request.
    oweErase(user.id);
    await signOutAll();
    // Inside the iOS app this is a sign-out on purpose, like Sign out and Delete my account (App's handleSignedOut): the
    // web view stays signed out on its next pages instead of asking the app to sign it straight back in (appHost).
    if (inAppWebView()) noteAppSignOut();
    await import('../../services/deviceData/erase').then((m) => m.eraseAccount(true)).catch(() => undefined);
  };

  // While the app's Account sheet is being opened nothing signs out yet, so the button says what is happening.
  const leaving = appAccount ? 'Opening your account…' : 'Signing out…';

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
        {scheduled && !appAccount && (
          <p className={cn('text-[length:var(--ds-text-sm)] leading-5', MUTED)}>
            Continuing also clears what is saved only in this browser. That can’t come back, even if you keep your account later.
          </p>
        )}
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
                {busy === 'leave' ? leaving : 'Continue deleting'}
              </Button>
              <Button onClick={() => void keep()} disabled={busy !== null} autoFocus>
                {busy === 'keep' ? 'Keeping your account…' : 'Keep my account'}
              </Button>
            </>
          ) : (
            <Button onClick={() => void leave()} disabled={busy !== null} autoFocus>
              {busy === 'leave' ? leaving : 'Sign out'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
