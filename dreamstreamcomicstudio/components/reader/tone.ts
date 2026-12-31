// The rest of the colours on a page of its own tone. lookStyle (the news reader's own settings) gives such a page its
// paper, its ink and the lines between; what stands on the page (a menu beside marked words, the answer, a button) reads
// more names than those, and the page's root had already worked them out for the app's theme.
import type React from 'react';
import type { ReaderLook } from '../chat/artifacts/news/readerLook';
import { lookStyle } from '../chat/artifacts/news/readerLook';

const mix = (ink: number): string => `color-mix(in srgb, var(--ds-ink) ${ink}%, var(--ds-canvas))`;

const rest = (night: boolean): Record<string, string> => {
  const raised = night ? mix(9) : 'var(--ds-canvas)';
  return {
    '--ds-raised': raised,
    '--ds-surface-strong': raised,
    '--ds-surface-soft': mix(5),
    '--ds-overlay-edge': mix(18),
    '--ds-overlay-hover': mix(12),
    '--ds-accent': 'var(--ds-ink)',
    '--ds-accent-hover': mix(84),
    '--ds-on-accent': 'var(--ds-canvas)',
    '--ds-accent-soft': mix(12),
    '--ds-accent-text': 'var(--ds-ink)',
    '--ds-accent-fill': 'var(--ds-ink)',
    '--ds-accent-fill-hover': mix(84),
    '--ds-active': mix(14),
    '--ds-control-border-hover': mix(58),
    '--ds-segment-pill': night ? mix(24) : 'var(--ds-canvas)',
    '--ds-segment-track': mix(9),
    '--ds-skeleton': mix(10),
    '--ds-danger-text': 'color-mix(in srgb, var(--ds-danger) 60%, var(--ds-ink))',
    '--ds-warning-text': 'color-mix(in srgb, var(--ds-warning) 57%, var(--ds-ink))',
    '--ds-success-text': 'color-mix(in srgb, var(--ds-success) 60%, var(--ds-ink))',
    colorScheme: night ? 'dark' : 'light'
  };
};

/** Everything the page of a flowing text takes from the reading settings. */
export const toneStyle = (look: ReaderLook): React.CSSProperties => ({ ...(look.tone === 'app' ? {} : rest(look.tone === 'night')), ...lookStyle(look) }) as React.CSSProperties;
