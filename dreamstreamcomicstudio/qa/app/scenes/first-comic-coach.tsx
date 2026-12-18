// QA scene `first-comic-coach` (fn-coach; the scene contract is in qa/app/index.tsx; docs/features/first-comic-coach.md):
// the first-comic coach on synthetic comics, in frames every width can measure:
//
//   steps     the trail line at each step (story, style, planning, plan, approve, drawing, fix, publish), one sentence and
//             Skip each, read from the QA comics' own stage facts where a fixture has that stage
//   phone     a 390 px frame: a tip docked in the coach's row (Got it moves to the next tip; Skip turns the coach off)
//   anchored  a tablet header stand-in with Read: the Read tip points at it (`?tip=first_read|first_publish` picks the
//             tip; on a phone-width page it docks in the row instead)
//   guide     the Studio guide inside the comic, on a plan that is waiting for its read-through
//
// Nothing here reaches the network, stores a preference or spends: every state is local to the scene.

import React, { useMemo, useState } from 'react';
import { BookOpen, Share2 } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, FOCUS_RING, HEADING, INK, MUTED, OVERLINE, RADIUS_PANEL } from '../../../components/chat/studioDesign';
import { stageFacts } from '../../../shared/comic/stage';
import { CoachLine } from '../../../components/comicstudio/guide/CoachLine';
import { StudioGuideBody } from '../../../components/comicstudio/guide/StudioGuideSheet';
import { COACH_SENTENCES, COACH_TIP_IDS, coachSentence, type CoachStep, type CoachTipId } from '../../../components/comicstudio/guide/guideModel';
import { makeQaDoc } from '../../../components/comicstudio/testing/qaFixtures';
import type { QaAppScene } from '../index';

const STEPS = Object.keys(COACH_SENTENCES) as CoachStep[];

const tipParam = (): CoachTipId => {
  if (typeof window === 'undefined') return 'first_read';
  const v = new URLSearchParams(window.location.search).get('tip');
  return v === 'first_publish' ? 'first_publish' : 'first_read';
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
  const tip = COACH_TIP_IDS.find((id) => !seen.includes(id)) ?? null;
  return (
    <Frame caption="On a phone: the tip docks in the coach’s row" id="phone" max={390}>
      {off ? (
        <p className={cn('m-0 px-4 py-3 text-[12.5px]', MUTED)}>The coach is off.</p>
      ) : (
        <CoachLine step="fix" sentence={coachSentence('fix', 'balanced')} tip={tip} voice="balanced" phone onSkip={() => setOff(true)} onDismissTip={(id) => setSeen((s) => [...s, id])} />
      )}
      {/* The conversation below the row: nothing covers it. */}
      <div aria-hidden className="h-24 bg-[var(--ds-well)]" />
    </Frame>
  );
};

const AnchoredFrame: React.FC = () => {
  const tip = useMemo(tipParam, []);
  const [shown, setShown] = useState(true);
  const phone = typeof window !== 'undefined' && window.innerWidth < 640;
  return (
    <Frame caption="From 768 px: the tip points at its control" id="anchored">
      <div className="flex h-12 items-center justify-end gap-1.5 border-b border-[var(--ds-hairline-soft)] px-3">
        {/* Header stand-ins: the same attributes the studio header's Read and Share carry. */}
        <button type="button" data-action="read" className={cn('inline-flex h-9 items-center gap-1.5 rounded-[var(--ds-radius-control)] px-2.5 text-[13px] hover:bg-[var(--ds-hover)]', FOCUS_RING)}>
          <BookOpen className="h-3.5 w-3.5" aria-hidden />
          Read
        </button>
        <button type="button" data-coach-anchor="share" aria-label="Share" className={cn('grid h-9 w-9 place-items-center rounded-[var(--ds-radius-control)] hover:bg-[var(--ds-hover)]', FOCUS_RING)}>
          <Share2 className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <CoachLine step="publish" sentence={coachSentence('publish', 'balanced')} tip={shown ? tip : null} voice="balanced" phone={phone} onSkip={() => setShown(false)} onDismissTip={() => setShown(false)} />
      <div aria-hidden className="h-40 bg-[var(--ds-well)]" />
    </Frame>
  );
};

function FirstComicCoachScene() {
  // Real stage facts where a QA comic has that stage (the empty comic's story, the lake comic all drawn).
  const fromFixtures = useMemo(
    () => ({ story: stageFacts(makeQaDoc('empty')).stage, publish: stageFacts(makeQaDoc('lake-1p')).stage }),
    []
  );
  const planFacts = useMemo(() => ({ ...stageFacts(makeQaDoc('empty')), stage: 'plan' as const, done: ['story' as const, 'style' as const], pages: 4, planned: 4, next: 'review_plan' as const }), []);
  return (
    <main aria-labelledby="first-comic-coach-title" className={cn('flex min-h-[100dvh] min-w-0 flex-col', CANVAS_BG, INK)}>
      <header className="mx-auto flex w-full min-w-0 max-w-3xl shrink-0 flex-col gap-2 px-4 pb-2 pt-4 sm:px-6">
        <p className={cn('m-0', OVERLINE)}>A first comic</p>
        <h1 id="first-comic-coach-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
          The first-comic coach
        </h1>
        <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>
          One sentence per step under the header, one-time tips, and the Studio guide inside the comic. The QA comics read “{fromFixtures.story}” and “{fromFixtures.publish}”.
        </p>
      </header>
      <div className="mx-auto grid w-full min-w-0 max-w-3xl grid-cols-1 gap-5 px-4 pb-10 sm:px-6">
        <Frame caption="The trail line at each step" id="steps">
          {STEPS.map((step) => (
            <CoachLine key={step} step={step} sentence={coachSentence(step, 'balanced')} tip={null} voice="balanced" phone={false} onSkip={() => undefined} onDismissTip={() => undefined} />
          ))}
        </Frame>
        <PhoneFrame />
        <AnchoredFrame />
        <Frame caption="The Studio guide inside the comic" id="guide" max={420}>
          <StudioGuideBody facts={planFacts} voice="balanced" onGo={() => undefined} />
        </Frame>
      </div>
    </main>
  );
}

const scene: QaAppScene = { id: 'first-comic-coach', title: 'The first-comic coach: the trail line per step, a docked tip on a phone, a tip at its control, and the Studio guide', Scene: FirstComicCoachScene };
export default scene;
