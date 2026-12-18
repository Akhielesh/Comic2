// QA scene `feel` (fn-feel; the scene contract is in qa/app/index.tsx; docs/features/comic-studio-motion.md § Studio feel):
// the studio's one grammar for its moments on one page. The layout smoke records it with motion on (its motion-on
// project: the develop and its glow pass run, then the page is measured) and off (every other project: nothing may move
// at all), so both halves of the grammar are checked on every run.
//
//   ?surface=app&scene=feel                 a page that just developed in (its one glow pass), a tile to play each moment
//                                            on (Lift holds it LIFTED; Snap, Save and Undo settle it; Can't go further
//                                            nudges it; Needs you pops its dot), the Board's page count counting up as
//                                            pages land, and Preferences › Touch with the Haptics switch
//
// Nothing is drawn, fetched or spent: the pages are synthetic pictures, the switches write this browser's storage only
// (signed out), and the vibration is the browser's own (Android Chrome; silent elsewhere).

import React, { useLayoutEffect, useRef, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, LIFTED, MUTED, OVERLINE, RADIUS_CONTROL, SECTION_CARD, SECTION_TITLE } from '../../../components/chat/studioDesign';
import { Button } from '../../../components/ds/Button';
import { CountUp } from '../../../components/ds/CountUp';
import { ImageDevelop } from '../../../components/studio/kit/streamMotion';
import { TouchGesturesCard } from '../../../components/account/TouchGesturesCard';
import { feel, hapticsAllowed, motionAllowed, type Moment } from '../../../components/comicstudio/mobile/feedback';
import { qaSvgDataUrl } from '../../../components/comicstudio/testing/qaController';
import { qaImagePath } from '../../../components/comicstudio/testing/qaFixtures';
import { useComicVoicePrefs } from '../../../services/comicVoicePrefs';
import type { QaAppScene } from '../index';

/** The one-shot moments a tile can play (lift is the held state the Lift button toggles). */
const ONE_SHOTS: ReadonlyArray<{ moment: Moment; label: string }> = [
  { moment: 'snap', label: 'Snap' },
  { moment: 'commit', label: 'Save' },
  { moment: 'undo', label: 'Undo' },
  { moment: 'refuse', label: 'Can’t go further' }
];
const PAGES = 6;

function FeelScene() {
  // Re-renders when Haptics changes, so the status line below reads it fresh.
  useComicVoicePrefs(null);
  const [round, setRound] = useState(1);
  const [lifted, setLifted] = useState(false);
  const [drawn, setDrawn] = useState(2);
  const tile = useRef<HTMLDivElement>(null);
  // Put down: the tile settles once React has taken LIFTED off it (a class added before that render would be replaced).
  const settleOnDrop = useRef(false);
  useLayoutEffect(() => {
    if (!lifted && settleOnDrop.current) feel('commit', tile.current);
    settleOnDrop.current = false;
  }, [lifted]);
  const dot = useRef<HTMLSpanElement>(null);
  const page = qaSvgDataUrl(qaImagePath(`feel-page-${round}`, 800, 1200));
  const motion = motionAllowed();
  const haptics = hapticsAllowed();
  return (
    <main aria-labelledby="feel-title" className={cn('flex min-h-[100dvh] min-w-0 flex-col', CANVAS_BG, INK)}>
      <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-4 px-4 pb-8 pt-4 sm:px-6">
        <p className={cn('m-0', OVERLINE)}>Comic Studio · Feel</p>
        <h1 id="feel-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
          Every lift, snap, save and arrival feels the same
        </h1>
        <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)} data-testid="feel-status">
          Motion here: {motion ? 'on' : 'off (reduced motion or Save-Data)'}. Vibration: {haptics ? 'on, where the phone has it' : 'off'}.
        </p>

        <section aria-labelledby="feel-ready" className={cn(SECTION_CARD, 'flex min-w-0 flex-col gap-3 p-4')}>
          <h2 id="feel-ready" className={SECTION_TITLE}>A page drawn</h2>
          <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>A new page develops in with one glow pass, once. Another page lands with the next one.</p>
          <div className="w-full max-w-[14rem]" style={{ aspectRatio: '2 / 3' }} data-testid="feel-page">
            <ImageDevelop key={round} src={page} alt={`Page ${round}`} once={`qa-feel:${round}`} onDevelop={() => feel('ready')} className="h-full w-full" rounded={RADIUS_CONTROL} />
          </div>
          <div>
            <Button size="sm" variant="outline" onClick={() => setRound((r) => r + 1)}>
              Show the next page
            </Button>
          </div>
        </section>

        <section aria-labelledby="feel-moments" className={cn(SECTION_CARD, 'flex min-w-0 flex-col gap-3 p-4')}>
          <h2 id="feel-moments" className={SECTION_TITLE}>Moments</h2>
          <div className="flex min-w-0 items-center gap-3">
            <div
              ref={tile}
              data-testid="feel-tile"
              data-lifted={lifted || undefined}
              className={cn('grid h-20 w-16 shrink-0 place-items-center border border-[var(--ds-hairline)] bg-[var(--ds-surface-strong)] text-[length:var(--ds-text-sm)]', RADIUS_CONTROL, lifted && LIFTED)}
            >
              P3
            </div>
            <span ref={dot} aria-hidden className="size-2 shrink-0 rounded-full bg-[var(--ds-ink)]" data-testid="feel-dot" />
            <span className={cn('min-w-0 text-[length:var(--ds-text-sm)]', MUTED)}>{lifted ? 'Held: it stays lifted until you put it down.' : 'Play a moment on the page.'}</span>
          </div>
          <div className="flex min-w-0 flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              aria-pressed={lifted}
              onClick={() => {
                if (!lifted) feel('lift');
                else settleOnDrop.current = true;
                setLifted((v) => !v);
              }}
            >
              {lifted ? 'Put it down' : 'Lift'}
            </Button>
            {ONE_SHOTS.map(({ moment, label }) => (
              <Button key={moment} size="sm" variant="outline" onClick={() => feel(moment, tile.current)}>
                {label}
              </Button>
            ))}
            <Button size="sm" variant="outline" onClick={() => feel('needs-you', dot.current)}>
              Needs you
            </Button>
          </div>
        </section>

        <section aria-labelledby="feel-badge" className={cn(SECTION_CARD, 'flex min-w-0 flex-col gap-3 p-4')}>
          <h2 id="feel-badge" className={SECTION_TITLE}>The Board’s page count</h2>
          <p className="m-0 text-[length:var(--ds-text-base)]" data-testid="feel-count">
            <span className="font-semibold">
              <CountUp value={drawn} mode="change" /> of {PAGES}
            </span>{' '}
            <span className={MUTED}>pages drawn</span>
          </p>
          <div className="flex min-w-0 flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={drawn >= PAGES} onClick={() => setDrawn((n) => Math.min(PAGES, n + 1))}>
              A page lands
            </Button>
            <Button size="sm" variant="outline" onClick={() => setDrawn(0)}>
              Start over
            </Button>
          </div>
        </section>

        <TouchGesturesCard userId={null} className={cn(SECTION_CARD, 'p-4')} />
      </div>
    </main>
  );
}

const scene: QaAppScene = { id: 'feel', title: 'Studio feel: the moments (lift, snap, save, undo, a page drawn, needs you, refuse) and Haptics', Scene: FeelScene };
export default scene;
