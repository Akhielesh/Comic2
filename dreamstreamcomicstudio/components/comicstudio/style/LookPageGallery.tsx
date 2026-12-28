// Gallery demos (Settings → Gallery → Comic Studio) for the Style page: a comic's look shown on its own pages; a look with
// only a sample to show; a look with no drawing at all (its colours, large); the looks to choose from, with the question
// asked before one changes under drawn pages. Live on a local copy of a synthetic comic whose pages are the app's bundled
// sample art: nothing is sent and nothing is drawn.

import React, { useState } from 'react';
import type { ComicDoc, Page } from '../../../shared/comic/doc';
import { getStylePreset, type StylePreset } from '../../../shared/comic/stylePresets';
import { UndoToast } from '../timeline/UndoToast';
import { LookGallery } from './LookGallery';
import { LookView } from './LookView';
import { SwitchLook, switchWords } from './SwitchLook';
import { Demo, comic, useGalleryStudio } from './StyleSamplesGallery';
import { useStyleSwitch } from './useStyleSwitch';

const PAGES = ['/assets/comic-sample/ligne-claire-1.webp', '/assets/comic-sample/ligne-claire-2.webp'];
const COVER = '/assets/comic-sample/paper-boat-cover.webp';
const IMAGES: Readonly<Record<string, string>> = Object.fromEntries([COVER, ...PAGES].map((src) => [`gallery${src}`, src]));

const page = (n: number, src: string): Page => ({
  id: `gl_look_p${n}`,
  n,
  summary: '',
  layout: '',
  panels: [],
  balloons: [],
  render: { status: 'ready', asset: { path: `gallery${src}`, source: 'generated', at: 1, w: 960, h: 800 }, history: [] }
});

const inLook = (id: string, drawn: boolean): ComicDoc =>
  comic((d) => {
    const preset = getStylePreset(id)!;
    d.brief = { ...d.brief, genre: 'adventure', audience: 'kids 6-9' };
    d.style = { ...d.style, status: 'drafted', presetId: preset.id, name: preset.name, spec: preset.spec, palette: preset.palette, linework: preset.linework, avoid: preset.avoid };
    if (drawn) {
      d.cover = { ...d.cover, render: { status: 'ready', asset: { path: `gallery${COVER}`, source: 'generated', at: 1, w: 768, h: 1152 }, history: [] } };
      d.pages = PAGES.map((src, i) => page(i + 1, src));
    }
  });

const DRAWN = inLook('ligne-claire', true);
const SAMPLE = inLook('watercolor-storybook', false);
const BARE = inLook('cozy-anime', false);

const LookDemo: React.FC<{ doc: ComicDoc }> = ({ doc }) => {
  const studio = useGalleryStudio(doc, 'allowance', undefined, IMAGES);
  const sw = useStyleSwitch(studio);
  return (
    <>
      <LookView studio={studio} doc={studio.doc!} edit={sw.edit} onChoose={() => undefined} />
      <UndoToast entry={sw.edit.toast} onUndo={sw.edit.undo} onDismiss={sw.edit.dismiss} />
    </>
  );
};

const ChooseDemo: React.FC = () => {
  const studio = useGalleryStudio(DRAWN, 'allowance', undefined, IMAGES);
  const doc = studio.doc!;
  const sw = useStyleSwitch(studio);
  const [asking, setAsking] = useState<StylePreset | null>(null);
  return (
    <div className="space-y-4">
      <LookGallery doc={doc} asking={asking?.id} onPick={(p) => (switchWords(doc) ? setAsking(p) : sw.applyPreset(doc, p))} />
      {asking && (
        <div className="sticky bottom-3">
          <SwitchLook
            doc={doc}
            to={asking}
            onKeep={() => setAsking(null)}
            onSwitch={() => {
              sw.applyPreset(doc, asking);
              setAsking(null);
            }}
          />
        </div>
      )}
      {sw.toasts}
    </div>
  );
};

export const LookPageGallery: React.FC = () => (
  <div className="space-y-8">
    <Demo title="Your look, shown on the comic's own pages (press a colour to change it)">
      <LookDemo doc={DRAWN} />
    </Demo>
    <Demo title="Nothing drawn yet: the look's own sample, and it says so">
      <LookDemo doc={SAMPLE} />
    </Demo>
    <Demo title="Nothing drawn and no sample: the look's colours, never a stand-in picture">
      <LookDemo doc={BARE} />
    </Demo>
    <Demo title="Choose a look: real drawings first, swatches after, one question when pages are drawn">
      <ChooseDemo />
    </Demo>
  </div>
);

export default LookPageGallery;
