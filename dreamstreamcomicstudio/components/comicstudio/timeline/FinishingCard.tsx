// "While it draws" (fn-premiere; docs/features/settled-cards.md § While it draws): the free finishing-touches card a
// page run posts beside its live progress, the first time the book's pages draw.
//
// Everything on it is a free doc patch with Undo (the timeline's toast, and the studio's Ctrl+Z): nothing here spends,
// shows a price or mentions the Library.
//   - Grown-ups: the Director's title ideas as chips with Keep (the title you have), the book's software pages (Title
//     page, Meet the cast, “The End”, a back cover with the suggested blurb), the inside-cover dedication, and the
//     page-turn style (the LeafDemo shows the paper fold). With no ideas on the card (a plain Approve, no Director turn)
//     a "Give me title ideas" chip asks the Director for some.
//   - Young creators and young or simple voices (the kids card): "Who is it for?" (writes the dedication as
//     "For Grandma") and up to three title picks, every label four words or fewer.
// Skip (or Done, once something is picked) stamps the card on the server; the chat then reads its one settled line.

import React, { useMemo, useState } from 'react';
import { youngCreatorOf } from '../../../shared/comic/capabilities';
import { bookOf, creatorTurnOf, DEFAULT_READER, type BookAutoPart, type ComicDoc, type FinishingCard as FinishingCardData, type PageTurnStyle } from '../../../shared/comic/doc';
import { closingWords } from '../../../shared/comic/book';
import { castPlateMembers, dedicationFor, DEDICATION_CHARS, TITLE_IDEA_WORDS } from '../../../shared/comic/finish';
import type { BookPatch, DocOp } from '../../../shared/comic/ops';
import { kidsFinishFor } from '../../../shared/comic/voiceDoc';
import { cn } from '../../../lib/utils';
import { MUTED, WRAP_TEXT } from '../../chat/studioDesign';
import { InlineField, SwitchRow } from '../board/ui';
import { CardShell, ChipButton, GhostButton, SectionLabel, Segmented } from '../conversation/ui';
import type { CardProps } from '../extensions';
import { LeafDemo } from '../immersive/LeafDemo';
import { PAGE_TURN_OPTIONS } from '../immersive/readerPrefs';
import type { StudioController } from '../types';
import { useVoice } from '../voice/useVoice';
import { UndoToast, useTimelineEdit } from './UndoToast';

/** The chip that asks the Director for title ideas (its words are a title ask the server recognises). */
export const TITLE_ASK = 'Give me title ideas';

const squash = (s: unknown): string => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');
const sameTitle = (a: string, b: string): boolean => squash(a).toLowerCase() === squash(b).toLowerCase();

/** The title the book shows now: the cover's own title, else the brief's. */
export const currentTitleOf = (doc: Pick<ComicDoc, 'brief' | 'cover'>): string => squash(doc.cover?.title) || squash(doc.brief?.title);

/** Renaming the book: the brief's title, and the cover's own title too when it has one (so the cover and the title page agree). */
export const titleOps = (doc: Pick<ComicDoc, 'cover'>, title: string): DocOp[] => [
  { op: 'brief', patch: { title } },
  ...(squash(doc.cover?.title) ? [{ op: 'cover' as const, patch: { title } }] : [])
];

/** The card's title ideas as shown: strings only, deduped, at most three, at most four words each on the kids card. */
export const shownIdeas = (card: Pick<FinishingCardData, 'titles'>, kids: boolean): string[] => {
  const out: string[] = [];
  for (const t of Array.isArray(card.titles) ? card.titles : []) {
    const s = squash(t);
    if (!s || out.some((o) => sameTitle(o, s))) continue;
    if (kids && s.split(' ').length > TITLE_IDEA_WORDS.kids) continue;
    out.push(s);
    if (out.length >= 3) break;
  }
  return out;
};

/** The kids card applies: an under-13 account, a young age said in this comic, or a young or simple voice. */
export const kidsCardFor = kidsFinishFor;

export const FinishingCard: React.FC<CardProps<FinishingCardData>> = ({ card, studio }) => {
  const doc = studio.doc;
  const voice = useVoice(studio);
  const kids = kidsCardFor(youngCreatorOf(studio.caps), doc, voice.voice);
  if (!doc || !card || typeof card.id !== 'string') return null;
  return <FinishingCardBody card={card} doc={doc} studio={studio} kids={kids} />;
};

/** The card itself (the Gallery renders it with a fixed variant). */
/**
 * The studio a card reads: the controller, and (the live one) whether a Director turn is in flight. A plain fake (the
 * Gallery) has no `messageBusy`, so `busy` stands in for it.
 */
type FinishingStudio = StudioController & { messageBusy?: boolean };

/**
 * A Director turn is in flight, so "Give me title ideas" waits (the composer's own rule, StudioComposer). Never the
 * studio's `busy`: that stays true for the whole draw this card sits beside (the run's live work arrives on an attach
 * stream), and the chip is for exactly that time.
 */
export const titleAskWaits = (studio: Pick<FinishingStudio, 'busy' | 'messageBusy'>): boolean => studio.messageBusy ?? studio.busy;

export const FinishingCardBody: React.FC<{ card: FinishingCardData; doc: ComicDoc; studio: FinishingStudio; kids: boolean }> = ({ card, doc, studio, kids }) => {
  const edit = useTimelineEdit(studio);
  const [closing, setClosing] = useState(false);
  const [problem, setProblem] = useState('');
  const [asked, setAsked] = useState(false);
  const book = bookOf(doc);
  const reader = { ...DEFAULT_READER, ...doc.reader };
  const ideas = shownIdeas(card, kids);
  const title = currentTitleOf(doc);
  // Keep: the title the book had when this card first showed (a pick, then Keep, puts it back).
  const [original] = useState(title);
  const castReady = useMemo(() => castPlateMembers(doc).length > 0, [doc]);
  const turn = creatorTurnOf(doc.reader);

  // Anything set on this card's own terms: the done button reads Done instead of Skip. A part a new comic starts with by
  // itself is not a pick; one the person switched (it left the automatic list) is.
  const chosen = (part: BookAutoPart) => !book.auto?.includes(part);
  const picked =
    ideas.some((t) => sameTitle(t, title)) ||
    (book.titlePage && chosen('titlePage')) ||
    !!book.castPage ||
    (book.endPage && chosen('endPage')) ||
    (book.backCover === 'auto' && chosen('backCover')) ||
    !!squash(reader.dedication);

  const setBook = (patch: BookPatch, message: string) => edit.commit([{ op: 'book', patch }], message, { label: 'Change book pages' });
  const pickTitle = (next: string) => {
    if (sameTitle(next, title)) return;
    edit.commit(titleOps(doc, next), `Title changed to “${next}”`, { label: 'Change the title' });
  };
  const setDedication = (line: string) => {
    if (line === (reader.dedication || '')) return;
    edit.commit([{ op: 'reader', patch: { dedication: line } }], line ? 'Dedication added' : 'Dedication removed', { label: 'Change the dedication' });
  };
  const askWaits = titleAskWaits(studio);
  const askIdeas = () => {
    if (asked || askWaits) return;
    setAsked(true);
    void studio.send(TITLE_ASK);
  };
  const close = async () => {
    if (closing) return;
    setClosing(true);
    setProblem('');
    try {
      const result = (await studio.act({ type: 'skip_finishing', cardId: card.id })) as { ok?: boolean; aborted?: boolean; error?: string } | undefined;
      if (result && result.ok === false && !result.aborted) setProblem(result.error || 'That didn’t go through. Try again in a moment.');
    } catch {
      setProblem('That didn’t go through. Try again in a moment.');
    } finally {
      setClosing(false);
    }
  };

  const titleChips = (
    <div className="flex min-w-0 flex-wrap gap-2" role="group" aria-label={kids ? 'Pick a title' : 'Title ideas'}>
      {ideas.map((t) => (
        <ChipButton key={t} selected={sameTitle(t, title)} onClick={() => pickTitle(t)}>
          <span className={WRAP_TEXT}>{t}</span>
        </ChipButton>
      ))}
      {!kids && original && !ideas.some((t) => sameTitle(t, original)) && (
        <ChipButton selected={sameTitle(original, title)} onClick={() => pickTitle(original)}>
          <span className={WRAP_TEXT}>Keep “{original}”</span>
        </ChipButton>
      )}
    </div>
  );

  const askChip = (
    <ChipButton disabled={asked || askWaits} onClick={askIdeas}>
      {asked ? 'Asked the Director' : TITLE_ASK}
    </ChipButton>
  );

  const footer = (
    <div className="mt-3 flex min-w-0 flex-wrap items-center gap-2">
      <GhostButton size="sm" busy={closing} disabled={closing} onClick={() => void close()}>
        {picked ? 'Done' : 'Skip'}
      </GhostButton>
      {problem && (
        <p role="alert" className={cn('text-[12.5px] leading-snug text-[var(--ds-ink)]', WRAP_TEXT)}>
          {problem}
        </p>
      )}
    </div>
  );

  if (kids) {
    return (
      <CardShell title="While it draws" aria-label="While it draws" className="min-w-0 max-w-full">
        <div className="space-y-3">
          <div>
            <InlineField
              label="Who is it for?"
              showLabel
              value={reader.dedication || ''}
              placeholder="Grandma, my class…"
              maxLength={DEDICATION_CHARS}
              onCommit={(v) => setDedication(dedicationFor(v))}
            />
          </div>
          <div>
            <SectionLabel>Pick a title</SectionLabel>
            {ideas.length ? titleChips : askChip}
          </div>
        </div>
        {footer}
        <UndoToast entry={edit.toast} onUndo={edit.undo} onDismiss={edit.dismiss} />
      </CardShell>
    );
  }

  const blurb = squash(card.blurb);
  const backIsOn = book.backCover === 'auto';
  // What the back says now while it is in the book (its own words, else the one-line story); else the card's idea for it.
  const backWords = backIsOn ? squash(book.blurb) || squash(doc.brief?.logline) : blurb;
  return (
    <CardShell title="While it draws" right="Free" aria-label="While it draws" className="min-w-0 max-w-full">
      <p className={cn('mb-3 text-[12.5px] leading-snug', MUTED, WRAP_TEXT)}>
        Finishing touches while your pages draw. Free, made by software; change them any time in Pages and Read.
      </p>
      <div className="space-y-4">
        <div>
          <SectionLabel>Title ideas</SectionLabel>
          {ideas.length ? titleChips : askChip}
        </div>
        <div>
          <SectionLabel>Book pages</SectionLabel>
          <div className="grid gap-1 sm:grid-cols-2">
            <SwitchRow
              label="Title page"
              description="The title and tagline on a page of their own"
              checked={book.titlePage}
              onChange={(on) => setBook({ titlePage: on }, on ? 'Title page added — made by software' : 'Title page hidden')}
            />
            <SwitchRow
              label="Meet the cast"
              description={castReady ? 'Your cast’s pictures with their names' : 'Shows once a cast member has a drawn sheet'}
              checked={!!book.castPage}
              disabled={!castReady && !book.castPage}
              onChange={(on) => setBook({ castPage: on }, on ? 'Meet the cast added — made by software' : 'Meet the cast hidden')}
            />
            <SwitchRow
              label={`“${closingWords(doc)}” page`}
              description="A closing page with your credits"
              checked={book.endPage}
              onChange={(on) => setBook({ endPage: on }, on ? '“The End” added — made by software' : '“The End” hidden')}
            />
            <SwitchRow
              label="Back cover"
              description={backWords ? `“${backWords}”` : 'Your blurb on the back (defaults to the logline)'}
              checked={book.backCover === 'auto'}
              onChange={(on) =>
                setBook(
                  on ? { backCover: 'auto', ...(blurb && !squash(book.blurb) ? { blurb } : {}) } : { backCover: 'none' },
                  on ? 'Back cover added — made by software' : 'Back cover hidden'
                )
              }
            />
          </div>
          {backIsOn && blurb && backWords !== blurb && !squash(book.blurb) && (
            <div className="mt-2 flex min-w-0 flex-wrap items-center gap-2">
              <ChipButton onClick={() => setBook({ blurb }, 'New words on the back cover')}>
                <span className={WRAP_TEXT}>Put this on the back: “{blurb}”</span>
              </ChipButton>
            </div>
          )}
        </div>
        <InlineField
          label="Inside cover"
          showLabel
          value={reader.dedication || ''}
          placeholder="For Grandma, who told me stories"
          maxLength={DEDICATION_CHARS}
          onCommit={(v) => setDedication(squash(v).slice(0, DEDICATION_CHARS))}
        />
        <div>
          <SectionLabel>Page turn</SectionLabel>
          <Segmented<PageTurnStyle>
            label="Page turn"
            value={turn}
            onChange={(next) => {
              if (next !== turn) edit.commit([{ op: 'reader', patch: { turn: next, turnChosen: true } }], `Page turn: ${PAGE_TURN_OPTIONS.find((o) => o.value === next)?.label ?? next}`, { label: 'Change page turn' });
            }}
            options={PAGE_TURN_OPTIONS.map(({ value, label, creatorTitle }) => ({ value, label, title: creatorTitle }))}
          />
          <p className={cn('mt-1.5 text-[12px] leading-snug', MUTED, WRAP_TEXT)}>{PAGE_TURN_OPTIONS.find((o) => o.value === turn)?.creatorTitle}</p>
          {turn === 'paper' && (
            <div className="mt-2 max-w-[240px]" aria-hidden>
              <LeafDemo width={240} />
            </div>
          )}
        </div>
      </div>
      {footer}
      <UndoToast entry={edit.toast} onUndo={edit.undo} onDismiss={edit.dismiss} />
    </CardShell>
  );
};

export default FinishingCard;
