// Gallery demo "Read the plan" (Settings → Gallery → Comic Studio; docs/features/comic-reader.md § Storyboard): the
// owner's Storyboard mode outside the reader. A planned page as the reader shows it before it is drawn (the pencil
// wireframe from the page's blueprint, each panel's beat as a small pencil caption, the scripted lines lettered by the
// real engine); tap a caption and its panel sheet opens beside it ("Change this panel"); and the last page, with the one
// estimate and the normal Approve in ink, on an own key (dollars) and on DreamStream's allowance (a share of the usage).
// Synthetic only: an invented two-page comic; nothing reaches the server and nothing spends (Approve does nothing here,
// and the quote uses the built-in prices).

import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities';
import { createEmptyDoc, emptyRender, normalizeDoc, type ComicDoc, type Line, type Panel } from '../../../shared/comic/doc';
import { blueprintPage } from '../../../shared/comic/pageGeometry';
import { OVERLINE, RADIUS_PANEL } from '../../chat/studioDesign';
import { pageAspectOf } from '../board/balloonGeometry';
import { StoryboardContext, type StoryboardSlot } from './storyboardContext';
import { StoryboardPage } from './StoryboardPage';
import { StoryboardEnd, StoryboardPanelSheet, type StoryboardStudio } from './StoryboardReader';
import { panelPrompt, panelRefOf, type StoryboardPanelRef } from './storyboardModel';

const line = (id: string, kind: Line['kind'], text: string, speakerId?: string): Line => ({ id, kind, text, ...(speakerId ? { speakerId } : {}) });

const panel = (id: string, n: number, action: string, lines: Line[], extra: Partial<Panel> = {}): Panel => ({
  id,
  n,
  size: 'medium',
  shot: 'medium',
  action,
  castIds: ['gl_sb_ada', 'gl_sb_bo'],
  lines,
  ...extra
});

/** An invented two-page comic, planned and not drawn: a kite contest on a windy hill. */
export const storyboardGalleryDoc = (): ComicDoc => {
  const doc = createEmptyDoc('gallery_storyboard', 'The Kite Contest', 0);
  return normalizeDoc({
    ...doc,
    planStatus: 'draft',
    cast: [
      { id: 'gl_sb_ada', name: 'Ada', tier: 'lead', look: { summary: 'A girl in a red scarf' }, refs: [], sheet: emptyRender() },
      { id: 'gl_sb_bo', name: 'Bo', tier: 'support', look: { summary: 'Her little brother in a cap too big for him' }, refs: [], sheet: emptyRender() }
    ],
    pages: [
      {
        id: 'gl_sb_pg1',
        n: 1,
        summary: 'Ada and Bo climb the hill with their kite',
        layout: 'Row 1: one wide panel. Row 2: two panels.',
        panels: [
          panel('gl_sb_p1', 1, 'Ada and Bo drag a patched kite up a windy hill.', [line('gl_sb_l1', 'caption', 'The day of the kite contest.')], { size: 'wide', shot: 'wide' }),
          panel('gl_sb_p2', 2, 'Bo points at a giant dragon kite already in the sky.', [line('gl_sb_l2', 'speech', 'Theirs is HUGE.', 'gl_sb_bo')]),
          panel('gl_sb_p3', 3, 'Ada grins and ties the string to her wrist.', [line('gl_sb_l3', 'speech', 'Ours is braver.', 'gl_sb_ada')], { shot: 'close_up' })
        ],
        render: emptyRender(),
        balloons: []
      },
      {
        id: 'gl_sb_pg2',
        n: 2,
        summary: 'The kite flies',
        layout: 'Row 1: one tall panel.',
        panels: [panel('gl_sb_p4', 1, 'The little kite climbs past the dragon.', [line('gl_sb_l4', 'sfx', 'WHOOSH!'), line('gl_sb_l5', 'shout', 'GO, KITE, GO!', 'gl_sb_bo')], { size: 'splash', shot: 'wide' })],
        render: emptyRender(),
        balloons: []
      }
    ]
  });
};

const Figure: React.FC<{ caption: string; children: React.ReactNode; className?: string }> = ({ caption, children, className }) => (
  <figure className={cn('m-0 min-w-0 space-y-2 border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-3', RADIUS_PANEL, className)}>
    <figcaption className={OVERLINE}>{caption}</figcaption>
    {children}
  </figure>
);

/** The fake studio the end card quotes for: nothing is sent (act does nothing). */
const studioFor = (doc: ComicDoc, who: 'own-key' | 'allowance'): StoryboardStudio => ({
  doc,
  error: null,
  act: async () => undefined,
  urlFor: () => undefined,
  caps: who === 'allowance' ? { ...DEFAULT_CAPS, usage: { governed: true, pctLeft: 62, exhausted: false, pctPerStandardPage: 2 } } : { ...DEFAULT_CAPS, byok: true },
  byok: who === 'own-key'
});

const PAGE_W = 248;

export const StoryboardGallery: React.FC = () => {
  const doc = useMemo(storyboardGalleryDoc, []);
  const source = doc.pages[0];
  const page = useMemo(() => blueprintPage(doc, source), [doc, source]);
  const aspect = pageAspectOf(doc, page);
  const height = Math.round(PAGE_W / aspect);
  // The demo shows panel 2's sheet open from the start, without taking the focus (nobody tapped it: opening the Gallery
  // must leave the focus on its tabs); a tapped caption opens its sheet with the focus, as in the reader.
  const [open, setOpen] = useState<{ ref: StoryboardPanelRef; tapped: boolean } | null>(() => ({ ref: panelRefOf(source, 1), tapped: false }));
  const [changed, setChanged] = useState<string | null>(null);
  const slot = useMemo<StoryboardSlot>(
    () => ({
      Page: StoryboardPage,
      onPanel: (ref) => {
        setChanged(null);
        setOpen({ ref, tapped: true });
      }
    }),
    []
  );
  const ownKey = useMemo(() => studioFor(doc, 'own-key'), [doc]);
  const allowance = useMemo(() => studioFor(doc, 'allowance'), [doc]);
  const noop = () => undefined;
  return (
    // The reader's own token set (readerDesigns.css: ink on paper, the sheet's glass and HUD inks) is scoped to
    // [data-reader-root]; the demo carries it, in the reader's default night room, so its pieces read as in the reader.
    <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="storyboard-gallery" data-reader-root="" data-reader-room="night">
      <Figure caption="A planned page, not drawn yet">
        <div className="relative mx-auto max-w-full overflow-hidden bg-[var(--ds-reader-paper-back)]" style={{ width: PAGE_W, height }}>
          <StoryboardContext.Provider value={slot}>
            <StoryboardPage doc={doc} page={page} width={PAGE_W} height={height} aspect={aspect} letteringAriaHidden={false} />
          </StoryboardContext.Provider>
        </div>
      </Figure>
      <Figure caption="Tap a panel">
        <div className="relative h-[340px] min-w-0 overflow-hidden bg-[var(--ds-reader-room)]">
          {open ? (
            <StoryboardPanelSheet
              doc={doc}
              panelRef={open.ref}
              focusOnOpen={open.tapped}
              compact
              onClose={() => setOpen(null)}
              onChange={(ref) => {
                setOpen(null);
                setChanged(panelPrompt(ref).trim());
              }}
            />
          ) : (
            <p className="absolute inset-x-4 top-4 m-0 text-[13px] text-[var(--ds-reader-hud-muted)]" role="status">
              {changed ? `In the studio, the message box now starts “${changed}”.` : 'Tap a panel’s caption on the page to open its sheet.'}
            </p>
          )}
        </div>
      </Figure>
      <Figure caption="The last page · own key">
        <div className="relative h-[340px] min-w-0 overflow-hidden bg-[var(--ds-reader-paper-back)]">
          <StoryboardEnd studio={ownKey} doc={doc} active={false} dense onReadAgain={noop} onExit={noop} onReadDrawn={noop} fixedPrices />
        </div>
      </Figure>
      <Figure caption="The last page · allowance">
        <div className="relative h-[340px] min-w-0 overflow-hidden bg-[var(--ds-reader-paper-back)]">
          <StoryboardEnd studio={allowance} doc={doc} active={false} dense onReadAgain={noop} onExit={noop} onReadDrawn={noop} fixedPrices />
        </div>
      </Figure>
    </div>
  );
};

export default StoryboardGallery;
