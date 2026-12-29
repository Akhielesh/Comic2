// New comic, wired: one start at a time, the first message once, and a start that fails keeps the whole idea.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const api = vi.hoisted(() => ({ caps: null as unknown, defaults: [] as { category: string; content: string }[] }));
vi.mock('../../chat/DictationButton', () => ({ DictationButton: () => null }));
vi.mock('../../../services/speech', () => ({ stopSpeaking: vi.fn() }));
vi.mock('../studioApi', async (real) => ({ ...(await real<object>()), fetchCaps: vi.fn(async () => api.caps), peekCaps: vi.fn(() => undefined) }));
vi.mock('../comicDefaultsCache', () => ({ fetchComicDefaults: vi.fn(async () => api.defaults), forgetComicDefaults: vi.fn() }));

import { useComicIdeaDraft } from '../comicIdeaDraft';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { StartComicScreen, friendlyCreateError, type StartComicScreenProps } from './StartComicScreen';

const KEY = 'comicstudio.new-idea.a1';
const saved = () => JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { idea: string; name: string } | null;

const Host: React.FC<Partial<StartComicScreenProps>> = (props) => {
  const draft = useComicIdeaDraft('a1');
  return <StartComicScreen accountId="a1" draft={draft} onCreate={vi.fn()} onCreated={vi.fn()} onBusy={vi.fn()} {...props} />;
};
const show = async (props: Partial<StartComicScreenProps> = {}) => {
  const view = render(
    <FormFactorProvider value={formFactorFor({ w: 1440, h: 900, coarse: false })}>
      <Host {...props} />
    </FormFactorProvider>
  );
  await act(async () => undefined);
  return view;
};
const box = () => screen.getByRole('textbox', { name: 'Your story' });
const makeButton = () => screen.getByRole('button', { name: /Make my comic|Getting your book ready/ });
const other = async (name: string) => {
  fireEvent.keyDown(screen.getByRole('button', { name: 'Other ways' }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: new RegExp(`^${name}`) }));
};

beforeEach(() => {
  sessionStorage.clear();
  api.caps = null;
  api.defaults = [];
});
afterEach(cleanup);

describe('StartComicScreen', () => {
  it('Enter and a click in the same tick make one comic, with the first message in it; then the draft is gone', async () => {
    let finish!: () => void;
    const onCreate = vi.fn(() => new Promise<void>((r) => (finish = r)));
    const onCreated = vi.fn();
    const onBusy = vi.fn();
    const view = await show({ onCreate, onCreated, onBusy });
    fireEvent.change(screen.getByRole('textbox', { name: 'Comic name' }), { target: { value: 'Night light' } });
    fireEvent.change(box(), { target: { value: 'A dragon' } });
    act(() => {
      makeButton().click();
      makeButton().click();
    });
    fireEvent.keyDown(box(), { key: 'Enter', ctrlKey: true });
    expect(onCreate).toHaveBeenCalledExactlyOnceWith('Night light', 'studio', 'A dragon', undefined, 'simple', []);
    expect(onBusy).toHaveBeenLastCalledWith(true);
    await act(async () => finish());
    expect(onCreated).toHaveBeenCalledTimes(1);
    expect(onBusy).toHaveBeenLastCalledWith(false);
    view.unmount();
    expect(saved()).toBeNull();
  });

  it('a start that fails keeps the title, the words and the picks; Try again sends the same start', async () => {
    const onCreate = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue(undefined);
    const onCreated = vi.fn();
    await show({ onCreate, onCreated });
    fireEvent.change(box(), { target: { value: 'A dragon' } });
    fireEvent.click(document.querySelector('[data-start-chip="feel"]')!);
    fireEvent.click(await screen.findByRole('radio', { name: /^Cozy/ }));
    fireEvent.click(makeButton());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent("Couldn't create your comic. Check your connection and try again. Your words are still here.");
    expect(box()).toHaveValue('A dragon');
    expect(screen.getByRole('button', { name: 'Feel: Cozy' })).toBeInTheDocument();
    expect(onCreated).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(onCreate).toHaveBeenCalledTimes(2);
    expect(onCreate.mock.calls[1]).toEqual(onCreate.mock.calls[0]);
    expect(onCreate.mock.calls[0][2]).toBe('A dragon\n\nFeel: Cozy.');
  });

  it('words changed after a failed start are the words Try again sends', async () => {
    const onCreate = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue(undefined);
    const view = await show({ onCreate });
    fireEvent.change(box(), { target: { value: 'A dragon' } });
    fireEvent.click(makeButton());
    const again = within(await screen.findByRole('alert')).getByRole('button', { name: 'Try again' });
    fireEvent.change(screen.getByRole('textbox', { name: 'Comic name' }), { target: { value: 'Night light' } });
    fireEvent.change(box(), { target: { value: 'A dragon and a firefly' } });
    fireEvent.click(again);
    await waitFor(() => expect(onCreate).toHaveBeenLastCalledWith('Night light', 'studio', 'A dragon and a firefly', undefined, 'simple', []));
    expect(onCreate).toHaveBeenCalledTimes(2);
    view.unmount();
    expect(saved()).toBeNull();
  });

  it('a failed blank start tries the blank start again, never the words', async () => {
    const onCreate = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue(undefined);
    await show({ onCreate });
    fireEvent.change(box(), { target: { value: 'A dragon' } });
    await other('Blank pages');
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(2));
    expect(onCreate).toHaveBeenLastCalledWith('', 'studio');
  });

  it('the other ways start with no first message, and leave the words for next time', async () => {
    const onCreate = vi.fn();
    const view = await show({ onCreate });
    fireEvent.change(box(), { target: { value: 'A dragon' } });
    await other('Blank pages');
    await waitFor(() => expect(onCreate).toHaveBeenLastCalledWith('', 'studio'));
    await other('From my drawings');
    await waitFor(() => expect(onCreate).toHaveBeenLastCalledWith('', 'studio', undefined, undefined, 'handmade'));
    await other('Classic editor');
    await waitFor(() => expect(onCreate).toHaveBeenLastCalledWith('', 'classic'));
    expect(onCreate).toHaveBeenCalledTimes(3);
    view.unmount();
    expect(saved()?.idea).toBe('A dragon');
  });

  it('what the person saved for their next comics fills the chips; a young creator is never offered it', async () => {
    api.defaults = [
      { category: 'creator', content: 'Comic format: Webtoon · 9:16 pages' },
      { category: 'creator', content: 'Comic look: Noir ink (preset noir-ink)' }
    ];
    await show();
    expect(await screen.findByRole('button', { name: 'Format: Webtoon, your usual' })).toBeInTheDocument();
    cleanup();
    api.caps = { youngCreator: true };
    await show();
    expect(screen.getByRole('button', { name: 'Format: You decide' })).toBeInTheDocument();
    expect(document.querySelector('[data-saved-defaults]')).toBeNull();
  });

  it('shows, and makes a comic, with no account id (the page before the account is known)', async () => {
    const onCreate = vi.fn();
    await show({ accountId: undefined, onCreate });
    expect(screen.getByRole('button', { name: 'Format: You decide' })).toBeInTheDocument();
    fireEvent.change(box(), { target: { value: 'A dragon' } });
    fireEvent.click(makeButton());
    await waitFor(() => expect(onCreate).toHaveBeenCalledExactlyOnceWith('', 'studio', 'A dragon', undefined, 'simple', []));
  });

  it('a studio error keeps its own words; anything else gets ours', () => {
    expect(friendlyCreateError({ kind: 'limit', message: ' You have 100 comics. ' })).toBe('You have 100 comics.');
    expect(friendlyCreateError({ kind: 'server', message: 'TypeError: x is undefined' })).toMatch(/^Couldn't create your comic/);
    expect(friendlyCreateError(new Error('boom'))).toBe("Couldn't create your comic. Check your connection and try again.");
  });
});
