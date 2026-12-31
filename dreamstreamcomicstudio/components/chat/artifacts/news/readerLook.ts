// How the reading page looks, chosen by the person and kept on this device.

import type React from 'react';
import { useStoredState } from '../../../ds/storage';

export type ReaderFace = 'sans' | 'serif';
export type ReaderWidth = 'narrow' | 'normal' | 'wide';
export type ReaderSpacing = 'close' | 'normal' | 'open';
/** `app` follows the app, light or dark. */
export type ReaderTone = 'app' | 'paper' | 'night';
/** Books only: one long page, or page by page. */
export type ReaderFlow = 'scroll' | 'pages';

export interface ReaderLook {
  /** A step of READER_SIZES. */
  size: number;
  face: ReaderFace;
  width: ReaderWidth;
  spacing: ReaderSpacing;
  tone: ReaderTone;
  flow: ReaderFlow;
}

export const READER_SIZES = [15, 17, 19, 21, 24] as const;
export const DEFAULT_LOOK: ReaderLook = { size: 1, face: 'serif', width: 'normal', spacing: 'normal', tone: 'app', flow: 'scroll' };

/** In the text's own ems, so a line holds about as many words at every size. */
const MEASURE: Record<ReaderWidth, string> = { narrow: '30em', normal: '36em', wide: '44em' };
const LEADING: Record<ReaderSpacing, string> = { close: '1.45', normal: '1.65', open: '1.9' };

const pick = <T extends string>(v: unknown, of: readonly T[], otherwise: T): T => (of.includes(v as T) ? (v as T) : otherwise);

export const parseLook = (raw: unknown): ReaderLook | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Partial<ReaderLook>;
  return {
    size: Number.isInteger(r.size) && r.size! >= 0 && r.size! < READER_SIZES.length ? r.size! : DEFAULT_LOOK.size,
    face: pick(r.face, ['sans', 'serif'], DEFAULT_LOOK.face),
    width: pick(r.width, ['narrow', 'normal', 'wide'], DEFAULT_LOOK.width),
    spacing: pick(r.spacing, ['close', 'normal', 'open'], DEFAULT_LOOK.spacing),
    tone: pick(r.tone, ['app', 'paper', 'night'], DEFAULT_LOOK.tone),
    flow: pick(r.flow, ['scroll', 'pages'], DEFAULT_LOOK.flow)
  };
};

export const useReaderLook = () => useStoredState<ReaderLook>('ds.newsReader.v1', DEFAULT_LOOK, { parse: parseLook });

/** A page of one ink on one paper: everything between them is a mix of the two, so every part inside keeps its contrast. */
const page = (paper: string, ink: string, quiet: number): Record<string, string> => {
  const mix = (n: number) => `color-mix(in srgb, ${ink} ${n}%, ${paper})`;
  return {
    '--ds-canvas': paper,
    '--ds-surface': paper,
    '--ds-ink': ink,
    '--ds-muted': mix(quiet),
    '--ds-faint': mix(quiet - 14),
    '--ds-hairline': mix(22),
    '--ds-hairline-soft': mix(14),
    '--ds-well': mix(7),
    '--ds-well-strong': mix(14),
    '--ds-hover': mix(9),
    '--ds-focus': ink,
    '--ds-control-border': mix(40)
  };
};

const TONE: Record<ReaderTone, Record<string, string>> = {
  app: {},
  paper: page('var(--ds-reader-paper-back)', 'var(--ds-reader-focus)', 78),
  night: page('var(--ds-reader-room)', 'color-mix(in srgb, var(--ds-reader-paper-back) 88%, var(--ds-reader-room))', 74)
};

export const lookStyle = (look: ReaderLook): React.CSSProperties =>
  ({
    '--read-size': `${READER_SIZES[look.size]}px`,
    '--read-leading': LEADING[look.spacing],
    '--read-measure': MEASURE[look.width],
    ...TONE[look.tone]
  }) as React.CSSProperties;
