// "structure_change" card: a change to how the pages are built (docs/features/comic-studio-v4.md § Change the structure).
//
//   done     the pages before and after, and one Undo: the turn's own receipt item, so the card and the receipt never
//            disagree about whether it can still be undone.
//   staged   a page it touches is drawn. Nothing changed yet. Approve plans the edits again on the comic as it is now,
//            makes them, then draws those pages again at the price on the button; a refused drawing puts the pages back,
//            one with no answer (a dropped connection) leaves them and says it may still be running.
//            Not now sets it aside, free.
//
// Ink only: the Approve button spends.

import React, { useEffect, useState } from 'react';
import { Redo2, Undo2 } from 'lucide-react';
import { receiptItemState, receiptUndoLabel } from '../../../../../shared/comic/receipt';
import { aspectValue } from '../../../../../shared/comic/composition/family';
import { stampsHold } from '../../../../../shared/comic/structure/stamp';
import { STRUCTURE_ITEM, structureNoteKey, type StructureChangeCard as StructureChangeData } from '../../../../../shared/comic/structure/card';
import { cn } from '../../../../../lib/utils';
import { MUTED, WRAP_TEXT } from '../../../../chat/studioDesign';
import type { CardProps } from '../../../extensions';
import { CardShell, GhostButton, PrimaryButton } from '../../ui';
import { changeThenDraw, drawAnswered, useEdits } from './edits';
import { PageStage, STAGE_ART_WIDTH, STAGE_PAGES } from './PageStage';

const Notes: React.FC<{ notes?: readonly string[] }> = ({ notes }) =>
  notes?.length ? (
    <>
      {notes.map((n) => (
        <p key={n} className={cn('m-0 text-[12.5px] leading-snug', MUTED, WRAP_TEXT)}>
          {n}
        </p>
      ))}
    </>
  ) : null;

type Props = Pick<CardProps<StructureChangeData>, 'card' | 'message' | 'studio'>;

const Done: React.FC<Props> = ({ card, message, studio }) => {
  const [failed, setFailed] = useState(false);
  const doc = studio.doc!;
  const item = message.receipt?.items.find((i) => i.id === STRUCTURE_ITEM);
  const state = item ? receiptItemState(doc, item) : 'fixed';
  const press = () => {
    if (!item || !studio.doc) return;
    // Read again at the press: something may have changed since it last drew.
    const now = receiptItemState(studio.doc, item);
    const ops = now === 'live' ? item.undo : now === 'undone' ? item.check : undefined;
    if (!ops) return;
    setFailed(false);
    void studio.patch(ops, { label: receiptUndoLabel(item, now === 'undone'), onFailed: () => setFailed(true) });
  };
  const status = failed
    ? 'That didn’t save. Try again.'
    : state === 'undone'
      ? 'Back to how it was.'
      : state === 'changed'
        ? 'You changed these pages since, so this can’t be undone on its own.'
        : state === 'waiting'
          ? 'One of these pages is drawing. You can undo this when it lands.'
          : state === 'fixed'
            ? 'This one has no Undo. Say what to put back and I’ll change it.'
            : '';
  return (
    <div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1 coarse:min-h-11">
      {(state === 'live' || state === 'undone') && (
        <GhostButton size="sm" onClick={press} data-testid="structure-undo">
          {state === 'live' ? <Undo2 className="h-3.5 w-3.5" aria-hidden /> : <Redo2 className="h-3.5 w-3.5" aria-hidden />}
          {state === 'live' ? 'Undo' : 'Do it again'}
        </GhostButton>
      )}
      <p role="status" className={cn('m-0 min-w-0 text-[12.5px] leading-snug', MUTED, WRAP_TEXT)}>
        {status || (state === 'live' ? 'Free. Nothing was drawn.' : '')}
      </p>
    </div>
  );
};

const Staged: React.FC<Props> = ({ card, studio }) => {
  const doc = studio.doc!;
  const [busy, setBusy] = useState<'approve' | 'not_now' | null>(null);
  const [note, setNote] = useState('');
  // Approved, and no answer came back: the pictures those pages had. The card keeps its words until a new one lands.
  const [waits, setWaits] = useState<Record<string, string | undefined> | null>(null);
  const { plan, usd, price, spoken } = useEdits(studio, doc, stampsHold(doc, card.stamps) ? card.edits : undefined);
  const answer = async (how: 'approved' | 'not_now') => {
    await studio.act({ type: 'note_quiet', key: structureNoteKey(card.id), hash: how, how: 'snooze' });
  };
  const approve = async () => {
    if (busy || !plan || plan.ok === false) return;
    setBusy('approve');
    setNote('');
    try {
      const had = Object.fromEntries(plan.draw.map((id) => [id, doc.pages.find((p) => p.id === id)?.render.asset?.path]));
      const out = await changeThenDraw(studio, doc, plan.ops, plan.draw, usd, card.words);
      setNote(out.words);
      if (out.end === 'unknown') setWaits(had);
      else if (drawAnswered(out.end)) await answer('approved');
    } catch {
      setNote('That didn’t go through. Try again in a moment.');
    } finally {
      setBusy(null);
    }
  };
  const landed = !!waits && doc.pages.some((p) => p.id in waits && !!p.render.asset?.path && p.render.asset.path !== waits[p.id]);
  useEffect(() => {
    if (landed) void answer('approved');
    // Once, when the picture lands.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [landed]);
  const notNow = async () => {
    if (busy) return;
    setBusy('not_now');
    try {
      await answer('not_now');
    } catch {
      setNote('That didn’t go through. Try again in a moment.');
    } finally {
      setBusy(null);
    }
  };
  if (waits || !plan || plan.ok === false) {
    return (
      <p role="status" className={cn('m-0 text-[12.5px] leading-snug', MUTED, WRAP_TEXT)}>
        {note || (plan && plan.ok === false ? plan.reason : 'These pages have changed since. Ask again and I’ll show it on the new ones.')}
      </p>
    );
  }
  const drawn = card.before.filter((v) => plan.art.includes(v.id));
  return (
    <>
      <p className={cn('m-0 text-[12.5px] leading-snug', MUTED, WRAP_TEXT)}>
        {drawn.length === 1 ? `Page ${drawn[0].n} is drawn, so nothing has changed yet.` : 'These pages are drawn, so nothing has changed yet.'}{' '}
        {plan.draw.length ? `Approve makes the change and draws ${plan.draw.length === 1 ? 'the page' : `${plan.draw.length} pages`} again. The drawing you have stays in Versions.` : 'Approve makes the change. Nothing needs drawing again.'}
      </p>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <PrimaryButton size="sm" busy={busy === 'approve'} disabled={!!busy || studio.busy} onClick={() => void approve()} aria-label={price ? `Approve, ${spoken}` : 'Approve'} data-testid="structure-approve">
          Approve{price ? ` · ${price}` : ''}
        </PrimaryButton>
        <GhostButton size="sm" busy={busy === 'not_now'} disabled={!!busy} onClick={() => void notNow()} data-testid="structure-not-now">
          Not now
        </GhostButton>
      </div>
      {note && (
        <p role="alert" className={cn('m-0 text-[12.5px] leading-snug text-[var(--ds-ink)]', WRAP_TEXT)}>
          {note}
        </p>
      )}
    </>
  );
};

export const StructureCard: React.FC<Props> = ({ card, message, studio }) => {
  const doc = studio.doc;
  if (!doc) return null;
  const staged = card.state === 'staged';
  const artOf = staged
    ? (pageId: string) => {
        const asset = doc.pages.find((p) => p.id === pageId)?.render.asset;
        return asset?.path ? studio.urlFor(asset, { width: STAGE_ART_WIDTH }) : undefined;
      }
    : undefined;
  const more = Math.max(card.before.length, card.after.length) - STAGE_PAGES;
  return (
    <CardShell aria-label={staged ? 'A change to approve' : 'Pages changed'} className="flex min-w-0 max-w-full flex-col gap-3">
      <p className={cn('m-0 text-[14px] font-semibold leading-snug text-[var(--ds-ink)]', WRAP_TEXT)}>{staged ? `${card.words}?` : card.words}</p>
      <PageStage before={card.before} after={card.after} aspect={aspectValue(doc.format.pageAspect)} artOf={artOf} />
      {more > 0 && <p className={cn('m-0 text-[12px]', MUTED)}>and {more} more {more === 1 ? 'page' : 'pages'}</p>}
      <Notes notes={card.notes} />
      {staged ? <Staged card={card} message={message} studio={studio} /> : <Done card={card} message={message} studio={studio} />}
    </CardShell>
  );
};

export default StructureCard;
