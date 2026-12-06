// The quiet row under a box after typing help fixed words (docs/features/voice-dictation.md § Typing help):
// "Fixed 3 words · Undo". "Fixed 3 words" opens the list, one line a change ("dragun → dragon") with Change back; on a
// phone it is the studio's bottom sheet, elsewhere an Atlas popover (the same presentation as the Book card's pickers).
// Ink on paper (CHIP outline, no hue), no motion (nothing slides in), and it mirrors in RTL: the list takes the row's
// own direction, also where it is portalled out of the page's RTL subtree. Both controls are 44 px under a coarse
// pointer and in the Tab order; the polite "Fixed 3 words" line is said by useTypingHelp, once a pause. After a Change
// back the focus moves to the next change's Change back (else the one before); the last one hands it back to the box.

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { CHIP, CHIP_VARIANT } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { PicturePicker } from '../simple/PicturePicker';
import { isRtl } from '../conversation/cards/OptionsCard';
import type { TypingHelp } from './useTypingHelp';

/** The row's two controls: a quiet pill (CHIP outline), 44 px under a coarse pointer. */
const PILL = cn(CHIP, CHIP_VARIANT.outline, 'h-auto min-h-7 px-2.5 text-xs hover:text-[var(--ds-ink)]');

export interface TypingHelpRowProps {
  help: Pick<TypingHelp, 'batch' | 'undo' | 'revert'>;
  /** Forces the list's presentation (the gallery and the QA scene); by default the screen decides. */
  presentation?: 'sheet' | 'popover';
  /** Opens the list at once (the gallery and the QA scene). */
  defaultOpen?: boolean;
  className?: string;
}

export const fixedLabel = (n: number): string => (n === 1 ? 'Fixed 1 word' : `Fixed ${n} words`);

export const TypingHelpRow: React.FC<TypingHelpRowProps> = ({ help, presentation, defaultOpen = false, className }) => {
  const [open, setOpen] = useState(defaultOpen);
  const [dir, setDir] = useState<'ltr' | 'rtl'>('ltr');
  const rowRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  /** The change whose Change back takes the focus once the list has redrawn. */
  const focusNext = useRef<number | null>(null);
  const changes = help.batch?.changes ?? [];
  const hasRow = changes.length > 0;
  // The list closes with the row (an Undo, a send, the last Change back).
  useEffect(() => {
    if (!changes.length) setOpen(false);
  }, [changes.length]);
  // The list is portalled (a popover or the phone's sheet): it reads the row's own direction before it paints.
  useLayoutEffect(() => {
    if (hasRow) setDir(isRtl(rowRef.current) ? 'rtl' : 'ltr');
  }, [hasRow, open]);
  useEffect(() => {
    const id = focusNext.current;
    if (id === null) return;
    focusNext.current = null;
    listRef.current?.querySelector<HTMLButtonElement>(`[data-change-back="${id}"]`)?.focus();
  }, [changes]);
  if (!changes.length) return null;
  const label = fixedLabel(changes.length);
  return (
    <div ref={rowRef} className={cn('flex min-w-0 flex-wrap items-center gap-1.5 coarse:min-h-11', className)} data-typing-help-row="">
      <PicturePicker
        title="Words I fixed"
        open={open}
        onOpenChange={setOpen}
        presentation={presentation}
        trigger={(p) => (
          <Button ref={p.ref} type="button" variant="ghost" size="sm" className={PILL} aria-haspopup={p['aria-haspopup']} aria-expanded={p['aria-expanded']} onClick={p.onClick}>
            {label}
          </Button>
        )}
      >
        <ul ref={listRef} dir={dir} className="flex min-w-0 flex-col gap-1" data-typing-help-list="">
          {changes.map((c, i) => (
            <li key={c.id} className="flex min-w-0 items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-1.5 text-sm text-[var(--ds-ink)]">
                <bdi className="truncate text-[var(--ds-muted)] line-through decoration-[var(--ds-hairline)]">{c.from}</bdi>
                <ArrowRight className="size-3.5 shrink-0 text-[var(--ds-muted)] rtl:rotate-180" aria-hidden="true" />
                <bdi className="truncate">{c.to}</bdi>
                <span className="sr-only">{`: ${c.from} was changed to ${c.to}`}</span>
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-change-back={c.id}
                onClick={() => {
                  focusNext.current = (changes[i + 1] ?? changes[i - 1])?.id ?? null;
                  help.revert(c.id);
                }}
                aria-label={`Change back: ${c.to} to ${c.from}`}
              >
                Change back
              </Button>
            </li>
          ))}
        </ul>
      </PicturePicker>
      <span aria-hidden="true" className="text-xs text-[var(--ds-muted)]">
        ·
      </span>
      <Button type="button" variant="ghost" size="sm" className={PILL} onClick={help.undo} aria-label={`Undo: put back the ${changes.length === 1 ? 'word' : 'words'} as you typed ${changes.length === 1 ? 'it' : 'them'}`}>
        Undo
      </Button>
    </div>
  );
};
