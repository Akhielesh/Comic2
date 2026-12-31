import React, { useEffect, useRef } from 'react';
import { cn } from '../../lib/utils';
import { DENSITY, FADE_IN, FOCUS_RING, RADIUS_CONTROL, WIDGET_CAPTION } from '../chat/studioDesign';
import { IconButton } from '../ds/IconButton';
import { SearchField } from '../ds/SearchField';
import { useAnnounce } from '../ds/announce';
import { Icon } from '../icons';
import { MOST_HITS, type Finding } from './useFind';

export const findWords = ({ query, hits, at, looking, more }: Finding): string => {
  if (!query.trim()) return '';
  if (!hits.length) return looking ? 'Looking' : 'Nothing found';
  const all = more ? `${MOST_HITS.toLocaleString()} or more` : `${hits.length.toLocaleString()}${looking ? ' so far' : ''}`;
  return at >= 0 ? `${(at + 1).toLocaleString()} of ${all}` : all;
};

export interface FindBarProps {
  finding: Finding;
  narrow: boolean;
  listOpen: boolean;
  onList: () => void;
  onClose: () => void;
}

/** The line under the bar while something is looked for. */
export const FindBar: React.FC<FindBarProps> = ({ finding, narrow, listOpen, onList, onClose }) => {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const input = root.current?.querySelector('input');
    input?.focus({ preventScroll: true });
    input?.select();
  }, []);
  const words = findWords(finding);
  useAnnounce(finding.looking ? null : words);
  const some = finding.hits.length > 0;
  return (
    <div
      ref={root}
      role="search"
      className={cn('flex shrink-0 items-center gap-0.5 border-b border-[var(--ds-hairline)] bg-[var(--ds-canvas)] px-2 py-1.5', FADE_IN)}
      onKeyDownCapture={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        } else if (e.key === 'Enter' && e.target instanceof HTMLInputElement && some) {
          e.preventDefault();
          finding.step(e.shiftKey ? -1 : 1);
        }
      }}
    >
      <SearchField label="Find in this file" placeholder="Find in this file" value={finding.query} onChange={finding.setQuery} maxLength={200} resultText={words} className="min-w-24 max-w-sm flex-1" />
      {narrow && some ? (
        // No room for a button of its own on a phone: the count opens the list.
        <button type="button" aria-label={`${words}. All matches`} aria-expanded={listOpen} onClick={onList} className={cn('shrink-0 px-1.5 text-center underline decoration-dotted underline-offset-4', WIDGET_CAPTION, RADIUS_CONTROL, DENSITY.coarse, FOCUS_RING)}>{words}</button>
      ) : (
        <span className={cn('shrink-0 px-1 text-center', narrow ? 'min-w-0' : 'min-w-24', WIDGET_CAPTION)}>{words}</span>
      )}
      <IconButton label="Match before" size="sm" disabled={!some} onClick={() => finding.step(-1)}><Icon name="chevron-up" className="size-4" /></IconButton>
      <IconButton label="Next match" size="sm" disabled={!some} onClick={() => finding.step(1)}><Icon name="chevron-down" className="size-4" /></IconButton>
      {narrow ? null : (
        <>
          <IconButton label="Same capitals" size="sm" aria-pressed={finding.matchCase} onClick={() => finding.setMatchCase(!finding.matchCase)} className="aria-pressed:bg-[var(--ds-well-strong)]"><Icon name="letters" className="size-4" /></IconButton>
          <IconButton label="All matches" size="sm" disabled={!some} aria-pressed={listOpen} onClick={onList} className="aria-pressed:bg-[var(--ds-well-strong)]"><Icon name="list" className="size-4" /></IconButton>
        </>
      )}
      <IconButton label="Close find" size="sm" onClick={onClose} className="ms-auto"><Icon name="close" className="size-4" /></IconButton>
    </div>
  );
};
