// The layout card in the conversation (card 'layout_change'; LAY-1, docs/features/page-compositions.md § In chat): what
// the Director's set_page_layout, shuffle_layout or arrange_book changed, page by page, before → after as two small
// drawings and their names, and a family line for a family change. One Undo puts every page back exactly
// (undoLayoutChange) while the pages are as the change left them (layoutChangeIsCurrent); after that the card says the
// pages moved on. Free; ink only. It settles to its line once the chat has moved past it (shared/comic/settle.ts).

import React, { useState } from 'react';
import { ArrowRight, Undo2 } from 'lucide-react';
import type { Card } from '../../../shared/comic/doc';
import { layoutAudienceOf } from '../../../shared/comic/composition/audience';
import { layoutChangeIsCurrent, undoLayoutChange } from '../../../shared/comic/composition/change';
import { aspectValue } from '../../../shared/comic/composition/family';
import { cn } from '../../../lib/utils';
import { MUTED, RADIUS_PANEL } from '../../chat/studioDesign';
import { GhostButton } from '../board/ui';
import type { CardProps } from '../extensions';
import { CompositionThumb } from './CompositionThumb';
import { familyChangeWords, layoutChangeRows } from './layoutModel';

type LayoutChangeData = Extract<Card, { type: 'layout_change' }>;

/** Rows shown before "and N more pages". */
const SHOWN = 4;

export const LayoutChangeChatCard: React.FC<Pick<CardProps<LayoutChangeData>, 'card' | 'studio'>> = ({ card, studio }) => {
  const doc = studio.doc;
  const [undone, setUndone] = useState(false);
  const [all, setAll] = useState(false);
  if (!doc) return null;
  const kids = layoutAudienceOf(doc, studio.caps);
  const rows = layoutChangeRows(doc, card, kids);
  const family = familyChangeWords(card);
  const current = !undone && layoutChangeIsCurrent(doc, card);
  const aspect = aspectValue(doc.format.pageAspect);
  const shown = all ? rows : rows.slice(0, SHOWN);
  const undo = () => {
    setUndone(true);
    void studio.patch(undoLayoutChange(card), { label: 'Redo layout change', onFailed: () => setUndone(false) });
  };

  return (
    <section aria-label="Layout change" className={cn('flex min-w-0 flex-col gap-2 border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-3', RADIUS_PANEL)} data-testid="layout-change-card">
      {family && <p className="m-0 text-[12.5px] font-semibold text-[var(--ds-ink)]">{family}</p>}
      {shown.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {shown.map((r) => (
            <li key={r.pageId} className="flex min-w-0 items-center gap-2 text-[12px]" aria-label={`Page ${r.n}: ${r.before.name} to ${r.after.name}`}>
              <span className="w-12 shrink-0 font-medium text-[var(--ds-ink)]">Page {r.n}</span>
              <span className="w-7 shrink-0 opacity-60">
                <CompositionThumb boxes={r.before.boxes} aspect={aspect} />
              </span>
              <ArrowRight className={cn('h-3 w-3 shrink-0', MUTED)} aria-hidden />
              <span className="w-7 shrink-0">
                <CompositionThumb boxes={r.after.boxes} aspect={aspect} />
              </span>
              <span className="min-w-0 truncate text-[var(--ds-ink)]" aria-hidden>
                {r.after.name}
                <span className={MUTED}> · was {r.before.name}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {rows.length > SHOWN && !all && (
        <GhostButton size="xs" onClick={() => setAll(true)} className="self-start">
          and {rows.length - SHOWN} more {rows.length - SHOWN === 1 ? 'page' : 'pages'}
        </GhostButton>
      )}
      <div className="flex items-center gap-2">
        {current ? (
          <GhostButton size="xs" onClick={undo} data-testid="layout-change-undo">
            <Undo2 className="h-3 w-3" aria-hidden /> Undo
          </GhostButton>
        ) : (
          <p role="status" className={cn('m-0 text-[12px]', MUTED)}>
            {undone ? (kids ? 'Back to how it was.' : 'Put back as it was.') : 'The pages have changed since, so this can no longer be undone here.'}
          </p>
        )}
        {current && <span className={cn('text-[11.5px]', MUTED)}>Free</span>}
      </div>
    </section>
  );
};

export default LayoutChangeChatCard;
