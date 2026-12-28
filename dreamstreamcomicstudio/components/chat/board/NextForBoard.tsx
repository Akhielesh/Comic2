// The space after the last tile offers what could come next, drawn as tiles that are not there yet.
import React from 'react';
import { ClipboardPaste, Plus, Search, type LucideIcon } from 'lucide-react';
import type { SmartPick } from '../../../services/smartPicks';
import { cn } from '../../../lib/utils';
import { CLIP_TEXT, FOCUS_RING, MUTED, RADIUS_PANEL, TWO_LINE_TEXT } from '../studioDesign';
import { tileIcon } from './tileWords';

const Offer: React.FC<{ icon: LucideIcon; title: string; text: string; label: string; onClick: () => void }> = ({ icon: Icon, title, text, label, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={label}
    className={cn('flex h-full w-full min-w-0 flex-col items-start gap-1.5 border border-dashed border-[var(--ds-control-border)] p-3 text-left transition-colors duration-[var(--ds-motion-medium)] hover:border-solid hover:bg-[var(--ds-hover)]', RADIUS_PANEL, FOCUS_RING)}
  >
    <span className="flex w-full min-w-0 items-center gap-2">
      <Icon className={cn('size-4 shrink-0', MUTED)} aria-hidden="true" />
      <span className={cn('flex-1 text-[13px] font-medium leading-5 text-[var(--ds-ink)]', CLIP_TEXT)}>{title}</span>
      <Plus className={cn('size-4 shrink-0', MUTED)} aria-hidden="true" />
    </span>
    <span className={cn('text-xs leading-4', MUTED, TWO_LINE_TEXT)}>{text}</span>
  </button>
);

export interface NextForBoardProps {
  picks: readonly SmartPick[];
  onAdd: (pick: SmartPick) => void;
  onImport: () => void;
  onMore: () => void;
}

/** Up to three offers, the best first. The last one is always "Add something". */
export const nextForBoard = ({ picks, onAdd, onImport, onMore }: NextForBoardProps): { key: string; node: React.ReactNode }[] => [
  ...picks.slice(0, 2).map((pick) => ({
    key: pick.label,
    node: <Offer icon={tileIcon(pick.tile.tool)} title={pick.label} text={pick.reason.charAt(0).toUpperCase() + pick.reason.slice(1)} label={`Add ${pick.label} to this board`} onClick={() => onAdd(pick)} />
  })),
  ...(picks.length < 2 ? [{ key: 'own', node: <Offer icon={ClipboardPaste} title="Your own numbers" text="Paste a table or drop a file on this board" label="Add your own numbers" onClick={onImport} /> }] : []),
  { key: 'more', node: <Offer icon={Search} title="Add something" text="Search prices, places, news and more" label="Add something to this board" onClick={onMore} /> }
];
