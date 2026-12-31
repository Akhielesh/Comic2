// "Choose a look": the looks to pick from. Those with a real drawing lead with it (the same page drawn in each, so they
// compare at a glance); the rest follow as swatches that say what they are made with. Both are ordered by how well they
// fit this comic (the shared ranker the Director uses), and narrow by colour and by medium.

import React, { useMemo, useState } from 'react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { chosenLookId } from '../../../shared/comic/keptLook';
import {
  STYLE_COLOUR_LABELS,
  STYLE_MEDIUM_LABELS,
  STYLE_PRESETS,
  fitReasons,
  rankPresets,
  type StyleColourTag,
  type StyleMediumTag,
  type StylePreset
} from '../../../shared/comic/stylePresets';
import { cn } from '../../../lib/utils';
import { INK, MUTED, SECTION_TITLE } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { FilterChips } from '../../ds/FilterChips';
import { hasLookArt } from '../library/lookSources';
import { COLOUR_WORDS, LookTile } from './LookTile';

type Colour = StyleColourTag | 'all';
type Medium = StyleMediumTag | 'all';

/** The looks that pass the filters, best fit first. */
export const looksFor = (doc: ComicDoc, colour: Colour = 'all', medium: Medium = 'all'): StylePreset[] => {
  const byId = new Map(STYLE_PRESETS.map((p) => [p.id, p]));
  return rankPresets(doc)
    .map((id) => byId.get(id))
    .filter((p): p is StylePreset => !!p && (colour === 'all' || p.tags.colour === colour) && (medium === 'all' || p.tags.medium === medium));
};

export interface LookGalleryProps {
  doc: ComicDoc;
  onPick(preset: StylePreset): void;
  /** The look waiting for "Switch to this look?" (style/SwitchLook.tsx). */
  asking?: string;
  /** Above the looks: the ones already drawn from this story. */
  lead?: React.ReactNode;
  /** After them: have some drawn. */
  tail?: React.ReactNode;
}

// Six drawn looks: two, three or six in a row, so the last row is never one tile and a hole.
const ART_GRID = 'grid grid-cols-2 gap-3 [@container(min-width:46rem)]:grid-cols-3 [@container(min-width:46rem)]:gap-4 [@container(min-width:84rem)]:grid-cols-6';
const SWATCH_GRID = 'grid grid-cols-2 gap-3 [@container(min-width:34rem)]:grid-cols-3 [@container(min-width:46rem)]:gap-4 [@container(min-width:62rem)]:grid-cols-6';
const ART_SIZES = '(min-width: 1500px) 280px, (min-width: 900px) 380px, 46vw';

/** A comic with no look yet: the drawn looks, best fit first, a few more where there is room, and the way to all of them. */
export const LookStarters: React.FC<{ doc: ComicDoc; onPick(preset: StylePreset): void; onAll(): void }> = ({ doc, onPick, onAll }) => {
  const all = useMemo(() => looksFor(doc), [doc]);
  const row = (looks: StylePreset[]) =>
    looks.slice(0, 6).map((p) => (
      <li key={p.id} className="min-w-0">
        <LookTile preset={p} current={false} reasons={fitReasons(p, doc)} onPick={() => onPick(p)} sizes={ART_SIZES} />
      </li>
    ));
  return (
    <section aria-labelledby="look-starters" className="min-w-0 [container-type:inline-size]" data-testid="look-starters">
      <div className="mb-3 flex min-w-0 flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h3 id="look-starters" className={SECTION_TITLE}>
            No look yet
          </h3>
          <p className={cn('m-0 mt-0.5 text-[13px] leading-snug', MUTED)}>Choose one to start from. You can change anything about it.</p>
        </div>
        <Button variant="outline" onClick={onAll}>
          See all {STYLE_PRESETS.length} looks
        </Button>
      </div>
      <ul className={cn('m-0 list-none p-0', ART_GRID)}>{row(all.filter((p) => hasLookArt(p.id)))}</ul>
      {/* Six across leaves half a tall screen free, so a wide one starts with a second row. */}
      <ul aria-label="More looks" className={cn('m-0 mt-4 list-none p-0 [@container(max-width:83.99rem)]:hidden', SWATCH_GRID)}>
        {row(all.filter((p) => !hasLookArt(p.id)))}
      </ul>
    </section>
  );
};

export const LookGallery: React.FC<LookGalleryProps> = ({ doc, onPick, asking, lead, tail }) => {
  const [colour, setColour] = useState<Colour>('all');
  const [medium, setMedium] = useState<Medium>('all');
  const { style } = doc;
  const all = useMemo(() => looksFor(doc), [doc]);
  const shown = all.filter((p) => (colour === 'all' || p.tags.colour === colour) && (medium === 'all' || p.tags.medium === medium));
  const drawn = shown.filter((p) => hasLookArt(p.id));
  const told = shown.filter((p) => !hasLookArt(p.id));
  // A look the comic's own page was drawn in is in use by that drawing, not by its preset: it is the same look.
  const drawnIn = style.lead === 'samples' ? undefined : style.options.find((o) => o.id === chosenLookId(doc))?.name;
  const isCurrent = (p: StylePreset) => (p.id === style.presetId && style.status !== 'empty') || p.name === drawnIn;

  const tile = (p: StylePreset) => (
    <li key={p.id} className="min-w-0">
      <LookTile preset={p} current={isCurrent(p)} asking={asking === p.id} reasons={fitReasons(p, doc)} onPick={() => !isCurrent(p) && onPick(p)} sizes={ART_SIZES} />
    </li>
  );
  const colours = Object.entries(STYLE_COLOUR_LABELS) as [StyleColourTag, string][];
  const media = Object.entries(STYLE_MEDIUM_LABELS) as [StyleMediumTag, string][];

  return (
    <div className="min-w-0 space-y-6 [container-type:inline-size]" data-testid="look-gallery">
      {lead}
      <div className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-2">
        <FilterChips<Colour> label="Colour" value={colour} onChange={setColour} options={[{ value: 'all', label: 'Any colour' }, ...colours.map(([value, label]) => ({ value, label }))]} scroll className="max-w-full" />
        <FilterChips<Medium> label="Medium" value={medium} onChange={setMedium} options={[{ value: 'all', label: 'Any medium' }, ...media.map(([value, label]) => ({ value, label }))]} scroll className="max-w-full" />
      </div>

      {drawn.length > 0 && (
        <section aria-labelledby="looks-drawn">
          <div className="mb-3 flex min-w-0 flex-wrap items-baseline gap-x-3">
            <h3 id="looks-drawn" className={SECTION_TITLE}>
              The same page, drawn in each look
            </h3>
            <p className={cn('m-0 text-[13px]', MUTED)}>A sample story, not yours.</p>
          </div>
          <ul className={cn('m-0 list-none p-0', ART_GRID)}>{drawn.map(tile)}</ul>
        </section>
      )}
      {told.length > 0 && (
        <section aria-labelledby="looks-told">
          <div className="mb-3 flex min-w-0 flex-wrap items-baseline gap-x-3">
            <h3 id="looks-told" className={SECTION_TITLE}>
              {drawn.length ? 'More looks' : 'Looks'}
            </h3>
            <p className={cn('m-0 text-[13px]', MUTED)}>No sample drawn yet, so these show their colours and their line.</p>
          </div>
          <ul className={cn('m-0 list-none p-0', SWATCH_GRID)}>{told.map(tile)}</ul>
        </section>
      )}
      {!shown.length && (
        <div className="py-10 text-center">
          <p className={cn('m-0 text-[14px] font-medium', INK)}>
            No {medium === 'all' ? '' : `${STYLE_MEDIUM_LABELS[medium].toLowerCase()} `}look in {colour === 'all' ? 'any colour' : COLOUR_WORDS[colour]} yet
          </p>
          <Button
            variant="outline"
            className="mt-3"
            onClick={() => {
              setColour('all');
              setMedium('all');
            }}
          >
            Show every look
          </Button>
        </div>
      )}
      {tail}
    </div>
  );
};
