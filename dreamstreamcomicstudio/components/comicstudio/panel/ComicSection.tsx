// The side panel's own section for the comic you are in (SH-C1): Ask the Director, then the comic's sections. Open (and in
// the phone drawer) they are the comic's parts tree (SH-C2, PartsTree: each character, each page with its drawn state, the
// cover), with "Find a page" on a long book. In the slim rail they are the tabs as icons. The comic's name, stage and next
// step are the header's and the status row's: the panel does not say them again.

import React, { useEffect, useRef, useState } from 'react';
import { MessageSquare } from 'lucide-react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { styleSamplesOn, type StudioCaps } from '../../../shared/comic/capabilities';
import type { StudioTab } from '../types';
import { boardTabsFor, CHANGED_WORD, ChangedDot } from '../board/boardNavigation';
import { cn } from '../../../lib/utils';
import { CLIP_TEXT } from '../../chat/studioDesign';
import { LivePartsTree, PageSearch, PAGE_SEARCH_MIN } from './PartsTree';
import type { PartTarget } from './partsModel';
import type { BoardPartStore } from '../board/boardPartStore';
import { PANEL_ROW, PANEL_ROW_CURRENT, PANEL_ROW_IDLE, PANEL_ROW_INK, PANEL_ROW_SHORT, RAIL_ITEM } from './panelStyles';

export interface ComicSectionProps {
  doc: ComicDoc;
  caps: StudioCaps;
  tab: StudioTab;
  /** Tabs the work changed since they were last open: a dot on each. */
  changedTabs?: ReadonlySet<StudioTab>;
  compact?: boolean;
  onSelect: (tab: StudioTab) => void;
  onConversation: () => void;
  /** The page open in the page editor (the tree's current row). */
  focusedPageId?: string | null;
  /** The card the person is on in the board (the tree's current row when it is in the open tab); only the tree reads it. */
  partStore?: BoardPartStore | null;
  /** Open a character's card, a page or the cover (an area opens through onSelect). */
  onOpenPart?: (target: Exclude<PartTarget, { kind: 'area' }>) => void;
}

export function ComicSection({ doc, caps, tab, changedTabs, compact = false, onSelect, onConversation, focusedPageId, partStore, onOpenPart }: ComicSectionProps) {
  const tabs = boardTabsFor(doc, caps, tab);
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const [query, setQuery] = useState('');
  useEffect(() => {
    // The rail: only when the tab or the layout changes, not on every list update.
    if (compact) refs.current[tabs.findIndex((item) => item.id === tab)]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [tab, compact]);
  const move = (event: React.KeyboardEvent, index: number) => {
    const next =
      event.key === 'ArrowDown' || event.key === 'ArrowRight' ? (index + 1) % tabs.length
      : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length
      : event.key === 'Home' ? 0
      : event.key === 'End' ? tabs.length - 1
      : -1;
    if (next < 0) return;
    event.preventDefault();
    refs.current[next]?.focus();
  };

  // The slim rail's board: the tabs as icons (open, the parts tree below takes their place).
  const tabList = (
    <div role="tablist" aria-label="Board" aria-orientation="vertical" className="flex shrink-0 flex-col items-center gap-1">
      {tabs.map((item, index) => {
        const selected = item.id === tab;
        const changed = !selected && !!changedTabs?.has(item.id);
        return (
          <button
            key={item.id}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="tab"
            id={`board-tab-${item.id}`}
            aria-label={changed ? `${item.label}${CHANGED_WORD}` : item.label}
            title={item.label}
            aria-selected={selected}
            aria-controls="board-panel"
            tabIndex={selected ? 0 : -1}
            data-action={item.id === 'media' ? 'media' : undefined}
            onClick={() => onSelect(item.id)}
            onKeyDown={(event) => move(event, index)}
            className={cn(RAIL_ITEM, 'relative', selected ? PANEL_ROW_CURRENT : PANEL_ROW_IDLE)}
          >
            <span className="flex h-5 w-5 shrink-0 items-center justify-center" aria-hidden>
              {item.icon}
            </span>
            {changed && <ChangedDot className="absolute right-2 top-2" />}
          </button>
        );
      })}
    </div>
  );

  const ask = (
    <button
      type="button"
      onClick={onConversation}
      aria-label="Ask the Director"
      title={compact ? 'Ask the Director' : undefined}
      className={cn(compact ? RAIL_ITEM : PANEL_ROW, !compact && PANEL_ROW_SHORT, PANEL_ROW_INK)}
    >
      <MessageSquare className="h-4 w-4 shrink-0" aria-hidden />
      {!compact && <span className={CLIP_TEXT}>Ask the Director</span>}
    </button>
  );

  if (compact) {
    return (
      <div role="group" aria-label="This comic" data-panel-comic="rail" className="flex flex-col items-center gap-1">
        {ask}
        {tabList}
      </div>
    );
  }

  const openPart = (target: PartTarget) => (target.kind === 'area' ? onSelect(target.tab) : onOpenPart?.(target));
  const searching = (Array.isArray(doc.pages) ? doc.pages.length : 0) > PAGE_SEARCH_MIN;

  return (
    <div role="group" aria-label="This comic" data-panel-comic="open" className="flex min-w-0 flex-col gap-0.5">
      {ask}
      {searching && <PageSearch doc={doc} query={query} onQuery={setQuery} onPage={(id) => onOpenPart?.({ kind: 'page', id })} />}
      {!(searching && query.trim()) && <LivePartsTree doc={doc} tabs={tabs} tab={tab} changedTabs={changedTabs} focusedPageId={focusedPageId} partStore={partStore} samplesOn={styleSamplesOn(caps)} onOpen={openPart} />}
    </div>
  );
}
