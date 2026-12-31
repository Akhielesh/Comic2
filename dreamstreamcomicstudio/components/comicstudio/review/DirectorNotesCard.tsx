// The Director's notes on the whole comic (dr-eye; docs/features/comic-studio-v4.md § Review my comic): the ranked notes
// from what the studio already stored (shared/comic/directorNotes.ts), each with Show me (in the device frames), a
// one-tap free fix where there is one, "Fix panel N" for a page check about one panel (it opens that panel's quick
// fixes under the note, the host's renderPanelFix: each shows its price and starts only on a tap), "Look closer at page
// N" (a direct ask to the Director, who states its small cost) and Set aside / Bring back (the #311 pattern: a note
// comes back when what it is about changes). Where the Panel sheet has no fixes (kidsControlsOf), the host gives
// onOpenPage instead and the button is "Open page N". The card itself spends nothing. Keyboard: every action is a button; after
// Set aside, focus moves to the next note (or the heading), and stays put when the save failed.

import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, ExternalLink, Eye, MapPin, Paintbrush, Sparkles } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, HEADING, INK, MUTED, OVERLINE, TONE_TEXT, WRAP_TEXT } from '../../chat/studioDesign';
import { GhostButton } from '../board/ui';
import type { DirectorNote } from '../../../shared/comic/directorNotes';
import { notesSummary, SOURCE_WORDS } from './reviewModel';

export interface DirectorNotesCardProps {
  notes: readonly DirectorNote[];
  /** Set a note aside (true) or bring it back (false); the host patches the comic. `false` = it was not saved. */
  onDismiss?(note: DirectorNote, dismissed: boolean): void | boolean | Promise<void | boolean>;
  /** Show the note in the device frames (its page). */
  onShow?(note: DirectorNote): void;
  /** The note's free fix (fixRunOf). */
  onFix?(note: DirectorNote): void | Promise<void>;
  /** "Look closer at page N": a message to the Director. */
  onLook?(page: number): void;
  /** A note's panel (note.panelFix): its Panel sheet on the Fix tab, shown under it while its "Fix panel N" is open. */
  renderPanelFix?(note: DirectorNote, close: () => void): React.ReactNode;
  /** Instead of renderPanelFix: the note's page, where this person's panel fixes are ("Open page N"). */
  onOpenPage?(pageId: string): void;
  /** A note whose action is running (its buttons wait). */
  busyKey?: string | null;
  /** The heading's level inside the host (default 2). */
  headingLevel?: 2 | 3;
  className?: string;
}

const DEVICE_WORDS: Record<string, string> = { phone: 'phone', tablet: 'tablet', desktop: 'desktop' };

export const DirectorNotesCard: React.FC<DirectorNotesCardProps> = ({ notes, onDismiss, onShow, onFix, onLook, renderPanelFix, onOpenPage, busyKey, headingLevel = 2, className }) => {
  const id = useId();
  const live = notes.filter((n) => !n.dismissed);
  const aside = notes.filter((n) => n.dismissed);
  const listRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // After Set aside / Bring back the pressed row moves lists: focus follows to a stable place once the notes update.
  const [focusAfter, setFocusAfter] = useState<{ key: string; next?: string; dismissed: boolean } | null>(null);
  // The note whose panel fixes are open (one at a time).
  const [fixOpen, setFixOpen] = useState<string | null>(null);
  useEffect(() => {
    if (!focusAfter) return;
    const moved = notes.find((n) => n.key === focusAfter.key);
    if (moved && moved.dismissed !== focusAfter.dismissed) return; // the new doc has not arrived yet
    setFocusAfter(null);
    const root = listRef.current;
    const current = typeof document === 'undefined' ? null : document.activeElement;
    if (!root || (current && current !== document.body && !root.contains(current))) return;
    const target = focusAfter.next ? root.querySelector<HTMLElement>(`[data-note-first="${focusAfter.next}"]`) : null;
    (target ?? headingRef.current)?.focus();
  }, [focusAfter, notes]);

  const dismiss = async (note: DirectorNote, value: boolean, list: readonly DirectorNote[]) => {
    if (!onDismiss) return;
    const at = list.findIndex((n) => n.key === note.key);
    const next = (list[at + 1] ?? list[at - 1])?.key;
    const saved = await onDismiss(note, value);
    // A save that failed rolls the note back: nothing moved, so focus stays on the button.
    if (saved === false) return;
    setFocusAfter({ key: note.key, ...(next ? { next } : {}), dismissed: value });
  };

  const Heading = headingLevel === 3 ? 'h3' : 'h2';
  const row = (note: DirectorNote, list: readonly DirectorNote[]) => {
    const textId = `${id}-${note.key}`;
    const busy = busyKey === note.key;
    const page = note.target.page;
    const panelFix = renderPanelFix && note.panelFix && !note.dismissed ? note.panelFix : null;
    const fixesId = `${id}-${note.key}-fixes`;
    const fixesOpen = !!panelFix && fixOpen === note.key;
    return (
      <li key={note.key} className="grid min-w-0 gap-1.5 border-t border-[var(--ds-hairline-soft)] py-3 first:border-t-0" data-note={note.key}>
        <p className={cn('m-0 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5', OVERLINE)}>
          <span>{SOURCE_WORDS[note.source]}</span>
          {note.devices?.length ? <span className="normal-case tracking-normal">· {note.devices.map((d) => DEVICE_WORDS[d] ?? d).join(', ')}</span> : null}
          {note.severity === 'major' && !note.dismissed && (
            <span className={cn('inline-flex items-center gap-1 normal-case tracking-normal', TONE_TEXT.warning)}>
              <AlertTriangle className="h-3 w-3" aria-hidden /> Fix first
            </span>
          )}
        </p>
        <p id={textId} className={cn('m-0 text-[length:var(--ds-text-sm)] leading-5', INK, WRAP_TEXT)}>
          {note.text}
        </p>
        <div className="flex min-w-0 flex-wrap gap-1.5">
          {onShow && (note.target.pageId || page) ? (
            <GhostButton size="xs" aria-describedby={textId} data-note-first={note.key} disabled={busy} onClick={() => onShow(note)}>
              <MapPin className="h-3 w-3" aria-hidden /> Show me
            </GhostButton>
          ) : null}
          {onFix && note.fix && !note.dismissed ? (
            <GhostButton size="xs" aria-describedby={textId} disabled={busy} busy={busy} onClick={() => void onFix(note)} data-note-fix={note.fix.kind}>
              <Sparkles className="h-3 w-3" aria-hidden /> {note.fix.label}
              {note.fix.kind === 'relayout' || note.fix.kind === 'ops' ? <span className={MUTED}> · Free</span> : null}
            </GhostButton>
          ) : null}
          {panelFix ? (
            <GhostButton
              size="xs"
              aria-describedby={textId}
              aria-expanded={fixesOpen}
              aria-controls={fixesId}
              disabled={busy}
              onClick={() => setFixOpen(fixesOpen ? null : note.key)}
              data-note-panel-fix={panelFix.panel}
            >
              <Paintbrush className="h-3 w-3" aria-hidden /> Fix panel {panelFix.panel}
            </GhostButton>
          ) : null}
          {onOpenPage && note.panelFix && page && !note.dismissed ? (
            <GhostButton size="xs" aria-describedby={textId} disabled={busy} onClick={() => onOpenPage(note.panelFix!.pageId)}>
              <ExternalLink className="h-3 w-3" aria-hidden /> Open page {page}
            </GhostButton>
          ) : null}
          {onLook && note.lookPage && !note.dismissed ? (
            <GhostButton size="xs" aria-describedby={textId} disabled={busy} onClick={() => onLook(note.lookPage!)} data-note-look={note.lookPage}>
              <Eye className="h-3 w-3" aria-hidden /> Look closer at page {note.lookPage}
            </GhostButton>
          ) : null}
          {onDismiss && !note.readOnly ? (
            <GhostButton
              size="xs"
              aria-describedby={textId}
              disabled={busy}
              onClick={() => void dismiss(note, !note.dismissed, list)}
              data-note-dismiss={note.dismissed ? 'restore' : 'dismiss'}
              {...(!onShow ? { 'data-note-first': note.key } : {})}
            >
              {note.dismissed ? 'Bring back' : 'Set aside'}
            </GhostButton>
          ) : null}
        </div>
        {fixesOpen && panelFix ? (
          <div id={fixesId} className="min-w-0 border-t border-[var(--ds-hairline-soft)] pt-2" data-testid="note-panel-fixes">
            {renderPanelFix!(note, () => setFixOpen(null))}
          </div>
        ) : null}
      </li>
    );
  };

  return (
    <section ref={listRef} aria-labelledby={`${id}-title`} className={cn('grid min-w-0 content-start gap-2', className)} data-testid="director-notes">
      <div className="grid gap-0.5">
        <Heading id={`${id}-title`} ref={headingRef} tabIndex={-1} className={cn('m-0 text-[length:var(--ds-text-base)] outline-none', HEADING, FOCUS_RING)}>
          The Director’s notes
        </Heading>
        <p className={cn('m-0 text-[12px] [overflow-wrap:anywhere]', MUTED)} role="status" aria-live="polite">
          {notesSummary(notes)}
        </p>
      </div>
      {live.length ? <ul className="m-0 list-none p-0">{live.map((n) => row(n, live))}</ul> : null}
      {onLook && live.some((n) => n.lookPage) ? (
        <p className={cn('m-0 text-[12px]', MUTED)}>These come from checks the studio already ran, for free. “Look closer” asks the Director to look at the drawn page; it costs a little and says how much.</p>
      ) : null}
      {aside.length ? (
        <details className="min-w-0">
          <summary className={cn('cursor-pointer rounded-[var(--ds-radius-sm)] py-1 text-[12px] font-medium', MUTED, FOCUS_RING)}>Set aside ({aside.length})</summary>
          <ul className="m-0 list-none p-0">{aside.map((n) => row(n, aside))}</ul>
        </details>
      ) : null}
    </section>
  );
};

export default DirectorNotesCard;
