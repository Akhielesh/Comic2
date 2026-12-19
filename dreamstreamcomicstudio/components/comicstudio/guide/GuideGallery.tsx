// Gallery demos (Settings → Gallery → Comic Studio) for the first-comic coach (fn-coach, docs/features/first-comic-coach.md):
// the trail line at each step of a first comic, a one-time tip docked in the coach's row as a phone shows it (Got it
// brings the next one, Skip turns the coach off, Show it again brings it back), a young creator's words, and the Studio
// guide inside the comic. Synthetic only: nothing here reaches a server, stores a preference or spends.

import React, { useState } from 'react';
import { Button } from '../../ds/Button';
import type { StageFacts } from '../../../shared/comic/stage';
import { CoachLine } from './CoachLine';
import { COACH_TIP_IDS, coachSentence, tipInEditor, type CoachStep, type CoachTipId } from './guideModel';

/** The tips the coach row shows (the balloon tip shows inside the page editor, in its own hint slot). */
const ROW_TIPS = COACH_TIP_IDS.filter((id) => !tipInEditor(id));
import { StudioGuideBody } from './StudioGuideSheet';

const STEPS: readonly CoachStep[] = ['story', 'plan', 'approve', 'fix'];

const PLAN_FACTS: StageFacts = {
  v: 1, stage: 'plan', done: ['story', 'style'], pages: 4, planned: 4, drawn: 0, current: 0, outOfDate: 0,
  drawing: 0, withheld: 0, failed: 0, looks: 0, paused: false, next: 'review_plan'
};

const Caption: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <figcaption className="text-[11px] font-medium text-[var(--ds-muted)]">{children}</figcaption>
);

const Frame: React.FC<{ children: React.ReactNode; width?: number }> = ({ children, width }) => (
  <div className="w-full overflow-hidden rounded-[var(--ds-radius-panel)] border border-[var(--ds-hairline)] bg-[var(--ds-surface)]" style={width ? { maxWidth: width } : undefined}>
    {children}
  </div>
);

/** The tips one after another, as Got it moves through them; Skip turns the coach off here only. */
const TipsDemo: React.FC = () => {
  const [seen, setSeen] = useState<CoachTipId[]>([]);
  const [off, setOff] = useState(false);
  const tip = ROW_TIPS.find((id) => !seen.includes(id)) ?? null;
  return (
    <>
      <Frame width={390}>
        {off ? (
          <p className="m-0 px-4 py-3 text-[12.5px] text-[var(--ds-muted)]">The coach is off. The Studio guide can bring it back.</p>
        ) : (
          <CoachLine step="fix" sentence={coachSentence('fix', 'balanced')} tip={tip} voice="balanced" phone onSkip={() => setOff(true)} onDismissTip={(id) => setSeen((s) => [...s, id])} />
        )}
        <div aria-hidden className="h-16 bg-[var(--ds-well)]" />
      </Frame>
      {(off || !tip) && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-2 self-start"
          onClick={() => {
            setOff(false);
            setSeen([]);
          }}
        >
          Show it again
        </Button>
      )}
    </>
  );
};

export function GuideGallery() {
  return (
    <div className="grid gap-4 sm:grid-cols-2" data-slot="guide-gallery">
      <figure className="m-0 flex min-w-0 flex-col gap-1.5 sm:col-span-2">
        <Caption>The trail line at four steps of a first comic (one sentence each, with Skip)</Caption>
        <div className="flex flex-col gap-2">
          {STEPS.map((step) => (
            <Frame key={step}>
              <CoachLine step={step} sentence={coachSentence(step, 'balanced')} tip={null} voice="balanced" phone={false} onSkip={() => undefined} onDismissTip={() => undefined} />
            </Frame>
          ))}
        </div>
      </figure>
      <figure className="m-0 flex min-w-0 flex-col gap-1.5">
        <Caption>One-time tips on a phone: docked in the coach’s row, never over the composer or a Draw button</Caption>
        <TipsDemo />
      </figure>
      <figure className="m-0 flex min-w-0 flex-col gap-1.5">
        <Caption>A phone on its side: the tip takes the row’s one line, so the conversation keeps its height</Caption>
        <Frame width={568}>
          <CoachLine step="fix" sentence={coachSentence('fix', 'balanced')} tip="first_page" voice="balanced" phone short onSkip={() => undefined} onDismissTip={() => undefined} />
        </Frame>
      </figure>
      <figure className="m-0 flex min-w-0 flex-col gap-1.5">
        <Caption>A young creator’s words (Simple start shows the sentence only, no tips)</Caption>
        <Frame width={360}>
          <CoachLine step="fix" sentence={coachSentence('fix', 'young')} tip={null} voice="young" phone onSkip={() => undefined} onDismissTip={() => undefined} />
        </Frame>
      </figure>
      <figure className="m-0 flex min-w-0 flex-col gap-1.5 sm:col-span-2">
        <Caption>The Studio guide inside the comic, on a first comic that skipped the coach</Caption>
        <Frame width={420}>
          <StudioGuideBody facts={PLAN_FACTS} voice="balanced" onGo={() => undefined} coach={{ prefs: { off: true }, resume: () => undefined, replayTips: () => undefined }} />
        </Frame>
      </figure>
    </div>
  );
}

export default GuideGallery;
