import React, { createContext, useContext, useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import { FOCUS_RING, INK, TRANSITION, WIDGET_EDGE, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_OPENS, WIDGET_TITLE } from '../../studioDesign';
import { useCardFrame } from './flow';
import { useWholeLines } from './preview';
import './glance.css';

// The ground every card stands on. It belongs to the answer around it (docs/design/widgets.md): a light hairline and no
// shadow, no margin of its own there (the frame and the answer keep the rhythm), and no entrance of its own (the frame
// plays one, once).
//
//  - `card`: an edge, its padding inside. For something with parts, or something that opens.
//  - `plain`: no edge and no padding, so its words line up with the text above. For a glance. Only in an answer:
//    anywhere else (the expanded view, a board, the gallery wall) a plain card is an ordinary one.
//
// A surface inside a surface draws no edge: there is never a box in a box.
//
// A card that opens (`onOpen`) is one target: its title is the button and reaches over the whole card. Controls and
// links inside it stay their own.

export type SurfaceTone = 'card' | 'plain';

const InsideSurface = createContext(false);
const OpenContext = createContext<(() => void) | undefined>(undefined);

interface SurfaceProps {
  /** Left-aligned header content (title, subtitle). */
  header?: React.ReactNode;
  /** Right-aligned header content (a figure, controls). */
  right?: React.ReactNode;
  tone?: SurfaceTone;
  /** Opens the card. Its SurfaceTitle becomes the button. Never on a card that shows a price or spends. */
  onOpen?: () => void;
  /**
   * Kept for callers and model data that still pass a colour. Identity comes from the content (a chart's series, a
   * status chip), never from the card edge.
   */
  accent?: string;
  /** Optional footer row, divided from the body by a hairline. */
  footer?: React.ReactNode;
  className?: string;
  children?: React.ReactNode;
}

export const Surface: React.FC<SurfaceProps> = ({ header, right, tone = 'card', onOpen, footer, className = '', children }) => {
  const frame = useCardFrame();
  const inside = useContext(InsideSurface);
  const plain = tone === 'plain' && frame.inAnswer && !frame.edged;
  const bare = !plain && (inside || frame.edged);
  return (
    <InsideSurface.Provider value>
      <OpenContext.Provider value={onOpen}>
        <div
          data-surface={plain ? 'plain' : bare ? 'bare' : 'card'}
          data-opens={onOpen ? '' : undefined}
          className={cn(!frame.framed && !inside && 'my-2', plain || bare ? 'text-[var(--ds-ink)]' : WIDGET_EDGE, onOpen && 'relative', onOpen && !plain && !bare && WIDGET_OPENS, className)}
        >
          {(header || right) && (
            <div data-surface-header="" className="flex items-start justify-between gap-3 px-[var(--widget-pad)] pb-2 pt-[var(--widget-pad)]">
              <div className="min-w-0">{header}</div>
              {right && <div className="shrink-0 text-right">{right}</div>}
            </div>
          )}
          {children}
          {footer && <div className="border-t border-[var(--ds-hairline-soft)] px-[var(--widget-pad)] py-2">{footer}</div>}
        </div>
      </OpenContext.Provider>
    </InsideSurface.Provider>
  );
};

/** The body of a card on the card's own padding, so a plain card's words stay on the answer's left edge. A body that begins the card has the same space above it; one that only begins a group under the header does not. */
export const SurfaceBody: React.FC<{ className?: string; children?: React.ReactNode }> = ({ className, children }) => (
  <div data-surface-body="" className={cn('px-[var(--widget-pad)] pb-[var(--widget-pad)] [[data-surface]>&:first-child]:pt-[var(--widget-pad)]', className)}>{children}</div>
);

/** The card's name: the size of the answer's own words, semibold, two lines at most. The button of a card that opens. */
export const SurfaceTitle: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = '' }) => {
  const open = useContext(OpenContext);
  if (!open) return <h3 className={cn(WIDGET_TITLE, className)}>{children}</h3>;
  return (
    <h3 className={cn(WIDGET_TITLE, className)}>
      <button type="button" data-open-title="" onClick={open} className="text-left outline-none">{children}</button>
    </h3>
  );
};

/** One quiet line under the name. */
export const SurfaceSubtitle: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = '' }) => (
  <p className={cn('m-0 truncate', WIDGET_LABEL, className)}>{children}</p>
);

// A reusable "More / Less detail" disclosure so every card expands the same way.
export const Expandable: React.FC<{
  moreLabel?: string;
  lessLabel?: string;
  /** Render expanded on first paint (used by the detailed density mode). */
  defaultOpen?: boolean;
  children: React.ReactNode;
}> = ({ moreLabel = 'More detail', lessLabel = 'Less detail', defaultOpen = false, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div className="border-t border-[var(--ds-hairline-soft)]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn('flex w-full items-center justify-between gap-2 px-[var(--widget-pad)] py-2 text-left font-medium can-hover:hover:text-[var(--ds-ink)] coarse:min-h-11', WIDGET_LABEL, TRANSITION, FOCUS_RING, '-outline-offset-2')}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
      >
        {open ? lessLabel : moreLabel}
        <ChevronDown className={cn('size-4 shrink-0 transition-transform duration-[var(--ds-motion-medium)] motion-reduce:transition-none', open && 'rotate-180')} aria-hidden="true" />
      </button>
      {open && <div id={id} className="ds-fade-in">{children}</div>}
    </div>
  );
};

/**
 * A long body in a full card (a document, a transcript). It ends on a whole line with the rest one press away, so there
 * is never a scroller inside the page's own scroll. The expanded view, and a row that ends its cards itself, show it all.
 */
export const LongBody: React.FC<{ limit?: number; more?: string; className?: string; children: React.ReactNode }> = ({ limit = 448, more = 'Show all', className, children }) => {
  const { edged } = useCardFrame();
  const [all, setAll] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const measured = useWholeLines(ref, !all && !edged, limit);
  const cut = all || edged ? null : measured;
  return (
    <>
      <div
        className={cut === null ? undefined : 'overflow-hidden'}
        style={cut === null ? undefined : { height: cut }}
        onFocus={(e) => {
          // The keyboard went past the cut: show the rest rather than something that cannot be seen.
          if (cut === null || e.target.getBoundingClientRect().top < e.currentTarget.getBoundingClientRect().bottom) return;
          e.currentTarget.scrollTop = 0;
          setAll(true);
        }}
      >
        <div ref={ref} className={className}>{children}</div>
      </div>
      {cut !== null && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className={cn('mt-1 flex w-full items-center justify-between gap-2 px-[var(--widget-pad)] py-2 text-left coarse:min-h-11', WIDGET_LABEL_SIZE, INK, 'font-medium', FOCUS_RING, '-outline-offset-2')}
        >
          {more}
          <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
        </button>
      )}
    </>
  );
};
