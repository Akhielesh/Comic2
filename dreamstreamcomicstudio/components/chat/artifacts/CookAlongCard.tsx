// Cook along: one recipe on a kitchen screen, or real recipes to choose from by what is missing. Scaling, weights, safe
// temperatures, swaps and the order of ideas are worked out in shared/cook; nothing here is a figure of its own.
import React, { useState } from 'react';
import { cn } from '../../../lib/utils';
import type { CookAlongArtifact, CookRecipe } from '../../../apiTypes';
import { Button, buttonClasses, Input, Popover, PopoverContent, PopoverTrigger, Segmented, Select } from '../../ds';
import { COARSE_HIT_AREA } from '../../ds/layout';
import { Icon } from '../../icons';
import { FOCUS_RING, HAIRLINE, INK, MUTED, RADIUS_CONTROL, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_LEAD, WIDGET_VALUE } from '../studioDesign';
import { minutesWords } from '../../../shared/cook/method';
import { DIETS } from '../../../shared/cook/swaps';
import { WEIGHTS_SOURCE } from '../../../shared/cook/weights';
import type { Diet } from '../../../shared/cook/types';
import type { UnitMode } from '../../../shared/cook/amounts';
import { useAskChat } from '../trip/askChat';
import { Glance, GlanceMeta, LinkGroup, Surface, SurfaceBody, SurfaceTitle, useCardFrame, useCompact, useWidgetView } from './kit';
import { ExpandLightbox } from './kit/ExpandLightbox';
import { safeHref } from './kit/format';
import { CookScreen } from './cook/CookScreen';
import { IdeasFull, IdeasGlance, useIdeas } from './cook/Ideas';
import { IngredientList, isAtStep, LimitLine, MarksLine, SafeLine, Servings, StepText, stepWords, Timers, TWO_COLUMNS, useRecipeTimers } from './cook/parts';
import { servingsWords, useCooking, type Cooking } from './cook/useCooking';
import { useKitchen, type MyKitchen } from './cook/useKitchen';

const dayWords = (iso?: string): string => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '';
};
const Outside: React.FC<{ href?: string; children: React.ReactNode }> = ({ href, children }) => {
  const url = safeHref(href);
  return url ? <a href={url} target="_blank" rel="noopener noreferrer" className={cn('rounded-[var(--ds-radius-sm)] underline decoration-[color:var(--ds-faint)] underline-offset-2 can-hover:hover:text-[var(--ds-ink)]', FOCUS_RING)}>{children}</a> : <>{children}</>;
};

/** Where every part of the card comes from. */
const Sources: React.FC<{ data: CookAlongArtifact; c: Cooking }> = ({ data, c }) => {
  const { r } = c;
  const read = dayWords(r.readAt);
  return (
    <div className={cn('flex flex-col gap-0.5', WIDGET_CAPTION)}>
      <p className="m-0">
        {r.from === 'chat' ? 'Written for you in this chat. Not tested in a kitchen.'
          : r.from === 'mine' ? 'From your own recipes.'
          : <><Outside href={r.url}>{r.site ?? 'The recipe page'}</Outside>{`${r.author ? `, by ${r.author}` : ''}: ingredients and times${read ? `, read ${read}` : ''}.${r.steps.length ? ' The steps are said in other words.' : ''}`}</>}
      </p>
      {c.weighed && <p className="m-0"><Outside href={WEIGHTS_SOURCE.url}>{WEIGHTS_SOURCE.name}</Outside>: cup weights, which are averages.</p>}
      {data.photo && (
        <p className="m-0">
          Photo of the dish, not of this recipe: <Outside href={data.photo.pageUrl}>{data.photo.author ?? data.photo.source ?? 'source'}</Outside>
          {data.photo.license && <>, <Outside href={data.photo.licenseUrl}>{data.photo.license}</Outside></>}.
        </p>
      )}
    </div>
  );
};

const Photo: React.FC<{ data: CookAlongArtifact; className: string }> = ({ data, className }) => {
  const [broken, setBroken] = useState(false);
  const src = safeHref(data.photo?.thumbnail ?? data.photo?.url);
  if (!src || broken) return null;
  return <img src={src} alt={data.photo!.alt} loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} className={cn('shrink-0 bg-[var(--ds-well)] object-cover', RADIUS_CONTROL, className)} />;
};

/** "Eat at 19:00": when to begin, from the time the recipe takes. */
const TimeFact: React.FC<{ c: Cooking }> = ({ c }) => {
  const [eat, setEat] = useState('');
  if (!c.minutes) return <span>Time not listed</span>;
  const m = /^(\d{2}):(\d{2})$/.exec(eat);
  const start = m ? (Number(m[1]) * 60 + Number(m[2]) - c.minutes + 7 * 1440) % 1440 : null;
  const clock = (n: number) => new Date(2000, 0, 1, Math.floor(n / 60), n % 60).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className={cn('rounded-[var(--ds-radius-sm)] underline decoration-dotted decoration-[color:var(--ds-faint)] underline-offset-4 can-hover:hover:text-[var(--ds-ink)]', COARSE_HIT_AREA, FOCUS_RING)}>{`${c.minutesFromSteps ? 'About ' : ''}${minutesWords(c.minutes)}`}</button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64">
        <div className="flex flex-col gap-2">
          {(c.r.prepMinutes || c.r.cookMinutes) && <p className={cn('m-0', WIDGET_LABEL)}>{[c.r.prepMinutes ? `${minutesWords(c.r.prepMinutes)} to prepare` : '', c.r.cookMinutes ? `${minutesWords(c.r.cookMinutes)} to cook` : ''].filter(Boolean).join(', ')}</p>}
          <label className={cn('flex items-center justify-between gap-3', WIDGET_BODY)}>Eat at<Input type="time" value={eat} onChange={(e) => setEat(e.target.value)} className="h-9 w-32" /></label>
          <p aria-live="polite" className={cn('m-0', start === null ? WIDGET_LABEL : WIDGET_VALUE)}>{start === null ? 'Pick a time to see when to start.' : `Start at ${clock(start)}`}</p>
          <p className={cn('m-0', WIDGET_CAPTION)}>{c.minutesFromSteps ? 'Added up from the times in the steps, without chopping.' : 'The time of the recipe as written.'}</p>
        </div>
      </PopoverContent>
    </Popover>
  );
};

const UNITS: { value: UnitMode; label: string }[] = [{ value: 'written', label: 'As written' }, { value: 'metric', label: 'Metric' }, { value: 'us', label: 'Cups' }];

const Whole: React.FC<{ data: CookAlongArtifact; c: Cooking; kitchen: MyKitchen; onCook(): void; onBack?: () => void }> = ({ data, c, kitchen, onCook, onBack }) => {
  const { r } = c;
  const { ask, said } = useAskChat();
  const buy = () => kitchen.buy(c.open.map(c.toBuy));
  const kept = r.from === 'mine' || kitchen.isKept(r);
  const cook = (className: string) => r.steps.length > 0 && <Button className={className} onClick={onCook}><Icon name="pot" />{c.step > 0 ? `Go on at step ${c.step}` : 'Start cooking'}</Button>;
  const loose = c.safe.filter((s) => (s.step === null && !s.low) || !r.steps.length);
  return (
    <LinkGroup>
      <Glance>
        <div className="flex flex-col gap-4">
          <div className="flex items-start gap-4">
            <div className="min-w-0 flex-1">
              {onBack && <Button size="sm" variant="ghost" className="-ml-2.5 mb-1" onClick={onBack}><Icon name="arrow-left" />Other recipes</Button>}
              <SurfaceTitle>{r.title}</SurfaceTitle>
              <GlanceMeta className="mt-1" items={[<TimeFact key="t" c={c} />, `${r.ingredients.length} ingredients`, r.steps.length ? `${r.steps.length} steps` : null, r.from === 'page' ? <Outside key="s" href={r.url}>{r.site}</Outside> : r.from === 'chat' ? 'written in this chat' : 'your recipe']} />
              {data.photo && cook('mt-3')}
            </div>
            <Photo data={data} className="h-24 w-24 [@container_glance_(min-width:34rem)]:w-40" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!data.photo && cook('order-first [@container_glance_(min-width:42rem)]:order-last [@container_glance_(min-width:42rem)]:ml-auto')}
            {!data.photo && <span aria-hidden="true" className="order-first basis-full [@container_glance_(min-width:42rem)]:hidden" />}
            <Servings c={c} />
            <Select size="sm" aria-label="Diet" value={c.diet ?? ''} onChange={(e) => c.set({ diet: e.target.value as Diet | '' })} wrapperClassName="w-32" options={[{ value: '', label: 'Any diet' }, ...Object.entries(DIETS).map(([value, label]) => ({ value, label }))]} />
            <Segmented size="sm" label="Amounts" value={c.units} onChange={(units) => c.set({ units })} options={UNITS} />
            <LimitLine c={c} className="order-last basis-full" />
          </div>
          <Timers of={r} />
          <div className={cn('grid gap-x-10 gap-y-6 border-t border-[var(--ds-hairline-soft)] pt-3', r.steps.length > 0 && '[@container_glance_(min-width:40rem)]:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]')}>
            <section aria-label="Ingredients" className="min-w-0">
              <IngredientList c={c} onBuy={kitchen.buy} className={r.steps.length ? undefined : TWO_COLUMNS} />
              {(c.diet || c.avoid.length > 0) && <p className={cn('m-0 mt-2', WIDGET_CAPTION)}>{`${c.avoid.length ? 'What you avoid' : 'The diet'} is checked by name only. It is not a check for allergies: read every label.`}</p>}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {c.open.length > 0 ? <Button size="sm" variant="outline" onClick={buy}><Icon name="basket" />{c.ready.size ? `Add the other ${c.open.length} to the shopping list` : 'Add all to the shopping list'}</Button> : <span className={WIDGET_LABEL}>Everything is ready.</span>}
              </div>
            </section>
            <section aria-label="Steps" className="min-w-0">
              {r.steps.length ? (
                <ol className="m-0 flex list-none flex-col gap-3.5 p-0">
                  {r.steps.map((s, n) => (
                    <li key={n} className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-2">
                      <span aria-hidden="true" className={cn('tabular-nums', WIDGET_LABEL_SIZE, 'leading-6', c.step === n + 1 ? cn('font-semibold', INK) : MUTED)}>{n + 1}</span>
                      <div className="min-w-0">
                        {s.part && s.part !== r.steps[n - 1]?.part && <h4 className={cn('m-0', WIDGET_LABEL)}>{s.part}</h4>}
                        <p className={cn('m-0 !leading-6', WIDGET_BODY)}><StepText c={c} at={n} onBuy={kitchen.buy} /></p>
                        {c.safe.filter((p) => isAtStep(p, n)).map((p) => <SafeLine key={p.temp.food} point={p} className="mt-1" />)}
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <div className="flex flex-col items-start gap-3">
                  <p className={cn(WIDGET_LEAD)}>{`The method is on ${r.site ?? 'its page'}, in its author's words.`}</p>
                  <div className="flex flex-wrap gap-2">
                    {safeHref(r.url) && <a href={safeHref(r.url)} target="_blank" rel="noopener noreferrer" className={buttonClasses({ variant: 'outline' })}>Read it there</a>}
                    <Button onClick={() => ask(`Put the steps of "${r.title}" (${r.url}) on the cooking card, in your own words.`)}><Icon name="pot" />Cook this here</Button>
                  </div>
                  {said && <p role="status" className={cn('m-0', WIDGET_LABEL)}>{said}</p>}
                </div>
              )}
              {loose.map((p) => <SafeLine key={p.temp.food} point={p} className="mt-4" />)}
              {(c.scale !== 1 || c.unused.length > 0) && (
                <div className={cn('mt-4 flex flex-col gap-1', WIDGET_LABEL)}>
                  {c.scale !== 1 && <p className="m-0">{c.baking ? 'Baking does not scale in a straight line. Use a pan that fits, and start looking before the time is up.' : r.steps.length ? `The times are for the recipe as written. ${c.scale > 1 ? 'More food takes longer.' : 'Less food can be done sooner.'}` : null}</p>}
                  {c.unused.length > 0 && <p className="m-0">{`No step uses the ${c.unused.map((i) => r.ingredients[i].item).join(', ')}.`}</p>}
                </div>
              )}
            </section>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-[var(--ds-hairline-soft)] pt-3">
            <Sources data={data} c={c} />
            {r.from !== 'mine' && <Button size="sm" variant="ghost" className="-mx-3" disabled={kept} onClick={() => kitchen.keep(r, r.ingredients)}><Icon name={kept ? 'check' : 'bookmark'} />{kept ? 'In your recipes' : 'Keep this recipe'}</Button>}
          </div>
        </div>
      </Glance>
    </LinkGroup>
  );
};

/** One recipe in a few lines: what it is, what goes in, and the way to the stove. */
const RecipeGlance: React.FC<{ data: CookAlongArtifact; c: Cooking; onCook(): void }> = ({ data, c, onCook }) => {
  const { r } = c;
  const timers = useRecipeTimers(r);
  const { showAll } = useCardFrame();
  const at = c.step > 0 ? r.steps[c.step - 1] : null;
  const time = c.minutes ? ` in ${c.minutesFromSteps ? 'about ' : ''}${minutesWords(c.minutes)}` : '';
  const what = r.servings ? (r.makes ? `Makes ${servingsWords(r, c.scale)}${time}.` : `Serves ${servingsWords(r, c.scale).replace(/ servings?$/, '')}${time}.`) : time ? `Ready${time}.` : '';
  const goes = r.ingredients.map((_, i) => [c.amount(i).text, c.name(i)].filter(Boolean).join(' ')).join(', ');
  return (
    <Glance>
      <div className="flex items-start gap-3.5">
        <Photo data={data} className="h-16 w-16 [@container_glance_(min-width:30rem)]:h-[5.5rem] [@container_glance_(min-width:30rem)]:w-28" />
        <div className="min-w-0 flex-1">
          <SurfaceTitle>{r.title}</SurfaceTitle>
          {at ? (
            <p className={cn('mt-0.5 line-clamp-2', WIDGET_LEAD)}>{`Step ${c.step} of ${r.steps.length}. ${stepWords(c, c.step - 1)}`}</p>
          ) : (
            <>
              <p className={cn('mt-0.5', WIDGET_LEAD)}>{[what, r.steps.length ? `${r.steps.length} steps.` : `The method is on ${r.site ?? 'its page'}.`].filter(Boolean).join(' ')}</p>
              <p className={cn('m-0 mt-0.5 line-clamp-2', WIDGET_LABEL)}>{goes}</p>
            </>
          )}
        </div>
      </div>
      <MarksLine c={c} className="mt-1.5" />
      {timers.length > 0 && <Timers of={r} className="mt-2.5" />}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {r.steps.length > 0 ? <Button onClick={onCook}><Icon name="pot" />{at ? 'Go on' : 'Start cooking'}</Button> : showAll && <Button variant="outline" onClick={showAll}>See the ingredients</Button>}
        {!at && <Servings c={c} />}
        <GlanceMeta className="min-w-0" items={[r.from === 'page' ? <Outside key="s" href={r.url}>{r.site}</Outside> : r.from === 'chat' ? 'Written in this chat, not tested' : 'Your recipe', data.photo ? <span key="p">photo <Outside href={data.photo.pageUrl}>{data.photo.author ?? data.photo.source ?? 'source'}</Outside>{data.photo.license && <>, <Outside href={data.photo.licenseUrl}>{data.photo.license}</Outside></>}</span> : null]} />
      </div>
    </Glance>
  );
};

const RecipeView: React.FC<{ data: CookAlongArtifact; r: CookRecipe; have: readonly string[]; kitchen: MyKitchen; onBack?: () => void }> = ({ data, r, have, kitchen, onBack }) => {
  const compact = useCompact();
  const frame = useCardFrame();
  const c = useCooking(data, r, have);
  const [screen, setScreen] = useWidgetView<'cook' | 'whole'>('cook:screen', 'cook');
  // A board and the gallery have no expanded view of their own, so the card brings one.
  const [own, setOwn] = useState(false);
  const cook = () => {
    setScreen('cook');
    if (frame.close) return;
    if (frame.expand) frame.expand();
    else setOwn(true);
  };
  if (frame.close && screen === 'cook' && r.steps.length) return <CookScreen c={c} onWhole={() => setScreen('whole')} onDone={frame.close} onBuy={kitchen.buy} />;
  return (
    <>
      {compact ? <RecipeGlance data={data} c={c} onCook={cook} /> : <Whole data={data} c={c} kitchen={kitchen} onCook={cook} onBack={onBack} />}
      {own && (
        <ExpandLightbox title={r.title} onClose={() => setOwn(false)}>
          <CookScreen c={c} onWhole={() => setOwn(false)} onDone={() => setOwn(false)} onBuy={kitchen.buy} />
        </ExpandLightbox>
      )}
    </>
  );
};

export const CookAlongCard: React.FC<{ data: CookAlongArtifact }> = ({ data }) => {
  const compact = useCompact();
  const frame = useCardFrame();
  const kitchen = useKitchen();
  const ideas = useIdeas(data, kitchen);
  // '' is the list, when there is one.
  const [open, setOpen] = useWidgetView<string>('cook:open', data.recipe?.id ?? '');
  const recipe = data.recipe?.id === open ? data.recipe : (ideas.ranked.find((r) => r.recipe.id === open)?.recipe ?? (data.ideas?.length ? undefined : data.recipe));
  const many = Boolean(data.ideas?.length);
  if (!recipe && !many)
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]"><p className={WIDGET_LEAD}>There is no recipe in this card.</p></SurfaceBody>
      </Surface>
    );
  const pick = (id: string) => {
    setOpen(id);
    if (compact) frame.showAll?.();
  };
  return (
    <Surface tone={compact ? 'plain' : 'card'}>
      <SurfaceBody className="pt-[var(--widget-pad)]">
        {recipe ? (
          <RecipeView key={recipe.id} data={recipe === data.recipe ? data : { ...data, photo: undefined }} r={recipe} have={ideas.have} kitchen={kitchen} onBack={many ? () => setOpen('') : undefined} />
        ) : compact ? (
          <IdeasGlance data={data} s={ideas} onOpen={pick} />
        ) : (
          <>
            <SurfaceTitle className="mb-1">{data.title}</SurfaceTitle>
            <IdeasFull data={data} s={ideas} kitchen={kitchen} onOpen={pick} />
          </>
        )}
      </SurfaceBody>
    </Surface>
  );
};
