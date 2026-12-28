// Style › Lettering: the comic's balloon and caption look, shown on one of its own drawn pages. The page stands large and
// every style beside it letters that same page (the real lettering engine over the real art: exact, free, nothing drawn);
// resting on a style, or holding it on touch, tries it on the large page. Before a page is drawn the styles show their own
// small sample instead.

import React, { useMemo, useState } from 'react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { fontsForDoc } from '../../../shared/comic/lettering/fonts';
import { LETTERING_PRESETS, type LetteringPresetId } from '../../../shared/comic/lettering/style';
import { effectiveRating } from '../../../shared/comic/safety';
import { cn } from '../../../lib/utils';
import { HAIRLINE, MUTED, RADIUS_CONTROL, SECTION_TITLE } from '../../chat/studioDesign';
import { VIEW_MAX_W, variantCssWidth } from '../board/ImageFrame';
import { LETTERING_STYLE_UNDO, PresetGallery, SampleArt, pageSampleOf, sampleDocFor, type LetteringSample } from '../lettering/PresetGallery';
import { presetOps } from '../lettering/styleOps';
import { useLetteringFontsReady } from '../lettering/useLetteringFontsReady';
import type { StudioController } from '../types';
import { letteringPageOf } from './comicArt';
import { useRoom } from './useRoom';

const SIDE_BY_SIDE = 720;
const nameOf = (id: LetteringPresetId) => LETTERING_PRESETS[id as keyof typeof LETTERING_PRESETS]?.name ?? 'Custom style';

/** The large page, in the style chosen or being tried. */
const BigPage: React.FC<{ sample: LetteringSample; id: LetteringPresetId; trying: boolean; width: number }> = ({ sample, id, trying, width }) => {
  const fonts = useMemo(() => fontsForDoc(sampleDocFor(sample, id)), [sample, id]);
  const { measure } = useLetteringFontsReady(fonts, { weights: [400, 500, 600, 700, 800] });
  return (
    <figure className="m-0 min-w-0 shrink-0" style={{ width }}>
      <div className={cn('overflow-hidden', RADIUS_CONTROL, HAIRLINE)} style={{ aspectRatio: String(sample.aspect) }}>
        <SampleArt sample={sample} id={id} measure={measure} label={`Page ${sample.page.n} lettered in ${nameOf(id)}`} />
      </div>
      <figcaption className={cn('mt-2 text-[12.5px] leading-snug', MUTED)}>
        {trying ? 'Trying' : `Page ${sample.page.n} in`} {nameOf(id)}
      </figcaption>
    </figure>
  );
};

export const LetteringView: React.FC<{ studio: StudioController; doc: ComicDoc }> = ({ studio, doc }) => {
  const [ref, room] = useRoom<HTMLDivElement>({ width: 1100, height: 700 });
  const [trying, setTrying] = useState<LetteringPresetId | null>(null);
  const rating = effectiveRating(doc, studio.caps?.ratingCeiling).rating;
  const current = (doc.letterStyle?.presetId ?? 'classic') as LetteringPresetId;
  const page = useMemo(() => letteringPageOf(doc, rating), [doc, rating]);
  const { urlFor, caps } = studio;
  const sample = useMemo(() => (page ? pageSampleOf({ urlFor, caps }, doc, page) : undefined), [urlFor, caps, doc, page]);
  // The large page asks for the larger copy; the tiles share the small one.
  const large = useMemo(() => (sample?.artUrl ? { ...sample, artUrl: urlFor(sample.page.render.asset, { width: variantCssWidth(VIEW_MAX_W) }) ?? sample.artUrl } : undefined), [sample, urlFor]);
  const beside = room.width >= SIDE_BY_SIDE;
  const aspect = large?.aspect ?? 1;
  const width = beside ? Math.min(room.width * 0.46, Math.max(360, Math.min(1100, room.height - 80)) * aspect) : Math.min(room.width, 560 * aspect);

  return (
    <section aria-labelledby="style-lettering-title">
      <h3 id="style-lettering-title" className={cn(SECTION_TITLE, 'mb-3')}>
        Lettering style
      </h3>
      <div ref={ref} className={cn('min-w-0', beside ? 'flex items-start gap-6' : 'space-y-4')}>
        {large && (
          <div className={cn('min-w-0 shrink-0', beside && 'sticky top-4')}>
            <BigPage sample={large} id={trying ?? current} trying={!!trying && trying !== current} width={width} />
          </div>
        )}
        <div className="min-w-0 flex-1">
          {/* A run of picks (arrowing through the grid) is one undo entry. */}
          <PresetGallery
            value={current}
            lang={doc.format.language}
            onChange={(id) => void studio.patch(presetOps(id), LETTERING_STYLE_UNDO)}
            {...(large && sample ? { sample, wholePage: true, onPreview: setTrying } : {})}
          />
        </div>
      </div>
    </section>
  );
};
