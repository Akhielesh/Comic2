// Gallery demo "Point and say" (VIS-3; docs/features/direct.md § Point and say): pins on a synthetic drawn page, a
// pin's words with each route Send can take (free, a redraw at its price with Add to Redraw, camera and light words
// staged on the panel's plan for its own redraw, Ask the Director), the
// big-picture chips with the mic first, the pins waiting in the Redraw tray, and the sketch pad (Draw it). Taps land on
// a local copy of the comic: nothing is drawn, uploaded or charged here.

import React, { useMemo, useState } from 'react';
import { cn } from '../../../../lib/utils';
import { MUTED, OVERLINE } from '../../../chat/studioDesign';
import type { ComicDoc, GuideRef, PagePin } from '../../../../shared/comic/doc';
import type { UploadTransport } from '../../refs/useRefUpload';
import { GhostButton } from '../../board/ui';
import { directDemoDoc, useDirectDemoStudio } from './DirectGallery';
import { demoArt } from './RedrawGallery';
import { PinLayer } from './PinLayer';
import { PinComposer } from './PinComposer';
import { RedrawTray } from './RedrawTray';
import { SketchPad } from './SketchPad';

export type PinsDemoState = 'empty' | 'one' | 'two' | 'guide';

const DOODLE = 'gallery/pin-doodle.png';

/** The demo comic with its pins (the QA scene `pins` reads the same). */
export const pinsDemoDoc = (state: PinsDemoState, opts: { kids?: boolean; words?: string } = {}): ComicDoc => {
  const doc = directDemoDoc('drawn', opts);
  if (state === 'empty') return doc;
  const page = doc.pages[0];
  const pins: PagePin[] = [{ id: 'pin_demo_1', x: 0.72, y: 0.72, r: 0.08, text: opts.words ?? 'give the lantern a red tassel', panelId: 'pn_direct_3', at: 1 }];
  if (state === 'two') pins.push({ id: 'pin_demo_2', x: 0.3, y: 0.2, text: 'add a paper kite in the sky', panelId: 'pn_direct_1', at: 2 });
  const guides: GuideRef[] = [];
  if (state === 'guide') {
    pins[0] = { ...pins[0], text: 'add a kite here', guide: DOODLE };
    guides.push({ path: DOODLE, source: 'upload', at: 1, w: 1024, h: 1024, panelId: 'pn_direct_3', guide: 'object', safety: { assessed: 'G', at: 1 } });
  }
  doc.pages = [{ ...page, pins, ...(guides.length ? { guides } : {}) }];
  return doc;
};

/** A doodle upload that answers at once (nothing leaves the page). */
export const demoTransport: UploadTransport = async () => ({ ref: { path: DOODLE, source: 'upload', at: Date.now() }, ops: [], urls: {} });

const Figure: React.FC<{ title: string; note: string; testId: string; children: React.ReactNode }> = ({ title, note, testId, children }) => (
  <figure className="m-0 flex min-w-0 flex-col gap-2" data-testid={testId}>
    <figcaption className="flex min-w-0 flex-col gap-0.5">
      <span className={OVERLINE}>{title}</span>
      <span className={cn('text-[12px] leading-snug', MUTED)}>{note}</span>
    </figcaption>
    {children}
  </figure>
);

/** The page with its pins: tap a pin to pick it; the arrow keys move it. */
const PageWithPins: React.FC<{ state: PinsDemoState }> = ({ state }) => {
  const initial = useMemo(() => pinsDemoDoc(state), [state]);
  const studio = useDirectDemoStudio(initial);
  const [sel, setSel] = useState<string | null>(null);
  const page = studio.doc!.pages[0];
  return (
    <div className="relative w-full max-w-[18rem] overflow-hidden rounded-[var(--ds-radius-control)] border border-[var(--ds-hairline)]" style={{ aspectRatio: '2 / 3' }}>
      <img src={demoArt(page.render.asset)} alt="A synthetic page of three panels" className="absolute inset-0 h-full w-full" />
      <PinLayer page={page} active={false} enabled={false} selectedId={sel} onSelect={setSel} onDrop={() => undefined} onChange={() => undefined} onRemove={() => undefined} onOpen={setSel} />
    </div>
  );
};

/** A pin's words with what Send would do for them. */
const ComposerDemo: React.FC<{ words: string; kids?: boolean; drawGuides?: boolean }> = ({ words, kids, drawGuides }) => {
  const initial = useMemo(() => pinsDemoDoc('one', { words, ...(kids ? { kids } : {}) }), [words, kids]);
  const studio = useDirectDemoStudio(initial);
  const page = studio.doc!.pages[0];
  const pin = page.pins?.[0];
  if (!pin) return <p className={cn('m-0 text-[12px]', MUTED)}>The pin was sent.</p>;
  return <PinComposer studio={studio} doc={studio.doc!} page={page} pin={pin} byok kid={!!kids} drawGuides={!!drawGuides} inline onClose={() => undefined} onDrawIt={() => undefined} />;
};

const TrayDemo: React.FC = () => {
  const initial = useMemo(() => pinsDemoDoc('two'), []);
  const studio = useDirectDemoStudio(initial);
  return <RedrawTray studio={studio} doc={studio.doc!} byok defaultOpen />;
};

const SketchDemo: React.FC = () => {
  const initial = useMemo(() => pinsDemoDoc('one'), []);
  const studio = useDirectDemoStudio(initial);
  const [open, setOpen] = useState(false);
  const page = studio.doc!.pages[0];
  const pin = page.pins![0];
  return (
    <div>
      <GhostButton size="sm" onClick={() => setOpen(true)} data-testid="pin-gallery-open-pad">
        Open the sketch pad
      </GhostButton>
      {open && <SketchPad studio={studio} page={page} pin={pin} imageUrl={demoArt(page.render.asset)} onClose={() => setOpen(false)} transport={demoTransport} />}
    </div>
  );
};

export const PinGallery: React.FC = () => (
  <div className="grid min-w-0 gap-5 lg:grid-cols-2" data-testid="pin-gallery">
    <Figure title="Pins on the art" note="Each numbered pin says what should change there; a screen reader hears “Pin 1, panel 3: …”." testId="pin-gallery-page">
      <PageWithPins state="two" />
    </Figure>
    <Figure title="On a drawn panel" note="The words go to one small redraw of that panel, at its price; Add to Redraw keeps the pin waiting for free." testId="pin-gallery-redraw">
      <ComposerDemo words="give the lantern a red tassel" drawGuides />
    </Figure>
    <Figure title="Camera and light" note="Zoom in, from below, make it night: saved to the panel’s plan for free, and the price is the panel’s own redraw that draws it." testId="pin-gallery-staged">
      <ComposerDemo words="make it night" />
    </Figure>
    <Figure title="Free" note="Rain, sparkles or a lettering change: a free change, one Undo." testId="pin-gallery-free">
      <ComposerDemo words="add rain" />
    </Figure>
    <Figure title="Ask the Director" note="Words about the story, or that aren’t clear: an ordinary chat turn about this page and panel. Nothing is spent." testId="pin-gallery-director">
      <ComposerDemo words="should this scene happen at school instead?" />
    </Figure>
    <Figure title="Big pictures" note="A picture book: the mic first and four big chips." testId="pin-gallery-kids">
      <ComposerDemo words="" kids />
    </Figure>
    <Figure title="Pins wait in the Redraw tray" note="Pins in two panels: one page edit with numbered spots, or remove them for free." testId="pin-gallery-tray">
      <TrayDemo />
    </Figure>
    <Figure title="Draw it" note="Where guide pictures are on: draw roughly what goes there. Only the picture is sent, never the strokes." testId="pin-gallery-sketch">
      <SketchDemo />
    </Figure>
  </div>
);

export default PinGallery;
