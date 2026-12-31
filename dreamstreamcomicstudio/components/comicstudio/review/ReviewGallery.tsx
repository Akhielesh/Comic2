// Gallery demo "Review my comic" (dr-eye; docs/features/comic-studio-v4.md § Review my comic): the Director's notes
// card, wide and at 320 px, with its live notes, a free fix, "Fix panel N" (the panel's quick fixes open under the
// note; here a line stands in for them), "Look closer" and the Set aside fold. Synthetic notes only; the buttons change
// this demo and nothing else (the QA scene `review` shows the whole screen with the device frames). Below them the same
// review in the chat (§ 6.11 In the chat): one card on a copy of an invented comic, short, long, at 320 px and with
// nothing noted. Last, the line under a finished drawing in the chat (§ One calm reply), wide and at 320 px: pick a page
// and it says what that page asks for (a fault, a change, nothing).

import React, { useState } from 'react';
import type { ComicDoc } from '../../../shared/comic/doc';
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
import { DEMO_NOTES } from './reviewDemo';
import { drawnRunDemoCard, drawnRunDemoDoc, reviewDemoCard, reviewDemoDoc, reviewDemoLongDoc } from './reviewCardDemo';

const useDemoNotes = () => {
  const [notes, setNotes] = useState<DirectorNote[]>(DEMO_NOTES);
  const [said, setSaid] = useState('');
  return {
    notes,
    said,
    onDismiss: (note: DirectorNote, dismissed: boolean) => setNotes((all) => all.map((n) => (n.key === note.key ? { ...n, dismissed } : n))),
    onShow: (note: DirectorNote) => setSaid(`Shows page ${note.target.page ?? 'the cover'} in the phone, tablet and desktop frames.`),
    onFix: (note: DirectorNote) => setSaid(`${note.fix?.label}: free, with Undo.`),
    onLook: (page: number) => setSaid(`Sends “Look closer at page ${page}” to the Director, whose reply says what the look cost.`)
  };
};

const Panel: React.FC<{ width?: number }> = ({ width }) => {
  const demo = useDemoNotes();
  return (
    <div className={cn('min-w-0 border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-4', RADIUS_PANEL)} style={width ? { width, maxWidth: '100%' } : undefined}>
      <DirectorNotesCard
        notes={demo.notes}
        onDismiss={demo.onDismiss}
        onShow={demo.onShow}
        onFix={demo.onFix}
        onLook={demo.onLook}
        renderPanelFix={(note) => (
          <p className={cn('m-0 text-[12px]', MUTED)}>Panel {note.panelFix?.panel}’s Panel sheet opens here on its Fix tab, as on the Pages board: each fix shows its price and starts only on a tap.</p>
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
    <Demo title="The Director’s notes: majors first, each with Show me, a free fix where there is one, Fix panel N, Look closer and Set aside">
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
