// Gallery demo "Review my comic" (dr-eye; docs/features/comic-studio-v4.md § Review my comic): the Director's notes
// card, wide and at 320 px, with its live rows, one row for many pages that opens to them, a free fix, "Fix panel N" (the
// panel's quick fixes open under the row; here a line stands in for them), "Look closer", the closed group of notes about
// the plan and the Set aside fold. Synthetic notes only; the buttons change
// this demo and nothing else (the QA scene `review` shows the whole screen with the device frames). Below them the same
// review in the chat (§ 6.11 In the chat): one card on a copy of an invented comic, short, long, at 320 px and with
// nothing noted. Last, the line under a finished drawing in the chat (§ One calm reply), wide and at 320 px: pick a page
// and it says what that page asks for (a fault, a change, nothing).

import React, { useState } from 'react';
import type { ClientAction, ComicDoc } from '../../../shared/comic/doc';
import type { DirectorNote } from '../../../shared/comic/directorNotes';
import type { ReviewCard as ReviewData } from '../../../shared/comic/review/card';
import { cn } from '../../../lib/utils';
import { MUTED, RADIUS_PANEL } from '../../chat/studioDesign';
import { RendersCard } from '../conversation/cards/RendersCard';
import { ReviewCard } from '../conversation/cards/review/ReviewCard';
import { STRUCTURE_DEMO_IMAGES } from '../conversation/cards/structure/demoArt';
import { Demo, useGalleryStudio } from '../style/StyleSamplesGallery';
import type { ComicStudioController } from '../useStudio';
import { DirectorNotesCard } from './DirectorNotesCard';
import { DEMO_CHANGED, DEMO_NOTES, DEMO_PLAN, listOfNotes } from './reviewDemo';
import { rowOfNote, type ReviewRow } from './reviewModel';
import { drawnRunDemoCard, drawnRunDemoDoc, reviewDemoCard, reviewDemoDoc, reviewDemoLongDoc } from './reviewCardDemo';

const useDemoNotes = () => {
  const [notes, setNotes] = useState<DirectorNote[]>([...DEMO_NOTES, DEMO_PLAN]);
  const [said, setSaid] = useState('');
  const list = React.useMemo(() => {
    const plan = notes.filter((n) => n.key === DEMO_PLAN.key && !n.dismissed).map((n) => rowOfNote(n));
    const { rows, aside } = listOfNotes(notes);
    const live = rows.filter((r) => r.key !== DEMO_PLAN.key);
    return { rows: [...live.filter((r) => r.severity === 'major'), DEMO_CHANGED, ...live.filter((r) => r.severity === 'minor')], plan, aside };
  }, [notes]);
  return {
    list,
    said,
    onDismiss: (gone: readonly DirectorNote[], dismissed: boolean) => setNotes((all) => all.map((n) => (gone.some((g) => g.key === n.key) ? { ...n, dismissed } : n))),
    onShow: (row: ReviewRow) => setSaid(`Shows ${row.page ? `page ${row.page}` : 'the cover'} in the phone, tablet and desktop frames.`),
    onOpen: (client: ClientAction) => setSaid(client.type === 'open_page' ? 'Opens that page in the studio.' : 'Opens the pages in the studio, where one button draws the changed ones again.'),
    onFix: (note: DirectorNote) => setSaid(`${note.fix?.label}: free, with Undo.`),
    onLook: (page: number) => setSaid(`Sends “Look closer at page ${page}” to the Director, whose reply says what the look cost.`)
  };
};

const Panel: React.FC<{ width?: number }> = ({ width }) => {
  const demo = useDemoNotes();
  return (
    <div className={cn('min-w-0 border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-4', RADIUS_PANEL)} style={width ? { width, maxWidth: '100%' } : undefined}>
      <DirectorNotesCard
        list={demo.list}
        onOpen={demo.onOpen}
        onDismiss={demo.onDismiss}
        onShow={demo.onShow}
        onFix={demo.onFix}
        onLook={demo.onLook}
        renderPanelFix={(panel) => (
          <p className={cn('m-0 text-[12px]', MUTED)}>Panel {panel.panel}’s Panel sheet opens here on its Fix tab, as on the Pages board: each fix shows its price and starts only on a tap.</p>
        )}
        headingLevel={3}
      />
      <p className={cn('m-0 mt-2 min-h-5 text-[12px]', MUTED)} role="status" aria-live="polite">
        {demo.said}
      </p>
    </div>
  );
};

const SHORT = reviewDemoDoc();
const LONG = reviewDemoLongDoc();
const CLEAN = reviewDemoDoc(2, {});
const DRAWN = drawnRunDemoDoc();
const NOTHING: ReviewData = { type: 'review', id: 'gl_review_none', lines: [], about: ['pg_1'] };

const InChat: React.FC<{ doc: ComicDoc; card?: ReviewData; width?: number }> = ({ doc, card, width }) => {
  const local = useGalleryStudio(doc, 'allowance', undefined, STRUCTURE_DEMO_IMAGES);
  const studio = React.useMemo(() => ({ ...local, send: async () => 'sent' as const }), [local]);
  const [made] = useState(() => card ?? reviewDemoCard(doc));
  return (
    <div className="min-w-0" style={width ? { width, maxWidth: '100%' } : undefined}>
      <ReviewCard card={made} studio={studio} />
    </div>
  );
};

/** A run that just finished, as the chat shows it. */
const Drawn: React.FC<{ width?: number }> = ({ width }) => {
  const studio = useGalleryStudio(DRAWN, 'allowance', undefined, STRUCTURE_DEMO_IMAGES);
  const [card] = useState(() => drawnRunDemoCard(DRAWN, `gl_drawn_${width ?? 'wide'}`));
  return (
    <div className="min-w-0" style={width ? { width, maxWidth: '100%' } : undefined}>
      <RendersCard card={card} studio={studio as ComicStudioController} />
    </div>
  );
};

const ReviewGallery: React.FC = () => (
  <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(0,1fr)_320px]">
    <Demo title="The Director’s notes: the chat’s own list, each with Show me, a free fix where there is one, Fix panel N, Look closer and Set aside; many pages with one reason are one row">
      <Panel />
    </Demo>
    <Demo title="The same card on a 320 px phone">
      <Panel width={320} />
    </Demo>
    <Demo title="“Review my comic” in the chat: each fault with its page and one button; free, no model call">
      <InChat doc={SHORT} />
    </Demo>
    <Demo title="The same in the chat on a 320 px phone">
      <InChat doc={SHORT} width={320} />
    </Demo>
    <Demo title="A long book in the chat: the most serious few, then Show all">
      <InChat doc={LONG} />
    </Demo>
    <Demo title="Nothing noted on the page they named: what that means, and a closer look">
      <InChat doc={CLEAN} card={NOTHING} />
    </Demo>
    <Demo title="A finished drawing in the chat: one page picked, what it asks for (here a fault, a change, nothing) and one free step">
      <Drawn />
    </Demo>
    <Demo title="The same drawing on a 320 px phone">
      <Drawn width={320} />
    </Demo>
  </div>
);

export default ReviewGallery;
