// Settings › Profile › Delete my account (owner decision 29; docs/features/account-deletion.md).
//
// A quiet row at the very bottom of the account section, away from anything that spends. It appears only once the
// server can delete accounts (the status read says `available`); until its SQL is applied nothing is shown.
// The sheet tells the plain truth first (what goes, what is kept and why, what happens at once, the 30 days), then asks
// for the word DELETE. Young creators read the same truths in shorter words, with "ask a grown-up" first. No amounts
// and no prices: nobody needs a number to decide this, and governed people never see money.
import React, { useEffect, useId, useState } from 'react';
import { AlertTriangle, Trash2 } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { SUPPORT_EMAIL } from '../legal/contacts';
import {
  DELETION_GRACE_DAYS,
  deletionCopy,
  deletionDateLabel,
  isDeletionConfirmed,
  purgeAfterFor,
  type DeletionDetails
} from '../../shared/accountDeletion';
import { cn } from '../../lib/utils';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, FIELD_LABEL, Input, toast } from '../ds';
import { MUTED, RADIUS_CONTROL, SECTION_CARD, SECTION_TITLE, STATUS_SURFACE, TONE_TEXT, WRAP_TEXT } from '../chat/studioDesign';

const TEXT = 'text-[length:var(--ds-text-base)] leading-6 text-[var(--ds-ink)]';
const SMALL = cn('text-[length:var(--ds-text-sm)] leading-5', MUTED);
const NOTE = cn('flex items-start gap-2 border px-3 py-2', RADIUS_CONTROL, TEXT);


// The API modules load when the row first needs them (never with Settings itself): a status read, the caps, a request.
const deletionApi = () => import('../../services/accountDeletion');

/** Young creators' caps, read only when the sheet opens; a failure reads as "not young" (the same truths either way). */
const readYoung = (): Promise<boolean> =>
  import('../../services/apiClient')
    .then(({ get }) => get<{ caps?: { youngCreator?: unknown } }>('/api/comic/caps'))
    .then((res) => res?.caps?.youngCreator === true)
    .catch(() => false);

/** Calm words for each refusal the server names; never its raw text. */
const failureText = (err: unknown): string => {
  const code = (err as { code?: unknown } | null)?.code;
  if (code === 'CONFIRM_REQUIRED') return 'Type DELETE to confirm.';
  if (code === 'NOT_AVAILABLE') return `Deleting an account isn’t available here yet. Write to ${SUPPORT_EMAIL} and we’ll do it for you.`;
  return 'Your account wasn’t deleted: we couldn’t reach it. Try again.';
};

export interface DeleteAccountDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  /** After the request is recorded and this device is signed out. */
  onDeleted?(): void;
  /** Tests: skip the caps read. */
  young?: boolean;
}

export function DeleteAccountDialog({ open, onOpenChange, onDeleted, young: youngProp }: DeleteAccountDialogProps) {
  const { user, signOutAll } = useAuth();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState<DeletionDetails | undefined>(undefined);
  const [young, setYoung] = useState<boolean>(youngProp ?? false);
  const inputId = useId();
  const hintId = useId();

  useEffect(() => {
    if (!open || !user) return;
    setTyped('');
    setError(null);
    let live = true;
    void deletionApi()
      .then((m) => m.fetchDeletionStatus(user.id, { details: true, fresh: true }))
      .then((s) => {
        if (live && s?.details) setDetails(s.details);
      })
      .catch(() => undefined);
    if (youngProp === undefined) void readYoung().then((y) => live && setYoung(y));
    return () => {
      live = false;
    };
  }, [open, user?.id, youngProp]);

  const purgeDate = deletionDateLabel(purgeAfterFor(Date.now()));
  const copy = deletionCopy({ young, purgeDate, details });
  const confirmed = isDeletionConfirmed(typed);

  const submit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (!user || !confirmed || busy) return;
    setBusy(true);
    setError(null);
    try {
      const status = await (await deletionApi()).requestAccountDeletion(user.id, typed);
      const date = status.purgeAfter ? deletionDateLabel(status.purgeAfter) : purgeDate;
      onOpenChange(false);
      toast({ title: 'Your account is set to be deleted', message: `Sign back in before ${date} to keep it.`, duration: 0 });
      await signOutAll();
      onDeleted?.();
    } catch (err) {
      setError(failureText(err));
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (!busy ? onOpenChange(next) : undefined)}>
      <DialogContent size="default" closeLabel={copy.keep}>
        <form onSubmit={submit} className="grid min-w-0 gap-4">
          <DialogHeader>
            <DialogTitle>{copy.title}</DialogTitle>
            {/* A young creator's sheet starts with "Ask a grown-up": it is the dialog's description, so a screen reader
                says it with the title when the sheet opens, and what happens at once follows it. */}
            {copy.askFirst ? (
              <DialogDescription className={cn(NOTE, 'font-medium', STATUS_SURFACE.attention)}>
                <AlertTriangle size={16} className={cn('mt-1 shrink-0', TONE_TEXT.warning)} aria-hidden="true" />
                <span>{copy.askFirst}</span>
              </DialogDescription>
            ) : (
              <DialogDescription>{copy.atOnce}</DialogDescription>
            )}
          </DialogHeader>

          {copy.askFirst && <p className={cn(TEXT, WRAP_TEXT)}>{copy.atOnce}</p>}

          <div className="grid gap-2">
            <p className={cn(TEXT, 'font-medium')}>{copy.goesLead}</p>
            <ul className={cn('list-disc space-y-1 pl-5', TEXT, WRAP_TEXT)}>
              {copy.goes.map((line) => <li key={line}>{line}</li>)}
              {copy.also.map((line) => <li key={line}>{line}</li>)}
            </ul>
          </div>

          <p className={cn(TEXT, WRAP_TEXT)}>{copy.grace}</p>
          <p className={cn(SMALL, WRAP_TEXT)}>{copy.kept}</p>

          <div className="grid gap-1.5">
            <label htmlFor={inputId} className={FIELD_LABEL}>{copy.confirmLabel}</label>
            <Input
              id={inputId}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              aria-describedby={error ? hintId : undefined}
              aria-invalid={error ? true : undefined}
              disabled={busy}
            />
          </div>

          {error && (
            <p id={hintId} role="alert" className={cn(NOTE, STATUS_SURFACE.error)}>
              <AlertTriangle size={16} className={cn('mt-1 shrink-0', TONE_TEXT.danger)} aria-hidden="true" />
              <span>{error}</span>
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>{copy.keep}</Button>
            <Button type="submit" variant="destructive" disabled={!confirmed || busy}>
              <Trash2 size={16} aria-hidden="true" /> {busy ? 'Deleting…' : copy.confirm}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The row itself. Renders nothing until the server says deletion is available (and nothing for a signed-out view).
 */
export function DeleteAccountRow({ onDeleted }: { onDeleted?(): void }) {
  const { user } = useAuth();
  const [available, setAvailable] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!user) return;
    let live = true;
    void deletionApi()
      .then((m) => m.fetchDeletionStatus(user.id))
      .then((s) => live && setAvailable(!!s?.available))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [user?.id]);

  if (!user || !available) return null;
  return (
    <section aria-labelledby="delete-account-title" className={cn(SECTION_CARD, 'space-y-3 p-5')}>
      <h3 id="delete-account-title" className={SECTION_TITLE}>Delete my account</h3>
      <p className={cn(SMALL, WRAP_TEXT)}>
        Deletes your account and everything in it, in every studio. You’ll have {DELETION_GRACE_DAYS} days to change your mind.
      </p>
      <Button variant="outline" onClick={() => setOpen(true)} className={cn('h-auto min-h-9 whitespace-normal py-2', TONE_TEXT.danger)}>
        <Trash2 size={16} aria-hidden="true" /> Delete my account…
      </Button>
      <DeleteAccountDialog open={open} onOpenChange={setOpen} onDeleted={onDeleted} />
    </section>
  );
}
