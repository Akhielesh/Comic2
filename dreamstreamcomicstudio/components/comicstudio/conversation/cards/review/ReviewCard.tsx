// "review" card: what the studio's own checks noted on the drawn comic (docs/features/comic-studio-v4.md § 6.11 In the
// chat), page by page: a small picture, the fault in plain words and one button. The card stores note keys only; its
// words, page numbers and buttons are read from the comic as it is now (shared/comic/bookReview.ts), so a line leaves by
// itself once its fault is gone or set aside.
//
// Nothing here spends, and no price is shown: a free fix is a free studio change, "Fix panel 2" opens that panel's own
// fixes (the Panel sheet, where each says its price and starts on a tap), "Open page 4" opens the page, and "Look closer
// at page 1" sends the person's message to the Director, whose reply says what the look cost. "See the whole review"
// opens the full review (devices, set aside) over the studio, through a portal: it is a full-screen layer.
//
// Both screens load on their first tap. If one cannot load, "Fix panel 2" opens the page instead and "See the whole
// review" says so; the card itself always stays. The big-picture Panel sheet (kidsControlsOf) has no fixes of its own:
// there the button is "Open page 2" from the start.
//
// A long book shows its few most serious lines and "Show all 40".

import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, Languages, UserRound } from 'lucide-react';
import type { AssetRef, ComicDoc } from '../../../../../shared/comic/doc';
import { bookReview, inBookOrder, linesOnCard, nothingNoted, reviewablePages, type ReviewAct, type ReviewLine, type ReviewPlace } from '../../../../../shared/comic/bookReview';
import { kidsControlsOf } from '../../../../../shared/comic/direct/profile';
import { COVER_REF, type ReviewCard as ReviewData } from '../../../../../shared/comic/review/card';
import { LOOK_AT_COVER, lookCloserText } from '../../../../../shared/comic/reviewAsk';
import { plainCopy } from '../../../../../shared/comic/voice';
import { cn } from '../../../../../lib/utils';
import { ART_PLACEHOLDER, FOCUS_RING, INK, MUTED, WRAP_TEXT } from '../../../../chat/studioDesign';
import { actOutcomeOf } from '../../../actOutcome';
import type { CardProps } from '../../../extensions';
import type { PanelSheet } from '../../../layout/direct/PanelSheet';
import { fixRunOf, REVIEW_FAILED } from '../../../review/reviewModel';
import type { ReviewScreen } from '../../../review/ReviewScreen';
import type { StudioController } from '../../../types';
import { useVoice } from '../../../voice/useVoice';
import { keepRefusedInComposer } from '../../composerBus';
import { CardShell, GhostButton } from '../../ui';
import { tileSources, unsignableOf } from '../renderTile';

/** The lines a long review opens with. One more than this shows them all: "Show all 6" would hide a single line. */
export const REVIEW_LINES_SHOWN = 5;

/** A button grows with its words: larger text and a 320 px phone wrap it, never cut it. */
const WRAPS = 'tap-target !h-auto min-h-8 max-w-full flex-wrap py-1 text-center coarse:min-h-11';

type Group = { id: string; place: ReviewPlace; lines: ReviewLine[] };
const placeId = (p: ReviewPlace): string => (p.kind === 'page' ? p.pageId : p.kind === 'cast' ? `cast:${p.castId}` : p.kind === 'language' ? `lang:${p.lang}` : p.kind === 'pages' ? `pages:${p.ids.join(',')}` : p.kind);
const grouped = (lines: readonly ReviewLine[]): Group[] => {
  const out: Group[] = [];
  for (const line of inBookOrder(lines)) {
    const id = placeId(line.place);
    const last = out[out.length - 1];
    if (last?.id === id) last.lines.push(line);
    else out.push({ id, place: line.place, lines: [line] });
  }
  return out;
};

const pagesWords = (ns: readonly number[]): string => (ns.length > 1 && ns[ns.length - 1] - ns[0] === ns.length - 1 ? `Pages ${ns[0]} to ${ns[ns.length - 1]}` : `${ns.length} pages`);
const headingOf = (p: ReviewPlace): string => (p.kind === 'page' ? `Page ${p.n}` : p.kind === 'cover' ? 'The cover' : p.kind === 'pages' ? pagesWords(p.ns) : p.name);
const pictureOf = (doc: ComicDoc, p: ReviewPlace): AssetRef | undefined => {
  const id = p.kind === 'page' ? p.pageId : p.kind === 'pages' ? p.ids[0] : '';
  const render = p.kind === 'cover' ? doc.cover?.render : p.kind === 'cast' ? doc.cast.find((c) => c.id === p.castId)?.sheet : doc.pages.find((x) => x.id === id)?.render;
  return render?.withheld ? undefined : render?.asset;
};

/** What a line's button does for this person: with the big-picture controls a panel's fault opens its page. */
const actOf = (line: ReviewLine, kid: boolean): ReviewAct => (kid && line.act.kind === 'panel' && line.open ? { kind: 'open', ...line.open } : line.act);

/** Several notes that all end in "Open page 4": the button stands once, under the last of them. */
const sameButtonLater = (acts: readonly ReviewAct[], i: number): boolean => {
  const act = acts[i];
  return act.kind === 'open' && acts.slice(i + 1).some((a) => a.kind === 'open' && a.label === act.label);
};

/** The page's own small picture; the heading beside it says which page, so it has no words of its own. */
const Thumb: React.FC<{ studio: StudioController; doc: ComicDoc; place: ReviewPlace }> = ({ studio, doc, place }) => {
  const { url, srcSet, sizes, heavy } = tileSources(studio.urlFor, pictureOf(doc, place), '64px', unsignableOf(studio));
  const Icon = place.kind === 'cast' ? UserRound : place.kind === 'language' ? Languages : BookOpen;
  return (
    <span aria-hidden className={cn('grid h-16 w-12 shrink-0 place-items-center overflow-hidden rounded-lg', url ? ART_PLACEHOLDER : 'bg-[var(--ds-well)]')} data-testid="review-thumb">
      {url ? (
        <img src={url} srcSet={srcSet} sizes={srcSet ? sizes : undefined} alt="" loading="lazy" decoding="async" draggable={false} className="h-full w-full object-cover" {...(heavy ? { 'data-heavy-img': '' } : {})} />
      ) : (
        <Icon className={cn('h-4 w-4', MUTED)} />
      )}
    </span>
  );
};

/** A page the card is about (or COVER_REF) that has no drawing to check now: one is being made, or the last one failed. */
const awayNow = (doc: ComicDoc, id: string): 'drawing' | 'failed' | null => {
  const status = (id === COVER_REF ? doc.cover : doc.pages.find((p) => p.id === id))?.render.status;
  return status === 'queued' || status === 'rendering' ? 'drawing' : status === 'failed' ? 'failed' : null;
};

export const ReviewCard: React.FC<Pick<CardProps<ReviewData>, 'card' | 'studio'>> = ({ card, studio }) => {
  // The list may lag a keystroke behind an edit elsewhere in the studio, never the other way round.
  const doc = useDeferredValue(studio.doc);
  if (!doc) return null;
  return <Review card={card} studio={studio} doc={doc} />;
};

const Review: React.FC<{ card: ReviewData; studio: StudioController; doc: ComicDoc }> = ({ card, studio, doc }) => {
  const { voice } = useVoice(studio);
  const say = (text: string) => plainCopy(text, voice);
  const kid = kidsControlsOf(doc, studio.caps);
  const about = card.about;
  // The phone's proof lays out every drawn page: only a card that listed one of its notes needs it.
  const device = card.lines.some((k) => k.startsWith('proof:'));
  const review = useMemo(() => bookReview(doc, { device, each: !!about?.length }), [doc, device, about]);
  const live = useMemo(() => linesOnCard(card, review), [card, review]);

  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [tried, setTried] = useState<ReadonlySet<string>>(new Set());
  const [note, setNote] = useState('');
  const [reviewing, setReviewing] = useState<{ Screen: typeof ReviewScreen } | null>(null);
  // The panel whose fixes are open. Its line stays while they are, also when the page is drawn again meanwhile.
  const [fix, setFix] = useState<{ Sheet: typeof PanelSheet; line: ReviewLine; pageId: string; panelId: string } | null>(null);
  const fixing = fix?.line;
  // The screen being loaded: the last tap wins, and none opens once the card is gone.
  const opening = useRef<object | null>(null);
  useEffect(
    () => () => {
      opening.current = null;
    },
    []
  );
  const anchor = useRef<HTMLElement | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const title = useRef<HTMLParagraphElement>(null);

  const lines = useMemo(() => (fixing && !live.some((l) => l.key === fixing.key) ? [fixing, ...live] : live), [live, fixing]);
  const long = lines.length > REVIEW_LINES_SHOWN + 1;
  const groups = useMemo(() => grouped(long && !all ? lines.slice(0, REVIEW_LINES_SHOWN) : lines), [lines, long, all]);

  // A line that leaves takes its pressed button with it: focus goes on to the next line, else to the card's title.
  const pressed = useRef<{ key: string; next?: string } | null>(null);
  useEffect(() => {
    const was = pressed.current;
    if (!was || fixing || lines.some((l) => l.key === was.key)) return;
    pressed.current = null;
    const at = document.activeElement;
    if (at && at !== document.body) return;
    const next = was.next ? list.current?.querySelector<HTMLElement>(`[data-line="${was.next}"] button`) : null;
    (next ?? title.current)?.focus();
  }, [lines, fixing]);
  const press = (line: ReviewLine) => {
    const order = groups.flatMap((g) => g.lines);
    const i = order.findIndex((l) => l.key === line.key);
    pressed.current = { key: line.key, next: (order[i + 1] ?? order[i - 1])?.key };
    setNote('');
  };

  const freeFix = async (line: ReviewLine) => {
    const run = line.note ? fixRunOf(line.note) : null;
    if (!run || busy) return;
    press(line);
    if (run.kind === 'client') {
      studio.runClientAction(run.action);
      return;
    }
    setBusy(line.key);
    let failed = false;
    try {
      if (run.kind === 'patch') await studio.patch(run.ops, { label: run.label, onFailed: () => (failed = true) });
      else {
        const out = actOutcomeOf(await studio.act(run.action));
        failed = !!out && !out.ok;
      }
    } catch {
      failed = true;
    } finally {
      setBusy(null);
    }
    setNote(failed ? REVIEW_FAILED : 'Done. Undo is in the studio.');
    if (!failed) setTried((was) => new Set(was).add(line.key));
  };

  const openFixes = async (line: ReviewLine, { pageId, panelId }: { pageId: string; panelId: string }, from: HTMLElement) => {
    press(line);
    const mine = (opening.current = {});
    try {
      const { PanelSheet: Sheet } = await import('../../../layout/direct/PanelSheet');
      if (opening.current !== mine) return;
      anchor.current = from;
      setFix({ Sheet, line, pageId, panelId });
    } catch {
      if (opening.current === mine && line.open) studio.runClientAction(line.open.client);
    }
  };
  const openReview = async () => {
    setNote('');
    const mine = (opening.current = {});
    try {
      const { ReviewScreen: Screen } = await import('../../../review/ReviewScreen');
      if (opening.current === mine) setReviewing({ Screen });
    } catch {
      if (opening.current === mine) setNote(REVIEW_FAILED);
    }
  };

  const button = (line: ReviewLine) => {
    // Which page, for a screen reader's list of buttons; what is on the button comes first, as it is written there.
    const where = line.place.kind === 'page' ? `, page ${line.place.n}` : '';
    // Its free fix ran and the check still notes it: the place to do it by hand, never the same tap again.
    if (line.act.kind === 'free' && line.open && tried.has(line.key) && busy !== line.key) {
      const open = line.open;
      return (
        <GhostButton size="sm" className={WRAPS} onClick={() => studio.runClientAction(open.client)}>
          {open.label}
        </GhostButton>
      );
    }
    const act = actOf(line, kid);
    if (act.kind === 'free') {
      const free = line.note?.fix?.kind === 'relayout' || line.note?.fix?.kind === 'ops';
      return (
        <GhostButton size="sm" className={WRAPS} busy={busy === line.key} keepFocusWhileBusy disabled={!!busy && busy !== line.key} onClick={() => void freeFix(line)} aria-label={say(`${act.label}${free ? ' · Free' : ''}${where}`)}>
          {say(act.label)}
          {free && <span className={MUTED}> · Free</span>}
        </GhostButton>
      );
    }
    if (act.kind === 'panel') {
      return (
        <GhostButton
          size="sm"
          className={WRAPS}
          aria-haspopup="dialog"
          aria-label={say(`${act.label}${where}`)}
          onClick={(e) => void openFixes(line, act, e.currentTarget)}
        >
          {say(act.label)}
        </GhostButton>
      );
    }
    return (
      <GhostButton size="sm" className={WRAPS} onClick={() => studio.runClientAction(act.client)}>
        {say(act.label)}
      </GhostButton>
    );
  };

  // A page that is being drawn, or whose new drawing failed, has no line for now: that is said, never taken for fixed.
  const pagesOfCard = [...new Set(card.lines.map((k) => /^(?:qc|changed|proof:\w+):([^:]+)/.exec(k)?.[1] ?? '').concat(about ?? []))];
  const drawing = pagesOfCard.filter((id) => awayNow(doc, id) === 'drawing');
  const failed = pagesOfCard.filter((id) => awayNow(doc, id) === 'failed');
  const nameOf = (ids: readonly string[]): string => (ids.length === 1 ? headingOf(ids[0] === COVER_REF ? { kind: 'cover' } : { kind: 'page', pageId: ids[0], n: doc.pages.find((p) => p.id === ids[0])?.n ?? 0 }) : `${ids.length} pictures`);
  const away = [
    drawing.length ? `${nameOf(drawing)} ${drawing.length === 1 ? 'is' : 'are'} being drawn again.` : '',
    failed.length ? `${nameOf(failed)} could not be drawn again, so the old ${failed.length === 1 ? 'drawing is' : 'ones are'} still there.` : ''
  ].filter(Boolean).join(' ');
  // What the card says once it has no line: that, or everything it listed is gone, or the checks had nothing on it.
  const empty = away || (card.lines.length ? 'Nothing left to look at here.' : nothingNoted(doc, review, about));
  const shown = reviewablePages(doc);
  const lookPage = about?.length ? shown.find((p) => about.includes(p.id))?.n : review.unchecked[0] ?? shown[0]?.n;
  const look = card.lines.length || card.looked || away ? null : lookPage ? { label: `Look closer at page ${lookPage}`, text: lookCloserText(lookPage) } : about?.includes(COVER_REF) ? { label: 'Look closer at the cover', text: LOOK_AT_COVER } : null;
  const gone = card.lines.length > 0 && live.length < card.lines.length;

  return (
    <CardShell aria-label="What my checks noted" className="flex min-w-0 max-w-full flex-col gap-3">
      <p ref={title} tabIndex={-1} className={cn('m-0 text-[14px] font-semibold leading-snug outline-none', INK, WRAP_TEXT, FOCUS_RING)}>
        What my checks noted
        {gone && lines.length > 0 && <span className={cn('font-normal', MUTED)}> · {lines.length} left</span>}
      </p>
      {lines.length ? (
        <ul ref={list} className="m-0 flex list-none flex-col gap-3 p-0">
          {groups.map((g) => (
            <li key={g.id} className="flex min-w-0 items-start gap-3 border-t border-[var(--ds-hairline-soft)] pt-3 first:border-t-0 first:pt-0" data-testid="review-group">
              <Thumb studio={studio} doc={doc} place={g.place} />
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <p className={cn('m-0 text-[13px] font-semibold leading-snug', INK, WRAP_TEXT)}>{headingOf(g.place)}</p>
                {g.lines.map((line, i) => (
                  <div key={line.key} className="flex min-w-0 flex-col items-start gap-1.5" data-testid="review-line" data-line={line.key}>
                    <p className={cn('m-0 text-[13px] leading-snug', MUTED, WRAP_TEXT)}>{say(line.text)}</p>
                    {!sameButtonLater(g.lines.map((l) => actOf(l, kid)), i) && button(line)}
                  </div>
                ))}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className={cn('m-0 text-[13px] leading-snug', MUTED, WRAP_TEXT)}>{say(empty)}</p>
      )}
      {away && lines.length > 0 && <p className={cn('m-0 text-[13px] leading-snug', MUTED, WRAP_TEXT)}>{say(away)}</p>}
      <p role="status" className={cn('m-0 text-[12.5px] leading-snug', MUTED, WRAP_TEXT, !note && 'sr-only')}>
        {note}
      </p>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {long && (
          <GhostButton size="sm" className={WRAPS} aria-expanded={all} onClick={() => setAll((v) => !v)}>
            {all ? 'Show fewer' : `Show all ${lines.length}`}
          </GhostButton>
        )}
        {look && (
          <GhostButton size="sm" className={WRAPS} onClick={() => void keepRefusedInComposer(studio.send(look.text), look.text)}>
            {look.label}
          </GhostButton>
        )}
        <GhostButton size="sm" className={WRAPS} aria-haspopup="dialog" onClick={() => void openReview()}>
          See the whole review
        </GhostButton>
      </div>
      {fix && (
        <fix.Sheet
          open
          // Focus goes back to "Fix panel 2"; when its line has left meanwhile, the effect above takes it on.
          onClose={() => {
            setFix(null);
            anchor.current?.focus({ preventScroll: true });
          }}
          studio={studio}
          pageId={fix.pageId}
          panelId={fix.panelId}
          anchorRef={anchor}
          onOpenPage={() => {
            setFix(null);
            studio.runClientAction({ type: 'open_page', pageId: fix.pageId });
          }}
          initialTab="fix"
        />
      )}
      {reviewing &&
        createPortal(
          <reviewing.Screen studio={studio} doc={studio.doc ?? doc} onClose={() => setReviewing(null)} {...(about?.length && lookPage ? { initialPage: lookPage } : {})} />,
          document.body
        )}
    </CardShell>
  );
};

export default ReviewCard;
