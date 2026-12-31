// The looks drawn for this comic, first in the Book card's Look picker (docs/features/comic-studio-v4.md § Choosing a
// look): the same pictures as the look card, so a person who saw page 1 in four looks finds them where they change the
// look. A tap is the look card's own free choice (pick_style), with the studio's Undo; with pages drawn it is asked about
// first, like every other look here. Only finished pictures this comic may show are listed: one behind the content check's
// veil is used from the Look tab, where it says what it is.

import React from 'react';
import { styleSamplesOn } from '../../../shared/comic/capabilities';
import type { ComicDoc } from '../../../shared/comic/doc';
import { chosenLookId, newestLooks } from '../../../shared/comic/keptLook';
import { effectiveRating } from '../../../shared/comic/safety';
import { samplesLed } from '../../../shared/comic/style/sampleSet';
import { actOutcomeOf } from '../actOutcome';
import { frameSources } from '../board/ImageFrame';
import { lookPictureOf, pickLookWords } from '../style/lookPick';
import type { StudioController } from '../types';
import type { PickerTile } from './PicturePicker';

type Studio = Pick<StudioController, 'act' | 'caps' | 'urlFor'>;

/** A look of the picker: its tile, and what choosing it does. */
export interface LookChoice extends Omit<PickerTile, 'onPick'> {
  /** What the question calls it: "Switch to Noir ink?". */
  name: string;
  /** What it does to the pages already drawn, asked about once; '' when there is nothing to ask. */
  words: string;
  /** Uses it. */
  use(): void;
}

const Picture: React.FC<{ src?: string }> = ({ src }) => (src ? <img src={src} alt="" className="h-full w-full object-cover object-top" draggable={false} /> : null);

/** The picture of the drawn look the comic uses now, or undefined when its look isn't a drawn one (or may not be shown). */
export const chosenLookUrl = (doc: ComicDoc, studio: Pick<Studio, 'caps' | 'urlFor'>): string | undefined => {
  const chosen = chosenLookId(doc);
  const look = doc.style.options.find((o) => o.id === chosen);
  return look && lookPictureOf(look, effectiveRating(doc, studio.caps?.ratingCeiling).rating) === 'open' ? frameSources(studio.urlFor, look.render.asset).url : undefined;
};

/** `pick`: the Book card's own bookkeeping (it says what changed and offers Undo once `apply` is through). */
export const drawnLookTiles = (doc: ComicDoc, studio: Studio, pick: (what: string, apply: () => Promise<unknown>) => void): LookChoice[] => {
  // While the person's drawings lead, no drawn look is the look; a tap is the person asking to replace that
  // (style-from-drawings.md): the drawings stay in Style.
  const led = samplesLed(doc, styleSamplesOn(studio.caps));
  const chosen = led ? null : chosenLookId(doc);
  const { rating } = effectiveRating(doc, studio.caps?.ratingCeiling);
  const from = led ? { switchFrom: 'samples' as const } : {};
  return newestLooks(doc)
    .filter((o) => lookPictureOf(o, rating) === 'open')
    .map((o) => {
      const page = o.pageId ? doc.pages.find((p) => p.id === o.pageId) : undefined;
      return {
        id: o.id,
        label: o.name,
        name: o.name,
        line: page ? `Page ${page.n} in this look` : 'Drawn for your story',
        art: <Picture src={frameSources(studio.urlFor, o.render.asset).url} />,
        on: o.id === chosen,
        words: pickLookWords(doc, o),
        use: () =>
          pick(`Your book now uses ${o.name}`, async () => {
            const out = actOutcomeOf(await studio.act({ type: 'pick_style', optionId: o.id, ...from }));
            if (out && !out.ok) throw new Error(out.error);
          })
      };
    });
};
