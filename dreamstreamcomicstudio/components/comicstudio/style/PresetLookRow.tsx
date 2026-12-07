// "Use this look" for a preset (STY-5; style-from-drawings.md § Studio Originals as looks): under the Style panel's
// preset grid, the six presets the app ships sample pages for offer their look WITH its picture. A tap is library_use
// `preset:<id>` (the server's runUsePreset withBoard): the preset's words, and its published preview copied into this
// comic's Style as one inspiration sample (never the board), the drawings' lead at Inspired. Free and instant, with an
// Undo toast ("Added the look of Noir Ink · free · Undo").
//
// Shown only where COMIC_LIBRARY_PRESET_BOARD admits the person (caps.presetBoard: admins first) and the samples flag
// is on, and only while the person's own drawings are not in Style (the server never mixes a stranger's sample with
// them; the preset tiles above still apply the words as before). A separate row, because a button cannot sit inside
// a radio. The Undo is read when it is tapped: it removes the picture this tap added, puts the words, the colour mode
// and the lead back, and re-adds a Studio Original's look or another preset's picture the tap replaced (library_use,
// as "Only my drawings" does: provenance is never taken from a client). Nothing here is fetched or repeats.

import React, { useEffect, useRef, useState } from 'react';
import { Check, Images } from 'lucide-react';
import { presetBoardOn, styleSamplesOn } from '../../../shared/comic/capabilities';
import type { ComicDoc, RefOwner } from '../../../shared/comic/doc';
import type { DocOp } from '../../../shared/comic/ops';
import { isSampleLook } from '../../../shared/comic/sampleLooks';
import { handSamplesOf, styleSamplesOf } from '../../../shared/comic/style/sampleSet';
import { STYLE_PRESETS, type StylePreset } from '../../../shared/comic/stylePresets';
import { inverseOps } from '../../../shared/comic/undo';
import { kitLookWords } from '../../../shared/comic/originalStyles';
import { Button } from '../../ds/Button';
import { endToastClaim, toast as showToast } from '../../ds/Toast';
import { INK, MUTED, OVERLINE, WRAP_TEXT } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import { actOutcomeOf } from '../actOutcome';
import { presetOps } from '../board/boardModel';
import { UndoToast, claimUndoToast, type UndoEntry } from '../timeline/UndoToast';
import type { StudioController } from '../types';
import { adoptToastWords, adoptUndoOf, adoptUndoOps, type AdoptUndo } from './sourceModel';

const STYLE: RefOwner = { kind: 'style' };

export const PRESET_LOOK_COPY = {
  heading: 'Use this look',
  hint: 'The preset, with its sample picture in Style as a style source · free',
  useLookOf: (name: string) => `Use the look of ${name}`,
  inUse: 'in use',
  failed: (name: string) => `The look of ${name} couldn't be added. Try again.`
} as const;

/** The six presets with sample art, in the grid's order. */
export const presetLooks = (): StylePreset[] => STYLE_PRESETS.filter((p) => isSampleLook(p.id));

/** `preset:<id>`: the item the server adopts (sourceRules itemIdOf). */
export const presetLookItem = (presetId: string): string => `preset:${presetId}`;

/**
 * The section shows: the flag admits the person, the samples flag is on, none of their own drawings are in Style, and
 * the book is not handmade (its look is measured from its own pages; the server refuses a Library look there too).
 */
export const presetLooksShown = (doc: ComicDoc | null | undefined, caps: StudioController['caps']): boolean =>
  !!doc && !doc.handmade && presetBoardOn(caps) && styleSamplesOn(caps) && handSamplesOf(doc).length === 0;

const presetArtOf = (doc: ComicDoc, presetId: string) => styleSamplesOf(doc).some((r) => r.provenance?.kind === 'preset' && r.provenance.presetId === presetId);

/** This preset's words AND its picture lead the look now (nothing to add). */
export const presetLookInUse = (doc: ComicDoc, presetId: string): boolean =>
  doc.style.status !== 'empty' && doc.style.presetId === presetId && doc.style.lead === 'samples' && presetArtOf(doc, presetId);

/** The Library look a tap on this preset replaces (the server makes way for one): its item, to re-add on Undo. */
export const replacedLookItem = (doc: ComicDoc, presetId: string): string | undefined => {
  for (const r of styleSamplesOf(doc)) {
    const p = r.provenance;
    if (p?.kind === 'original') return `original:${p.key}`;
    if (p?.kind === 'preset' && p.presetId !== presetId) return presetLookItem(p.presetId);
  }
  return undefined;
};

export interface PresetLookUndo {
  /** The picture this tap added, and the lead it took (sourceModel adoptUndoOf). */
  adopt: AdoptUndo;
  /** The words, the colour mode and the lead as they were (the inverse of the preset's patch on the doc before). */
  words: DocOp[];
  /** A Studio Original's look or another preset's picture the tap replaced: re-added on Undo. */
  replaced?: string;
}

export const presetLookUndoOf = (before: ComicDoc, preset: StylePreset): PresetLookUndo => {
  const replaced = replacedLookItem(before, preset.id);
  // The lead is the adoption's to give back (or the re-added look's to take): never restated from the words' inverse.
  const words = inverseOps(before, presetOps(before, preset)).filter((op) => op.op !== 'style_lead');
  return { adopt: adoptUndoOf(before, presetLookItem(preset.id), STYLE), words, ...(replaced ? { replaced } : {}) };
};

/** The Undo's ops on the doc as it is now: the added picture and the lead (adoptUndoOps), then the words back. */
export const presetLookUndoOps = (doc: ComicDoc | null | undefined, undo: PresetLookUndo): DocOp[] => (doc ? [...adoptUndoOps(doc, undo.adopt), ...undo.words] : []);

interface Kept extends UndoEntry {
  undo: PresetLookUndo;
}

export interface PresetLookRowProps {
  studio: StudioController;
}

export const PresetLookRow: React.FC<PresetLookRowProps> = ({ studio }) => {
  const [kept, setKept] = useState<Kept | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const studioRef = useRef(studio);
  studioRef.current = studio;
  const doc = studio.doc;

  useEffect(() => {
    if (!kept) return undefined;
    const id = kept.id;
    return () => endToastClaim(id);
  }, [kept]);

  const use = async (preset: StylePreset) => {
    const live = studioRef.current;
    const before = live.doc;
    if (!before || busy) return;
    const undo = presetLookUndoOf(before, preset);
    setBusy(preset.id);
    try {
      const out = actOutcomeOf(await live.act({ type: 'library_use', itemId: presetLookItem(preset.id) }));
      if (!out || out.skipped) return;
      if (!out.ok) {
        showToast({ title: out.error || PRESET_LOOK_COPY.failed(preset.name) });
        return;
      }
      setKept({ id: claimUndoToast(), message: adoptToastWords(kitLookWords(preset.name), { kind: 'this' }), inverse: [], undo });
    } catch {
      showToast({ title: PRESET_LOOK_COPY.failed(preset.name) });
    } finally {
      setBusy(null);
    }
  };

  const toast = (
    <UndoToast
      entry={kept}
      onUndo={(entry) => {
        setKept(null);
        const live = studioRef.current;
        const { undo } = entry as Kept;
        const ops = presetLookUndoOps(live.doc, undo);
        void Promise.resolve(ops.length ? live.patch(ops, { label: `Undo: ${entry.message}` }) : undefined).then(() => {
          if (undo.replaced) void live.act({ type: 'library_use', itemId: undo.replaced });
        });
      }}
      onDismiss={() => setKept(null)}
    />
  );

  if (!doc || !presetLooksShown(doc, studio.caps)) return toast;
  const looks = presetLooks();
  return (
    <section aria-labelledby="preset-looks-heading" data-preset-looks="">
      <h3 id="preset-looks-heading" className={cn('mb-1', OVERLINE)}>
        {PRESET_LOOK_COPY.heading}
      </h3>
      <p className={cn('mb-2 text-[11px] leading-snug', MUTED, WRAP_TEXT)}>{PRESET_LOOK_COPY.hint}</p>
      <ul className="flex flex-wrap gap-2">
        {looks.map((preset) => {
          const on = presetLookInUse(doc, preset.id);
          return (
            <li key={preset.id} className="min-w-0">
              {on ? (
                <span data-in-use="" className={cn('inline-flex min-h-8 max-w-full items-center gap-1.5 px-1 text-[12px] font-medium', INK, WRAP_TEXT)}>
                  <Check className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span className="min-w-0">
                    {preset.name} <span className={MUTED}>· {PRESET_LOOK_COPY.inUse}</span>
                  </span>
                </span>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  className="!h-auto min-h-8 max-w-full whitespace-normal py-1.5 text-left leading-snug"
                  aria-label={PRESET_LOOK_COPY.useLookOf(preset.name)}
                  loading={busy === preset.id}
                  disabled={!!busy && busy !== preset.id}
                  onClick={() => void use(preset)}
                >
                  <Images className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span className="min-w-0">{preset.name}</span>
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {toast}
    </section>
  );
};

export default PresetLookRow;
