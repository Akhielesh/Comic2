// The kitchen screen: one step at a time in type that reads from the stove, with what that step needs beside it. It is
// what the card's expanded view shows. The screen stays on while it is open, and is let go when it closes.
import React, { useEffect, useRef } from 'react';
import { cn } from '../../../../lib/utils';
import { Button, IconButton } from '../../../ds';
import { Icon } from '../../../icons';
import { FADE_IN, FOCUS_RING, HEADING, INK, MUTED, TEXT_XL, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_LEAD, WIDGET_VALUE, WRAP_TEXT, Z } from '../../studioDesign';
import { usesIn } from '../../../../shared/cook/method';
import { Glance, LinkGroup } from '../kit';
import { startTimer, useTimers } from '../../board/data/timers';
import { IngredientList, IngredientRow, isAtStep, SafeLine, Servings, StepText, stepTimes, stepWords, TimeButton, Timers, TWO_COLUMNS } from './parts';
import { useAwake } from './useAwake';
import { useStepVoice } from './useStepVoice';
import type { Cooking } from './useCooking';
import type { ToBuy } from './useKitchen';

const BIG = 'text-[length:var(--ds-text-2xl)] leading-9 [@container_glance_(min-width:44rem)]:text-[length:var(--ds-text-3xl)] [@container_glance_(min-width:44rem)]:leading-[1.45]';

export const CookScreen: React.FC<{ c: Cooking; onWhole(): void; onDone(): void; onBuy(things: ToBuy[]): void }> = ({ c, onWhole, onDone, onBuy }) => {
  const last = c.r.steps.length;
  const at = c.step;
  const step = at > 0 ? c.r.steps[at - 1] : null;
  const uses = step ? usesIn(step.text, c.r.ingredients) : [];
  /** Another step takes from the same amounts, so they are not what goes in now. */
  const split = uses.some((i) => c.amount(i).text && c.r.steps.some((s, n) => n !== at - 1 && usesIn(s.text, c.r.ingredients).includes(i)));
  const times = step ? stepTimes(c.r, at - 1) : [];
  const safe = c.safe.filter((s) => at > 0 && isAtStep(s, at - 1));
  const awake = useAwake(true);
  const spoken = step ? stepWords(c, at - 1) : `Get ready. ${c.r.ingredients.map((_, i) => [c.amount(i).text, c.name(i)].filter(Boolean).join(' ')).join('. ')}.`;
  const voice = useStepVoice(spoken, c.r.steps.map((s) => s.text).join(' '));
  const top = useRef<HTMLDivElement>(null);
  const running = useTimers();
  const next = times.find((t) => !running.some((r) => r.label === t.name && !r.done));
  const go = (to: number) => {
    c.set({ step: Math.max(0, Math.min(last, to)) });
    top.current?.scrollIntoView?.({ block: 'start' });
  };

  const keys = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keys.current = (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || (e.target instanceof Element && e.target.closest('input, select, textarea, [role="radio"], [data-slot="popover-content"]'))) return;
    if (e.key === 'ArrowRight') go(at + 1);
    else if (e.key === 'ArrowLeft') go(at - 1);
    else if (e.key.toLowerCase() === 't' && next) startTimer(next.name, next.seconds);
    else if (e.key.toLowerCase() === 'r' && voice.can) voice.toggle();
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    document.addEventListener('keydown', on);
    return () => document.removeEventListener('keydown', on);
  }, []);

  return (
    <LinkGroup>
      <Glance className="[container-name:glance]">
        <div ref={top} className="flex min-h-[min(40rem,calc(100dvh-9rem))] flex-col">
          <div className="flex items-center gap-2">
            <p className={cn('m-0 flex-1', WIDGET_LABEL)}>
              <span className={cn('font-semibold', INK)}>{at === 0 ? 'Get ready' : `Step ${at} of ${last}`}</span>
              {step?.part ? `, ${step.part}` : ''}
            </p>
            {voice.can && (
              <Button size="sm" variant={voice.on ? 'secondary' : 'ghost'} aria-pressed={voice.on} onClick={voice.toggle}>
                <Icon name={voice.on ? 'stop' : 'volume'} />{voice.on ? 'Stop reading' : 'Read aloud'}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={onWhole}><Icon name="list" />Whole recipe</Button>
          </div>
          <div className="mt-2 flex gap-1" role="group" aria-label="Steps">
            {Array.from({ length: last + 1 }, (_, i) => (
              <button key={i} type="button" aria-label={i === 0 ? 'Get ready' : `Step ${i}`} aria-current={i === at ? 'step' : undefined} onClick={() => go(i)} className={cn('group/dot flex h-6 flex-1 items-center rounded-[var(--ds-radius-sm)]', FOCUS_RING)}>
                <span className={cn('h-1.5 w-full rounded-full', TRANSITION, i <= at ? 'bg-[var(--ds-ink)]' : 'bg-[var(--ds-well-strong)] can-hover:group-hover/dot:bg-[var(--ds-faint)]')} />
              </button>
            ))}
          </div>

          <div key={at} aria-live="polite" className={cn('flex-1 py-5', FADE_IN)}>
            {!step ? (
              <>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <h3 className={cn(HEADING, TEXT_XL, 'm-0')}>{c.open.length ? 'Get these out first' : 'Everything is out'}</h3>
                  <Servings c={c} big />
                </div>
                <IngredientList c={c} big onBuy={onBuy} className={TWO_COLUMNS} />
              </>
            ) : (
              <div className="grid gap-x-12 gap-y-7 [@container_glance_(min-width:44rem)]:grid-cols-[minmax(0,1.7fr)_minmax(15rem,1fr)]">
                <div className="flex min-w-0 flex-col gap-6">
                  <p className={cn('m-0 text-pretty font-normal', INK, WRAP_TEXT, BIG)}><StepText c={c} at={at - 1} big onBuy={onBuy} /></p>
                  {times.length > 0 && <div className="flex flex-wrap gap-2">{times.map((t, n) => <TimeButton key={n} big name={t.name} seconds={t.seconds} label={t.label} />)}</div>}
                  {safe.map((s) => <SafeLine key={s.temp.food} point={s} big />)}
                </div>
                <div className="flex min-w-0 flex-col gap-6">
                  {uses.length > 0 && (
                    <section aria-label="For this step">
                      <h4 className={cn('m-0 mb-1', WIDGET_LABEL)}>For this step</h4>
                      <ul className="m-0 list-none p-0">{uses.map((i) => <IngredientRow key={i} c={c} i={i} big onBuy={onBuy} />)}</ul>
                      {split && <p className={cn('m-0 mt-1', WIDGET_LABEL)}>Amounts are for the whole recipe. Other steps use some of this too.</p>}
                    </section>
                  )}
                  {at < last && (
                    <section aria-label="After this">
                      <h4 className={cn('m-0 mb-1', WIDGET_LABEL)}>After this</h4>
                      <p className={cn('m-0 line-clamp-3', WIDGET_LABEL_SIZE, MUTED)}>{stepWords(c, at)}</p>
                    </section>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className={cn('sticky -bottom-3 -mx-3 -mb-3 border-t border-[var(--ds-hairline)] bg-[var(--ds-canvas)] px-3 pb-3 pt-3 sm:-bottom-4 sm:-mx-4 sm:-mb-4 sm:px-4 sm:pb-4', Z.stage)}>
            <Timers big className="mb-3" />
            {voice.notice && <p role="status" className={cn('m-0 mb-2', WIDGET_LABEL)}>{voice.notice}</p>}
            <div className="flex items-center gap-3">
              <Button size="lg" variant="outline" className="h-14 flex-1 text-[length:var(--ds-text-md)] [@container_glance_(min-width:44rem)]:flex-none [@container_glance_(min-width:44rem)]:px-8" disabled={at === 0} onClick={() => go(at - 1)}><Icon name="arrow-left" size={20} />Back</Button>
              <p className={cn('m-0 hidden flex-1 text-center [@container_glance_(min-width:44rem)]:block', WIDGET_CAPTION)}>
                {awake ? 'The screen stays on while this is open' : 'This browser may let the screen go dark'}
                <span className="hidden can-hover:block">{`Arrow keys turn the steps${times.length ? ', T starts the timer' : ''}`}</span>
              </p>
              {at < last ? (
                <Button size="lg" className="h-14 flex-[2] text-[length:var(--ds-text-md)] [@container_glance_(min-width:44rem)]:flex-none [@container_glance_(min-width:44rem)]:px-10" onClick={() => go(at + 1)}>{at === 0 ? 'First step' : 'Next step'}<Icon name="arrow-right" size={20} /></Button>
              ) : (
                <Button size="lg" className="h-14 flex-[2] text-[length:var(--ds-text-md)] [@container_glance_(min-width:44rem)]:flex-none [@container_glance_(min-width:44rem)]:px-10" onClick={() => { c.set({ step: 0, ready: [] }); onDone(); }}><Icon name="check" size={20} />Finished</Button>
              )}
            </div>
            <p className={cn('m-0 mt-2 text-center [@container_glance_(min-width:44rem)]:hidden', WIDGET_CAPTION)}>{awake ? 'The screen stays on while this is open' : 'This browser may let the screen go dark'}</p>
          </div>
        </div>
      </Glance>
    </LinkGroup>
  );
};
