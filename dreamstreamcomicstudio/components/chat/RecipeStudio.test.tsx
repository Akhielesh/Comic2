// @vitest-environment jsdom
// The Recipes page: words a person knows, a delete that has a name and asks first, and nothing that fails in silence.
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { StoredRecipe } from '../../services/recipes';

const mine: StoredRecipe = {
  slug: 'weekend', title: 'Weekend planner', description: 'Two easy days.', instructions: 'Plan {{ travel_place }}.',
  parameters: [
    { key: 'travel_place', input_type: 'string', requirement: 'required', description: 'Where to go.' },
    { key: 'style', input_type: 'select', requirement: 'optional', options: ['slow', 'busy'] }
  ]
};
const api = vi.hoisted(() => ({ listRecipes: vi.fn(), saveRecipe: vi.fn(), deleteRecipe: vi.fn(), runRecipe: vi.fn() }));
vi.mock('../../services/recipes', () => api);
vi.mock('./artifacts/RecipeCard', () => ({ RecipeCard: ({ data }: { data: { title: string } }) => <p>{data.title}</p> }));
vi.mock('./ChatMessageView', () => ({ ChatMessageView: () => null }));

import { RecipeStudio } from './RecipeStudio';

const open = async () => {
  render(<RecipeStudio />);
  await screen.findByText('Weekend planner');
};
const words = () => document.body.textContent ?? '';
const DEVELOPER_WORDS = /parameter|workflow|swarm|multi-agent|run_recipe|save_recipe|travel_place|user_prompt|\bstring\b|boolean/i;

beforeEach(() => {
  vi.clearAllMocks();
  api.listRecipes.mockResolvedValue({ builtins: [], custom: [mine] });
  api.deleteRecipe.mockResolvedValue({ deleted: true });
});
afterEach(() => cleanup());

it('deleting asks first, says which one, and then takes it off the page', async () => {
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Delete Weekend planner' }));
  const ask = screen.getByRole('alertdialog', { name: 'Delete “Weekend planner”?' });
  expect(api.deleteRecipe).not.toHaveBeenCalled();
  fireEvent.click(within(ask).getByRole('button', { name: 'Keep it' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(api.deleteRecipe).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Delete Weekend planner' }));
  fireEvent.click(screen.getByRole('button', { name: 'Delete recipe' }));
  await waitFor(() => expect(screen.queryByText('Weekend planner')).toBeNull());
  expect(api.deleteRecipe.mock.calls).toEqual([['weekend']]);
  await waitFor(() => expect(screen.getByRole('button', { name: 'New recipe' })).toHaveFocus());
});

it('a delete that fails says so where it was asked, and can be tried again', async () => {
  api.deleteRecipe.mockRejectedValueOnce(new Error('relation "recipes" does not exist'));
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Delete Weekend planner' }));
  fireEvent.click(screen.getByRole('button', { name: 'Delete recipe' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('It could not be deleted, so it is still here. Try again.');
  fireEvent.click(screen.getByRole('button', { name: 'Delete recipe' }));
  await waitFor(() => expect(screen.queryByText('Weekend planner')).toBeNull());
});

it('a save that fails says so and keeps what was written', async () => {
  api.saveRecipe.mockRejectedValue(new Error('500'));
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'What it does' }), { target: { value: 'Two slow days.' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save recipe' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Everything you wrote is still here: try again.');
  expect(screen.getByRole('textbox', { name: 'What it does' })).toHaveValue('Two slow days.');
});

it('recipes that could not be read are not told as none, and can be asked for again', async () => {
  api.listRecipes.mockResolvedValueOnce({ builtins: [], custom: [], customFailed: true });
  render(<RecipeStudio />);
  const again = await screen.findByRole('button', { name: 'Try again' });
  expect(words()).toContain('Your recipes could not be loaded.');
  expect(words()).not.toMatch(/No saved recipes yet|Your recipes \(0\)/);
  fireEvent.click(again);
  await screen.findByText('Weekend planner');
  expect(words()).not.toContain('could not be loaded');
});

it('every page of it reads in plain words, and every box has a name', async () => {
  await open();
  expect(words()).not.toMatch(DEVELOPER_WORDS);

  fireEvent.click(screen.getByRole('button', { name: 'Run' }));
  expect(words()).not.toMatch(DEVELOPER_WORDS);
  expect(screen.getByRole('button', { name: 'Run recipe' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Run recipe' })).toHaveAccessibleDescription('Still to fill in: Travel place.');
  // Nothing was chosen, so no choice is shown as chosen.
  expect(screen.getByRole('combobox', { name: /^Style/ })).toHaveDisplayValue('No preference');
  fireEvent.change(screen.getByRole('textbox', { name: /^Travel place/ }), { target: { value: 'Porto' } });
  expect(screen.getByRole('button', { name: 'Run recipe' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'All recipes' }));

  fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
  // The one mark a recipe needs is shown exactly as it is written.
  expect(words().replaceAll('{{ travel_place }}', '')).not.toMatch(DEVELOPER_WORDS);
  for (const control of [...screen.getAllByRole('textbox'), ...screen.getAllByRole('combobox'), ...screen.getAllByRole('button')]) expect(control).toHaveAccessibleName();
  fireEvent.click(screen.getByRole('button', { name: 'Remove Style' }));
  expect(screen.queryByRole('group', { name: 'Style' })).toBeNull();
});
