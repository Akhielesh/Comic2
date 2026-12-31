// Small calm-studio building blocks shared by the conversation pane, cards and panels.
// Everything composes from components/chat/studioDesign.ts tokens (--ds-* vars, the
// terracotta accent) — never the legacy comic chrome.

import React from 'react';
import { Loader2 } from 'lucide-react';
import { ACCENT_FILL, ACCENT_FILL_HOVER, FOCUS_RING, FOCUS_RING_FLUSH, HAIRLINE, INK, MUTED, ON_ACCENT_TEXT, OVERLINE, RADIUS_PANEL, SEGMENTED_ACTIVE, SHADOW_SOFT, TONE_CHIP, TRANSITION } from '../../chat/studioDesign';
import { ARIA_DISABLED, busyButtonProps } from '../board/busyButton';

export const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' ');

/** Conversation card shell: frosted surface, hairline, soft shadow. */
export const CardShell: React.FC<{
  title?: React.ReactNode;
  icon?: React.ReactNode;
  right?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  'aria-label'?: string;
  /** -1: the shell can move focus to the card (the open approval, from the stage strip's next step). */
  tabIndex?: number;
  style?: React.CSSProperties;
  /** Marks the open approval card, so the conversation can bring it into view. */
  'data-approval-open'?: boolean;
}> = ({ title, icon, right, children, className, tabIndex, style, ...rest }) => (
  <section
    aria-label={rest['aria-label']}
    tabIndex={tabIndex}
    style={style}
    data-approval-open={rest['data-approval-open'] || undefined}
    className={cx(`${RADIUS_PANEL} ${HAIRLINE} ${SHADOW_SOFT} bg-[var(--ds-surface)] p-4`, className)}
  >
    {(title || right) && (
      <header className="mb-3 flex items-center justify-between gap-3">
        <span className={`flex min-w-0 items-center gap-2 text-[14px] font-semibold tracking-tight ${INK}`}>
          {icon && <span className="shrink-0 text-[var(--ds-accent)]">{icon}</span>}
          {/* A long gate or renders title truncates; the full text stays readable on hover. */}
          <span className="truncate" title={typeof title === 'string' ? title : undefined}>
            {title}
          </span>
        </span>
        {right && <span className={`shrink-0 text-[12px] ${MUTED}`}>{right}</span>}
      </header>
    )}
    {children}
  </section>
);

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  busy?: boolean;
  size?: 'sm' | 'md';
  /** While busy, stay focusable (aria-disabled; clicks and Enter swallowed) instead of disabled — board/busyButton. */
  keepFocusWhileBusy?: boolean;
};

// Coarse pointers get real 44 px buttons (mobile.md §2.4); fine pointers keep today's sizes.
const sizeCls = (size: 'sm' | 'md' = 'md') => (size === 'sm' ? 'h-8 px-3 text-[12px] coarse:h-11 coarse:px-3.5' : 'h-9 px-4 text-[13px] coarse:h-11');

export const PrimaryButton: React.FC<ButtonProps> = ({ busy, keepFocusWhileBusy, size, className, children, disabled, onClick, onKeyDown, ...rest }) => (
  <button
    type="button"
    {...rest}
    {...busyButtonProps({ busy, keepFocusWhileBusy, disabled, onClick, onKeyDown })}
    aria-busy={busy || undefined}
    className={cx(
      `inline-flex items-center justify-center gap-1.5 rounded-xl font-semibold ${ACCENT_FILL} ${ACCENT_FILL_HOVER} ${ON_ACCENT_TEXT} ${TRANSITION} disabled:cursor-not-allowed disabled:opacity-45 ${ARIA_DISABLED} ${FOCUS_RING}`,
      sizeCls(size),
      className
    )}
  >
    {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
    {children}
  </button>
);

export const GhostButton: React.FC<ButtonProps> = ({ busy, keepFocusWhileBusy, size, className, children, disabled, onClick, onKeyDown, ...rest }) => (
  <button
    type="button"
    {...rest}
    {...busyButtonProps({ busy, keepFocusWhileBusy, disabled, onClick, onKeyDown })}
    aria-busy={busy || undefined}
    className={cx(
      `inline-flex items-center justify-center gap-1.5 rounded-xl ${HAIRLINE} bg-[var(--ds-surface-soft)] font-medium ${INK} hover:bg-[var(--ds-hover)] ${TRANSITION} disabled:cursor-not-allowed disabled:opacity-45 ${ARIA_DISABLED} ${FOCUS_RING}`,
      sizeCls(size),
      className
    )}
  >
    {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
    {children}
  </button>
);

/**
 * Pill chip (suggestions, option answers). `look`: a reply's next steps show one main step (a stronger edge and word) and
 * quiet others (words only); absent, every chip looks the same (an answer among answers). Ink either way: a chip may spend.
 */
export const ChipButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement> & { selected?: boolean; look?: 'main' | 'quiet' }> = ({
  selected,
  look,
  className,
  children,
  ...rest
}) => (
  <button
    type="button"
    {...rest}
    aria-pressed={selected === undefined ? undefined : selected}
    data-step={look}
    className={cx(
      `inline-flex max-w-full items-center gap-1.5 rounded-full border px-3 py-1.5 text-left text-[13px] leading-snug ${TRANSITION} disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING} coarse:min-h-[44px] coarse:text-[14px]`,
      selected
        ? // An answered card keeps the chosen chip at full strength; only the others fade.
          'border-ds-accent/45 bg-[var(--ds-accent-soft)] text-[var(--ds-ink)] disabled:opacity-100'
        : look === 'main'
          ? 'border-[var(--ds-ink)] bg-[var(--ds-surface)] font-semibold text-[var(--ds-ink)] hover:bg-[var(--ds-hover)]'
          : look === 'quiet'
            ? 'border-transparent bg-transparent text-[var(--ds-ink)] hover:bg-[var(--ds-hover)]'
            : 'border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] text-[var(--ds-ink)] hover:border-ds-accent/35 hover:bg-[var(--ds-hover)]',
      className
    )}
  >
    {children}
  </button>
);

/**
 * A chip's badge: "Free", "Done", "Started" or what it costs ("≈$0.07", "≈1% of your usage", "adds ≈$0.07 on your
 * key"). One rule for every card's chips (the notices, the breakdown's held-back fixes): a one-word badge never wraps
 * and never shrinks (a 320 px chip broke "Free" into "Fr / ee" and "≈$0.90" into "≈$0. / 90", which reads as $0); a
 * longer one wraps only between words, never inside a word or an amount.
 */
export const ChipBadge: React.FC<Omit<React.HTMLAttributes<HTMLSpanElement>, 'children'> & { children: string; tone: 'paid' | 'free' }> = ({
  children,
  tone,
  className,
  ...rest
}) => (
  <span
    {...rest}
    data-chip-badge={/\s/.test(children.trim()) ? 'words' : 'word'}
    className={cx(
      'rounded-full px-1.5 py-px text-[10.5px] font-semibold tabular-nums',
      /\s/.test(children.trim()) ? '[overflow-wrap:normal]' : 'shrink-0 whitespace-nowrap',
      tone === 'paid' ? 'bg-[var(--ds-well-strong)] text-[var(--ds-muted)]' : TONE_CHIP.success,
      className
    )}
  >
    {children}
  </span>
);

/** Segmented control (format kind, reading direction, panels per page). */
export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
  className
}: {
  value: T;
  options: { value: T; label: React.ReactNode; title?: string }[];
  onChange: (value: T) => void;
  label: string;
  className?: string;
}) {
  const checked = options.findIndex((o) => o.value === value);
  const focusIndex = checked >= 0 ? checked : 0;
  // Arrow keys move between options (and choose), like a native radio group.
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step || !options.length) return;
    e.preventDefault();
    const next = (focusIndex + step + options.length) % options.length;
    onChange(options[next].value);
    const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    buttons[next]?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} onKeyDown={onKeyDown} className={cx('flex min-w-0 rounded-xl bg-[var(--ds-segment-track)] p-0.5', className)}>
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={on}
            // Roving focus: the checked option — or the first one when none matches — is the Tab stop.
            tabIndex={i === focusIndex ? 0 : -1}
            title={o.title ?? (typeof o.label === 'string' ? o.label : undefined)}
            onClick={() => onChange(o.value)}
            className={cx(
              // Sized to its own label and sharing the spare width (flex-auto), never an equal split that cuts the
              // longer label while the track still has room (FX-15, as board/ui Segmented).
              `flex min-w-0 flex-auto items-center justify-center gap-1 rounded-[10px] px-2 py-1.5 text-[12px] font-medium ${TRANSITION} ${FOCUS_RING_FLUSH} coarse:min-h-[44px]`,
              on ? SEGMENTED_ACTIVE : 'text-[var(--ds-muted)] hover:text-[var(--ds-ink)]'
            )}
          >
            {/* A text label is cut (inside its segment, never into the neighbour) only when the track is squeezed. */}
            {typeof o.label === 'string' || typeof o.label === 'number' ? <span className="min-w-0 truncate">{o.label}</span> : o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Quiet section label inside panels and sheets. */
export const SectionLabel: React.FC<{ children: React.ReactNode; htmlFor?: string; className?: string }> = ({ children, htmlFor, className }) =>
  htmlFor ? (
    <label htmlFor={htmlFor} className={cx('mb-1.5 block', OVERLINE, className)}>
      {children}
    </label>
  ) : (
    <div className={cx('mb-1.5', OVERLINE, className)}>{children}</div>
  );

/** Tiny aspect-ratio glyph ("▭" drawn at the real ratio). */
export const AspectGlyph: React.FC<{ aspect: string; size?: number; className?: string }> = ({ aspect, size = 14, className }) => {
  const [w, h] = aspect.split(':').map(Number);
  const ratio = w > 0 && h > 0 ? w / h : 2 / 3;
  const width = ratio >= 1 ? size : Math.max(3, Math.round(size * ratio));
  const height = ratio >= 1 ? Math.max(3, Math.round(size / ratio)) : size;
  return (
    <span aria-hidden className={cx('inline-flex items-center justify-center', className)} style={{ width: size, height: size }}>
      <span className="block rounded-[2px] border-[1.5px] border-current" style={{ width, height }} />
    </span>
  );
};

export const plural = (n: number, word: string, pluralWord = `${word}s`) => `${n} ${n === 1 ? word : pluralWord}`;
