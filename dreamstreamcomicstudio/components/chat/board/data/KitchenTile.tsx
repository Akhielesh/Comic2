// The week's meals, a recipe that scales and cooks step by step, and one shopping list sorted by aisle.
import React, { Suspense, useMemo, useState } from 'react';
import { BookOpen, ChefHat, ChevronLeft, ChevronRight, Minus, Plus, ShoppingBasket, Trash2 } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import { Button, IconButton, toast } from '../../../ds';
import { HEADING, INK, MUTED, WRAP_TEXT } from '../../studioDesign';
import { MEALS, type KitchenData, type Meal, type Recipe, type ShoppingItem } from '../../../../shared/board/data/types';
import { addDays, dayWords, findDate, relativeDay, shortDay, weekOf, weekdayName, without } from '../../../../shared/board/data/dates';
import { byAisle, ingredientAmount, missingFor, parseIngredient, parseShopLine, shopKey, type ShopLine } from '../../../../shared/board/data/kitchen';
import { newRowId } from '../../../../services/board/datasets';
import type { PersonalTileProps } from '../slots';
import { AddBar, EditableRow, Figure, FormButton, HeadWithAdd, Quiet, RowForm, TickRow, TileCard, TileEmpty, TileHead, TileLoading, TileScroll, isTall, usePersonalData, type AddSpec, type PersonalData } from './parts';
import { TimerStrip } from './CookMode';

const CookMode = React.lazy(() => import('./CookMode').then((m) => ({ default: m.CookMode })));
type Kitchen = PersonalData<'kitchen'> & { data: KitchenData };
const MEAL_WORDS: Record<Meal, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner' };

const addLines = (d: KitchenData, lines: readonly ShopLine[]): KitchenData => ({ ...d, shopping: [...d.shopping, ...lines.map((l) => ({ id: newRowId('s'), done: false, ...l }))] });
const shopAdd = (k: PersonalData<'kitchen'>): AddSpec => ({
  label: 'Add to the list', placeholder: '2 lemons', hint: 'Type what to buy', onMany: k.openImport,
  preview: (text) => {
    const l = parseShopLine(text);
    if (!l) return null;
    return k.data?.shopping.some((s) => !s.done && shopKey(s.item) === shopKey(l.item)) ? 'Already on the list' : l.aisle;
  },
  add: (text) => { const l = parseShopLine(text); if (l) k.edit((d) => addLines(d, [l]), `Added ${l.item}`); }
});
const shopFor = (k: Kitchen, recipes: readonly Recipe[], scale = 1) => {
  let next: KitchenData = k.data;
  let n = 0;
  for (const r of recipes) { const lines = missingFor(r, next, scale); n += lines.length; next = addLines(next, lines); }
  if (!n) return void toast({ title: 'Everything is already on the list' });
  const added = next.shopping.slice(k.data.shopping.length);
  k.edit((d) => ({ ...d, shopping: [...d.shopping, ...added] }), 'Added to the shopping list', { say: `Added ${n} ${n === 1 ? 'thing' : 'things'} to the shopping list` });
};

// ------------------------------------------------------------------- week ------

/** "Tacos friday" is Friday's dinner; "soup lunch tomorrow" is lunch. */
const parseMeal = (text: string, today: string): { date: string; meal: Meal; text: string } | null => {
  const date = findDate(text, { today, lean: 'future' });
  const kind = /\b(?:for\s+)?(breakfast|lunch|dinner|tonight)\b/i.exec(text);
  const name = without(text, [date, kind && { start: kind.index, end: kind.index + kind[0].length }]);
  return name ? { date: date?.day ?? today, meal: kind && /breakfast|lunch/i.test(kind[1]) ? (kind[1].toLowerCase() as Meal) : 'dinner', text: name[0].toUpperCase() + name.slice(1, 80) } : null;
};
const mealAdd = (k: PersonalData<'kitchen'>): AddSpec => ({
  label: 'Plan a meal', placeholder: 'Tacos friday', hint: 'Say what you are eating, like tacos friday', onMany: k.openImport,
  preview: (text) => { const m = parseMeal(text, k.today); return m && `${MEAL_WORDS[m.meal]}, ${dayWords(m.date, k.today)}`; },
  add: (text) => {
    const m = parseMeal(text, k.today);
    if (!m) return;
    const recipe = k.data?.recipes.find((r) => r.title.toLowerCase().includes(m.text.toLowerCase()) && m.text.length > 2);
    k.edit((d) => ({ ...d, plan: [...d.plan.filter((p) => !(p.date === m.date && p.meal === m.meal)), { id: newRowId('m'), date: m.date, meal: m.meal, ...(recipe ? { recipeId: recipe.id } : { text: m.text }) }] }), `Planned ${m.text}`, { say: `${recipe?.title ?? m.text}, ${dayWords(m.date, k.today)}` });
  }
});

const MealForm: React.FC<{ k: Kitchen; day: string; meal: Meal; close: () => void }> = ({ k, day, meal, close }) => {
  const now = k.data.plan.find((p) => p.date === day && p.meal === meal);
  return (
    <RowForm
      onDone={close} saveLabel="Save"
      fields={[...(k.data.recipes.length ? [{ key: 'recipe', label: 'Recipe', type: 'select' as const, options: [{ value: '', label: 'None' }, ...k.data.recipes.map((r) => ({ value: r.id, label: r.title }))], optional: true }] : []), { key: 'text', label: k.data.recipes.length ? 'Or in your own words' : 'What are you eating?', optional: true, placeholder: 'Leftovers' }]}
      values={{ recipe: now?.recipeId ?? '', text: now?.text ?? '' }}
      onSave={(v) => {
        const text = v.text.trim();
        const row = v.recipe ? { recipeId: v.recipe } : text ? { text } : null;
        k.edit((d) => ({ ...d, plan: [...d.plan.filter((p) => !(p.date === day && p.meal === meal)), ...(row ? [{ id: now?.id ?? newRowId('m'), date: day, meal, ...row }] : [])] }), `Planned ${weekdayName(day, 'long')}`);
      }}
      onRemove={now ? () => k.edit((d) => ({ ...d, plan: d.plan.filter((p) => p.id !== now.id) }), 'Cleared the meal', { say: 'Cleared' }) : undefined} removeLabel="Clear"
    />
  );
};
const mealName = (d: KitchenData, day: string, meal: Meal): string | undefined => {
  const p = d.plan.find((x) => x.date === day && x.meal === meal);
  return p ? (d.recipes.find((r) => r.id === p.recipeId)?.title ?? p.text) : undefined;
};

const Week: React.FC<{ k: Kitchen }> = ({ k }) => {
  const [shift, setShift] = useState(0);
  const { data: d, today } = k;
  const days = weekOf(addDays(today, shift * 7));
  const tonight = mealName(d, today, 'dinner');
  if (k.size === 's') return <TileCard label="Tonight" unsaved={k.unsaved}><div className="flex flex-1 flex-col justify-between p-3.5"><Quiet>Tonight</Quiet><span className={cn(HEADING, 'line-clamp-3 text-lg leading-6 [overflow-wrap:anywhere]')}>{tonight ?? 'Nothing planned'}</span></div></TileCard>;
  const cell = (day: string, meal: Meal, className: string) => {
    const name = mealName(d, day, meal);
    return (
      <EditableRow key={day + meal} label={`${MEAL_WORDS[meal]} on ${weekdayName(day, 'long')}: ${name ?? 'nothing planned'}. Change`} className={className} form={(close) => <MealForm k={k} day={day} meal={meal} close={close} />}>
        {name ? <span className={cn(INK, 'line-clamp-2 [overflow-wrap:anywhere]')}>{name}</span> : <span className={cn(MUTED, 'inline-flex items-center gap-1 text-[12px]')}><Plus aria-hidden="true" className="size-3" />Add</span>}
      </EditableRow>
    );
  };
  if (!isTall(k.size)) {
    return (
      <TileCard label="Dinners" unsaved={k.unsaved}>
        <HeadWithAdd title="Dinners" add={mealAdd(k)} />
        <ul className="m-0 flex min-h-0 flex-1 list-none flex-col p-0 px-3.5 pb-2">
          {[0, 1, 2].map((i) => addDays(today, i)).map((day) => <li key={day} className="flex min-w-0 items-center gap-3 text-[13px] leading-5"><Quiet className="w-16 shrink-0">{relativeDay(day, today)}</Quiet>{cell(day, 'dinner', 'truncate py-1')}</li>)}
        </ul>
      </TileCard>
    );
  }
  const planned = d.recipes.filter((r) => d.plan.some((p) => p.recipeId === r.id && days.includes(p.date) && p.date >= today));
  const others = MEALS.filter((m) => m !== 'dinner' && days.some((x) => mealName(d, x, m)));
  const wide = k.size === 'xl';
  return (
    <TileCard label="Meals this week" unsaved={k.unsaved}>
      <TileHead title={shift === 0 ? 'Meals this week' : `Week of ${shortDay(days[0])}`}>
        <IconButton size="sm" label="Earlier week" onClick={() => setShift(shift - 1)}><ChevronLeft /></IconButton>
        <IconButton size="sm" label="Later week" onClick={() => setShift(shift + 1)}><ChevronRight /></IconButton>
        {planned.length > 0 && <IconButton size="sm" label="Add what is missing to the shopping list" onClick={() => shopFor(k, planned)}><ShoppingBasket /></IconButton>}
      </TileHead>
      <TimerStrip className="shrink-0 px-3.5 pb-1" />
      <TileScroll>
        <ul className={cn('m-0 list-none p-0', wide && '[@container(min-width:44rem)]:grid [@container(min-width:44rem)]:grid-cols-7 [@container(min-width:44rem)]:gap-3')}>
          {days.map((day) => (
            <li key={day} className={cn('flex min-w-0 gap-3 border-t border-[var(--ds-hairline)] py-0.5 text-[13px] leading-5 first:border-t-0', wide && '[@container(min-width:44rem)]:flex-col [@container(min-width:44rem)]:gap-1 [@container(min-width:44rem)]:border-t-0')}>
              <span className={cn('flex w-14 shrink-0 items-baseline gap-1 pt-1 text-[12px] coarse:pt-3', day === today ? cn(INK, 'font-medium') : MUTED)}>{day === today ? 'Today' : weekdayName(day)}</span>
              <span className="min-w-0 flex-1">
                {cell(day, 'dinner', 'py-1')}
                {(wide ? MEALS.filter((m) => m !== 'dinner') : others).map((m) => (wide || mealName(d, day, m)) && <span key={m} className="flex min-w-0 items-baseline gap-2"><Quiet className="shrink-0">{MEAL_WORDS[m]}</Quiet>{cell(day, m, 'py-0.5')}</span>)}
              </span>
            </li>
          ))}
        </ul>
      </TileScroll>
    </TileCard>
  );
};

// ----------------------------------------------------------------- recipe ------

const RecipeForm: React.FC<{ k: Kitchen; recipe: Recipe; close: () => void }> = ({ k, recipe, close }) => (
  <RowForm onDone={close}
    fields={[{ key: 'title', label: 'Name' }, { key: 'servings', label: 'Serves', type: 'number', half: true, optional: true }, { key: 'minutes', label: 'Minutes', type: 'number', half: true, optional: true }, { key: 'ingredients', label: 'Ingredients, one a line', type: 'area' }, { key: 'steps', label: 'Steps, one a line', type: 'area', optional: true }]}
    values={{ title: recipe.title, servings: String(recipe.servings ?? ''), minutes: String(recipe.minutes ?? ''), ingredients: recipe.ingredients.map((i) => i.raw).join('\n'), steps: recipe.steps.join('\n') }}
    onSave={(v) => {
      const n = Math.round(Number(v.servings));
      const min = Math.round(Number(v.minutes));
      k.edit((d) => ({ ...d, recipes: d.recipes.map((r) => (r.id === recipe.id ? { ...r, title: v.title.trim().slice(0, 100), servings: n > 0 ? n : undefined, minutes: min > 0 ? min : undefined, ingredients: v.ingredients.split('\n').filter((l) => l.trim()).map((l) => r.ingredients.find((i) => i.raw === l.trim()) ?? parseIngredient(l)), steps: v.steps.split('\n').map((l) => l.trim()).filter(Boolean) } : r)) }), `Changed ${recipe.title}`, { say: 'Saved' });
    }}
    onRemove={() => k.edit((d) => ({ ...d, recipes: d.recipes.filter((r) => r.id !== recipe.id) }), `Removed ${recipe.title}`, { say: `Removed ${recipe.title}` })} />
);

const RecipeView: React.FC<{ k: Kitchen; recipeId?: string }> = ({ k, recipeId }) => {
  const { data: d, today } = k;
  const planned = d.plan.find((p) => p.date === today && p.recipeId && d.recipes.some((r) => r.id === p.recipeId))?.recipeId;
  const [picked, setPicked] = useState<string | null>(null);
  const recipe = d.recipes.find((r) => r.id === (picked ?? recipeId ?? planned)) ?? d.recipes[0];
  const [scale, setScale] = useState(1);
  const [cooking, setCooking] = useState(false);
  if (!recipe) return <KitchenEmpty k={k} view="recipe" />;
  const serves = recipe.servings ? Math.round(recipe.servings * scale) : null;
  const less = () => setScale(serves && recipe.servings ? Math.max(1, serves - 1) / recipe.servings : scale > 1 ? scale - 1 : 0.5);
  const more = () => setScale(serves && recipe.servings ? (serves + 1) / recipe.servings : scale < 1 ? 1 : scale + 1);
  const cook = cooking && <Suspense fallback={null}><CookMode recipe={recipe} scale={scale} open onClose={() => setCooking(false)} /></Suspense>;
  const facts = [recipe.minutes && `${recipe.minutes} min`, `${recipe.ingredients.length} ingredients`, recipe.steps.length && `${recipe.steps.length} steps`].filter(Boolean).join(' \u00b7 ');
  if (!isTall(k.size)) {
    return (
      <TileCard label={recipe.title} unsaved={k.unsaved}>
        <div className="flex min-h-0 flex-1 flex-col justify-between gap-1 p-3.5">
          <Quiet>{recipe.id === planned ? 'Tonight' : 'Recipe'}</Quiet>
          <div className="flex min-w-0 items-end gap-3">
            <div className="min-w-0 flex-1"><span className={cn(HEADING, 'line-clamp-2 text-base leading-5 [overflow-wrap:anywhere]')}>{recipe.title}</span><Quiet className="block truncate">{facts}</Quiet></div>
            {k.size !== 's' && recipe.steps.length > 0 && <Button size="sm" onClick={() => setCooking(true)}><ChefHat />Cook</Button>}
          </div>
        </div>
        {cook}
      </TileCard>
    );
  }
  return (
    <TileCard label={recipe.title} unsaved={k.unsaved}>
      <TileHead title={recipe.title}>
        {d.recipes.length > 1 && (
          <FormButton label="All recipes" icon={<BookOpen />} form={(close) => (
            <ul className="m-0 max-h-72 list-none overflow-y-auto p-0" aria-label="Recipes">
              {d.recipes.map((r) => <li key={r.id}><Button size="sm" variant={r.id === recipe.id ? 'secondary' : 'ghost'} className="w-full justify-between gap-3" aria-current={r.id === recipe.id || undefined} onClick={() => { setPicked(r.id); setScale(1); close(); }}><span className="truncate">{r.title}</span>{r.minutes && <span className={cn(MUTED, 'shrink-0 text-[12px]')}>{`${r.minutes} min`}</span>}</Button></li>)}
              <li className="border-t border-[var(--ds-hairline)] pt-1"><Button size="sm" variant="ghost" className="w-full justify-start" onClick={() => { close(); k.openImport(); }}><Plus />Paste a new one</Button></li>
            </ul>
          )} />
        )}
        <FormButton label="Edit" form={(close) => <RecipeForm k={k} recipe={recipe} close={close} />}>Edit</FormButton>
      </TileHead>
      <TimerStrip className="shrink-0 px-3.5 pb-1" />
      <TileScroll>
        <Quiet className="block pb-1.5">{facts}{recipe.id === planned ? ' \u00b7 planned for tonight' : ''}</Quiet>
        <ul className="m-0 grid list-none gap-x-5 p-0 [@container(min-width:28rem)]:grid-cols-2">
          {recipe.ingredients.map((i, n) => <li key={n} className="flex min-w-0 gap-2 py-0.5 text-[13px] leading-5"><span className={cn(INK, 'min-w-[3.75rem] shrink-0 font-medium tabular-nums')}>{ingredientAmount(i, scale)}</span><span className={cn(INK, WRAP_TEXT)}>{i.item}{i.note && <span className={MUTED}>, {i.note}</span>}</span></li>)}
        </ul>
        {k.size === 'xl' && recipe.steps.length > 0 && <ol className={cn(INK, 'm-0 mt-3 list-decimal pl-5 text-[13px] leading-5')}>{recipe.steps.map((s, n) => <li key={n} className="py-0.5">{s}</li>)}</ol>}
      </TileScroll>
      <div className="flex shrink-0 items-center gap-2 border-t border-[var(--ds-hairline)] px-3 py-2">
        <div className="flex items-center" role="group" aria-label="How many it feeds">
          <IconButton size="sm" label="Less" disabled={serves === 1 || scale <= 0.5 && !serves} onClick={less}><Minus /></IconButton>
          <span aria-live="polite" className={cn(INK, 'min-w-[4.5rem] text-center text-[12px] tabular-nums')}>{serves ? `Serves ${serves}` : `${scale === 0.5 ? 'Half' : `${scale} times`}`}</span>
          <IconButton size="sm" label="More" disabled={scale >= 12} onClick={more}><Plus /></IconButton>
        </div>
        <Button size="sm" variant="outline" className="ml-auto" title="Add to the shopping list" onClick={() => shopFor(k, [recipe], scale)}><ShoppingBasket /><span className="sr-only [@container(min-width:26rem)]:not-sr-only">Add to list</span></Button>
        {recipe.steps.length > 0 && <Button size="sm" onClick={() => setCooking(true)}><ChefHat />Cook</Button>}
      </div>
      {cook}
    </TileCard>
  );
};

// --------------------------------------------------------------- shopping ------

const Shopping: React.FC<{ k: Kitchen }> = ({ k }) => {
  const { data: d } = k;
  const left = d.shopping.filter((s) => !s.done);
  const done = d.shopping.filter((s) => s.done);
  const set = (s: ShoppingItem, on: boolean) => k.edit((x) => ({ ...x, shopping: x.shopping.map((i) => (i.id === s.id ? { ...i, done: on } : i)) }), `${on ? 'Bought' : 'Unticked'} ${s.item}`);
  const drop = (s: ShoppingItem) => k.edit((x) => ({ ...x, shopping: x.shopping.filter((i) => i.id !== s.id) }), `Removed ${s.item}`, { say: `Removed ${s.item}` });
  const clear = () => k.edit((x) => ({ ...x, shopping: x.shopping.filter((i) => !i.done) }), 'Cleared what is bought', { say: `Cleared ${done.length} bought` });
  const row = (s: ShoppingItem, remove = true) => <TickRow key={s.id} on={s.done} text={s.item} detail={s.qty} onChange={(on) => set(s, on)} onRemove={remove ? () => drop(s) : undefined} />;
  const count = left.length ? `${left.length} to buy` : 'Nothing to buy';
  if (k.size === 's') return <TileCard label="Shopping list" unsaved={k.unsaved}><div className="flex flex-1 flex-col justify-between p-3.5"><Quiet>Shopping</Quiet><div className="min-w-0"><Figure>{left.length || 'Done'}</Figure><Quiet className="line-clamp-2">{left.length ? left.slice(0, 3).map((s) => s.item).join(', ') : 'Nothing to buy'}</Quiet></div></div></TileCard>;
  const sorted = byAisle(left);
  return (
    <TileCard label="Shopping list" unsaved={k.unsaved}>
      <HeadWithAdd title="Shopping list" meta={count} add={isTall(k.size) ? undefined : shopAdd(k)}>
        {done.length > 0 && <IconButton size="sm" label={`Clear ${done.length} bought`} onClick={clear}><Trash2 /></IconButton>}
      </HeadWithAdd>
      <TileScroll className={isTall(k.size) ? '' : 'pb-1'}>
        {isTall(k.size) ? (
          <>
            {sorted.map((g) => (
              <section key={g.aisle} aria-label={g.aisle} className="pt-1.5 first:pt-0">
                <Quiet className="block font-medium">{g.aisle}</Quiet>
                <ul className="m-0 grid list-none gap-x-4 p-0 [@container(min-width:28rem)]:grid-cols-2">{g.items.map((s) => row(s))}</ul>
              </section>
            ))}
            {done.length > 0 && <section aria-label="Bought" className="pt-2"><Quiet className="block font-medium">Bought</Quiet><ul className="m-0 grid list-none gap-x-4 p-0 [@container(min-width:28rem)]:grid-cols-2">{done.map((s) => row(s))}</ul></section>}
          </>
        ) : <ul className="m-0 grid list-none grid-cols-2 gap-x-4 p-0">{sorted.flatMap((g) => g.items).slice(0, 6).map((s) => row(s, false))}</ul>}
        {!d.shopping.length && <Quiet className="block leading-5">Type what you need, or add it from a recipe.</Quiet>}
      </TileScroll>
      {isTall(k.size) && <AddBar spec={shopAdd(k)} onImport={() => k.openImport()} importLabel="Paste a list or a recipe" />}
    </TileCard>
  );
};

// ------------------------------------------------------------------- tile ------

const KitchenEmpty: React.FC<{ k: PersonalData<'kitchen'>; view: string }> = ({ k, view }) => {
  const words = view === 'shopping' ? { title: 'One list for the shop', line: 'Type what you need and it sorts itself by aisle.' } : view === 'recipe' ? { title: 'Cook from your own recipes', line: 'Paste one from anywhere. It scales, builds your shopping list and times each step.' } : { title: 'Plan dinner once, not every night', line: 'Add a recipe or just a word for each day. The shopping list follows.' };
  const add = view === 'shopping' ? shopAdd(k) : view === 'week' ? mealAdd(k) : undefined;
  return <TileEmpty size={k.size} label="Kitchen" icon={<ChefHat />} waiting={k.waiting} unsaved={k.unsaved} {...words} add={add} onImport={() => k.openImport()} importLabel="Paste a recipe" />;
};
export const KitchenTile: React.FC<PersonalTileProps & { view: string }> = (props) => {
  const k = usePersonalData('kitchen', props);
  if (k.status === 'loading') return <TileLoading size={k.size} label="Kitchen" />;
  if (k.empty || !k.data) return <KitchenEmpty k={k} view={props.view} />;
  const kitchen = k as Kitchen;
  if (props.view === 'shopping') return <Shopping k={kitchen} />;
  if (props.view === 'recipe') return <RecipeView k={kitchen} recipeId={typeof props.tile.args.recipeId === 'string' ? props.tile.args.recipeId : undefined} />;
  return <Week k={kitchen} />;
};
