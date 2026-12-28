// The book's page family (LAY-1; docs/features/page-compositions.md § Page family): the families as cards (kids:
// Picture book, Quiet and Classic), each with one of its pages, and the variety (Steady, Varied, Bold) as a segmented
// row. "Use Cinematic, varied" lays out again every page the Director laid out (undrawn, not the person's pick, not
// hand-cut) in one change through studio.patch, with Undo: the same ops the Director's arrange_book commits
// (familyChangeOps). Free; ink only.

import React, { useId, useMemo, useState } from 'react';
import type { LayoutFamilyId, LayoutVariety } from '../../../shared/comic/doc';
import { layoutAudienceOf } from '../../../shared/comic/composition/audience';
import { cellsOn } from '../../../shared/comic/composition/cells';
import { aspectValue, defaultLayoutFormat, familyWords } from '../../../shared/comic/composition/family';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, MUTED, RADIUS_CONTROL, TRANSITION } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { Segmented } from '../../ds/Segmented';
import { AdaptiveSheet } from '../mobile/sheets/AdaptiveSheet';
import type { StudioController } from '../types';
import { CompositionThumb } from './CompositionThumb';
import { familyPreview, familyRows, VARIETIES, varietyWords } from './layoutModel';

export interface FamilyPickerProps {
  studio: StudioController;
  onDone?: () => void;
  className?: string;
}

export const FamilyPicker: React.FC<FamilyPickerProps> = ({ studio, onDone, className }) => {
  const doc = studio.doc;
  const kids = doc ? layoutAudienceOf(doc, studio.caps) : false;
  const cells = doc ? cellsOn(doc, studio.caps) : false;
  const rows = useMemo(() => (doc ? familyRows(doc, kids, cells) : []), [doc, kids, cells]);
  // The book's family when the sheet lists it (a kids book lists only calm ones), else the one a new comic of this kind
  // starts with (an older comic being laid out for the first time), else the first row.
  const [family, setFamily] = useState<LayoutFamilyId>(() => {
    const now = doc ? (doc.format.layoutFamily ?? defaultLayoutFormat(doc.format.kind, kids).layoutFamily) : undefined;
    return now && rows.some((r) => r.id === now) ? now : (rows[0]?.id ?? 'classic');
  });
  const [variety, setVariety] = useState<LayoutVariety>(() => doc?.format.layoutVariety ?? (kids ? 'steady' : 'varied'));
  const [note, setNote] = useState<string | null>(null);
  const groupId = useId();
  const preview = useMemo(() => (doc ? familyPreview(doc, family, variety, kids, cells) : null), [doc, family, variety, kids, cells]);
  if (!doc || !preview) return null;
  const aspect = aspectValue(doc.format.pageAspect);
  const same = doc.format.layoutFamily === family && (doc.format.layoutVariety ?? 'varied') === variety;
  const words = familyWords({ layoutFamily: family, layoutVariety: variety }) ?? '';
  const varieties = kids ? VARIETIES.filter((v) => v !== 'bold') : VARIETIES;
  // One card is always in the tab order: the chosen one, or the first when the choice is not listed.
  const tabbable = rows.some((r) => r.id === family) ? family : rows[0]?.id;

  const move = (by: number) => {
    const at = Math.max(0, rows.findIndex((r) => r.id === family));
    const next = rows[(at + by + rows.length) % rows.length];
    setFamily(next.id);
    document.getElementById(`${groupId}-${next.id}`)?.focus({ preventScroll: true });
  };

  const use = () => {
    if (same) return;
    setNote(`Pages are now ${words}.`);
    void studio.patch(preview.ops, { label: 'Undo page family', onFailed: () => setNote("The page family didn't change. Try again.") });
    onDone?.();
  };

  return (
    // Under reduced motion no button here eases: the popover's measure-then-show reveal and the focus ring on the first
    // card would otherwise start a transition (the PanelFixes rule).
    <div className={cn('flex min-w-0 flex-col gap-3 motion-reduce:[&_button]:transition-none', className)} data-testid="family-picker">
      <div
        role="radiogroup"
        aria-label={kids ? 'How the pages look' : 'Page family'}
        className="grid grid-cols-2 gap-2 sm:grid-cols-3"
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowDown') move(1);
          else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') move(-1);
          else return;
          e.preventDefault();
        }}
      >
        {rows.map((r) => {
          const on = r.id === family;
          return (
            <button
              key={r.id}
              id={`${groupId}-${r.id}`}
              type="button"
              role="radio"
              aria-checked={on}
              tabIndex={r.id === tabbable ? 0 : -1}
              onClick={() => setFamily(r.id)}
              className={cn(
                'flex min-w-0 items-start gap-2 border p-2 text-left',
                RADIUS_CONTROL,
                TRANSITION,
                FOCUS_RING,
                on ? 'border-[var(--ds-ink)] bg-[var(--ds-surface-strong)]' : 'border-[var(--ds-hairline)] bg-[var(--ds-surface)] hover:bg-[var(--ds-hover)]'
              )}
            >
              <span className="w-9 shrink-0">{r.sample && <CompositionThumb cells={r.sample.cells} shadow={r.sample.shadow} aspect={aspect} />}</span>
              <span className="min-w-0">
                <span className="block text-[12.5px] font-semibold text-[var(--ds-ink)]">
                  {r.name}
                  {r.current && <span className={cn('font-normal', MUTED)}> · now</span>}
                </span>
                <span className={cn('block text-[11px] leading-snug', MUTED)}>{r.blurb}</span>
              </span>
            </button>
          );
        })}
      </div>
      <Segmented<LayoutVariety>
        label={kids ? 'How much the pages change' : 'Variety'}
        value={variety}
        onChange={setVariety}
        fullWidth
        options={varieties.map((v) => ({ value: v, label: varietyWords(v).name, title: varietyWords(v).blurb }))}
      />
      <p className={cn('m-0 text-[12px] leading-snug', MUTED)}>{varietyWords(variety).blurb}. {same ? 'This is the book now.' : preview.words}</p>
      <div className="flex items-center gap-2">
        <Button size="sm" onClick={use} disabled={same} data-testid="family-use">
          Use {words}
        </Button>
        <span className={cn('text-[12px]', MUTED)}>Free · Undo puts it back</span>
      </div>
      <p role="status" aria-live="polite" className={cn('m-0 min-h-[1em] text-[12px]', MUTED)}>
        {note}
      </p>
    </div>
  );
};

export interface FamilySheetProps extends Omit<FamilyPickerProps, 'onDone' | 'className'> {
  open: boolean;
  onClose: () => void;
  anchorRef?: React.RefObject<HTMLElement | null>;
}

export const FamilySheet: React.FC<FamilySheetProps> = ({ open, onClose, anchorRef, studio }) => (
  <AdaptiveSheet
    open={open}
    onClose={onClose}
    label="Page family"
    {...(anchorRef ? { anchorRef, strategy: 'fixed' as const } : {})}
    placement="below"
    align="start"
    detents={['content']}
    className="w-[min(480px,calc(100vw-24px))]"
  >
    <div className="p-3" data-testid="family-sheet">
      <FamilyPicker studio={studio} onDone={onClose} />
    </div>
  </AdaptiveSheet>
);

export default FamilySheet;
