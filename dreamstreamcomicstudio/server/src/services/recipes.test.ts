// @vitest-environment node
// A person's saved recipes when the database does not answer: that is said, never told as "you have none".
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ answer: { data: null as unknown, error: null as { message: string } | null } }));
vi.mock('./supabase.js', () => ({
  getSupabaseAdmin: () => ({
    from: () => {
      const query: Record<string, unknown> = { then: (done: (a: unknown) => unknown) => Promise.resolve(db.answer).then(done) };
      for (const step of ['select', 'eq', 'order', 'limit', 'maybeSingle', 'upsert', 'delete']) query[step] = () => query;
      return query;
    }
  })
}));

import { deleteRecipe, getRecipe, listRecipes, saveRecipe } from './recipes.js';

const recipe = { title: 'Weekend', prompt: 'Plan it.' };
const row = { id: 'r1', slug: 'weekend', recipe, is_public: false, updated_at: '2026-12-01T00:00:00Z' };

beforeEach(() => {
  db.answer = { data: null, error: null };
});

describe('saved recipes', () => {
  it('a database that does not answer is an error with a next step', async () => {
    db.answer = { data: null, error: { message: 'connection to 10.0.0.5 refused' } };
    for (const ask of [() => listRecipes('u'), () => getRecipe('u', 'weekend'), () => saveRecipe('u', recipe), () => deleteRecipe('u', 'weekend')]) {
      await expect(ask()).rejects.toMatchObject({ status: 503, publicMessage: 'Your saved recipes cannot be reached right now. Try again in a moment.' });
    }
  });

  it('none, one that is not there and one that is there are answers', async () => {
    db.answer = { data: [], error: null };
    expect(await listRecipes('u')).toEqual([]);
    expect(await deleteRecipe('u', 'weekend')).toBe(false);
    db.answer = { data: null, error: null };
    expect(await getRecipe('u', 'weekend')).toBeNull();
    db.answer = { data: row, error: null };
    expect(await getRecipe('u', 'weekend')).toMatchObject({ slug: 'weekend', title: 'Weekend' });
    expect(await saveRecipe('u', { title: 'No words' })).toBeNull();
  });
});
