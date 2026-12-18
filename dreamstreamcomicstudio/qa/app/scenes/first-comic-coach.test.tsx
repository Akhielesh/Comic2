// The `first-comic-coach` QA scene (fn-coach): one <main>; the trail line at every step; a phone frame whose tip docks
// in the coach's row and moves on with Got it; the Read tip pointing at its control from 768 px (`?tip=` picks Share);
// the Studio guide. Nothing reaches the network.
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
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 });
});

describe('first-comic-coach QA scene', () => {
  it('one <main>, every step’s sentence with Skip, the docked tip on a phone and the guide; nothing reaches the network', () => {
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
    expect(tip).toHaveAttribute('data-coach-placement', 'inline');
    expect(tip).toHaveAttribute('data-coach-tip', 'first_page');
    fireEvent.click(within(phone).getByRole('button', { name: 'Got it' }));
    // The balloon tip is the page editor's (it shows in the editor's own hint slot), so the row moves on to Read.
    expect(within(phone).getByRole('group', { name: 'Tip' })).toHaveAttribute('data-coach-tip', 'first_read');
    expect(within(frame('guide')).getAllByRole('button').filter((b) => b.hasAttribute('data-guide-stage'))).toHaveLength(5);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('the Read tip points at its control from 768 px; ?tip=first_publish picks Share', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 });
    at('&tip=first_publish');
    render(<scene.Scene />);
    const tips = Array.from(document.querySelectorAll('[data-coach-tip="first_publish"]'));
    expect(tips).toHaveLength(1);
    // jsdom lays nothing out (every box is 0 × 0), so the control reads as hidden and the tip docks; the layout smoke
    // measures the real placement in a browser.
    expect(tips[0]).toHaveAttribute('data-coach-placement', 'inline');
    expect(frame('anchored')).toContainElement(tips[0] as HTMLElement);
  });
});
