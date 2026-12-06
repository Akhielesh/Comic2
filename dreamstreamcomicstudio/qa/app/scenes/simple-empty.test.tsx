// The `simple-empty` QA scene (KID-3): one <main>; the real ConversationPane's empty studio shows the picture starters
// (a tap sends the premise, recorded), and the calmer composer has the mic first and no Quality or Format chip, for
// both the simple voice and a young creator. Nothing reaches the network.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';

vi.mock('../../../hooks/useDictation', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../hooks/useDictation')>()), voiceInputSupported: () => false }));

import { clearQaOps } from '../../../components/comicstudio/testing/qaController';
import { resetToastsForTests } from '../../../components/ds/Toast';
import { STORY_SEEDS } from '../../../components/comicstudio/start/StorySeeds';
import scene, { SIMPLE_EMPTY_WHO, simpleEmptySceneDoc } from './simple-empty';

const at = (search: string) => window.history.replaceState(null, '', `/qa/comic-qa.html?surface=app&scene=simple-empty${search}`);
const ops = () => ((window as unknown as { __qaOps?: { kind: string; payload: unknown }[] }).__qaOps ?? []);

afterEach(() => {
  act(() => resetToastsForTests());
  cleanup();
  clearQaOps();
  localStorage.clear();
  at('');
});

describe('simple-empty QA scene', () => {
  it.each(SIMPLE_EMPTY_WHO)('%s: the picture starters, a tap sends the premise, and no Quality or Format chip', (who) => {
    at(who === 'young' ? '&who=young' : '');
    render(<scene.Scene />);
    expect(scene.id).toBe('simple-empty');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    const group = screen.getByRole('group', { name: 'Picture starters' });
    expect(within(group).getAllByRole('button')).toHaveLength(3);
    expect(screen.queryByRole('group', { name: 'Starter ideas' })).toBeNull();
    const strip = screen.queryByRole('toolbar', { name: 'Comic options' });
    const chips = strip ? within(strip).queryAllByRole('button').map((b) => b.getAttribute('aria-label') || b.textContent || '') : [];
    expect(chips.some((n) => /^Quality|^Format/.test(n))).toBe(false);
    fireEvent.click(within(group).getByRole('button', { name: 'The smallest rescuer' }));
    expect(ops().some((o) => o.kind === 'send' && JSON.stringify(o.payload).includes(STORY_SEEDS[0].text))).toBe(true);
  });

  it('right to left, the page and its starters run right to left', () => {
    at('&dir=rtl');
    render(<scene.Scene />);
    expect(screen.getByRole('main')).toHaveAttribute('dir', 'rtl');
    expect(screen.getByRole('group', { name: 'Picture starters' }).closest('[dir="rtl"]')).not.toBeNull();
  });

  it('the simple comic is set to Simple; a young creator’s voice comes from the account', () => {
    expect(simpleEmptySceneDoc('simple').settings.voice).toBe('simple');
    expect(simpleEmptySceneDoc('young').conversation).toEqual([]);
  });
});
