// "conflict" card (agent-editor plan §3 A3.1, owner decision D3; ag-queue's pass): the creator and the Director changed
// the same thing while the Director was working. The creator's edit already won; the card asks once, with a question's own
// rows (QuestionRows.tsx): per item a one-line diff of what differs (only when it leaves out words the two share;
// otherwise the versions beside the answers already say it) and Show me, then **Keep mine** and **Use the Director’s**,
// each with its whole version (the label says whose it is). Free; "Use the Director’s" is undoable (resolve_conflict
// commits it with origin 'director'), and "Not now" leaves the creator's edit where it is. Never silent: an item that
// can't be applied from here says so, items past the card's cap are counted ("…and 3 more I left alone"), and a
// switched-off guard or a busy Director say why the answers are gone or waiting. A wide card puts the two versions in one
// column to compare, a narrow one under their names (the card's own width, never the window's). Each version is user text
// in the comic's lettering language, so it is isolated (`bdi`) inside the English chrome, and right to left reads right.
// No colour on the answers.

import React from 'react';
import { Check, GitCompareArrows } from 'lucide-react';
import { conflictGuardOn } from '../../../../shared/comic/capabilities';
import type { ConflictCard as ConflictCardData, ConflictItem, OptionChoice } from '../../../../shared/comic/doc';
import { cn } from '../../../../lib/utils';
import { MUTED, OVERLINE, RADIUS_CONTROL, STATUS_CHIP, STATUS_CHIP_TONE, WRAP_TEXT } from '../../../chat/studioDesign';
import type { ComicStudioController } from '../../useStudio';
import { CardShell } from '../ui';
import { NOT_NOW, QUESTION_LIST, QuestionFoot, QuestionRow, QuietAction, onChoiceKeys } from './QuestionRows';
import { useAction } from './useAction';

type Studio = Pick<ComicStudioController, 'act' | 'caps' | 'openPage' | 'setSelection'> & { messageBusy?: boolean };

/** The card's heading: "We both changed page 2 · panel 1 · line 2." / "…3 things on page 2." / "…3 things." */
export const conflictHeading = (items: readonly ConflictItem[]): string => {
  if (items.length === 1) return `We both changed ${items[0].where.label}.`;
  const pages = new Set(items.map((it) => /^page \d+/.exec(it.where.label)?.[0] ?? it.where.label));
  return pages.size === 1 ? `We both changed ${items.length} things on ${[...pages][0]}.` : `We both changed ${items.length} things while I was working.`;
};

/** "…and 3 more I left alone" (collisions past the card's cap, counted, never dropped). */
export const moreText = (more?: number): string | null => (typeof more === 'number' && more > 0 ? `…and ${more} more I left alone` : null);

export const TOO_BIG_NOTE = "That change is too big to apply from here; Show me opens it.";
/** The same, for an item with no page to open (the page plan, the lettering): no Show me button to point at. */
export const TOO_BIG_NO_PAGE_NOTE = "That change is too big to apply from here. Ask the Director to redo it if you want it.";
export const OFF_NOTE = "Answering conflict questions is switched off right now. Your version stays as it is.";
export const BUSY_NOTE = 'You can answer once the Director finishes this step.';
export const KEEP_MINE = 'Keep mine';
export const USE_THEIRS = 'Use the Director’s';

const wordsOf = (text: string): string[] => text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
const clip = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`);

/**
 * The one-line diff: the words that differ between the two versions, with one word of context on each side and "…"
 * where words they share were left out. Null when they read the same (nothing to show). Pure; each side at most `max`
 * characters.
 */
/** How many words the two versions share at the start (head) and at the end (tail). */
const sharedEnds = (a: readonly string[], b: readonly string[]): { head: number; tail: number } => {
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
  return { head, tail };
};

/** The one-line diff leaves out words the two versions share (so it says something the whole versions do not). */
export const diffTrims = (mine: string, theirs: string): boolean => {
  const a = wordsOf(mine);
  const b = wordsOf(theirs);
  if (a.join(' ') === b.join(' ')) return false;
  const { head, tail } = sharedEnds(a, b);
  return head > 0 || tail > 0;
};

export const conflictDiff = (mine: string, theirs: string, max = 48): { mine: string; theirs: string } | null => {
  const a = wordsOf(mine);
  const b = wordsOf(theirs);
  if (a.join(' ') === b.join(' ')) return null;
  const { head, tail } = sharedEnds(a, b);
  const side = (w: string[]): string => {
    if (!w.length) return '';
    const start = Math.max(0, head - 1);
    const end = Math.min(w.length, w.length - tail + 1);
    const middle = clip(w.slice(start, end).join(' '), max);
    return `${start > 0 ? '…' : ''}${middle}${end < w.length && !middle.endsWith('…') ? '…' : ''}`;
  };
  return { mine: side(a), theirs: side(b) };
};

/**
 * "Yours “…at dawn.” · Director’s “…at midnight.”": one line, the whole versions in its title. `onlyIfTrimmed`: both
 * whole versions show right below it, so it shows only when it leaves out shared words (never the same words twice).
 */
const DiffLine: React.FC<{ item: ConflictItem; onlyIfTrimmed?: boolean }> = ({ item, onlyIfTrimmed }) => {
  const diff = conflictDiff(item.mine, item.theirs);
  if (!diff || (onlyIfTrimmed && !diffTrims(item.mine, item.theirs))) return null;
  return (
    <p data-conflict-diff className={cn('min-w-0 truncate text-start text-[12px] leading-5', MUTED)} title={`Yours: ${item.mine || '—'} · The Director’s: ${item.theirs || '—'}`}>
      <span className="sr-only">What differs: </span>
      <span className="font-medium text-[var(--ds-ink)]">Yours</span> “<bdi>{diff.mine || '—'}</bdi>” ·{' '}
      <span className="font-medium text-[var(--ds-ink)]">Director’s</span> “<bdi>{diff.theirs || '—'}</bdi>”
    </p>
  );
};

/** A version, read-only (the guard is switched off, so there is nothing to answer). */
const Version: React.FC<{ who: string; text: string; tone?: 'mine' | 'theirs' }> = ({ who, text, tone }) => (
  <div className={cn(RADIUS_CONTROL, 'min-w-0 border border-[var(--ds-hairline)] px-3 py-2', tone === 'mine' ? 'bg-[var(--ds-surface-soft)]' : 'bg-[var(--ds-well)]')}>
    <span className={cn(OVERLINE, 'block', WRAP_TEXT)}>{who}</span>
    <p className="mt-0.5 text-start text-[13px] leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]">
      <bdi>{text || '—'}</bdi>
    </p>
  </div>
);

const ResolvedChip: React.FC<{ how: 'mine' | 'theirs' }> = ({ how }) => (
  <span className={cn(STATUS_CHIP, STATUS_CHIP_TONE.healthy)}>
    <Check className="h-3 w-3 shrink-0" aria-hidden />
    {how === 'mine' ? 'Kept yours' : 'Used the Director’s'}
  </span>
);

/** The two answers as options: the label (it says whose), then the whole version it keeps. */
const choicesOf = (it: ConflictItem): { mine: OptionChoice; theirs: OptionChoice } => ({
  mine: { id: `mine:${it.id}`, label: KEEP_MINE, consequence: it.mine || '—' },
  theirs: { id: `theirs:${it.id}`, label: USE_THEIRS, consequence: it.theirs || '—' }
});

/** A version under its answer: user text in the comic's lettering language, isolated inside the English chrome. */
const versionLine = (text: string): React.ReactNode => <bdi>{text || '—'}</bdi>;

/** `onNotNow`: what "Not now" does here (CardRenderer folds the card at once); without it the tap asks the studio itself. */
export const ConflictCard: React.FC<{ card: ConflictCardData; studio: Studio; onNotNow?: () => void }> = ({ card, studio, onNotNow }) => {
  const { run, isPending } = useAction(studio.act);
  const items = Array.isArray(card.items) ? card.items.filter((it) => it && typeof it.id === 'string' && it.where && typeof it.where.label === 'string') : [];
  if (!items.length) return null;
  const on = conflictGuardOn(studio.caps);
  const busy = !!studio.messageBusy;
  const open = items.filter((it) => !it.resolved);
  const canAnswer = on && !busy;

  const answer = (key: string, itemIds: string[], choice: 'mine' | 'theirs') =>
    void run(key, { type: 'resolve_conflict', cardId: card.id, itemIds, choice });
  const showMe = (it: ConflictItem) => {
    if (!it.where.pageId) return;
    studio.openPage(it.where.pageId);
    if (it.where.lineId) studio.setSelection({ pageId: it.where.pageId, lineIds: [it.where.lineId], surface: 'page_editor' });
  };
  const more = moreText(card.more);
  const applicable = open.filter((it) => !it.tooBig);
  const notNow = onNotNow ?? (() => void run('not_now', { type: 'close_question', cardId: card.id }));

  return (
    <CardShell title={conflictHeading(items)} icon={<GitCompareArrows className="h-4 w-4" aria-hidden />} aria-label="Conflict" className="min-w-0 max-w-full">
      <p className={cn('-mt-1 text-start text-[13px] leading-snug', MUTED)}>{open.length ? 'Your edit is on the page. Which version should stay?' : 'Answered. Your choice is on the page.'}</p>
      <ul aria-label="Changes we both made">
        {items.map((it, i) => {
          const choice = choicesOf(it);
          const mineKey = `mine:${it.id}`;
          const theirsKey = `theirs:${it.id}`;
          // Both whole versions show below (the two answers, or the read-only tiles): the diff only if it trims.
          const bothShown = !it.resolved && (!on || !it.tooBig);
          const showDiff = conflictDiff(it.mine, it.theirs) !== null && (!bothShown || diffTrims(it.mine, it.theirs));
          const canShow = !it.resolved && !!it.where.pageId;
          return (
            <li key={it.id} className={cn('-mx-4 min-w-0', i > 0 && 'border-t border-[var(--ds-hairline)]')} aria-label={it.where.label}>
              {(items.length > 1 || showDiff || canShow || it.resolved) && (
                <div className="flex min-h-11 min-w-0 items-center gap-2 px-4 py-1.5">
                  <div className="min-w-0 flex-1">
                    {items.length > 1 && <p className="text-start text-[13px] font-medium leading-5 text-[var(--ds-ink)] [overflow-wrap:anywhere]">{it.where.label}</p>}
                    <DiffLine item={it} onlyIfTrimmed={bothShown} />
                  </div>
                  {it.resolved && <ResolvedChip how={it.resolved} />}
                  {canShow && (
                    <QuietAction className="-me-2 shrink-0" onClick={() => showMe(it)} aria-label={`Show me ${it.where.label}`}>
                      Show me
                    </QuietAction>
                  )}
                </div>
              )}
              {it.resolved ? null : on ? (
                <div className={cn(QUESTION_LIST, 'mx-0')} role="group" aria-label={`Which version for ${it.where.label}`} data-conflict-options onKeyDown={onChoiceKeys}>
                  <QuestionRow
                    choice={choice.mine}
                    line={versionLine(it.mine)}
                    disabled={!canAnswer || isPending(mineKey)}
                    aria-busy={isPending(mineKey) || undefined}
                    onClick={() => answer(mineKey, [it.id], 'mine')}
                  />
                  {!it.tooBig && (
                    <QuestionRow
                      choice={choice.theirs}
                      line={versionLine(it.theirs)}
                      disabled={!canAnswer || isPending(theirsKey)}
                      aria-busy={isPending(theirsKey) || undefined}
                      onClick={() => answer(theirsKey, [it.id], 'theirs')}
                    />
                  )}
                </div>
              ) : (
                // Switched off: both versions stay readable, side by side only when each tile has room for its label
                // (12rem; "THE DIRECTOR’S" is one unbreakable word), by the card's width, never the window's (FX-15).
                <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))] gap-2 px-4 pb-1 pt-1" data-conflict-versions>
                  <Version who="Yours" text={it.mine} tone="mine" />
                  <Version who="The Director’s" text={it.theirs} tone="theirs" />
                </div>
              )}
              {!it.resolved && it.tooBig && on && (
                <p role="note" className={cn('border-t border-[var(--ds-hairline)] px-4 py-2.5 text-start text-[12px] leading-snug [overflow-wrap:anywhere]', MUTED)}>
                  {it.where.pageId ? TOO_BIG_NOTE : TOO_BIG_NO_PAGE_NOTE}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {more && <p className={cn('-mx-4 border-t border-[var(--ds-hairline)] px-4 pt-2.5 text-start text-[12px]', open.length > 0 && on && 'pb-2.5', MUTED)}>{more}</p>}
      {open.length > 0 && !on && (
        <p role="note" className={cn('mt-3 text-start text-[12px] leading-snug', MUTED)}>
          {OFF_NOTE}
        </p>
      )}
      {open.length > 0 && on && busy && (
        <p role="status" className={cn('-mx-4 border-t border-[var(--ds-hairline)] px-4 py-2.5 text-start text-[12px] leading-snug', MUTED)}>
          {BUSY_NOTE}
        </p>
      )}
      {open.length > 0 && on && (
        <QuestionFoot>
          {open.length > 1 && (
            <>
              <QuietAction disabled={!canAnswer || isPending('mine:all')} aria-busy={isPending('mine:all') || undefined} onClick={() => answer('mine:all', open.map((it) => it.id), 'mine')}>
                Keep all mine
              </QuietAction>
              {applicable.length > 0 && (
                <QuietAction disabled={!canAnswer || isPending('theirs:all')} aria-busy={isPending('theirs:all') || undefined} onClick={() => answer('theirs:all', applicable.map((it) => it.id), 'theirs')}>
                  Use all the Director’s
                </QuietAction>
              )}
            </>
          )}
          <QuietAction end data-not-now aria-disabled={isPending('not_now') || undefined} onClick={notNow}>
            {NOT_NOW}
          </QuietAction>
        </QuestionFoot>
      )}
    </CardShell>
  );
};
