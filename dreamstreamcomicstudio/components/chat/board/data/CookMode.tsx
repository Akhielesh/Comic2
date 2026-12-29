// One step at a time, in type you can read from the hob: the amounts that step needs, and a timer for each time it names.
import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Plus, Timer, X } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, IconButton } from '../../../ds';
import { HAIRLINE, HEADING, INK, MUTED, RADIUS_CONTROL, RADIUS_PILL, TRANSITION, WRAP_TEXT } from '../../studioDesign';
import type { Recipe } from '../../../../shared/board/data/types';
import { ingredientAmount, stepIngredients, stepTimers } from '../../../../shared/board/data/kitchen';
import { addMinute, leftWords, startTimer, stopTimer, useTimers } from './timers';

/** Counts down in place, once a second, only while a timer is on screen. */
export const TimerStrip: React.FC<{ className?: string; big?: boolean }> = ({ className, big }) => {
  const timers = useTimers();
  const [now, setNow] = useState(() => Date.now());
  const running = timers.some((t) => !t.done);
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const id = setInterval(() => { if (!document.hidden) setNow(Date.now()); }, 1000);
    return () => clearInterval(id);
  }, [running]);
  if (!timers.length) return null;
  return (
    <ul className={cn('m-0 flex list-none flex-wrap gap-1.5 p-0', className)} aria-label="Timers">
      {timers.map((t) => (
        <li key={t.id} className={cn(HAIRLINE, RADIUS_PILL, 'flex min-w-0 items-center gap-1 py-0.5 pl-2.5 pr-0.5', t.done ? 'bg-[var(--ds-ink)] text-[var(--ds-canvas)]' : 'bg-[var(--ds-raised)]')}>
          <span className={cn('min-w-0 truncate', big ? 'text-[13px]' : 'text-[12px]', !t.done && MUTED)}>{t.label}</span>
          <span role="timer" className={cn('shrink-0 font-medium tabular-nums', big ? 'text-base' : 'text-[13px]')}>{t.done ? 'done' : leftWords(t, now)}</span>
          <IconButton size="sm" label={`Add a minute to ${t.label}`} onClick={() => addMinute(t.id)} className={t.done ? 'text-inherit' : undefined}><Plus /></IconButton>
          <IconButton size="sm" label={t.done ? `Stop ${t.label}` : `Cancel ${t.label}`} onClick={() => stopTimer(t.id)} className={t.done ? 'text-inherit' : undefined}>{t.done ? <Check /> : <X />}</IconButton>
        </li>
      ))}
    </ul>
  );
};

/** Keep the screen on while cooking, where the browser can. */
const useAwake = (on: boolean) => {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let over = false;
    const ask = () => { if (!document.hidden) void navigator.wakeLock.request('screen').then((l) => { if (over) void l.release(); else lock = l; }).catch(() => undefined); };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => { over = true; document.removeEventListener('visibilitychange', ask); void lock?.release(); };
  }, [on]);
};

export const CookMode: React.FC<{ recipe: Recipe; scale: number; open: boolean; onClose: () => void }> = ({ recipe, scale, open, onClose }) => {
  const [at, setAt] = useState(0);
  useAwake(open);
  const last = recipe.steps.length - 1;
  const step = recipe.steps[Math.min(at, last)] ?? '';
  const uses = useMemo(() => stepIngredients(step, recipe.ingredients), [step, recipe.ingredients]);
  const times = useMemo(() => stepTimers(step), [step]);
  const go = (n: number) => setAt((x) => Math.max(0, Math.min(last, x + n)));
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent size="lg" className="flex h-[min(44rem,calc(100dvh-2rem))] flex-col gap-0 p-0" closeLabel="Stop cooking"
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') go(1);
          if (e.key === 'ArrowLeft') go(-1);
        }}>
        <div className="shrink-0 border-b border-[var(--ds-hairline)] px-5 py-3 pr-12">
          <DialogTitle className={cn(HEADING, 'truncate text-base leading-6')}>{recipe.title}</DialogTitle>
          <DialogDescription className={cn(MUTED, 'm-0 text-[13px]')}>Step {at + 1} of {recipe.steps.length}{scale !== 1 && recipe.servings ? `, for ${Math.round(recipe.servings * scale)}` : ''}</DialogDescription>
          <div className="mt-2 flex gap-1" aria-hidden="true">{recipe.steps.map((_, i) => <span key={i} className={cn('h-1 flex-1 rounded-full', TRANSITION, i <= at ? 'bg-[var(--ds-ink)]' : 'bg-[var(--ds-hairline)]')} />)}</div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-6" aria-live="polite">
          <div key={at} className="ds-rise-in flex flex-col gap-5">
            <p className={cn(INK, WRAP_TEXT, 'm-0 text-pretty text-xl leading-8 medium:text-2xl medium:leading-10')}>{step}</p>
            {times.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {times.map((t) => <Button key={t.start} variant="outline" size="lg" onClick={() => startTimer(times.length > 1 ? `Step ${at + 1}, ${t.label}` : `Step ${at + 1}`, t.seconds)}><Timer />{`Start ${t.label}`}</Button>)}
              </div>
            )}
            {uses.length > 0 && (
              <ul className={cn(RADIUS_CONTROL, HAIRLINE, 'm-0 list-none bg-[var(--ds-well)] px-4 py-3')} aria-label="For this step">
                {uses.map((i, n) => <li key={n} className="flex gap-3 py-0.5 text-[15px] leading-6"><span className={cn(INK, 'min-w-[5rem] shrink-0 font-medium tabular-nums')}>{ingredientAmount(i, scale) || 'Some'}</span><span className={cn(INK, WRAP_TEXT)}>{i.item}{i.note && <span className={MUTED}>, {i.note}</span>}</span></li>)}
              </ul>
            )}
          </div>
        </div>
        <TimerStrip big className="shrink-0 px-5 pb-3" />
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-[var(--ds-hairline)] px-5 py-3">
          <Button variant="outline" size="lg" disabled={at === 0} onClick={() => go(-1)}><ArrowLeft />Back</Button>
          {at < last ? <Button size="lg" onClick={() => go(1)}>Next step<ArrowRight /></Button> : <Button size="lg" onClick={onClose}><Check />Finished</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
};
