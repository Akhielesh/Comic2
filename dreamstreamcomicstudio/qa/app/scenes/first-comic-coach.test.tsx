// The `first-comic-coach` QA scene (fn-coach): one <main>; the line at every step; a phone frame whose tips take that line
// and move on with Got it; one tip at 320 px (`?tip=` picks it); the Studio guide. Nothing reaches the network.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import scene from './first-comic-coach';
import { COACH_SENTENCES } from '../../../components/comicstudio/guide/guideModel';

const at = (search: string) => window.history.replaceState(null, '', `/qa/comic-qa.html?surface=app&scene=first-comic-coach${search}`);
const frame = (id: string) => document.querySelector(`[data-coach-frame="${id}"]`) as HTMLElement;

afterEach(() => {
  cleanup();
  at('');
});

describe('first-comic-coach QA scene', () => {
  it('one <main>, every step’s sentence with Skip, a phone’s tips and the guide; nothing reaches the network', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    at('');
    render(<scene.Scene />);
    expect(scene.id).toBe('first-comic-coach');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    const steps = frame('steps');
    for (const sentence of Object.values(COACH_SENTENCES)) expect(within(steps).getByText(sentence)).toBeInTheDocument();
    expect(within(steps).getAllByRole('button', { name: 'Skip the first-comic coach' })).toHaveLength(Object.keys(COACH_SENTENCES).length);
    const phone = frame('phone');
    const tip = within(phone).getByRole('group', { name: 'Tip' });
    // The balloon and panel tips are the page editor's (they show in its own hint slot): the row starts at Read.
    expect(tip).toHaveAttribute('data-coach-tip', 'first_read');
    expect(within(phone).queryByRole('button', { name: 'Skip the first-comic coach' })).toBeNull();
    fireEvent.click(within(phone).getByRole('button', { name: 'Got it' }));
    expect(within(phone).getByRole('group', { name: 'Tip' })).toHaveAttribute('data-coach-tip', 'first_publish');
    expect(within(frame('guide')).getAllByRole('button').filter((b) => b.hasAttribute('data-guide-stage'))).toHaveLength(5);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('at 320 px one tip takes the line (`?tip=` picks it), and Got it brings the sentence back', () => {
    at('&tip=first_read');
    render(<scene.Scene />);
    const narrow = frame('narrow');
    expect(within(narrow).getByRole('group', { name: 'Tip' })).toHaveAttribute('data-coach-tip', 'first_read');
    fireEvent.click(within(narrow).getByRole('button', { name: 'Got it' }));
    expect(within(narrow).queryByRole('group', { name: 'Tip' })).toBeNull();
    expect(within(narrow).getByText(COACH_SENTENCES.publish)).toBeInTheDocument();
  });
});
