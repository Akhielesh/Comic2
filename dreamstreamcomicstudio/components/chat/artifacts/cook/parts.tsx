// The parts of a cooking card: the servings, an ingredient with everything there is to know about it, a step whose
// words can be pressed, and the timers.
import React, { useEffect, useId, useMemo, useState } from 'react';
import { cn } from '../../../../lib/utils';
import { Button, Checkbox, IconButton, Input, Popover, PopoverContent, PopoverTrigger, Progress, Select } from '../../../ds';
import { COARSE_HIT_AREA } from '../../../ds/layout';
import { Icon } from '../../../icons';
import { FOCUS_RING, HAIRLINE, INK, MUTED, PRESS, RADIUS_CONTROL, RADIUS_PILL, STATUS_INK, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_VALUE } from '../../studioDesign';
import { allWays, comparableUnits, partEgg, scaleFor, weightWords } from '../../../../shared/cook/amounts';
import { stepParts } from '../../../../shared/cook/method';
import { otherScale, safeWords, SAFE_TEMPS_SOURCE, type Heat, type SafePoint } from '../../../../shared/cook/safeTemps';
import { DIETS, swapAmount, swapHolds } from '../../../../shared/cook/swaps';
import type { CookRecipe, Diet } from '../../../../shared/cook/types';
import { useLinked } from '../kit';
import { QuietLink } from '../MarketParts';
import { addMinute, leftWords, startTimer, stopTimer, useTimers } from '../../board/data/timers';
import { nextScale, servingsWords, type Cooking } from './useCooking';
import type { ToBuy } from './useKitchen';

// --------------------------------------------------------------- servings ---

export const Servings: React.FC<{ c: Cooking; big?: boolean; className?: string }> = ({ c, big, className }) => {
  const size = big ? 'lg' : 'default';
  return (
    <div role="group" aria-label="Servings" className={cn('inline-flex shrink-0 items-center', HAIRLINE, RADIUS_CONTROL, 'bg-[var(--ds-surface)]', className)}>
      <IconButton label="Fewer servings" size={size} disabled={nextScale(c.r, c.scale, -1) >= c.scale - 1e-6} onClick={() => c.setScale(nextScale(c.r, c.scale, -1))}><Icon name="minus" /></IconButton>
      <output aria-live="polite" className={cn('min-w-[5.75rem] px-1 text-center', WIDGET_VALUE)}>{servingsWords(c.r, c.scale)}</output>
      <IconButton label="More servings" size={size} onClick={() => c.setScale(nextScale(c.r, c.scale, 1))}><Icon name="plus" /></IconButton>
    </div>
  );
};

/** What set the scale, and the way back. */
export const LimitLine: React.FC<{ c: Cooking; className?: string }> = ({ c, className }) => {
  if (c.scale === 1) return null;
  const limit = c.limit && c.r.ingredients[c.limit.index] ? c.limit : null;
  return (
    <p className={cn('m-0', WIDGET_LABEL, className)}>
      {limit ? `Scaled to your ${limit.qty}${limit.unit ? ` ${limit.unit}` : ''} of ${c.r.ingredients[limit.index].item}. ` : 'Rounded to what a spoon or a cup can measure. '}
      <button type="button" onClick={() => c.setScale(1)} className={cn('rounded-[var(--ds-radius-sm)] font-medium underline decoration-[color:var(--ds-faint)] underline-offset-2', INK, FOCUS_RING, COARSE_HIT_AREA)}>{c.r.servings ? `Back to ${servingsWords(c.r, 1)}` : 'Back to the recipe'}</button>
    </p>
  );
};

// ------------------------------------------------------------- ingredient ---

const OnlyHave: React.FC<{ c: Cooking; i: number }> = ({ c, i }) => {
  const ing = c.r.ingredients[i];
  const units = comparableUnits(ing);
  const [text, setText] = useState('');
  const [unit, setUnit] = useState(units[0] ?? '');
  const id = useId();
  if (!units.length) return null;
  const qty = Number(text.replace(',', '.'));
  const scale = text.trim() ? scaleFor(ing, qty, unit) : null;
  const fits = scale !== null && scale > 0 && scale <= 100;
  return (
    <form
      className="flex flex-col gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (fits) c.set({ scale, limit: { index: i, qty, ...(unit ? { unit } : {}) } });
      }}
    >
      <label htmlFor={id} className={WIDGET_LABEL}>I only have</label>
      <div className="flex items-center gap-1.5">
        <Input id={id} inputMode="decimal" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} placeholder={ing.qty && ing.qty >= 50 ? String(Math.round((ing.qty * 0.6) / 10) * 10) : ''} className="h-9 w-20" />
        {units.length > 1 && <Select aria-label="Unit" value={unit} onChange={(e) => setUnit(e.target.value)} wrapperClassName="w-24" options={units.map((u) => ({ value: u, label: u || 'whole' }))} />}
        <Button type="submit" variant="outline" disabled={!fits}>Fit to it</Button>
      </div>
      <p aria-live="polite" className={cn('m-0 min-h-[1.125rem]', WIDGET_LABEL)}>{fits ? `Enough for ${servingsWords(c.r, scale)}${c.r.servings ? '' : ' of it'}` : text.trim() && !(qty > 0) ? 'Type a number' : ''}</p>
    </form>
  );
};

/** Everything about one ingredient: other ways to measure it, a smaller amount on hand, swaps, the safe temperature. */
export const IngredientDetail: React.FC<{ c: Cooking; i: number; onBuy(things: ToBuy[]): void }> = ({ c, i, onBuy }) => {
  const ing = c.r.ingredients[i];
  const used = c.swapOf(i);
  const ways = allWays(ing, c.scale).filter((w) => w.text !== c.amount(i).text);
  const weight = weightWords(ing.item);
  const egg = partEgg(ing, c.scale);
  const swaps = c.swapsOf(i);
  const note = c.note(i);
  const safe = c.safe.find((s) => s.ingredients.includes(i));
  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className={cn('m-0', WIDGET_VALUE)}>{[c.amount(i).text, c.name(i)].filter(Boolean).join(' ')}</p>
        {note && !used && <p className={cn('m-0', WIDGET_LABEL)}>{note}</p>}
        {c.asWritten(i) && <p className={cn('m-0', WIDGET_LABEL)}>{`${AS_WRITTEN}. Work out the amount for ${servingsWords(c.r, c.scale)} yourself.`}</p>}
        {ways.length > 0 && !used && <p className={cn('m-0 mt-1', WIDGET_LABEL)}>{`Also ${ways.map((w) => `${w.about ? 'about ' : ''}${w.text}`).join(', or ')}`}</p>}
        {weight && !used && <p className={cn('m-0', WIDGET_CAPTION)}>{weight}</p>}
        {egg && !used && <p className={cn('m-0 mt-1', WIDGET_LABEL)}>{egg}</p>}
      </div>
      {safe && <SafeLine point={safe} />}
      {!used && <OnlyHave c={c} i={i} />}
      {swaps.length > 0 && (
        <div className="border-t border-[var(--ds-hairline-soft)] pt-3">
          <p className={cn('m-0', WIDGET_LABEL)}>{c.diet ? `Instead, ${DIETS[c.diet].toLowerCase()}` : 'Instead'}</p>
          <ul className="m-0 mt-1 flex list-none flex-col gap-2 p-0">
            {swaps.map((s) => {
              const on = used?.use === s.use;
              return (
                <li key={s.use} className="flex items-start gap-2">
                  <span className={cn('flex-1', WIDGET_BODY)}>
                    {`${s.use[0].toUpperCase()}${s.use.slice(1)}`}
                    <span className={cn('block', WIDGET_LABEL)}>{[swapAmount(s, ing, c.scale, c.units) || (s.ratio === 1 ? 'the same amount' : ''), s.how, s.changes].filter(Boolean).join('; ')}</span>
                    {swapHolds(s) && <span className={cn('block', WIDGET_LABEL)}>{swapHolds(s)}</span>}
                  </span>
                  <Button size="sm" variant={on ? 'secondary' : 'outline'} aria-pressed={on} onClick={() => c.swap(i, on ? null : s)}>{on ? 'Undo' : 'Use'}</Button>
                </li>
              );
            })}
          </ul>
          <p className={cn('m-0 mt-2', WIDGET_CAPTION)}>{SWAPS_ARE_FOR_TASTE}</p>
        </div>
      )}
      <Button size="sm" variant="outline" className="self-start" onClick={() => onBuy([c.toBuy(i)])}><Icon name="basket" />Add to shopping list</Button>
    </div>
  );
};

/** "Has dairy by name": a name is all that was looked at. A dough or a sauce differs from packet to packet. */
const clashWords = (d: Diet, holds: 'yes' | 'maybe'): string => {
  const [has, packet] = d === 'no_dairy' ? ['Has dairy by name', 'may have dairy'] : d === 'no_gluten' ? ['Has gluten by name', 'may have gluten'] : [`Not ${DIETS[d].toLowerCase()} by name`, `may not be ${DIETS[d].toLowerCase()}`];
  return holds === 'yes' ? has : `Check the packet: ${packet}`;
};
/** What an ingredient holds of what the person avoids, or against the diet they chose. */
const marksOf = (c: Cooking, i: number): string[] => {
  const holds = c.holds(i);
  const clash = c.clash(i);
  return [holds.yes ? `Has ${holds.yes} by name` : '', holds.maybe ? `Check the packet: may have ${holds.maybe}` : '', clash ? clashWords(c.diet!, clash) : ''].filter(Boolean);
};
/** The marks of the whole list, for a card too small to show the list. */
export const MarksLine: React.FC<{ c: Cooking; className?: string }> = ({ c, className }) => {
  if (!c.diet && !c.avoid.length) return null;
  const found = new Map<string, string[]>();
  c.r.ingredients.forEach((_, i) => marksOf(c, i).forEach((m) => found.set(m, [...(found.get(m) ?? []), c.name(i).toLowerCase()])));
  return (
    <div className={className}>
      {[...found].map(([mark, names]) => <p key={mark} className={cn('m-0', WIDGET_LABEL_SIZE, STATUS_INK.attention)}>{`${mark}: ${[...new Set(names)].join(', ')}`}</p>)}
      <p className={cn('m-0', WIDGET_CAPTION)}>Checked by name only: read every label.</p>
    </div>
  );
};
const AS_WRITTEN = 'As the recipe says it, not scaled';
export const SWAPS_ARE_FOR_TASTE = 'Swaps are for taste. They are not a check for allergies: read every label.';
/** Type that reads from the stove. */
const BIG_WORDS = 'text-[length:var(--ds-text-lg)] leading-6';
const PANEL = 'w-80';
/** The panel takes the focus, not its number box: that would open a phone's keyboard over the words. */
const quietFocus = (e: Event) => {
  e.preventDefault();
  (e.currentTarget as HTMLElement | null)?.focus();
};
export const IngredientRow: React.FC<{ c: Cooking; i: number; big?: boolean; onBuy(things: ToBuy[]): void }> = ({ c, i, big, onBuy }) => {
  const ing = c.r.ingredients[i];
  const { on, bind } = useLinked(`i${i}`);
  const ready = c.ready.has(i);
  const used = c.swapOf(i);
  const amount = c.amount(i).text;
  const name = c.name(i);
  const note = c.note(i);
  const marks = marksOf(c, i);
  return (
    <li {...bind} className={cn('-mx-2 flex items-start gap-2.5 px-2', RADIUS_CONTROL, TRANSITION, on && 'bg-[var(--ds-hover)]')}>
      <Checkbox className={cn('shrink-0', big ? 'mt-4' : 'mt-2 coarse:mt-3.5')} checked={ready} onChange={() => c.toggleReady(i)} aria-label={`${name} is ready`} />
      <Popover>
        <PopoverTrigger asChild>
          <button type="button" className={cn('grid flex-1 gap-x-2 text-left', RADIUS_CONTROL, FOCUS_RING, big ? 'min-h-12 grid-cols-[6rem_minmax(0,1fr)] py-3' : 'grid-cols-[4.75rem_minmax(0,1fr)] py-1.5 coarse:min-h-11 coarse:py-3', ready && 'opacity-60')}>
            <span className={cn(WIDGET_VALUE, big && BIG_WORDS)}>{amount || <span className={cn('font-normal', MUTED)}>{ing.optional ? 'to taste' : 'some'}</span>}</span>
            <span className={cn(WIDGET_BODY, big && BIG_WORDS, 'can-hover:hover:underline can-hover:hover:decoration-[color:var(--ds-faint)] can-hover:hover:underline-offset-2')}>
              {name}
              {used ? <span className={MUTED}>{`, instead of ${ing.item}`}</span> : note ? <span className={MUTED}>{`, ${note}`}</span> : null}
              {c.asWritten(i) && <span className={cn('block', WIDGET_LABEL)}>{AS_WRITTEN}</span>}
              {marks.length > 0 && <span className={cn('block', WIDGET_LABEL_SIZE, STATUS_INK.attention)}>{`${marks.join('. ')}${c.swapsOf(i).length ? '. See swaps' : ''}`}</span>}
            </span>
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className={PANEL} onOpenAutoFocus={quietFocus}><IngredientDetail c={c} i={i} onBuy={onBuy} /></PopoverContent>
      </Popover>
    </li>
  );
};

/** The list in two columns where there is room for them. */
export const TWO_COLUMNS = '[@container_glance_(min-width:36rem)]:block [@container_glance_(min-width:36rem)]:columns-2 [@container_glance_(min-width:36rem)]:gap-10 [&_li]:break-inside-avoid';

/** The list, under the names of its parts. */
export const IngredientList: React.FC<{ c: Cooking; big?: boolean; className?: string; onBuy(things: ToBuy[]): void }> = ({ c, big, className, onBuy }) => {
  const parts = [...new Set(c.r.ingredients.map((i) => i.part ?? ''))];
  return (
    <div className={cn('flex flex-col gap-3', className)}>
      {parts.map((part) => (
        <section key={part} aria-label={part || 'Ingredients'}>
          {part && <h4 className={cn('m-0 mb-0.5', WIDGET_LABEL)}>{part}</h4>}
          <ul className="m-0 list-none p-0">
            {c.r.ingredients.map((ing, i) => ((ing.part ?? '') === part ? <IngredientRow key={i} c={c} i={i} big={big} onBuy={onBuy} /> : null))}
          </ul>
        </section>
      ))}
    </div>
  );
};

// ------------------------------------------------------------------- step ---

const IngredientWord: React.FC<{ c: Cooking; ids: number[]; text: string; onBuy(things: ToBuy[]): void }> = ({ c, ids, text, onBuy }) => {
  const { on, bind } = useLinked(`i${ids[0]}`);
  const used = ids.length === 1 ? c.swapOf(ids[0]) : undefined;
  return (
    <Popover>
      <PopoverTrigger asChild>
        {/* Not a button element: that is a box of its own, which leaves a comma alone on the next line. */}
        <span
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            e.currentTarget.click();
          }}
          {...bind}
          className={cn('cursor-pointer rounded-[var(--ds-radius-sm)] underline decoration-dotted decoration-[color:var(--ds-faint)] decoration-1 underline-offset-4', TRANSITION, FOCUS_RING, on && 'bg-[var(--ds-hover)] decoration-solid decoration-[color:var(--ds-ink)]')}
        >
          {used ? used.use : text}
        </span>
      </PopoverTrigger>
      <PopoverContent align="start" className={PANEL} onOpenAutoFocus={quietFocus}>
        <div className="flex flex-col gap-4">{ids.map((i) => <IngredientDetail key={i} c={c} i={i} onBuy={onBuy} />)}</div>
      </PopoverContent>
    </Popover>
  );
};

/** A time in a step: press it and it runs. */
export const TimeButton: React.FC<{ name: string; seconds: number; label: string; text?: string; big?: boolean }> = ({ name, seconds, label, text, big }) => {
  // One press, one timer: while it runs, the row of timers has its time and its buttons.
  const running = useTimers().some((t) => t.label === name && !t.done);
  return big ? (
    <Button size="lg" variant="outline" disabled={running} className="h-14 gap-2.5 bg-[var(--ds-surface)] px-5 text-[length:var(--ds-text-md)]" onClick={() => startTimer(name, seconds)}>
      <Icon name="stopwatch" size={22} />
      {running ? `${label} running` : `Start ${label}`}
    </Button>
  ) : (
    <button
      type="button"
      disabled={running}
      title={running ? 'This timer is running' : `Start a timer: ${name}, ${label}`}
      aria-label={running ? `${label}, timer running: ${name}` : `Start a timer for ${label}: ${name}`}
      onClick={() => startTimer(name, seconds)}
      className={cn('inline-flex max-w-full items-baseline gap-1 bg-[var(--ds-surface-soft)] px-1.5 align-baseline font-medium leading-5 can-hover:hover:bg-[var(--ds-hover)] coarse:py-1', RADIUS_PILL, INK, PRESS, FOCUS_RING)}
    >
      <Icon name="stopwatch" size={14} className="shrink-0 self-center" />
      {text ?? label}
    </button>
  );
};

/** A number stays on one line with its unit. */
const together = (text: string): string => text.replace(/ /g, '\u00a0');

export const StepText: React.FC<{ c: Cooking; at: number; big?: boolean; onBuy(things: ToBuy[]): void }> = ({ c, at, big, onBuy }) => {
  const parts = stepParts(c.r.steps[at].text, c.r.ingredients, at + 1);
  const heats = parts.flatMap((p) => (p.kind === 'heat' ? [p.heat] : []));
  /** "200 \u00b0C (390 \u00b0F)" already says both. */
  const saysBoth = (h: Heat) => heats.some((o) => o.as !== h.as && Math.abs(o.c - h.c) <= 8);
  /** The full stop after a time stays on its line. */
  const stop = (n: number): string => (parts[n]?.kind === 'text' ? /^[.,;:)]+/.exec(parts[n].text)?.[0] ?? '' : '');
  return (
  <>
    {parts.map((p, n) =>
      p.kind === 'text' ? <React.Fragment key={n}>{!big && parts[n - 1]?.kind === 'time' ? p.text.slice(stop(n).length) : p.text}</React.Fragment>
      : p.kind === 'ingredient' ? <IngredientWord key={n} c={c} ids={p.ingredients} text={p.text} onBuy={onBuy} />
      : p.kind === 'amount' ? <React.Fragment key={n}>{c.scale === 1 ? p.text : c.inStep(p.qty, p.unit, p.qtyMax)}</React.Fragment>
      : p.kind === 'heat' ? <React.Fragment key={n}>{together(p.text)}{!saysBoth(p.heat) && <span className={MUTED}>{together(` (${otherScale(p.heat)})`)}</span>}</React.Fragment>
      : big ? <strong key={n} className="font-semibold">{p.text}</strong>
      : <span key={n} className="inline-flex max-w-full items-baseline"><TimeButton name={p.name} seconds={p.seconds} label={p.label} text={p.text} />{stop(n + 1)}</span>
    )}
  </>
  );
};
/** The step as plain words, with the amounts and swaps this person cooks with: for the voice and the previews. */
export const stepWords = (c: Cooking, at: number): string =>
  stepParts(c.r.steps[at].text, c.r.ingredients, at + 1)
    .map((p) => (p.kind === 'amount' && c.scale !== 1 ? c.inStep(p.qty, p.unit, p.qtyMax) : p.kind === 'ingredient' && p.ingredients.length === 1 ? (c.swapOf(p.ingredients[0])?.use ?? p.text) : p.text))
    .join('');
export const stepTimes = (r: CookRecipe, at: number) => stepParts(r.steps[at]?.text ?? '', r.ingredients, at + 1).flatMap((p) => (p.kind === 'time' ? [p] : []));

/** The official lowest temperature inside, and what the recipe says when that is lower. */
export const SafeLine: React.FC<{ point: SafePoint; big?: boolean; className?: string }> = ({ point, big, className }) => {
  const source = point.temp.source ?? SAFE_TEMPS_SOURCE;
  return (
    <p className={cn('m-0 flex items-start gap-1.5', big ? cn(WIDGET_BODY, BIG_WORDS) : WIDGET_LABEL, className)}>
      <Icon name="temperature" size={big ? 22 : 16} className="mt-px shrink-0" />
      <span>
        {`${point.temp.name}: ${safeWords(point.temp)}.`}
        {point.low && <span className={STATUS_INK.attention}>{` This recipe says ${point.low.c} \u00b0C, which is lower than the official figure.`}</span>}
        {' '}<QuietLink href={source.url}>{source.name}</QuietLink>
      </span>
    </p>
  );
};
/** Whether a safe temperature belongs beside a step: where the food cooks last, and where the recipe names a lower one. */
export const isAtStep = (p: SafePoint, n: number): boolean => p.step === n || p.low?.step === n;

// ----------------------------------------------------------------- timers ---

/** The timers a recipe's steps can start, or every one. */
export const useRecipeTimers = (r?: CookRecipe) => {
  const all = useTimers();
  const names = useMemo(() => r && new Set(r.steps.flatMap((_, n) => stepTimes(r, n).map((t) => t.name))), [r]);
  return names ? all.filter((t) => names.has(t.label)) : all;
};

/** Every timer that runs, with the time it has left. They run together, and a closed page or a sleeping phone does not stop them, but it cannot ring either. */
export const Timers: React.FC<{ big?: boolean; /** Only this recipe's: a card in the chat leaves out what another one started. */ of?: CookRecipe; className?: string }> = ({ big, of, className }) => {
  const timers = useRecipeTimers(of);
  const [now, setNow] = useState(() => Date.now());
  const running = timers.some((t) => !t.done);
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const id = window.setInterval(() => {
      if (!document.hidden) setNow(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, timers.length]);
  if (!timers.length) return null;
  return (
    <div className={className}>
      <ul aria-label="Timers" className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-x-6 gap-y-1 p-0">
        {timers.map((t) => (
          <li key={t.id} className="min-w-0">
            <div className={cn('flex items-center gap-2', big ? 'min-h-12' : 'min-h-9')}>
              <Icon name={t.done ? 'bell' : 'stopwatch'} size={big ? 22 : 18} className="shrink-0" />
              <span className={cn('flex-1 truncate', WIDGET_BODY)}>{t.label}</span>
              <span role="timer" className={cn('shrink-0 tabular-nums', big ? cn('text-[length:var(--ds-text-xl)] font-semibold leading-7', INK) : WIDGET_VALUE)}>{t.done ? 'Done' : leftWords(t, now)}</span>
              <Button size="sm" variant="ghost" className="px-2" aria-label={`Add a minute to ${t.label}`} onClick={() => addMinute(t.id)}>+1 min</Button>
              <IconButton size={big ? 'default' : 'sm'} label={t.done ? `Stop ${t.label}` : `Cancel ${t.label}`} onClick={() => stopTimer(t.id)}><Icon name={t.done ? 'check' : 'close'} /></IconButton>
            </div>
            <Progress size="sm" value={t.done ? 1 : Math.min(1, Math.max(0, 1 - (t.endsAt - now) / (t.seconds * 1000)))} max={1} label={t.label} valueText={t.done ? 'Done' : `${leftWords(t, now)} left`} />
          </li>
        ))}
      </ul>
      {running && <p className={cn('m-0 mt-1', WIDGET_CAPTION)}>{timers.length === 1 ? 'It rings only while this page is open and the screen is on.' : 'They ring only while this page is open and the screen is on.'}</p>}
    </div>
  );
};
