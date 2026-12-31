// The looks drawn for this comic, first in the Book card's Look picker (docs/features/comic-studio-v4.md § Choosing a
// look): the same pictures as the look card, so a person who saw page 1 in four looks finds them where they change the
// look. A tap is the look card's own free choice (pick_style), with the studio's Undo.

import React from 'react';
import { styleSamplesOn } from '../../../shared/comic/capabilities';
import type { ComicDoc } from '../../../shared/comic/doc';
import { chosenLookId, newestLooks } from '../../../shared/comic/keptLook';
import { canServeToOwner } from '../../../shared/comic/safety';
import { samplesLed } from '../../../shared/comic/style/sampleSet';
import { actOutcomeOf } from '../actOutcome';
import { frameSources } from '../board/ImageFrame';
import type { StudioController } from '../types';
import type { PickerTile } from './PicturePicker';

type Studio = Pick<StudioController, 'act' | 'caps' | 'urlFor'>;

const Picture: React.FC<{ src?: string }> = ({ src }) => (src ? <img src={src} alt="" className="h-full w-full object-cover object-top" draggable={false} /> : null);

/** The picture of the drawn look the comic uses now, or undefined when its look isn't a drawn one. */
export const chosenLookUrl = (doc: ComicDoc, urlFor: Studio['urlFor']): string | undefined => {
  const asset = doc.style.options.find((o) => o.id === chosenLookId(doc))?.render.asset;
  return asset && canServeToOwner(asset) ? frameSources(urlFor, asset).url : undefined;
};

/** `pick`: the Book card's own bookkeeping (it says what changed and offers Undo once `apply` is through). */
export const drawnLookTiles = (doc: ComicDoc, studio: Studio, pick: (what: string, apply: () => Promise<unknown>) => void, onSame: () => void): PickerTile[] => {
  const chosen = chosenLookId(doc);
  // A tap is the person asking to replace the look their drawings lead (style-from-drawings.md): they stay in Style.
  const from = samplesLed(doc, styleSamplesOn(studio.caps)) ? { switchFrom: 'samples' as const } : {};
  return newestLooks(doc).flatMap((o) => {
    const { asset } = o.render;
    if (o.render.status !== 'ready' || !asset || !canServeToOwner(asset)) return [];
    const page = o.pageId ? doc.pages.find((p) => p.id === o.pageId) : undefined;
    return [
      {
        id: o.id,
        label: o.name,
        line: page ? `Page ${page.n} in this look` : 'Drawn for your story',
        art: <Picture src={frameSources(studio.urlFor, asset).url} />,
        on: o.id === chosen,
        onPick: () => {
          if (o.id === chosen) return onSame();
          pick(`Your book now uses ${o.name}`, async () => {
            const out = actOutcomeOf(await studio.act({ type: 'pick_style', optionId: o.id, ...from }));
            if (out && !out.ok) throw new Error(out.error);
          });
        }
      }
    ];
  });
};
