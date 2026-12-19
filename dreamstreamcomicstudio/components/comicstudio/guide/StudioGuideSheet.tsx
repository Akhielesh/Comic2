// The Studio guide inside the comic (docs/features/first-comic-coach.md; fn-coach). The side panel's "Studio guide"
// opens it over the comic instead of leaving for the landing page's tour: how a comic gets made in five steps (each one
// sentence, the step the comic is on marked, each a way there that only navigates), the four tips, and, on a first
// comic, the coach's own switches ("Show the coach again" after Skip, "Show the tips again" once some were seen).
// A half-height sheet on a phone (it pulls up to full), a side sheet from 768 px. Ink only; nothing here spends.

import React from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, MUTED, OVERLINE } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import type { StageFacts, StagePlace } from '../../../shared/comic/stage';
import type { Voice } from '../../../shared/comic/voice';
import type { ComicCoachPrefs } from '../../../services/comicVoicePrefs';
import { AdaptiveSheet } from '../mobile/sheets/AdaptiveSheet';
import { COACH_TIPS, COACH_TIP_IDS, guideStages, tipText } from './guideModel';

export interface StudioGuideSheetProps {
  open: boolean;
  onClose(): void;
  facts: StageFacts | null;
  voice: Voice;
  /** Go where a step is worked (the studio's own stage navigation: a board tab, the approval, the Share sheet). */
  onGo(place: StagePlace): void;
  /** The coach's switches, on a first comic only. */
  coach?: { prefs: ComicCoachPrefs | undefined; resume(): void; replayTips(): void } | null;
}

export function StudioGuideBody({ facts, voice, onGo, coach }: Omit<StudioGuideSheetProps, 'open' | 'onClose'>) {
  const stages = guideStages(facts, voice);
  const off = !!coach?.prefs?.off;
  const seen = coach?.prefs?.seen?.length ?? 0;
  return (
    <div className="flex min-w-0 flex-col gap-5 px-4 pb-5 pt-1 sm:px-5" data-studio-guide>
      <section aria-labelledby="studio-guide-steps" className="min-w-0">
        <h3 id="studio-guide-steps" className={cn('m-0 mb-2', OVERLINE)}>
          How your comic gets made
        </h3>
        <ol className="m-0 flex list-none flex-col gap-1 p-0">
          {stages.map((s, i) => (
            <li key={s.stage} className="min-w-0">
              <button
                type="button"
                onClick={() => onGo(s.place)}
                aria-current={s.current ? 'step' : undefined}
                data-guide-stage={s.stage}
                className={cn(
                  'flex w-full min-w-0 items-start gap-3 rounded-[var(--ds-radius-control)] px-2 py-2 text-left hover:bg-[var(--ds-hover)] coarse:min-h-11',
                  FOCUS_RING
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    'mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border text-[11px] tabular-nums',
                    s.current ? 'border-[var(--ds-ink)] font-semibold text-[var(--ds-ink)]' : 'border-[var(--ds-hairline)]',
                    !s.current && MUTED
                  )}
                >
                  {s.done ? <Check className="h-3 w-3" /> : i + 1}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className={cn('text-[13px] text-[var(--ds-ink)]', s.current && 'font-semibold')}>
                    {s.label}
                    {s.current && <span className={cn('font-normal', MUTED)}> · You are here</span>}
                    {s.done && <span className="sr-only">, done</span>}
                  </span>
                  <span className={cn('text-[12.5px] leading-5 [overflow-wrap:anywhere]', MUTED)}>{s.sentence}</span>
                </span>
                <ArrowRight className={cn('mt-1 h-3.5 w-3.5 shrink-0', MUTED)} aria-hidden />
              </button>
            </li>
          ))}
        </ol>
      </section>
      <section aria-labelledby="studio-guide-tips" className="min-w-0">
        <h3 id="studio-guide-tips" className={cn('m-0 mb-2', OVERLINE)}>
          Tips
        </h3>
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {COACH_TIP_IDS.map((id) => (
            <li key={id} className="min-w-0 px-2" data-guide-tip={id}>
              <p className="m-0 text-[13px] font-medium text-[var(--ds-ink)]">{COACH_TIPS[id].title}</p>
              <p className={cn('m-0 text-[12.5px] leading-5 [overflow-wrap:anywhere]', MUTED)}>{tipText(id, voice)}</p>
            </li>
          ))}
        </ul>
      </section>
      {coach && (off || seen > 0) && (
        <div className="flex flex-wrap gap-2 border-t border-[var(--ds-hairline-soft)] px-2 pt-4">
          {off ? (
            <Button type="button" variant="outline" size="sm" onClick={coach.resume}>
              Show the coach again
            </Button>
          ) : (
            <Button type="button" variant="outline" size="sm" onClick={coach.replayTips}>
              Show the tips again
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

export function StudioGuideSheet({ open, onClose, ...body }: StudioGuideSheetProps) {
  return (
    <AdaptiveSheet open={open} onClose={onClose} label="Studio guide" title="Studio guide" presentation="side" panel modal detents={['half', 'full']} sideWidth={400}>
      <StudioGuideBody
        {...body}
        onGo={(place) => {
          onClose();
          body.onGo(place);
        }}
      />
    </AdaptiveSheet>
  );
}
