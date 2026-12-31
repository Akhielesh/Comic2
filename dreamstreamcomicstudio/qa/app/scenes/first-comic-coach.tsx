// QA scene `first-comic-coach` (fn-coach; the scene contract is in qa/app/index.tsx; docs/features/first-comic-coach.md):
// the first-comic coach on synthetic comics, in frames every width can measure:
//
//   steps     the line at each step (story, style, planning, plan, approve, drawing, fix, publish), one sentence and Skip
//             each
//   phone     a 390 px frame: the row's tips in turn (Got it moves to the next one, then the sentence is back with Skip,
//             which turns the coach off; the balloon and panel tips are the page editor's own, so they never come here)
//   narrow    a 320 px frame: a tip's words wrap in its line (`?tip=first_read|first_publish` picks the tip)
//   guide     the Studio guide inside the comic, on a plan that is waiting for its read-through
//
// Nothing here reaches the network, stores a preference or spends: every state is local to the scene.

import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, OVERLINE, RADIUS_PANEL } from '../../../components/chat/studioDesign';
import { stageFacts } from '../../../shared/comic/stage';
import { CoachLine } from '../../../components/comicstudio/guide/CoachLine';
import { StudioGuideBody } from '../../../components/comicstudio/guide/StudioGuideSheet';
import { COACH_SENTENCES, ROW_TIPS, coachSentence, type CoachStep, type CoachTipId } from '../../../components/comicstudio/guide/guideModel';
import { makeQaDoc } from '../../../components/comicstudio/testing/qaFixtures';
import type { QaAppScene } from '../index';

const STEPS = Object.keys(COACH_SENTENCES) as CoachStep[];

const tipParam = (): CoachTipId => {
  if (typeof window === 'undefined') return 'first_publish';
  const v = new URLSearchParams(window.location.search).get('tip');
  return v === 'first_read' ? 'first_read' : 'first_publish';
};

const Frame: React.FC<{ caption: string; id: string; children: React.ReactNode; max?: number }> = ({ caption, id, children, max }) => (
  <figure className="m-0 flex min-w-0 flex-col gap-2" data-coach-frame={id}>
    <figcaption className={cn('m-0', OVERLINE)}>{caption}</figcaption>
    <div className={cn('mx-auto flex w-full min-w-0 flex-col overflow-hidden border border-[var(--ds-hairline)] bg-[var(--ds-surface)]', RADIUS_PANEL)} style={max ? { maxWidth: max } : undefined}>
      {children}
    </div>
  </figure>
);

const PhoneFrame: React.FC = () => {
  const [seen, setSeen] = useState<CoachTipId[]>([]);
  const [off, setOff] = useState(false);
  const tip = ROW_TIPS.find((id) => !seen.includes(id)) ?? null;
  return (
    <Frame caption="On a phone’s board: one line, a tip or the sentence" id="phone" max={390}>
      {off ? (
        <p className={cn('m-0 px-4 py-3 text-[12.5px]', MUTED)}>The coach is off.</p>
      ) : (
        <CoachLine step="publish" sentence={coachSentence('publish', 'balanced')} tip={tip} voice="balanced" onSkip={() => setOff(true)} onDismissTip={(id) => setSeen((s) => [...s, id])} />
      )}
      {/* The board below the row: nothing covers it. */}
      <div aria-hidden className="h-24 bg-[var(--ds-well)]" />
    </Frame>
  );
};

const NarrowFrame: React.FC = () => {
  const tip = useMemo(tipParam, []);
  const [shown, setShown] = useState(true);
  return (
    <Frame caption="At 320 px: the words wrap, nothing is cut" id="narrow" max={320}>
      <CoachLine step="publish" sentence={coachSentence('publish', 'balanced')} tip={shown ? tip : null} voice="balanced" onSkip={() => undefined} onDismissTip={() => setShown(false)} />
      <div aria-hidden className="h-24 bg-[var(--ds-well)]" />
    </Frame>
  );
};

function FirstComicCoachScene() {
  // The guide on a plan waiting for its read-through (the empty QA comic's facts, moved on to a planned book).
  const planFacts = useMemo(() => ({ ...stageFacts(makeQaDoc('empty')), stage: 'plan' as const, done: ['story' as const, 'style' as const], pages: 4, planned: 4, next: 'review_plan' as const }), []);
  return (
    <main aria-labelledby="first-comic-coach-title" className={cn('flex min-h-[100dvh] min-w-0 flex-col', CANVAS_BG, INK)}>
      <header className="mx-auto flex w-full min-w-0 max-w-3xl shrink-0 flex-col gap-2 px-4 pb-2 pt-4 sm:px-6">
        <p className={cn('m-0', OVERLINE)}>A first comic</p>
        <h1 id="first-comic-coach-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
          The first-comic coach
        </h1>
        <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>
          One line while the board has the screen to itself, one-time tips in it, and the Studio guide inside the comic.
        </p>
      </header>
      <div className="mx-auto grid w-full min-w-0 max-w-3xl grid-cols-1 gap-5 px-4 pb-10 sm:px-6">
        <Frame caption="The line at each step" id="steps">
          {STEPS.map((step) => (
            <CoachLine key={step} step={step} sentence={coachSentence(step, 'balanced')} tip={null} voice="balanced" onSkip={() => undefined} onDismissTip={() => undefined} />
          ))}
        </Frame>
        <PhoneFrame />
        <NarrowFrame />
        <Frame caption="The Studio guide inside the comic" id="guide" max={420}>
          <StudioGuideBody facts={planFacts} voice="balanced" onGo={() => undefined} />
        </Frame>
      </div>
    </main>
  );
}

const scene: QaAppScene = { id: 'first-comic-coach', title: 'The first-comic coach: its one line per step, the tips that take its place, and the Studio guide', Scene: FirstComicCoachScene };
export default scene;
