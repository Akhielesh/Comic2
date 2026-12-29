// The parts of a question the Director asks: its choices as rows, and the quiet actions under them. The options card and
// the conflict card are both made of these, so every question reads and works the same.
//
// The card is the list: a row runs edge to edge with a hairline above it, never a box in a box. A wide card puts what a
// choice means beside its name, so the choices compare down one column; a narrow one puts it under. Choices that need no
// explaining are short buttons in one line. Everything is ink or muted ink: a price is words in the row, and nothing
// coloured sits beside it.
//
// Keys: Up and Down (or Left and Right, mirrored right to left) move between choices, Home and End jump, and a number
// picks the choice with that number while the card has focus. The numbers show where there is a keyboard; typing one in
// the message box picks it too (shared/comic/settle.ts matchChoices).

import React from 'react';
import { Check } from 'lucide-react';
import type { OptionChoice } from '../../../../shared/comic/doc';
import { cn } from '../../../../lib/utils';
import { FOCUS_ITEM, FOCUS_RING, HAIRLINE, INK, MUTED, RADIUS_CONTROL } from '../../../chat/studioDesign';

/** What picking it means, in the server's words (a paid choice's price is among them). */
export const choiceLine = (c: OptionChoice): string | undefined => c.consequence?.trim() || c.description?.trim() || undefined;

/** Names alone say it all: short, nothing to explain, nothing recommended. They sit side by side. */
export const plainChoices = (choices: readonly OptionChoice[]): boolean => choices.length > 0 && choices.every((c) => !choiceLine(c) && !c.recommended && c.label.trim().length <= 28);

/** The rows' frame: edge to edge in a CardShell, and the container the rows measure (the card's width, never the window's). */
export const QUESTION_LIST = '-mx-4 divide-y divide-[var(--ds-hairline)] border-t border-[var(--ds-hairline)] [container-type:inline-size]';

type RowProps = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  choice: OptionChoice;
  on?: boolean;
  /** Its number, shown where there is a keyboard to press it on. */
  n?: number;
  /** Several may be picked: a box to tick in place of the number. */
  multi?: boolean;
  faded?: boolean;
  /** Its picture, at the start of the row (a phone, where a tile is too narrow for the words). */
  art?: React.ReactNode;
  /** Replaces the choice's own line (the conflict card isolates a version written right to left). */
  line?: React.ReactNode;
};

const Mark: React.FC<{ on?: boolean; n?: number; multi?: boolean }> = ({ on, n, multi }) => {
  if (multi) {
    return (
      <span aria-hidden className={cn('grid size-4 shrink-0 place-items-center rounded-[5px] border', on ? 'border-[var(--ds-ink)] bg-[var(--ds-ink)] text-[var(--ds-canvas)]' : 'border-[var(--ds-control-border)]')}>
        {on && <Check className="size-3" strokeWidth={3} />}
      </span>
    );
  }
  if (on) return <Check className={cn('size-4 shrink-0', INK)} strokeWidth={2.5} aria-hidden />;
  return n === undefined ? null : (
    <span aria-hidden data-choice-number className={cn('w-4 shrink-0 text-center text-[12px] tabular-nums leading-5', MUTED)}>
      {n}
    </span>
  );
};

/** One choice as a row: its name, what it means, and the word "Recommended". */
export const QuestionRow: React.FC<RowProps> = ({ choice: c, on, n, multi, faded, art, line: lineNode, className, ...rest }) => {
  const line = lineNode ?? choiceLine(c);
  const mark = (on || multi || n !== undefined) && (
    <span className={cn('flex h-5 items-center', !on && !multi && 'coarse:hidden')}>
      <Mark on={on} n={n} multi={multi} />
    </span>
  );
  return (
    <button
      type="button"
      aria-pressed={!!on}
      aria-keyshortcuts={n !== undefined && n <= 9 ? String(n) : undefined}
      data-option-text={c.id}
      className={cn(
        'flex min-h-11 w-full min-w-0 items-start gap-3 px-4 py-3 text-start transition-colors duration-[var(--ds-motion-fast)] motion-reduce:transition-none disabled:cursor-not-allowed',
        FOCUS_ITEM,
        on ? 'bg-[var(--ds-active)] disabled:opacity-100' : 'enabled:hover:bg-[var(--ds-hover)] enabled:active:bg-[var(--ds-active)] disabled:opacity-50',
        faded && 'opacity-45',
        className
      )}
      {...rest}
    >
      {art ?? mark}
      <span
        className={cn(
          'flex min-w-0 flex-1 flex-col gap-0.5',
          line && '[@container(min-width:32rem)]:grid [@container(min-width:32rem)]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] [@container(min-width:32rem)]:gap-x-4'
        )}
      >
        <span className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 [@container(min-width:32rem)]:justify-start">
          <span className="min-w-0 text-[14px] font-medium leading-5 text-[var(--ds-ink)] [overflow-wrap:anywhere]">{c.label}</span>
          {c.recommended && (
            <span data-recommended className={cn('text-[12px] leading-5', MUTED)}>
              Recommended
            </span>
          )}
        </span>
        {line && (
          <span data-consequence className={cn('text-[13px] leading-5 [overflow-wrap:anywhere]', MUTED)}>
            {line}
          </span>
        )}
      </span>
      {art && (on || multi) && mark}
    </button>
  );
};

/** One choice whose name says it all: a short button. */
export const QuestionPick: React.FC<RowProps> = ({ choice: c, on, n, multi, faded, art: _art, line: _line, className, ...rest }) => (
  <button
    type="button"
    aria-pressed={!!on}
    aria-keyshortcuts={n !== undefined && n <= 9 ? String(n) : undefined}
    data-option-text={c.id}
    className={cn(
      `inline-flex min-h-9 max-w-full items-center gap-2 border px-3 py-1.5 text-start text-[14px] font-medium leading-5 text-[var(--ds-ink)] transition-colors duration-[var(--ds-motion-fast)] motion-reduce:transition-none disabled:cursor-not-allowed coarse:min-h-11 coarse:px-4 ${RADIUS_CONTROL} ${FOCUS_RING}`,
      on
        ? 'border-[var(--ds-ink)] bg-[var(--ds-active)] disabled:opacity-100'
        : 'border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] enabled:hover:border-[var(--ds-control-border-hover)] enabled:hover:bg-[var(--ds-hover)] disabled:opacity-50',
      faded && 'opacity-45',
      className
    )}
    {...rest}
  >
    {(on || multi) && <Mark on={on} multi={multi} />}
    <span className="min-w-0 [overflow-wrap:anywhere]">{c.label}</span>
  </button>
);

/** The line of quiet actions that ends every live question. "Not now" sits at its far end (QuietAction `end`). */
export const QuestionFoot: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => (
  <div data-question-foot className={cn('-mx-4 -mb-4 flex flex-wrap items-center gap-x-1 border-t border-[var(--ds-hairline)] px-2 py-1', className)}>
    {children}
  </div>
);

export const QuietAction = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement> & { end?: boolean }>(({ end, className, children, ...rest }, ref) => (
  <button
    ref={ref}
    type="button"
    className={cn(
      `inline-flex min-h-9 items-center gap-1.5 px-2 text-[13px] font-medium transition-colors duration-[var(--ds-motion-fast)] motion-reduce:transition-none enabled:hover:bg-[var(--ds-hover)] disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:opacity-50 coarse:min-h-11 coarse:text-[14px] ${RADIUS_CONTROL} ${FOCUS_RING}`,
      end ? `ms-auto ${MUTED} hover:text-[var(--ds-ink)]` : INK,
      className
    )}
    {...rest}
  >
    {children}
  </button>
));
QuietAction.displayName = 'QuietAction';

export const NOT_NOW = 'Not now';

/** The page runs right to left here (arrow keys mirror). */
export const isRtl = (el: HTMLElement | null): boolean => {
  if (!el) return false;
  try {
    if (getComputedStyle(el).direction === 'rtl') return true;
  } catch {
    /* no layout (tests) */
  }
  return (el.closest('[dir]')?.getAttribute('dir') || '').toLowerCase() === 'rtl';
};

/** Keys on a question's choices (the group's onKeyDown): arrows, Home and End move the focus; a number picks the choice
 *  that carries it (aria-keyshortcuts), or the one in that place where the choices carry none. */
export const onChoiceKeys = (e: React.KeyboardEvent<HTMLElement>): void => {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const all = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[data-option-text],[data-option-tile]')).filter((b) => !b.disabled);
  if (!all.length) return;
  if (/^[1-9]$/.test(e.key)) {
    const rows = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[data-option-text],[data-option-tile]'));
    const at = rows.some((b) => b.hasAttribute('aria-keyshortcuts')) ? rows.find((b) => b.getAttribute('aria-keyshortcuts') === e.key) : rows[Number(e.key) - 1];
    if (!at || at.disabled) return;
    e.preventDefault();
    at.focus();
    at.click();
    return;
  }
  const rtl = isRtl(e.currentTarget);
  const here = all.indexOf(document.activeElement as HTMLButtonElement);
  const step = e.key === 'ArrowDown' || e.key === (rtl ? 'ArrowLeft' : 'ArrowRight') ? 1 : e.key === 'ArrowUp' || e.key === (rtl ? 'ArrowRight' : 'ArrowLeft') ? -1 : 0;
  const to = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : step ? (here + step + all.length) % all.length : -1;
  if (to < 0) return;
  e.preventDefault();
  all[to].focus();
};
