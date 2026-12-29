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
// On a phone the comic's stage ("Drawing") sits under the name in small muted words: the stage strip is at the top of the
// board there and scrolls away with the work. It is part of the name's 44 px target, read after the name by a screen
// reader, and covered while the name is being edited.
// Ink only: muted words for the way back, ink for where you are.

import React, { useEffect, useId, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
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
  /** The comic's stage in a word, under its name (phones; a finished book at every width). */
  stage?: string;
}

/**
 * The comic's name, editable in place; it sizes to its words. A hidden copy of the words sets the width, and the field
 * lies over it (absolutely placed), so the field's own intrinsic width (a browser gives a text field room for its widest
 * glyph even at size 1) never widens the name: it ends where its words do.
 */
export const TitleField: React.FC<{ title: string; onCommit: (title: string) => void; current?: boolean; stage?: string }> = ({ title, onCommit, current, stage }) => {
  const [draft, setDraft] = useState(title);
  const stageId = useId();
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
  // With the stage under it, the name's line is 24 px and the stage's 17 px, together inside the one 44 px target: the
  // field covers both, its words in the top line (its bottom padding is the stage's line), and the stage steps aside while
  // the name is being edited (the padding with it, so the words sit in the middle of the editing field).
  return (
    <span className={cn('relative inline-grid min-w-0 max-w-full', stage && 'group/title content-center coarse:min-h-[44px]')}>
      <span aria-hidden className={cn('invisible min-w-0 overflow-hidden whitespace-pre', stage ? 'leading-[22px] coarse:leading-6' : 'py-1 coarse:min-h-[44px]', type)} data-title-copy>
        {`${draft || ' '} `}
      </span>
      {stage && (
        <span id={stageId} className="min-w-0 truncate px-2 pb-1 text-[11px] leading-[13px] text-[var(--ds-muted)] group-focus-within/title:invisible" data-title-stage>
          {stage}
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
        aria-describedby={stage ? stageId : undefined}
        aria-current={current ? 'page' : undefined}
        title={draft}
        maxLength={200}
        spellCheck={false}
        enterKeyHint="done"
        // 16 px on touch so focusing the title never zooms the page (iOS); ellipsis when it doesn't fit.
        className={cn(
          'absolute inset-0 h-full w-full min-w-0 truncate rounded-lg bg-transparent text-[var(--ds-ink)] outline-none hover:border-[var(--ds-hairline)] focus:border-[var(--ds-focus)] focus:bg-[var(--ds-surface-soft)] coarse:min-h-[44px]',
          type,
          // While the name is edited the stage line hides, so its padding goes too: the words centre in the 44 px field.
          stage ? 'pb-[17px] pt-0 focus:pb-0' : 'py-1',
          TRANSITION
        )}
      />
    </span>
  );
};

const CRUMB = `inline-flex h-8 min-w-11 max-w-full items-center rounded-[var(--ds-radius-control)] px-1.5 text-[13px] hover:bg-[var(--ds-hover)] coarse:h-11 ${FOCUS_RING}`;
const separator = <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--ds-muted)]" aria-hidden />;

export function StudioBreadcrumb({ title, onRename, onMyComics, area, item, room = 'wide', stage }: StudioBreadcrumbProps) {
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
          <TitleField title={title} onCommit={onRename} current={current === 'title'} stage={stage} />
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
