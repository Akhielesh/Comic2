// What to look at in the whole comic (dr-eye; docs/features/comic-studio-v4.md § Review my comic): the chat's own list
// (reviewModel.ts reviewList: the same lines, order, words and number), each with Show me (in the device frames), a
// one-tap free fix where there is one, "Fix panel N" for a page check about one panel (it opens that panel's quick
// fixes under the row, the host's renderPanelFix: each shows its price and starts only on a tap), "Look closer at page
// N" (a direct ask to the Director, who states its small cost) and Set aside / Bring back (the #311 pattern: a note
// comes back when what it is about changes). A page that changed since it was drawn has "Open page N". One thing noted on
// many pages is one row that opens to its pages. Where the Panel sheet has no fixes (kidsControlsOf), the host gives
// onOpenPage instead and the button is "Open page N". Notes that are only about the plan stay in a closed group under
// the list. The card itself spends nothing. Keyboard: every action is a button; after Set aside, focus moves to the next
// row (or the heading), and stays put when the save failed.

import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, ExternalLink, Eye, MapPin, Paintbrush, Sparkles } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, HEADING, INK, MUTED, OVERLINE, TONE_TEXT, WRAP_TEXT } from '../../chat/studioDesign';
import { GhostButton } from '../board/ui';
import type { DirectorNote, DirectorNotePanelFix } from '../../../shared/comic/directorNotes';
import type { ClientAction } from '../../../shared/comic/doc';
import { notesSummary, type ReviewList, type ReviewRow } from './reviewModel';

export interface DirectorNotesCardProps {
  list: ReviewList;
  /** Set notes aside (true) or bring them back (false); the host patches the comic. `false` = it was not saved. */
  onDismiss?(notes: readonly DirectorNote[], dismissed: boolean): void | boolean | Promise<void | boolean>;
  /** Show the row's page in the device frames. */
  onShow?(row: ReviewRow): void;
  /** The note's free fix (fixRunOf). */
  onFix?(note: DirectorNote): void | Promise<void>;
  /** "Look closer at page N": a message to the Director. */
  onLook?(page: number): void;
  /** The place in the studio of a row without a note ("Open page 4", "Open the cover"). */
  onOpen?(client: ClientAction): void;
  /** A row's panel: its Panel sheet on the Fix tab, shown under it while its "Fix panel N" is open. */
  renderPanelFix?(panel: DirectorNotePanelFix, close: () => void): React.ReactNode;
  /** Instead of renderPanelFix: the page, where this person's panel fixes are ("Open page N"). */
  onOpenPage?(pageId: string): void;
  /** A note whose action is running (its buttons wait). */
  busyKey?: string | null;
  /** The heading's level inside the host (default 2). */
  headingLevel?: 2 | 3;
  className?: string;
}

type Where = 'rows' | 'plan' | 'aside';
const keysIn = (rows: readonly ReviewRow[]): string[] => rows.flatMap((r) => [r.key, ...keysIn(r.pages ?? [])]);

export const DirectorNotesCard: React.FC<DirectorNotesCardProps> = ({ list, onDismiss, onShow, onFix, onLook, onOpen, renderPanelFix, onOpenPage, busyKey, headingLevel = 2, className }) => {
  const id = useId();
  const listRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // After Set aside / Bring back the pressed row moves lists: focus follows to a stable place once the list updates.
  const [focusAfter, setFocusAfter] = useState<{ key: string; next?: string; from: Where } | null>(null);
  // The row whose panel fixes are open (one at a time), and the rows opened to their pages.
  const [fixOpen, setFixOpen] = useState<string | null>(null);
  const [pagesOpen, setPagesOpen] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!focusAfter) return;
    if (keysIn(list[focusAfter.from]).includes(focusAfter.key)) return; // the new doc has not arrived yet
    setFocusAfter(null);
    const root = listRef.current;
    const current = typeof document === 'undefined' ? null : document.activeElement;
    if (!root || (current && current !== document.body && !root.contains(current))) return;
    const target = focusAfter.next ? root.querySelector<HTMLElement>(`[data-note-first="${focusAfter.next}"]`) : null;
    (target ?? headingRef.current)?.focus();
  }, [focusAfter, list]);

  const dismiss = async (row: ReviewRow, notes: readonly DirectorNote[], value: boolean, rows: readonly ReviewRow[], from: Where) => {
    if (!onDismiss) return;
    const at = rows.findIndex((r) => r.key === row.key);
    const next = (rows[at + 1] ?? rows[at - 1])?.key;
    const saved = await onDismiss(notes, value);
    // A save that failed rolls the note back: nothing moved, so focus stays on the button.
    if (saved === false) return;
    setFocusAfter({ key: row.key, ...(next ? { next } : {}), from });
  };
  const togglePages = (key: string) =>
    setPagesOpen((was) => {
      const next = new Set(was);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const Heading = headingLevel === 3 ? 'h3' : 'h2';
  const renderRow = (row: ReviewRow, rows: readonly ReviewRow[], from: Where): React.ReactNode => {
    const { note, panel, pages } = row;
    const textId = `${id}-${row.key}`;
    const about = row.text ? `${textId}-where ${textId}` : `${textId}-where`;
    const busy = !!busyKey && keysIn([row]).includes(busyKey);
    const live = !note?.dismissed;
    const panelFix = renderPanelFix && panel && live ? panel : null;
    const fixesId = `${textId}-fixes`;
    const fixesOpen = !!panelFix && fixOpen === row.key;
    const eachId = `${textId}-pages`;
    const eachOpen = !!pages?.length && pagesOpen.has(row.key);
    // One thing on many pages is set aside once, for all of them.
    const quiet = note ? (note.readOnly ? [] : [note]) : (pages ?? []).flatMap((p) => (p.note && !p.note.readOnly ? [p.note] : []));
    // The first button of a row takes focus when the row before it goes.
    let first = true;
    const anchor = () => {
      if (!first) return {};
      first = false;
      return { 'data-note-first': row.key };
    };
    return (
      <li key={row.key} className="grid min-w-0 gap-1.5 border-t border-[var(--ds-hairline-soft)] py-3 first:border-t-0" data-note={row.key}>
        <p className={cn('m-0 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5', OVERLINE)}>
          <span id={`${textId}-where`}>{row.where}</span>
          {row.severity === 'major' && live && (
            <span className={cn('inline-flex items-center gap-1 normal-case tracking-normal', TONE_TEXT.warning)}>
              <AlertTriangle className="h-3 w-3" aria-hidden /> Fix first
            </span>
          )}
        </p>
        {row.text && (
          <p id={textId} className={cn('m-0 text-[length:var(--ds-text-sm)] leading-5', INK, WRAP_TEXT)}>
            {row.text}
          </p>
        )}
        <div className="flex min-w-0 flex-wrap gap-1.5">
          {pages?.length ? (
            <GhostButton size="xs" aria-describedby={about} aria-expanded={eachOpen} aria-controls={eachId} onClick={() => togglePages(row.key)} {...anchor()} data-note-pages={pages.length}>
              {eachOpen ? <ChevronUp className="h-3 w-3" aria-hidden /> : <ChevronDown className="h-3 w-3" aria-hidden />} {eachOpen ? 'Hide the pages' : `Show the ${pages.length} pages`}
            </GhostButton>
          ) : onShow && row.page !== undefined ? (
            <GhostButton size="xs" aria-describedby={about} {...anchor()} disabled={busy} onClick={() => onShow(row)}>
              <MapPin className="h-3 w-3" aria-hidden /> Show me
            </GhostButton>
          ) : null}
          {onFix && note?.fix && live ? (
            <GhostButton size="xs" aria-describedby={about} {...anchor()} disabled={busy} busy={busy} onClick={() => void onFix(note)} data-note-fix={note.fix.kind}>
              <Sparkles className="h-3 w-3" aria-hidden /> {note.fix.label}
              {note.fix.kind === 'relayout' || note.fix.kind === 'ops' ? <span className={MUTED}> · Free</span> : null}
            </GhostButton>
          ) : null}
          {panelFix ? (
            <GhostButton
              size="xs"
              aria-describedby={about}
              aria-expanded={fixesOpen}
              aria-controls={fixesId}
              {...anchor()}
              disabled={busy}
              onClick={() => setFixOpen(fixesOpen ? null : row.key)}
              data-note-panel-fix={panelFix.panel}
            >
              <Paintbrush className="h-3 w-3" aria-hidden /> Fix panel {panelFix.panel}
            </GhostButton>
          ) : null}
          {onOpenPage && panel && row.page && live ? (
            <GhostButton size="xs" aria-describedby={about} {...anchor()} disabled={busy} onClick={() => onOpenPage(panel.pageId)}>
              <ExternalLink className="h-3 w-3" aria-hidden /> Open page {row.page}
            </GhostButton>
          ) : null}
          {onOpen && row.open ? (
            <GhostButton size="xs" aria-describedby={about} {...anchor()} onClick={() => onOpen(row.open!.client)} data-note-open="">
              <ExternalLink className="h-3 w-3" aria-hidden /> {row.open.label}
            </GhostButton>
          ) : null}
          {onLook && note?.lookPage && live ? (
            <GhostButton size="xs" aria-describedby={about} {...anchor()} disabled={busy} onClick={() => onLook(note.lookPage!)} data-note-look={note.lookPage}>
              <Eye className="h-3 w-3" aria-hidden /> Look closer at page {note.lookPage}
            </GhostButton>
          ) : null}
          {onDismiss && quiet.length ? (
            <GhostButton size="xs" aria-describedby={about} {...anchor()} disabled={busy} onClick={() => void dismiss(row, quiet, live, rows, from)} data-note-dismiss={live ? 'dismiss' : 'restore'}>
              {live ? 'Set aside' : 'Bring back'}
            </GhostButton>
          ) : null}
        </div>
        {eachOpen ? (
          <ul id={eachId} className="m-0 min-w-0 list-none border-t border-[var(--ds-hairline-soft)] p-0 pl-3" data-testid="note-pages">
            {pages!.map((p) => renderRow(p, pages!, from))}
          </ul>
        ) : null}
        {fixesOpen && panelFix ? (
          <div id={fixesId} className="min-w-0 border-t border-[var(--ds-hairline-soft)] pt-2" data-testid="note-panel-fixes">
            {renderPanelFix!(panelFix, () => setFixOpen(null))}
          </div>
        ) : null}
      </li>
    );
  };
  const group = (from: 'plan' | 'aside', title: string) =>
    list[from].length ? (
      <details className="min-w-0" data-note-group={from}>
        <summary className={cn('tap-target cursor-pointer rounded-[var(--ds-radius-sm)] py-1 text-[12px] font-medium', MUTED, FOCUS_RING)}>
          {title} ({list[from].length})
        </summary>
        <ul className="m-0 list-none p-0">{list[from].map((r) => renderRow(r, list[from], from))}</ul>
      </details>
    ) : null;

  return (
    <section ref={listRef} aria-labelledby={`${id}-title`} className={cn('grid min-w-0 content-start gap-2', className)} data-testid="director-notes">
      <div className="grid gap-0.5">
        <Heading id={`${id}-title`} ref={headingRef} tabIndex={-1} className={cn('m-0 text-[length:var(--ds-text-base)] outline-none', HEADING, FOCUS_RING)}>
          The Director’s notes
        </Heading>
        <p className={cn('m-0 text-[12px] [overflow-wrap:anywhere]', MUTED)} role="status" aria-live="polite">
          {notesSummary(list)}
        </p>
      </div>
      {list.rows.length ? <ul className="m-0 list-none p-0">{list.rows.map((r) => renderRow(r, list.rows, 'rows'))}</ul> : null}
      {onLook && list.rows.some((r) => r.note?.lookPage) ? (
        <p className={cn('m-0 text-[12px]', MUTED)}>These come from checks the studio already ran, for free. “Look closer” asks the Director to look at the drawn page; it costs a little and says how much.</p>
      ) : null}
      {group('plan', 'Small things in the plan')}
      {group('aside', 'Set aside')}
    </section>
  );
};

export default DirectorNotesCard;
