// The Panel sheet's Words tab (VIS-5; docs/features/direct.md § Words): the bubbles try themselves on.
//
//   This page         the page as it is, lettered in the style being tried (hold, hover or Space on a style), or in the
//                     comic's own style; no op until a tap
//   Lettering style   the gallery drawn by the real engine on THIS page's lines and balloons, over a small copy of its
//                     art (PresetGallery `sample`; only tiles in view are planned); a tap is one undoable letter_style
//   How ‹Maya› talks  per speaker on this page: a bubble shape (Round, Soft, Boxy, Wobbly, or the style's own), one
//                     undoable `letter_style speakers` edit each
//   Text size         S · M · L (the comic's base size), one undoable edit
//   Move bubbles off faces · Free
//                     relayout_balloons on this page (free; its Undo is the studio's, VIS-2)
// Painted-in lettering (format.lettering 'in_art') says so in one line and shows nothing to tap. The big-picture variant
// shows four big style cards and the page, nothing else. On a phone the styles are one sideways row (PresetGallery's
// chips), so Text size and Move bubbles off faces stay in reach. A translated edition (the page editor's language
// switch) shows the styles but leaves them to the original language. No colour, no price: every control here is free.

import React, { useMemo, useState } from 'react';
import type { ComicDoc, Page } from '../../../../shared/comic/doc';
import type { DocOp } from '../../../../shared/comic/ops';
import { LETTERING_PRESETS, type BubbleShape, type LetteringPresetId, type LetterStylePatch } from '../../../../shared/comic/lettering/style';
import { cn } from '../../../../lib/utils';
import { MUTED, OVERLINE } from '../../../chat/studioDesign';
import { announce } from '../../../ds/announce';
import type { StudioController } from '../../types';
import { actOutcomeOf } from '../../actOutcome';
import { castName } from '../../board/boardModel';
import { GhostButton } from '../../board/ui';
import { LETTERING_STYLE_UNDO, PresetGallery, SampleArt, pageSampleOf, sampleDocFor } from '../../lettering/PresetGallery';
import { presetOps } from '../../lettering/styleOps';
import { useLetteringFontsReady } from '../../lettering/useLetteringFontsReady';
import { useFormFactor } from '../../mobile/useFormFactor';
import { fontsForDoc } from '../../../../shared/comic/lettering/fonts';
import { ChipRadios, type ChipOption } from './tiles';

/** The four big style cards of the big-picture variant. */
export const KID_STYLE_IDS: readonly LetteringPresetId[] = ['classic', 'storybook', 'manga', 'handwritten'];

/** The words a painted-in comic's Words tab says. */
export const IN_ART_WORDS = 'The words are painted into the art in this comic, so there is nothing to restyle here. Redrawing the page changes them.';

/** Text size: the comic's base size (S · M · L). */
export const TEXT_SIZES: readonly { id: 's' | 'm' | 'l'; label: string; scale: number }[] = [
  { id: 's', label: 'S', scale: 0.85 },
  { id: 'm', label: 'M', scale: 1 },
  { id: 'l', label: 'L', scale: 1.2 }
];

/** Bubble shapes a speaker can talk in ('auto' is the style's own). */
export const SPEAKER_SHAPES: readonly { id: BubbleShape | 'auto'; label: string }[] = [
  { id: 'auto', label: 'Style’s own' },
  { id: 'oval', label: 'Round' },
  { id: 'squircle', label: 'Soft' },
  { id: 'rect', label: 'Boxy' },
  { id: 'wavy', label: 'Wobbly' }
];

/** The people who speak on this page (cast with a spoken line), at most three, in reading order. */
export const speakersOn = (doc: ComicDoc, page: Page): string[] => {
  const out: string[] = [];
  for (const panel of page.panels)
    for (const line of panel.lines) if (line.speakerId && doc.cast.some((c) => c.id === line.speakerId) && !out.includes(line.speakerId)) out.push(line.speakerId);
  return out.slice(0, 3);
};

/** One speaker's bubble shape as one edit (merge semantics: 'auto' clears the shape, keeping the speaker's other keys). */
export const speakerShapeOps = (doc: ComicDoc, castId: string, shape: BubbleShape | 'auto'): DocOp[] => {
  const cur = doc.letterStyle?.speakers?.[castId];
  if (shape !== 'auto') return [{ op: 'letter_style', patch: { speakers: { [castId]: { shape } } } }];
  if (!cur?.shape) return [];
  const rest: LetterStylePatch = { ...cur };
  delete (rest as Record<string, unknown>).shape;
  return Object.keys(rest).length
    ? [{ op: 'letter_style', patch: { speakers: { [castId]: null } } }, { op: 'letter_style', patch: { speakers: { [castId]: rest } } }]
    : [{ op: 'letter_style', patch: { speakers: { [castId]: null } } }];
};

/** The comic's base text size as one edit. */
export const textSizeOps = (doc: ComicDoc, scale: number): DocOp[] =>
  (doc.letterStyle?.base?.sizeScale ?? 1) === scale ? [] : [{ op: 'letter_style', patch: { base: { sizeScale: scale } } }];

const sizeIdOf = (doc: ComicDoc): 's' | 'm' | 'l' | null => TEXT_SIZES.find((t) => Math.abs(t.scale - (doc.letterStyle?.base?.sizeScale ?? 1)) < 0.001)?.id ?? null;

export interface WordsTabProps {
  studio: StudioController;
  doc: ComicDoc;
  page: Page;
  kid: boolean;
  /** A translated edition: the lettering belongs to the original language. */
  edition?: boolean;
}

export const WordsTab: React.FC<WordsTabProps> = ({ studio, doc, page, kid, edition = false }) => {
  const ff = useFormFactor();
  const [trying, setTrying] = useState<LetteringPresetId | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const sample = useMemo(() => pageSampleOf(studio, doc, page), [studio.urlFor, studio.caps, doc, page]);
  const current = (doc.letterStyle?.presetId ?? 'classic') as LetteringPresetId;
  const shown = trying ?? current;
  const fonts = useMemo(() => fontsForDoc(sampleDocFor(sample, shown)), [sample, shown]);
  const { measure } = useLetteringFontsReady(fonts, { weights: [400, 500, 600, 700, 800] });

  if (doc.format.lettering === 'in_art') {
    return (
      <p className={cn('m-0 text-[13px] leading-snug', MUTED)} data-testid="words-in-art">
        {IN_ART_WORDS}
      </p>
    );
  }

  const apply = (ops: DocOp[], label: string, coalesce?: string) => {
    if (!ops.length || edition) return;
    setNote(null);
    announce(`${label}. Free.`);
    void studio.patch(ops, { undo: true, label, ...(coalesce ? { coalesce } : {}), onFailed: () => setNote('That change didn’t save. Check your connection and try again.') });
  };
  const preview = (id: LetteringPresetId | null) => {
    setTrying(id);
    if (id) announce(`Trying ${LETTERING_PRESETS[id as keyof typeof LETTERING_PRESETS]?.name ?? 'a style'} on page ${page.n}. Let go to go back.`);
  };
  const speakers = kid ? [] : speakersOn(doc, page);
  const name = (id: LetteringPresetId) => LETTERING_PRESETS[id as keyof typeof LETTERING_PRESETS]?.name ?? 'Custom style';
  const drawn = page.render.status === 'ready' && !!page.render.asset?.path;

  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="words-tab" data-trying={trying ?? undefined}>
      <section aria-label={`Page ${page.n} in ${name(shown)}`} className="min-w-0">
        <div className={cn('mx-auto h-40 max-w-full overflow-hidden rounded-[var(--ds-radius-control)] border border-[var(--ds-hairline)] coarse:h-48')} data-testid="words-page">
          <SampleArt sample={sample} id={shown} measure={measure} label={`Page ${page.n} lettered in ${name(shown)}`} />
        </div>
        <p className={cn('m-0 mt-1 text-center text-[11.5px] leading-snug', MUTED)} aria-live="polite">
          {trying ? `Trying ${name(trying)} · let go to go back` : kid ? 'Hold a card to try it on this page' : 'Hold or rest on a style to try it on this page'}
        </p>
      </section>
      <section className="min-w-0" aria-labelledby="words-style">
        <h3 id="words-style" className={cn('m-0 mb-1.5', OVERLINE)}>
          Lettering style
        </h3>
        <PresetGallery
          value={current}
          onChange={(id) => apply(presetOps(id), LETTERING_STYLE_UNDO.label, LETTERING_STYLE_UNDO.coalesce)}
          lang={doc.format.language}
          disabled={edition}
          sample={sample}
          onPreview={preview}
          // Phones (narrow, or short in landscape): one sideways row. The big-picture variant keeps its four big cards.
          variant={!kid && (ff.widthClass === 'compact' || ff.heightClass === 'compact') ? 'chips' : 'grid'}
          {...(kid ? { only: KID_STYLE_IDS } : {})}
        />
        {edition && <p className={cn('m-0 mt-1 text-[12px] leading-snug', MUTED)}>The lettering style belongs to the original language. Switch to it to change the style.</p>}
      </section>
      {!kid &&
        speakers.map((castId) => {
          const who = castName(doc, castId) || 'Someone';
          const value = (doc.letterStyle?.speakers?.[castId]?.shape ?? 'auto') as BubbleShape | 'auto';
          const options: ChipOption<BubbleShape | 'auto'>[] = SPEAKER_SHAPES.map((o) => ({ value: o.id, label: o.label, disabled: edition }));
          return (
            <section key={castId} className="min-w-0" aria-label={`How ${who} talks`}>
              <h3 className={cn('m-0 mb-1.5', OVERLINE)}>How {who} talks</h3>
              <ChipRadios
                label={`${who}’s bubbles`}
                options={options}
                value={value}
                testId={`words-speaker-${castId}`}
                onChange={(shape) => apply(speakerShapeOps(doc, castId, shape), shape === 'auto' ? `${who}’s bubbles back to the style` : `${who} talks in ${SPEAKER_SHAPES.find((s) => s.id === shape)?.label.toLowerCase()} bubbles`)}
              />
            </section>
          );
        })}
      {!kid && (
        <section className="min-w-0" aria-label="Text size">
          <h3 className={cn('m-0 mb-1.5', OVERLINE)}>Text size</h3>
          <ChipRadios
            label="Text size"
            options={TEXT_SIZES.map((t) => ({ value: t.id, label: t.label, disabled: edition }))}
            value={sizeIdOf(doc)}
            testId="words-size"
            onChange={(id) => {
              const t = TEXT_SIZES.find((x) => x.id === id)!;
              apply(textSizeOps(doc, t.scale), `Text size ${t.label}`);
            }}
          />
        </section>
      )}
      {!kid && drawn && (
        <div className="min-w-0">
          <GhostButton
            size="sm"
            disabled={edition}
            data-testid="words-relayout"
            onClick={async () => {
              setNote(null);
              let outcome: ReturnType<typeof actOutcomeOf> = null;
              try {
                outcome = actOutcomeOf(await studio.act({ type: 'relayout_balloons', pageId: page.id }));
              } catch {
                outcome = { ok: false, aborted: false, retryable: true, gated: false };
              }
              if (outcome && !outcome.ok && !outcome.aborted) setNote(outcome.error?.trim() || 'The bubbles didn’t move. Try again in a moment.');
            }}
          >
            Move bubbles off faces <span className={cn('font-normal', MUTED)}>· Free</span>
          </GhostButton>
        </div>
      )}
      {note && (
        <p role="status" className="m-0 text-[12px] leading-snug text-[var(--ds-ink)]">
          {note}
        </p>
      )}
    </div>
  );
};

export default WordsTab;
