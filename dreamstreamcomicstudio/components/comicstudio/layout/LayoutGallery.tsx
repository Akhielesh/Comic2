// Gallery demo "Page layouts" (LAY-1; docs/features/page-compositions.md): a synthetic composed comic's Layout sheet on
// an undrawn page (the Director's pick first, a "Same as page 1" card), the same sheet on a drawn page (Redraw with its
// price, in dollars on an own key and as a share of the usage on the allowance), the kids sheet, the family sheet and
// the layout card in chat with its Undo. Taps change the demo's own copy of the comic; nothing is sent and nothing spends.

import React from 'react';
import type { ComicDoc, Page, Panel } from '../../../shared/comic/doc';
import { createEmptyDoc, emptyRender } from '../../../shared/comic/doc';
import { applyOps } from '../../../shared/comic/ops';
import { chooseCompositions, withChoices } from '../../../shared/comic/composition/choose';
import { familyChangeOps, layoutChangeCardFor, pickComposition } from '../../../shared/comic/composition/change';
import { cn } from '../../../lib/utils';
import { RADIUS_PANEL } from '../../chat/studioDesign';
import { Demo, useGalleryStudio, type Who } from '../style/StyleSamplesGallery';
import { LayoutPicker } from './LayoutSheet';
import { FamilyPicker } from './FamilySheet';
import LayoutChangeChatCard from './LayoutChangeCard';
import { layoutSheetView } from './layoutModel';

const ACTIONS = ['Mara reads the map.', 'The boat leans into the wind.', 'A light on the far shore.', 'Everyone looks up.'];

const panelsOf = (pageN: number, count: number): Panel[] =>
  Array.from({ length: count }, (_, k) => ({
    id: `pn_${pageN}_${k + 1}`,
    n: k + 1,
    size: k === 0 ? 'large' : 'medium',
    shot: k === 0 ? 'wide' : 'medium',
    action: ACTIONS[k % ACTIONS.length],
    castIds: [],
    lines: []
  })) as Panel[];

/** A four-page Classic comic the Director laid out; page 1 repeats page 2's second-best layout, so page 2 shows "Same as page 1". */
export const layoutGalleryDoc = (): ComicDoc => {
  const doc = createEmptyDoc('doc_gallery_layouts', 'Harbor Lights', 1);
  doc.format = { ...doc.format, pageAspect: '2:3', layoutFamily: 'classic', layoutVariety: 'varied' };
  doc.pages = [3, 3, 4, 3].map(
    (count, i) => ({ id: `pg_${i + 1}`, n: i + 1, summary: `Page ${i + 1}.`, layout: '', panels: panelsOf(i + 1, count), render: emptyRender(), balloons: [] }) as unknown as Page
  );
  doc.pages = withChoices(doc.pages, chooseCompositions(doc, { family: 'classic' }));
  const other = layoutSheetView(doc, doc.pages[1]).options.find((o) => !o.pick && !o.current && o.sameAs === null);
  const op = other && pickComposition(doc, doc.pages[0], other.entry);
  return op ? applyOps(doc, [op]) : doc;
};

/** The same comic with page 2 drawn. */
const drawnDoc = (): ComicDoc => {
  const doc = layoutGalleryDoc();
  return {
    ...doc,
    pages: doc.pages.map((p) => (p.id === 'pg_2' ? { ...p, render: { ...p.render, status: 'ready', asset: { path: 'gallery/page-2.png', w: 1000, h: 1500 } } } : p)) as Page[]
  };
};

const Frame: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => (
  <div className={cn('max-w-[30rem] border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-3', RADIUS_PANEL, className)}>{children}</div>
);

const PickerDemo: React.FC<{ doc: ComicDoc; who?: Who; kids?: boolean }> = ({ doc, who, kids }) => {
  const base = useGalleryStudio(doc, who);
  const studio = React.useMemo(() => (kids ? { ...base, caps: { ...base.caps, youngCreator: true as const } } : base), [base, kids]);
  return (
    <Frame>
      <LayoutPicker studio={studio} pageId="pg_2" byok={who === 'own-key'} />
    </Frame>
  );
};

const FamilyDemo: React.FC = () => {
  const studio = useGalleryStudio(layoutGalleryDoc());
  return (
    <Frame>
      <FamilyPicker studio={studio} />
    </Frame>
  );
};

const CardDemo: React.FC = () => {
  const { after, card } = React.useMemo(() => {
    const was = layoutGalleryDoc();
    const now = applyOps(was, familyChangeOps(was, 'cinematic', 'varied').ops);
    return {
      after: now,
      card: layoutChangeCardFor('lc_gallery', was, now, was.pages.map((p) => p.id), { before: 'classic', after: 'cinematic', variety: 'varied', beforeVariety: 'varied' })
    };
  }, []);
  const studio = useGalleryStudio(after);
  return card ? (
    <div className="max-w-[30rem]">
      <LayoutChangeChatCard card={card} studio={studio} />
    </div>
  ) : null;
};

export function LayoutGallery() {
  return (
    <div className="grid min-w-0 gap-5" data-testid="layout-gallery">
      <Demo title="The Layout sheet on an undrawn page: the Director's pick first, each layout's reason and fit, and a card that would repeat page 1.">
        <PickerDemo doc={layoutGalleryDoc()} />
      </Demo>
      <Demo title="A drawn page on the allowance: the layout previews, and Redraw says its share of the usage.">
        <PickerDemo doc={drawnDoc()} />
      </Demo>
      <Demo title="A drawn page on an own key: Redraw in dollars.">
        <PickerDemo doc={drawnDoc()} who="own-key" />
      </Demo>
      <Demo title="For kids: three big cards and Try another.">
        <PickerDemo doc={layoutGalleryDoc()} kids />
      </Demo>
      <Demo title="The page family for the whole book: what changes and what stays, before Use.">
        <FamilyDemo />
      </Demo>
      <Demo title="The layout card in chat: each page before and after, and Undo.">
        <CardDemo />
      </Demo>
    </div>
  );
}

export default LayoutGallery;
