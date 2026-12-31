import React from 'react';
import { cn } from '../../../../lib/utils';
import { Icon, type IconName } from '../../../icons';
import { useAskChat } from '../../trip/askChat';
import { SurfaceTitle, useLinked } from '../kit';
import { FADE_IN, FOCUS_RING, RADIUS_CONTROL, STATUS_DOT, STATUS_INK, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LABEL_SIZE } from '../../studioDesign';

// Small parts the learning cards share: a line with code in it, the trail of a set, and a request to the chat.

/** The name of a card with a control beside it, or under it where there is no room for both. */
export const CardHead: React.FC<{ title: React.ReactNode; sub?: React.ReactNode; right?: React.ReactNode }> = ({ title, sub, right }) => (
  <div data-surface-header="" className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 px-[var(--widget-pad)] pb-2 pt-[var(--widget-pad)]">
    <div className="min-w-0 flex-1 basis-52">
      <SurfaceTitle>{title}</SurfaceTitle>
      {sub ? <p className={cn('m-0 mt-0.5', WIDGET_LABEL)}>{sub}</p> : null}
    </div>
    {right ? <div className="max-w-full shrink-0">{right}</div> : null}
  </div>
);

/** Words that may hold `code` or **strong** words. Nothing else is read as markup. */
export const RichLine: React.FC<{ children: string }> = ({ children }) => (
  <>
    {children.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g).map((part, i) => {
      if (/^`[^`\n]+`$/.test(part)) return <code key={i} className="rounded-[var(--ds-radius-sm)] bg-[var(--ds-well)] px-[0.15em] py-px font-mono text-[0.92em]">{part.slice(1, -1)}</code>;
      if (/^\*\*[^*\n]+\*\*$/.test(part)) return <strong key={i} className="font-semibold">{part.slice(2, -2)}</strong>;
      return part;
    })}
  </>
);

export type TrailState = 'right' | 'wrong' | 'done' | 'here' | 'next' | 'open';
export interface TrailStop {
  id: string;
  /** What a screen reader and the tooltip say: "Question 3, not right yet". */
  label: string;
  state: TrailState;
  /** How much of the trail it takes. 1 when left out. */
  weight?: number;
}
const TRAIL_FILL: Record<TrailState, string> = {
  right: STATUS_DOT.healthy,
  wrong: STATUS_DOT.error,
  done: 'bg-[var(--ds-ink)]',
  here: 'bg-[var(--ds-ink)]',
  next: 'bg-[color:color-mix(in_srgb,var(--ds-ink)_38%,transparent)]',
  open: 'bg-[var(--ds-well-strong)]'
};

/** A stop that goes somewhere, lit together with its row where the card links them. */
const TrailButton: React.FC<{ stop: TrailStop; onPick: () => void; children: React.ReactNode }> = ({ stop, onPick, children }) => {
  const link = useLinked(stop.id);
  return (
    <li {...link.bind} style={{ flexGrow: stop.weight ?? 1, flexBasis: 0 }} className={cn('min-w-0 transition-opacity duration-[var(--ds-motion-fast)] motion-reduce:transition-none', link.dim && 'opacity-50')}>
      <button type="button" aria-label={stop.label} aria-current={stop.state === 'here' ? 'step' : undefined} title={stop.label} onClick={onPick} className={cn('group/stop flex h-6 w-full items-center rounded-[var(--ds-radius-sm)]', FOCUS_RING)}>
        {children}
      </button>
    </li>
  );
};

/** Where one is in a set: a bar of stops that fill as they are done. With `onPick` each stop goes there. */
export const Trail: React.FC<{ stops: readonly TrailStop[]; label: string; onPick?: (index: number) => void; className?: string }> = ({ stops, label, onPick, className }) => {
  const bar = (s: TrailStop) => (
    <span className={cn('block w-full rounded-full transition-[height,background-color] duration-[var(--ds-motion-medium)] motion-reduce:transition-none', 'h-1.5', onPick && 'can-hover:group-hover/stop:h-2.5', TRAIL_FILL[s.state])} />
  );
  if (!onPick)
    return (
      <div role="img" aria-label={label} className={cn('flex h-3 min-w-0 items-center gap-1', stops.length > 24 && 'gap-px', className)}>
        {stops.map((s) => <span key={s.id} style={{ flexGrow: s.weight ?? 1, flexBasis: 0 }} className="min-w-0">{bar(s)}</span>)}
      </div>
    );
  return (
    <ol aria-label={label} className={cn('m-0 flex min-w-0 list-none items-center gap-1 p-0', stops.length > 24 && 'gap-px', className)}>
      {stops.map((s, i) => (
        <TrailButton key={s.id} stop={s} onPick={() => onPick(i)}>{bar(s)}</TrailButton>
      ))}
    </ol>
  );
};

/** A press that is only words: quiet beside the one real button of a card. */
export const WordButton = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement> & { icon?: IconName }>(function WordButton({ icon, className, children, type, ...rest }, ref) {
  return (
    <button
      ref={ref}
      type={type ?? 'button'}
      {...rest}
      className={cn('-mx-2 inline-flex min-h-8 min-w-0 items-center gap-1.5 px-2 text-left font-medium text-[var(--ds-muted)] can-hover:hover:bg-[var(--ds-hover)] can-hover:hover:text-[var(--ds-ink)] disabled:opacity-50 coarse:min-h-11', WIDGET_LABEL_SIZE, RADIUS_CONTROL, TRANSITION, FOCUS_RING, className)}
    >
      {icon ? <Icon name={icon} size={16} motion="hover" /> : null}
      <span className="min-w-0">{children}</span>
    </button>
  );
});

/** Asks the chat for something, and says for a moment what became of it. */
export const AskButton: React.FC<{ text: string; children: React.ReactNode; icon?: IconName }> = ({ text, children, icon = 'chat' }) => {
  const { ask, said } = useAskChat();
  return (
    <WordButton icon={said ? 'check' : icon} onClick={() => ask(text)}>
      {said ?? children}
    </WordButton>
  );
};

/** Right or not yet, in a word and why. */
export const Verdict: React.FC<{ ok: boolean; say: string; children?: React.ReactNode; live?: boolean }> = ({ ok, say, children, live = true }) => (
  <div role={live ? 'status' : undefined} className={cn('flex items-start gap-2.5', live && FADE_IN)}>
    <Icon name={ok ? 'success' : 'wrong'} size={20} className={cn(live && 'ds-pop', ok ? STATUS_INK.healthy : STATUS_INK.error)} />
    <div className="min-w-0 flex-1">
      <p className={cn('m-0 font-semibold', WIDGET_BODY)}>{say}</p>
      {children}
    </div>
  </div>
);

/** A thin row of marks for the keys a card listens to. Only where there is a keyboard. */
export const KeyHints: React.FC<{ keys: ReadonlyArray<readonly [string, string]> }> = ({ keys }) => (
  <p className={cn('m-0 hidden flex-wrap gap-x-3 gap-y-1 can-hover:flex coarse:hidden', WIDGET_CAPTION)}>
    {keys.map(([key, does]) => (
      <span key={key}>
        <kbd className="rounded-[var(--ds-radius-sm)] bg-[var(--ds-well)] px-1 font-sans font-semibold">{key}</kbd> {does}
      </span>
    ))}
  </p>
);
