// Gallery demo "Change the structure" (docs/features/comic-studio-v4.md § Change the structure): a swap that is done (with
// its Undo), two panels moving between pages, a page that becomes two, a change to a drawn page waiting for Approve (its
// price as a share of the usage, and in dollars on an own key), the versions of a page (a tap lays it out; a drawn page
// shows its own pictures and a price), and the Director's ideas. Every card is made by the real planner on a synthetic
// comic; taps change the demo's own copy; nothing is sent and nothing spends.

import React from 'react';
import { createEmptyDoc, emptyRender, type ComicDoc, type Msg, type Page, type Panel } from '../../../../../shared/comic/doc';
import { applyOps, type StudioAction } from '../../../../../shared/comic/ops';
import { inverseOps } from '../../../../../shared/comic/undo';
import { withSnoozed } from '../../../../../shared/comic/noteQuiet';
import { planStructure, type StructureEdit, type StructureOptions } from '../../../../../shared/comic/structure/edit';
import { plainView, structureCard } from '../../../../../shared/comic/structure/views';
import { layoutTakes } from '../../../../../shared/comic/structure/layouts';
import { STRUCTURE_ITEM, type IdeasCard as IdeasData, type StructureChangeCard as StructureChangeData, type VariationsCard as VariationsData } from '../../../../../shared/comic/structure/card';
import { ideasCard, ideasFor } from '../../../../../shared/comic/ideas/doctor';
import { Demo, useGalleryStudio, type Who } from '../../../style/StyleSamplesGallery';
import { STRUCTURE_DEMO_ART, STRUCTURE_DEMO_IMAGES } from './demoArt';
import { IdeasCard } from './IdeasCard';
import { StructureCard } from './StructureCard';
import { VariationsCard } from './VariationsCard';

const BEATS = ['Mara reads the map.', 'The boat leans into the wind.', 'A light on the far shore.', 'Everyone looks up.', 'The rope snaps.'];
const LINES = ['This way.', 'Hold on.', 'Did you see that?', 'It moved.', 'Now!'];
const SHOTS = ['wide', 'medium', 'close_up', 'full', 'over_shoulder'] as const;

const pageOf = (n: number, count: number): Page =>
  ({
    id: `pg_${n}`,
    n,
    summary: `Page ${n}.`,
    layout: '',
    render: emptyRender(),
    balloons: [],
    panels: Array.from({ length: count }, (_, k): Panel => ({
      id: `pn_${n}_${k + 1}`,
      n: k + 1,
      size: k === 0 && count % 2 ? 'wide' : 'medium',
      shot: SHOTS[(n + k) % SHOTS.length],
      action: BEATS[(n + k) % BEATS.length],
      castIds: ['ch_mara'],
      lines: [{ id: `ln_${n}_${k + 1}`, kind: 'speech', speakerId: 'ch_mara', text: LINES[(n + k) % LINES.length] }]
    }))
  }) as unknown as Page;

/** An invented comic with these many pictures on each page. */
export const structureGalleryDoc = (counts: readonly number[]): ComicDoc => {
  const doc = createEmptyDoc('doc_gallery_structure', 'Harbor Lights', 1);
  doc.format = { ...doc.format, pageCount: counts.length, pageAspect: '2:3' };
  doc.cast = [{ id: 'ch_mara', name: 'Mara', tier: 'lead', look: { summary: 'A sailor in a yellow coat' }, refs: [], sheet: { status: 'none', history: [] } }] as unknown as ComicDoc['cast'];
  doc.pages = counts.map((c, i) => pageOf(i + 1, c));
  return doc;
};
const withArt = (doc: ComicDoc, id: string): ComicDoc => ({
  ...doc,
  pages: doc.pages.map((p) => (p.id === id ? ({ ...p, render: { ...emptyRender(), status: 'ready', asset: { path: STRUCTURE_DEMO_ART, model: 'demo', at: 1 } } } as unknown as Page) : p))
});

let made = 0;
const OPTIONS: StructureOptions = { now: 1, newId: (p) => `${p}_demo_${(made += 1)}` };

interface Story {
  doc: ComicDoc;
  card: StructureChangeData;
  message: Msg;
}
/** The real planner's change on a demo comic: made, with its Undo on the receipt, or waiting for Approve. */
export const structureStory = (doc: ComicDoc, edits: StructureEdit[], id: string): Story => {
  const plan = planStructure(doc, edits, OPTIONS);
  if (plan.ok === false) throw new Error(plan.reason);
  const staged = plan.art.length > 0;
  const card = structureCard(id, doc, plan, staged ? 'staged' : 'done');
  const receipt = { items: [{ id: STRUCTURE_ITEM, kind: 'pages', target: 'Pages', label: plan.note, undoable: true, undo: inverseOps(doc, plan.ops), check: plan.ops }] };
  return { doc: staged ? doc : applyOps(doc, plan.ops), card, message: { id: `m_${id}`, role: 'assistant', text: '', at: 1, ...(staged ? {} : { receipt }) } as unknown as Msg };
};

const SWAP = structureStory(structureGalleryDoc([3, 4]), [{ do: 'swap_panels', page: 1, a: 1, b: 2 }], 'gl_swap');
const MOVE = structureStory(structureGalleryDoc([4, 2]), [{ do: 'move_panel', page: 1, panel: 4, toPage: 2, to: 1 }], 'gl_move');
const MERGE = structureStory(structureGalleryDoc([4, 3]), [{ do: 'merge_panels', page: 1, panels: [1, 2] }], 'gl_merge');
const SPLASH = structureStory(structureGalleryDoc([3, 4]), [{ do: 'make_splash', page: 2, panel: 1, rest: 'new_page' }], 'gl_splash');
const DRAWN = structureStory(withArt(structureGalleryDoc([3, 4]), 'pg_1'), [{ do: 'swap_panels', page: 1, a: 1, b: 3 }], 'gl_drawn');

/** Three ways to lay out page 1, as the Director's card offers them. */
export const versionsOf = (doc: ComicDoc, id: string): VariationsData => ({
  type: 'variations',
  id,
  pageId: 'pg_1',
  n: 1,
  before: plainView(doc, doc.pages[0], { asDrawn: true }),
  takes: layoutTakes(doc, doc.pages[0], 3, OPTIONS)
});
const PLAIN = structureGalleryDoc([4, 3]);
const PLAIN_DRAWN = withArt(structureGalleryDoc([3, 3]), 'pg_1');
const PLAIN_IDEAS = structureGalleryDoc([3, 3, 3, 4, 4, 3, 4]);
const IDEAS_DOC: ComicDoc = { ...PLAIN_IDEAS, pages: PLAIN_IDEAS.pages.map((p) => (p.n === 7 ? { ...p, turnHook: 'The light on the shore goes out.' } : p)) };
const IDEAS = ideasCard('gl_ideas', ideasFor(IDEAS_DOC, OPTIONS)) as IdeasData;
const ONE_IDEA = ideasCard('gl_idea', ideasFor(IDEAS_DOC, OPTIONS, 'young')) as IdeasData;

/** Not now is remembered on the demo's copy, as the server keeps it. */
const onAct = (doc: ComicDoc, action: StudioAction): ComicDoc =>
  action.type === 'note_quiet' && action.hash ? { ...doc, settings: { ...doc.settings, notes: withSnoozed(doc.settings.notes, action.key, action.hash) } } : doc;
const useDemo = (doc: ComicDoc, who?: Who) => {
  const studio = useGalleryStudio(doc, who, onAct, STRUCTURE_DEMO_IMAGES);
  return React.useMemo(() => ({ ...studio, send: async () => 'sent' as const }), [studio]);
};

const Change: React.FC<{ story: Story; who?: Who }> = ({ story, who }) => {
  const studio = useDemo(story.doc, who);
  return <StructureCard card={story.card} message={story.message} studio={studio} />;
};
const Versions: React.FC<{ doc: ComicDoc; id: string; who?: Who }> = ({ doc, id, who }) => {
  const studio = useDemo(doc, who);
  const [card] = React.useState(() => versionsOf(doc, id));
  return <VariationsCard card={card} studio={studio} />;
};
const Ideas: React.FC<{ card: IdeasData }> = ({ card }) => {
  const studio = useDemo(IDEAS_DOC);
  return <IdeasCard card={card} studio={studio} />;
};

export function StructureGallery() {
  return (
    <div className="grid min-w-0 items-start gap-5 md:grid-cols-2" data-slot="structure-gallery">
      <Demo title="“Swap panels 1 and 2 on page 1”: done, free, with Undo.">
        <Change story={SWAP} />
      </Demo>
      <Demo title="“Move the last panel of page 1 to page 2”.">
        <Change story={MOVE} />
      </Demo>
      <Demo title="“Merge the first two panels”.">
        <Change story={MERGE} />
      </Demo>
      <Demo title="“Give panel 1 of page 2 a whole page”.">
        <Change story={SPLASH} />
      </Demo>
      <Demo title="A drawn page waits for Approve, priced as a share of the usage.">
        <Change story={DRAWN} />
      </Demo>
      <Demo title="The same on an own key.">
        <Change story={DRAWN} who="own-key" />
      </Demo>
      <Demo title="“Show me three versions of page 1”: a tap lays it out, free.">
        <Versions doc={PLAIN} id="gl_versions" />
      </Demo>
      <Demo title="Versions of a drawn page: its own pictures, and a price once one is picked.">
        <Versions doc={PLAIN_DRAWN} id="gl_versions_drawn" who="own-key" />
      </Demo>
      <Demo title="“What would you change?”: three ideas, each with Apply and Not now.">
        <Ideas card={IDEAS} />
      </Demo>
      <Demo title="For a young creator: one idea.">
        <Ideas card={ONE_IDEA} />
      </Demo>
    </div>
  );
}

export default StructureGallery;
