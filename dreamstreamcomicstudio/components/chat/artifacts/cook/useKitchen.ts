// The way from a recipe to the person's own kitchen: the shopping list and the recipes they keep (my_kitchen).
import { useCallback } from 'react';
import { newRowId, undoDatasetChange, useDataset, useDatasetEdit, type DatasetChange } from '../../../../services/board/datasets';
import { aisleOf, shopKey } from '../../../../shared/board/data/kitchen';
import type { KitchenData } from '../../../../shared/board/data/types';
import type { CookIngredient, CookRecipe } from '../../../../shared/cook/types';
import { toast } from '../../board/accountToast';

export interface ToBuy {
  item: string;
  qty?: string;
}
export interface MyKitchen {
  /** The person's own recipes. They are only compared here, in the browser. */
  recipes: CookRecipe[];
  buy(things: readonly ToBuy[]): void;
  isKept(r: CookRecipe): boolean;
  keep(r: CookRecipe, ingredients: readonly CookIngredient[]): void;
}

const plain = ({ part: _part, optional: _optional, ...i }: CookIngredient) => i;

export const useKitchen = (): MyKitchen => {
  const { dataset } = useDataset('kitchen');
  const edit = useDatasetEdit('kitchen', dataset);
  const data = dataset?.data as KitchenData | undefined;
  const say = (entry: DatasetChange | null, title: string) =>
    toast(entry ? { title, action: { label: 'Undo', onClick: () => void undoDatasetChange(entry.id) } } : { title: 'Not saved. The storage of this browser is full' });

  const buy = useCallback(
    (things: readonly ToBuy[]) => {
      const there = new Set((data?.shopping ?? []).filter((s) => !s.done).map((s) => shopKey(s.item)));
      const fresh = things.filter((t) => {
        const key = shopKey(t.item);
        if (!key || there.has(key)) return false;
        there.add(key);
        return true;
      });
      if (!fresh.length) return void toast({ title: 'Already on your shopping list' });
      const rows = fresh.map((t) => ({ id: newRowId('s'), done: false, item: t.item[0].toUpperCase() + t.item.slice(1), ...(t.qty ? { qty: t.qty } : {}), aisle: aisleOf(t.item) }));
      say(edit((d) => ({ ...d, shopping: [...d.shopping, ...rows] }), 'Added to the shopping list'), `Added ${fresh.length === 1 ? rows[0].item.toLowerCase() : `${fresh.length} things`} to your shopping list`);
    },
    [data, edit]
  );
  const same = (r: CookRecipe) => (data?.recipes ?? []).find((x) => (r.url ? x.sourceUrl === r.url : x.title === r.title && x.ingredients.length === r.ingredients.length));
  return {
    recipes: (data?.recipes ?? []).map((r) => ({ id: `mine-${r.id}`, title: r.title, from: 'mine' as const, ...(r.servings ? { servings: r.servings } : {}), ...(r.minutes ? { minutes: r.minutes } : {}), ...(r.sourceUrl ? { url: r.sourceUrl } : {}), ingredients: r.ingredients, steps: r.steps.map((text) => ({ text })) })),
    buy,
    isKept: (r) => Boolean(same(r)),
    keep: (r, ingredients) => {
      if (same(r)) return;
      const row = { id: newRowId('r'), title: r.title, ...(r.servings ? { servings: r.servings } : {}), ...(r.minutes ? { minutes: r.minutes } : {}), ingredients: ingredients.map(plain), steps: r.steps.map((s) => s.text), ...(r.url ? { sourceUrl: r.url } : {}), tags: [] };
      say(edit((d) => ({ ...d, recipes: [...d.recipes, row] }), 'Recipe saved'), 'Saved to your recipes');
    }
  };
};
