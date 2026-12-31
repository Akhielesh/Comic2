// A settled card (PROGRAM3 SETTLE-UI; settle.md §5.3; lead decision D3, CHANGED): what an old chat card turns into
// once the conversation has moved past it. The owner: users "should not be able to view/edit those options once the
// chat has moved forward". So the row shows NO choices and NO "Show details": one line of words from
// shared/comic/settle.ts summaryOf ("You picked Noir ink", "Approved · ≈2% of your usage · 6 images"), and for a
// renders or picture card one plain navigation link to where the pictures live (the board, a page, the cast, the
// style or Assets). It mounts no image, makes no fetch and starts no spend.
//
// A question that is over (shared/comic/questions.ts) reads what became of it first, then the question, muted and
// clamped to one line: "You chose Plan the new layout · Shall we plan the 16-page layout now?", "You moved on · …".
// One that was never answered is a single tap target that brings the question back (`onReopen`, CardRenderer); it looks
// like the other lines until it is pointed at or focused.
//
// The row: 28 px (44 px on coarse pointers), no CardShell frame, sitting at the card's place in the column; a 14 px
// leading mark — a ✓ in TONE_TEXT.success for picked, approved or published, a dot for skipped, declined or closed,
// the card's own icon otherwise; --ds-ink words, --ds-muted for the quiet ones; a notice's words clamp to 2 lines.
// aria-live="off", so collapsing old cards when the creator sends is not announced by the conversation log; the
// summary takes focus (tabIndex −1, no scroll, a focus-visible ring for keyboard users) when the card held focus as it
// settled, so a screen reader hears "You picked Noir ink" instead of losing focus to the page.
//
// A Picked card (KID-2; docs/features/settled-cards.md § Picked cards) keeps its title, muted, above the line and, after
// it, the picked option's consequence and the word "Recommended" in muted ink. Its ✓ is ink, never a colour: a paid
// option's consequence carries its price, and nothing coloured sits beside a price.

import React, { useLayoutEffect, useRef } from 'react';
import {
  Check,
  ChevronDown,
  ClipboardCheck,
  CloudOff,
  Coins,
  GitCompareArrows,
  Globe,
  History,
  ImagePlus,
  Images,
  Info,
  Languages,
  Layers,
  LayoutList,
  Link2,
  MessageCircleQuestion,
  Palette,
  Users,
  Wallet,
  type LucideIcon
} from 'lucide-react';
import type { Card, ClientAction, ComicDoc } from '../../../../shared/comic/doc';
import { summaryOf, type CardSettle, type SettleCost, type SettledLink, type SettledSummary } from '../../../../shared/comic/settle';
import type { CardRegistration } from '../../extensions';
import type { ComicStudioController } from '../../useStudio';
import { cn } from '../../../../lib/utils';
import { FOCUS_RING, MUTED, RADIUS_CONTROL, TONE_TEXT } from '../../../chat/studioDesign';
import { useCostFormat } from '../cost';

/** Each card's own mark when its line is neither done nor quiet. */
const CARD_ICON: Partial<Record<Card['type'], LucideIcon>> = {
  options: MessageCircleQuestion,
  conflict: GitCompareArrows,
  gate: Coins,
  plan: LayoutList,
  breakdown: LayoutList,
  style_choice: Palette,
  style_presets: Palette,
  cast: Users,
  recap: ClipboardCheck,
  renders: Images,
  versions: Layers,
  refs: ImagePlus,
  translation: Languages,
  publish: Globe,
  share: Link2,
  model_outage: CloudOff,
  credit: Wallet,
  history: History,
  notice: Info
};

/**
 * The line a settled card reads: shared/comic/settle.ts summaryOf, with a feature card's own words when its
 * registration gives them (CardRegistration.settledSummary; null keeps summaryOf's). null while the card is open or
 * live. Words only: prices go through `cost`, so governed users never see `$` or `¢`.
 */
export const settledSummaryFor = (
  card: Card,
  doc: ComicDoc | null | undefined,
  settle: CardSettle,
  cost: SettleCost | null,
  own?: CardRegistration['settledSummary']
): SettledSummary | null => {
  if (!doc) return settle?.state === 'settled' ? { text: 'Earlier card', tone: 'quiet' } : null;
  const line = summaryOf(card, doc, settle, cost);
  if (!line || line.folded || !own) return line;
  let text: string | null = null;
  try {
    text = own(card, doc, settle, cost);
  } catch {
    text = null;
  }
  return typeof text === 'string' && text.trim() ? { ...line, text: text.trim() } : line;
};

/** What a Picked row adds to its line: its title, and the picked option's consequence and "Recommended". */
export interface SettledV2Detail {
  title?: string;
  detail?: string;
}

/** The extras of a settled Picked card; null for every other card (a question's line carries the question itself). */
export const settledV2DetailOf = (card: Card, settle?: CardSettle | null): SettledV2Detail | null => {
  if (card.type !== 'options' || card.blocking !== false) return null;
  const choices = Array.isArray(card.choices) ? card.choices.filter((c) => c && typeof c.label === 'string') : [];
  const ids = settle?.picked?.length
    ? settle.picked
    : Array.isArray(card.answered) && card.answered.length
      ? card.answered
      : typeof card.picked === 'string'
        ? [card.picked]
        : [];
  const chosen = choices.filter((c) => ids.includes(c.id) || ids.includes(c.label));
  const one = chosen.length === 1 ? chosen[0] : undefined;
  const parts = [one?.consequence?.trim() || undefined, one?.recommended === true ? 'Recommended' : undefined].filter((p): p is string => !!p);
  const title = typeof card.question === 'string' && card.question.trim() ? card.question.trim() : undefined;
  return { ...(title ? { title } : {}), ...(parts.length ? { detail: parts.join(' · ') } : {}) };
};

/** A fragment for the link (the click is handled in place, so the hash never changes; it only names the place). */
const hrefOf = (client: ClientAction): string =>
  client.type === 'open_page' ? `#page-${encodeURIComponent(client.pageId)}` : client.type === 'open_tab' ? `#${client.tab}` : '#';

export interface SettledCardProps {
  card: Card;
  summary: SettledSummary;
  /** Opens the link's place (the controller's runClientAction): navigation only, it changes nothing. */
  onLink?: (client: ClientAction) => void;
  /** The card held focus as it settled: the summary takes it (tabIndex −1, preventScroll). */
  takeFocus?: boolean;
  /** How it settled (a Picked row names the picked option's consequence from it). */
  settle?: CardSettle | null;
  /** Brings back a question that was never answered. */
  onReopen?: () => void;
}

/** What became of a question, then the question: one line, or two when the first part needs the room. */
const QuestionLine: React.FC<{ card: Card; summary: SettledSummary; onReopen?: () => void; textRef: React.RefObject<HTMLElement | null> }> = ({ card, summary, onReopen, textRef }) => {
  const done = summary.tone === 'done';
  const body = (
    <>
      <span aria-hidden className="grid h-[1.125rem] w-3.5 shrink-0 place-items-center" data-settle-mark={summary.tone}>
        {done ? <Check className="size-3.5 text-[var(--ds-ink)]" strokeWidth={2.5} /> : <span className="size-1.5 rounded-full bg-[var(--ds-muted)]" />}
      </span>
      <span className="flex min-w-0 flex-1 flex-wrap gap-x-2 text-start text-[13px] leading-[1.125rem]">
        <span className={cn('min-w-0 [overflow-wrap:anywhere]', done ? 'text-[var(--ds-ink)]' : cn(MUTED, 'font-medium'))}>{summary.text}</span>{' '}
        <span data-settled-question className={cn('line-clamp-2 min-w-0 flex-[1_1_9rem] [overflow-wrap:anywhere]', MUTED)} title={summary.about}>
          {summary.about}
        </span>
      </span>
    </>
  );
  const shell = { 'data-settled': card.type, 'data-settle-tone': summary.tone } as const;
  if (!onReopen) {
    return (
      <div {...shell} aria-live="off" className="flex min-h-7 min-w-0 items-start gap-2 py-[0.3125rem] coarse:min-h-11 coarse:items-center">
        <span ref={textRef as React.RefObject<HTMLSpanElement>} tabIndex={-1} className={cn('flex min-w-0 flex-1 gap-2 focus:outline-none focus-visible:rounded-sm', FOCUS_RING)}>
          {body}
        </span>
      </div>
    );
  }
  return (
    <button
      {...shell}
      ref={textRef as React.RefObject<HTMLButtonElement>}
      type="button"
      data-settled-reopen
      aria-live="off"
      aria-label={`${summary.text}: ${summary.about}. Open this question again`}
      onClick={onReopen}
      className={cn(
        'group/reopen flex min-h-7 w-full min-w-0 items-start gap-2 py-[0.3125rem] transition-colors duration-[var(--ds-motion-fast)] hover:bg-[var(--ds-hover)] motion-reduce:transition-none coarse:min-h-11 coarse:items-center',
        RADIUS_CONTROL,
        FOCUS_RING
      )}
    >
      {body}
      <ChevronDown aria-hidden className={cn('me-1 size-[1.125rem] shrink-0 p-px opacity-0 transition-opacity duration-[var(--ds-motion-fast)] group-hover/reopen:opacity-100 group-focus-visible/reopen:opacity-100 motion-reduce:transition-none coarse:opacity-100', MUTED)} />
    </button>
  );
};

/** One settled row (D3): the mark, the words, and at most one plain link; a question's row is a QuestionLine. */
export const SettledCard: React.FC<SettledCardProps> = ({ card, summary, onLink, takeFocus, settle, onReopen }) => {
  const textRef = useRef<HTMLElement | null>(null);
  // Focus that was inside the live card fell to the page when its control unmounted: hand it to the words.
  useLayoutEffect(() => {
    if (!takeFocus || typeof document === 'undefined') return;
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected) return;
    textRef.current?.focus({ preventScroll: true });
    // Once per settle: a later re-render never steals focus back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (summary.folded || !summary.text) return null;
  if (summary.about) return <QuestionLine card={card} summary={summary} onReopen={onReopen} textRef={textRef} />;
  const quiet = summary.tone === 'quiet';
  const Icon = CARD_ICON[card.type] ?? Info;
  const link: SettledLink | undefined = summary.link && onLink ? summary.link : undefined;
  const v2 = settledV2DetailOf(card, settle);
  return (
    <div
      data-settled={card.type}
      data-settle-tone={summary.tone}
      aria-live="off"
      // Only a link may drop to a line of its own: without one the mark never parts from its words, however narrow.
      className={cn('flex min-h-7 min-w-0 items-center gap-x-2 gap-y-0.5 coarse:min-h-11', link && 'flex-wrap')}
    >
      <span aria-hidden className="grid size-3.5 shrink-0 place-items-center self-center" data-settle-mark={summary.tone}>
        {summary.tone === 'done' ? (
          <Check className={cn('size-3.5', v2 ? 'text-[var(--ds-ink)]' : TONE_TEXT.success)} strokeWidth={2.5} />
        ) : quiet ? (
          <span className="size-1.5 rounded-full bg-[var(--ds-muted)]" />
        ) : (
          <Icon className={cn('size-3.5', MUTED)} />
        )}
      </span>
      <span
        ref={textRef as React.RefObject<HTMLSpanElement>}
        tabIndex={-1}
        className={cn(
          // Focus handed here after a keyboard pick shows (FOCUS_RING is :focus-visible only, so a tap never rings it).
          'min-w-0 flex-[1_1_12rem] text-[13px] leading-snug [overflow-wrap:anywhere] focus:outline-none focus-visible:rounded-sm',
          FOCUS_RING,
          quiet ? 'text-[var(--ds-muted)]' : 'text-[var(--ds-ink)]',
          // A notice keeps to 2 lines (settle.md §5.2), so an old error stays a compact log line; the words stay whole
          // for screen readers.
          card.type === 'notice' && 'line-clamp-2'
        )}
      >
        {v2?.title && (
          <span data-settled-title className={cn('block text-[12px] leading-snug', MUTED)}>
            {v2.title}
          </span>
        )}
        {summary.text}
        {v2?.detail && (
          <span data-settled-detail className={MUTED}>
            {' · '}
            {v2.detail}
          </span>
        )}
      </span>
      {link && (
        <a
          href={hrefOf(link.client)}
          onClick={(e) => {
            e.preventDefault();
            onLink?.(link.client);
          }}
          className={cn(
            'inline-flex shrink-0 items-center rounded-sm text-[12.5px] font-medium text-[var(--ds-muted)] underline decoration-[color:var(--ds-hairline)] underline-offset-2 transition-colors duration-[var(--ds-motion-fast)] hover:text-[var(--ds-ink)] hover:decoration-current motion-reduce:transition-none coarse:min-h-11 coarse:px-1',
            FOCUS_RING
          )}
        >
          {link.label}
        </a>
      )}
    </div>
  );
};

type SettledStudio = Pick<ComicStudioController, 'doc' | 'runClientAction' | 'byok' | 'caps'>;

/** A settled card from the live controller: the viewer's cost words, its summary, its link to the studio. */
export const SettledCardView: React.FC<{
  card: Card;
  settle: CardSettle;
  studio: SettledStudio;
  own?: CardRegistration['settledSummary'];
  takeFocus?: boolean;
  onReopen?: () => void;
}> = ({ card, settle, studio, own, takeFocus, onReopen }) => {
  const cost = useCostFormat(studio);
  const summary = settledSummaryFor(card, studio.doc, settle, cost, own);
  if (!summary || summary.folded) return null;
  return <SettledCard card={card} summary={summary} onLink={studio.runClientAction} takeFocus={takeFocus} settle={settle} onReopen={onReopen} />;
};
