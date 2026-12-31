// "What can I make with this": real recipes in the order of what is missing. Taking something off the list, or adding
// it, orders them again here in the browser. The person's own recipes join in, and are never sent anywhere.
import React, { useMemo, useState } from 'react';
import { cn } from '../../../../lib/utils';
import { Button, IconButton, Input } from '../../../ds';
import { COARSE_HIT_AREA } from '../../../ds/layout';
import { Icon } from '../../../icons';
import { FOCUS_RING, HAIRLINE, INK, MUTED, RADIUS_CONTROL, RADIUS_PILL, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_LEAD, WIDGET_VALUE } from '../../studioDesign';
import { minutesWords } from '../../../../shared/cook/method';
import { namesAvoided, rankIdeas, STAPLES, type Ranked } from '../../../../shared/cook/pantry';
import { ALLERGENS } from '../../../../shared/cook/foodWords';
import { swapHolds } from '../../../../shared/cook/swaps';
import type { CookAlongArtifact, CookRecipe } from '../../../../shared/cook/types';
import { sayAmount } from '../../../../shared/cook/amounts';
import { Glance, GlanceMeta } from '../kit';
import { useCook } from './cookState';
import { SWAPS_ARE_FOR_TASTE } from './parts';
import type { MyKitchen } from './useKitchen';

const list = (names: readonly string[], most: number): string => {
  const shown = names.slice(0, most);
  const more = names.length - shown.length;
  return more > 0 ? `${shown.join(', ')} and ${more} more` : shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}` : (shown[0] ?? '');
};
const missingWords = (r: Ranked, most = 3): string => (r.missing.length ? `Missing ${list(r.missing.map((m) => r.recipe.ingredients[m.index].item.toLowerCase()), most)}` : 'You have everything');
const fromWords = (r: CookRecipe): string => (r.from === 'mine' ? 'Your recipe' : r.site ?? '');

export const useIdeas = (data: CookAlongArtifact, kitchen: MyKitchen) => {
  const [saved, set] = useCook(data.id);
  const have = saved.have ?? data.have ?? [];
  const asked = Boolean(data.have?.length || saved.have?.length);
  const ranked = useMemo(() => {
    const own = asked ? kitchen.recipes.filter((m) => !data.ideas?.some((i) => i.url && i.url === m.url) && !namesAvoided(m, data.avoid)) : [];
    const all = rankIdeas([...(data.ideas ?? []), ...own], have, { diet: data.diet, avoid: data.avoid });
    // Own recipes only where they are close: the list is about what can be cooked now.
    return asked ? all.filter((r) => r.recipe.from !== 'mine' || r.missing.length <= 3).slice(0, 9) : (data.ideas ?? []).map((i) => all.find((r) => r.recipe === i)!).filter(Boolean);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, have.join('|'), kitchen.recipes.length, asked]);
  const best = ranked[0];
  const none = ranked.filter((r) => !r.missing.length).length;
  const say = !asked
    ? `${ranked.length} ${ranked.length === 1 ? 'recipe' : 'recipes'} to choose from.`
    : none ? `You have everything for ${none === 1 ? best.recipe.title : `${none} of these`}.`
    : best ? `${best.recipe.title} is closest: ${best.missing.length === 1 ? 'one thing is' : `${best.missing.length} things are`} missing.` : 'Nothing here fits yet.';
  return { have, asked, ranked, say, set: (next: string[]) => set({ have: next }) };
};
type IdeasState = ReturnType<typeof useIdeas>;

const Have: React.FC<{ s: IdeasState }> = ({ s }) => {
  const [text, setText] = useState('');
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const more = text.split(',').map((t) => t.trim().toLowerCase().slice(0, 40)).filter((t) => t && !s.have.includes(t));
    if (more.length) s.set([...s.have, ...more].slice(0, 40));
    setText('');
  };
  return (
    <section aria-label="What you have" className="flex flex-col gap-2">
      <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
        {s.have.map((h) => (
          <li key={h} className={cn('inline-flex items-center', HAIRLINE, RADIUS_PILL, 'pl-2.5', WIDGET_LABEL_SIZE, INK)}>
            {h}
            <IconButton size="sm" label={`${h} is used up`} onClick={() => s.set(s.have.filter((x) => x !== h))}><Icon name="close" /></IconButton>
          </li>
        ))}
        <li className="min-w-[10rem] flex-1">
          <form onSubmit={add} className="flex gap-1.5">
            <Input value={text} onChange={(e) => setText(e.target.value)} aria-label="Add what you have" placeholder={s.asked ? 'Add something' : 'What do you have? eggs, rice'} autoComplete="off" className="h-8 max-w-56" />
            <Button type="submit" size="sm" variant="outline" disabled={!text.trim()}>Add</Button>
          </form>
        </li>
      </ul>
      {s.asked && <p className={cn('m-0', WIDGET_CAPTION)}>{`${STAPLES.slice(0, -1).join(', ')} and ${STAPLES[STAPLES.length - 1]} are taken as there.`.replace(/^./, (x) => x.toUpperCase())}</p>}
    </section>
  );
};

/** What was left out for the person, and that names are all that was looked at. */
const AvoidNote: React.FC<{ data: CookAlongArtifact; className?: string }> = ({ data, className }) =>
  data.avoid?.length ? <p className={cn('m-0', WIDGET_CAPTION, className)}>{`${data.leftOut ? `Left out ${data.leftOut} with ${list(data.avoid.map((a) => ALLERGENS[a]), 9)} in the list. ` : ''}Checked by name only, which is not a check for allergies: read every label.`}</p> : null;

export const IdeasGlance: React.FC<{ data: CookAlongArtifact; s: IdeasState; onOpen(id: string): void }> = ({ data, s, onOpen }) => (
  <Glance>
    <p className={WIDGET_LEAD}>{s.asked ? s.say : `${data.title}. ${s.say}`}</p>
    <ul className="m-0 mt-1.5 grid list-none grid-cols-1 gap-x-6 p-0 [@container_glance_(min-width:34rem)]:grid-cols-2">
      {s.ranked.slice(0, 4).map((r, n) => (
        <li key={r.recipe.id} className={n > 2 ? 'hidden [@container_glance_(min-width:34rem)]:block' : undefined}>
          <button type="button" onClick={() => onOpen(r.recipe.id)} className={cn('group/idea -mx-2 flex w-[calc(100%+1rem)] items-center gap-2 px-2 py-1.5 text-left can-hover:hover:bg-[var(--ds-hover)] coarse:min-h-11', RADIUS_CONTROL, TRANSITION, FOCUS_RING)}>
            <span className="min-w-0 flex-1">
              <span className={cn('block truncate', WIDGET_VALUE)}>{r.recipe.title}</span>
              <span className={cn('line-clamp-2', WIDGET_LABEL_SIZE, s.asked && !r.missing.length ? INK : MUTED)}>{[s.asked ? missingWords(r, 2) : fromWords(r.recipe), r.recipe.minutes ? minutesWords(r.recipe.minutes) : ''].filter(Boolean).join(' \u00b7 ')}</span>
            </span>
            <Icon name="chevron-right" size={16} className={cn('shrink-0', MUTED)} />
          </button>
        </li>
      ))}
    </ul>
    <AvoidNote data={data} className="mt-1.5" />
  </Glance>
);

export const IdeasFull: React.FC<{ data: CookAlongArtifact; s: IdeasState; kitchen: MyKitchen; onOpen(id: string): void }> = ({ data, s, kitchen, onOpen }) => {
  const buyMissing = (r: Ranked) =>
    kitchen.buy(r.missing.map((m) => {
      const i = r.recipe.ingredients[m.index];
      return { item: i.item, ...(i.qty ? { qty: sayAmount(i.qty, i.unit, i.qtyMax) } : {}) };
    }));
  return (
  <Glance>
    <div className="flex flex-col gap-4">
      <p className={WIDGET_LEAD}>{s.say}</p>
      <Have s={s} />
      <ul className="m-0 list-none divide-y divide-[var(--ds-hairline-soft)] border-t border-[var(--ds-hairline-soft)] p-0">
        {s.ranked.map((r) => {
          const swaps = r.missing.flatMap((m) => (m.swap ? [`${m.swap.use} instead of ${r.recipe.ingredients[m.index].item.toLowerCase()}${swapHolds(m.swap) ? ` (${swapHolds(m.swap).toLowerCase()})` : ''}`] : []));
          return (
            <li key={r.recipe.id} className="py-2.5">
              <button type="button" onClick={() => onOpen(r.recipe.id)} className={cn('group/idea -mx-2 flex w-[calc(100%+1rem)] items-center gap-3 px-2 py-0.5 text-left can-hover:hover:bg-[var(--ds-hover)] coarse:min-h-11', RADIUS_CONTROL, TRANSITION, FOCUS_RING)}>
                <span className="min-w-0 flex-1">
                  <span className={cn('block', WIDGET_VALUE)}>{r.recipe.title}</span>
                  <GlanceMeta items={[fromWords(r.recipe), r.recipe.minutes ? minutesWords(r.recipe.minutes) : 'time not listed', r.recipe.servings && !r.recipe.makes ? `serves ${r.recipe.servings}` : null, `${r.recipe.ingredients.length} ingredients`]} />
                </span>
                <Icon name="chevron-right" size={18} className={cn('shrink-0', MUTED)} />
              </button>
              {s.asked && (
                <p className={cn('m-0 mt-0.5', WIDGET_BODY)}>
                  {missingWords(r, 6)}
                  {swaps.length > 0 && <span className={MUTED}>{`. You could use ${list(swaps, 2)}`}</span>}
                  {r.missing.length > 0 && <>. <button type="button" onClick={() => buyMissing(r)} className={cn('rounded-[var(--ds-radius-sm)] font-medium underline decoration-[color:var(--ds-faint)] underline-offset-2 can-hover:hover:decoration-current', COARSE_HIT_AREA, FOCUS_RING)}>Add to the shopping list</button></>}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {s.asked && s.ranked.some((r) => r.missing.some((m) => m.swap)) && <p className={cn('m-0', WIDGET_CAPTION)}>{SWAPS_ARE_FOR_TASTE}</p>}
      <AvoidNote data={data} />
      {data.missed && data.missed.length > 0 && <p className={cn('m-0', WIDGET_CAPTION)}>{`${list(data.missed, 4)} did not answer just now, so ${data.missed.length === 1 ? 'its recipe is' : 'their recipes are'} not here.`}</p>}
    </div>
  </Glance>
  );
};
