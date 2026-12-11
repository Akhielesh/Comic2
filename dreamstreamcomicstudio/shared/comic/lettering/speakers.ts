// Speaker tones and names for name-tagged lines (LAY-4, page-compositions.md § Page designs): a page design that sets
// dialogue under the art names each speaker in a content colour. The tone comes from the speaker's place in the cast
// (so it stays the same on every page), and the name from the line's speakerId, never from its words. Every tone reads
// at ≥ 4.5:1 on each of the five papers (composition/designs.ts PAPER_TONES); composition/designs.test.ts (§ speaker tones)
// holds it, and composition/originalDesigns.test.ts holds it on the Originals' own papers.

import type { ComicDoc } from '../doc.js';

/** Content colours (the comic's own, ART_SCOPE): deep enough for small bold text on every paper. */
export const SPEAKER_TONES: readonly string[] = ['#a12a2a', '#1d5c96', '#2d6a2d', '#73389a', '#8a4b00', '#0d6868', '#a12e62', '#4d5a12'];
/** A line whose speaker is not in the cast is named in plain ink. */
export const SPEAKER_TONE_UNKNOWN = '#1f1d1a';

/** The tone of a speaker: by cast order, wrapping after SPEAKER_TONES. */
export const speakerTone = (doc: Pick<ComicDoc, 'cast'>, speakerId: string | undefined): string => {
  if (!speakerId) return SPEAKER_TONE_UNKNOWN;
  const i = (doc.cast ?? []).findIndex((c) => c.id === speakerId);
  return i < 0 ? SPEAKER_TONE_UNKNOWN : SPEAKER_TONES[i % SPEAKER_TONES.length];
};

/** A speaker's name for a tag (the cast name, trimmed and kept short; empty when the speaker is not in the cast). */
export const speakerName = (doc: Pick<ComicDoc, 'cast'>, speakerId: string | undefined): string => {
  if (!speakerId) return '';
  const name = (doc.cast ?? []).find((c) => c.id === speakerId)?.name?.trim() ?? '';
  return name.length > 24 ? `${name.slice(0, 23).trimEnd()}…` : name;
};

/** WCAG relative luminance of a #rrggbb colour. */
export const luminance = (hex: string): number => {
  const h = hex.replace('#', '');
  const c = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
/** WCAG contrast ratio between two #rrggbb colours. */
export const contrastRatio = (a: string, b: string): number => {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};
