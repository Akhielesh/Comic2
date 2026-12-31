// The studio header's breadcrumb (SH-C2): My comics › the comic › the board's area › the part you are on.
//
// - My comics leaves the studio. It shows from 1024 px; below, the panel's drawer starts with it and the header has no room.
// - The comic is its name field: click to rename, Enter or leaving it saves, Escape puts it back (as the header's title
//   always did). It sizes to its words, so the crumbs after it sit beside the name, and it is what shrinks first.
// - The area (Pages, Cast, …) shows while the board is on screen and goes back to the top of that area.
// - The part (Page 3, Maya, Cover) brings its card back into view with focus on it.
// The last crumb is the current page for screen readers. Truncation: the name shrinks first (to 5rem), then the area and
// the part, each ending in an ellipsis and never below a 44 px target (the tooltip has every word). A phone held upright
// has room for the name only (breadcrumbModel.ts): the trail folds into the drawer, and the name takes all the room
// there is. The breadcrumb never pushes the header's controls, so nothing scrolls sideways at 320 px.
// On a phone the next step sits under the name ("Next: pick a look") and a tap goes there: the stage strip is at the top
// of the board, which the person in the chat does not see. It is a button of its own in the header's second line, so the
// name's field takes the line above it, and it is covered while the name is being edited. The two lines share the one
// 44 px header, so neither is a 44 px target; the button reaches a little below the header to be easy to hit.
// A finished book at rest has no next step: its word ("Published") sits there instead, plain text inside the name's own
// 44 px target, read after the name by a screen reader.
// Ink only: muted words for the way back, ink for where you are.

import React, { useEffect, useId, useRef, useState } from 'react';
import { ArrowRight, ChevronRight } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, TRANSITION } from '../../chat/studioDesign';
import { useBoardPart, type BoardPartStore } from '../board/boardPartStore';
import type { BoardPart } from '../panel/partsModel';
import { breadcrumbCrumbs, type CrumbKey, type CrumbRoom } from './breadcrumbModel';

/** Where the breadcrumb goes past the comic: the board's area and the part you are on in it. */
export interface StudioTrail {
  area?: { label: string; onGo: () => void } | null;
  item?: { label: string; onGo: () => void } | null;
}

/**
 * The trail as the studio builds it: from the card the person is on, read here from the board's part store, so a move
 * between cards re-renders the breadcrumb and nothing else.
 */
export interface StudioTrailSource {
  partStore?: BoardPartStore | null;
  build: (part: BoardPart | null) => StudioTrail;
}

export interface StudioBreadcrumbProps extends StudioTrail {
  title: string;
  onRename: (title: string) => void;
  /** Leave the studio for My comics (omitted where the header has its own Back). */
  onMyComics?: () => void;
  /** The header's room: every crumb ('wide'), no My comics ('medium'), or the name alone ('narrow'). */
  room?: CrumbRoom;
  /** A finished book's word, under its name ("Published", at every width). */
  stage?: string;
  /** The next step, under the comic's name, one tap away (phones). It takes the line instead of `stage`. */
  next?: TitleNext;
}

/** The next step as the line under the comic's name. */
export interface TitleNext {
  /** The whole line: "Next: pick a look", "Waiting for your yes". */
  label: string;
  /** Where it goes, for a screen reader ("Opens the Look tab"). */
  hint?: string;
  onGo: () => void;
}

/**
 * The comic's name, editable in place; it sizes to its words. A hidden copy of the words sets the width, and the field
 * lies over it (absolutely placed), so the field's own intrinsic width (a browser gives a text field room for its widest
 * glyph even at size 1) never widens the name: it ends where its words do.
 */
export const TitleField: React.FC<{ title: string; onCommit: (title: string) => void; current?: boolean; stage?: string; next?: TitleNext }> = ({ title, onCommit, current, stage, next }) => {
  const [draft, setDraft] = useState(title);
  const lineId = useId();
  // The next step takes the line; a finished book has none, so its word stands there.
  const word = next ? undefined : stage;
  const editing = useRef(false);
  // Escape blurs the field, and blur saves; this tells that blur to put the name back instead (board/ui.tsx InlineField).
  const cancelled = useRef(false);
  useEffect(() => {
    if (!editing.current) setDraft(title);
  }, [title]);
  const commit = () => {
    editing.current = false;
    if (cancelled.current) {
      cancelled.current = false;
      setDraft(title);
      return;
    }
    const next = draft.trim().slice(0, 200);
    if (!next) {
      setDraft(title);
      return;
    }
    if (next !== title) onCommit(next);
  };
  const type = 'border border-transparent px-2 text-[15px] font-semibold tracking-tight coarse:text-base';
  // With a word under it, the name's line is 24 px and the word's 17 px, together inside the one 44 px header. A next step is
  // a target of its own: 24 px like the name's, so the two are 4 px taller than the header: they
  // end where it ends (nothing scrolls under a finger's area) and start above it, each line's words where they were.
  // Under a plain word the field covers both, its words in the top line (its bottom padding is the word's line). Over a
  // next step the field is its own line only, so a tap on the step is never a tap on the name. While the name is edited
  // the second line steps aside and the field takes both, its words in the middle. One tree for every case, so a step
  // that arrives or goes while the name is being typed never remounts the field.
  return (
    <span
      className={cn('inline-grid min-w-0 max-w-full', next && 'group/title content-center justify-items-start coarse:h-11')}
      style={next ? { position: 'relative', top: -1 } : undefined}
      data-hit-exempt={next ? 'the name and the next step under it share the one 44 px header' : undefined}
    >
      <span className={cn('relative inline-grid min-w-0 max-w-full', word && 'group/title content-center coarse:min-h-[44px]')}>
        <span aria-hidden className={cn('invisible min-w-0 overflow-hidden whitespace-pre', word || next ? 'leading-[22px] coarse:leading-6' : 'py-1 coarse:min-h-[44px]', type)} data-title-copy>
          {`${draft || ' '} `}
        </span>
        {word && (
          <span id={lineId} className="min-w-0 truncate px-2 pb-1 text-[11px] leading-[13px] text-[var(--ds-muted)] group-focus-within/title:invisible" data-title-stage>
            {word}
          </span>
        )}
        <input
          value={draft}
          onFocus={() => (editing.current = true)}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              (e.target as HTMLInputElement).blur();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              cancelled.current = true;
              setDraft(title);
              (e.target as HTMLInputElement).blur();
            }
          }}
          aria-label="Comic title"
          aria-describedby={word ? lineId : undefined}
          aria-current={current ? 'page' : undefined}
          title={draft}
          maxLength={200}
          spellCheck={false}
          enterKeyHint="done"
          style={next ? { paddingTop: 4 } : undefined}
          // 16 px on touch so focusing the title never zooms the page (iOS); ellipsis when it doesn't fit.
          className={cn(
            'absolute inset-0 h-full w-full min-w-0 truncate rounded-lg bg-transparent text-[var(--ds-ink)] outline-none hover:border-[var(--ds-hairline)] focus:border-[var(--ds-focus)] focus:bg-[var(--ds-surface-soft)]',
            type,
            // While the name is edited the second line hides, so its room goes to the field: the words centre in it.
            next ? 'py-0 focus:h-[calc(100%+22px)]' : cn('coarse:min-h-[44px]', word ? 'pb-[17px] pt-0 focus:pb-0' : 'py-1'),
            TRANSITION
          )}
        />
      </span>
      {next && (
        <button
          type="button"
          onClick={next.onGo}
          title={next.label}
          aria-describedby={next.hint ? lineId : undefined}
          data-title-next
          // Its words close under the name, the rest of its height below them.
          style={{ paddingTop: 2 }}
          className={cn(
            'relative inline-flex min-h-6 min-w-0 max-w-full items-start gap-1 rounded-[var(--ds-radius-control)] px-2 text-left text-[11px] font-medium leading-[13px] text-[var(--ds-ink)] group-has-[input:focus]/title:invisible',
            FOCUS_RING
          )}
        >
          <span className="min-w-0 truncate">{next.label}</span>
          <ArrowRight className="h-3 w-3 shrink-0" aria-hidden />
        </button>
      )}
      {next?.hint && (
        <span id={lineId} hidden>
          {next.hint}
        </span>
      )}
    </span>
  );
};

const CRUMB = `inline-flex h-8 min-w-11 max-w-full items-center rounded-[var(--ds-radius-control)] px-1.5 text-[13px] hover:bg-[var(--ds-hover)] coarse:h-11 ${FOCUS_RING}`;
const separator = <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--ds-muted)]" aria-hidden />;

export function StudioBreadcrumb({ title, onRename, onMyComics, area, item, room = 'wide', stage, next }: StudioBreadcrumbProps) {
  const crumbs = breadcrumbCrumbs({ myComics: !!onMyComics, room, area: area?.label, item: item?.label });
  const has = (key: CrumbKey) => crumbs.some((c) => c.key === key);
  const current = crumbs[crumbs.length - 1]?.key;
  const crumb = (key: Exclude<CrumbKey, 'title'>, label: string, onClick: () => void) => (
    <button
      type="button"
      onClick={onClick}
      aria-current={current === key ? 'page' : undefined}
      title={label}
      data-crumb={key}
      // A crumb gives way after the name: its words end in an ellipsis, but it stays a 44 px target.
      className={cn(CRUMB, current === key ? 'font-medium text-[var(--ds-ink)]' : 'text-[var(--ds-muted)] hover:text-[var(--ds-ink)]')}
    >
      <span className="min-w-0 truncate">{label}</span>
    </button>
  );
  const trail = has('area');
  return (
    // Clipped sideways only as a last resort (focus outlines keep their room above and below; the inset keeps the first one's).
    <nav aria-label="Breadcrumb" className="-ml-1 flex min-w-0 max-w-[28rem] flex-1 items-center overflow-x-clip pl-1" data-breadcrumb data-room={room}>
      <ol className="m-0 flex min-w-0 list-none items-center gap-0.5 p-0">
        {has('comics') && onMyComics && (
          <li className="flex shrink-0 items-center gap-0.5">
            {crumb('comics', 'My comics', onMyComics)}
            {separator}
          </li>
        )}
        {/* Alone, the name takes whatever room there is; with crumbs after it, it shrinks first, to a readable 5rem. */}
        <li className={cn('flex items-center', trail ? 'min-w-[5rem]' : 'min-w-0')}>
          <TitleField title={title} onCommit={onRename} current={current === 'title'} stage={stage} next={next} />
        </li>
        {trail && area && (
          <li className="flex max-w-[10rem] items-center gap-0.5">
            {separator}
            {crumb('area', area.label, area.onGo)}
          </li>
        )}
        {has('item') && item && (
          <li className="flex max-w-[10rem] items-center gap-0.5">
            {separator}
            {crumb('item', item.label, item.onGo)}
          </li>
        )}
      </ol>
    </nav>
  );
}

/** The studio header's breadcrumb, its trail built from the card the person is on (StudioTrailSource). */
export function LiveStudioBreadcrumb({ trail, ...props }: Omit<StudioBreadcrumbProps, 'area' | 'item'> & { trail?: StudioTrailSource }) {
  const part = useBoardPart(trail?.partStore);
  const built = trail?.build(part);
  return <StudioBreadcrumb {...props} area={built?.area} item={built?.item} />;
}
