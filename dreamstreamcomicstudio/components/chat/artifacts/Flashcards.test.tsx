// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FlashcardsArtifact } from '../../../apiTypes';
import { deckIdFor, loadProgress, saveProgress } from '../../../services/studyProgress';
import { Flashcards } from './Flashcards';
import { DensityProvider } from './kit';

const deck: FlashcardsArtifact = { title: 'Verbs', cards: [{ front: 'ser', back: 'to be', note: 'Soy de Lima.' }, { front: 'ir', back: 'to go' }] };
const id = deckIdFor(deck.cards, deck.title);
const show = (data: FlashcardsArtifact, compact = false) => render(<DensityProvider value={compact ? 'compact' : 'detailed'}><Flashcards data={data} /></DensityProvider>);
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Flashcards', () => {
  it('shows nothing without cards', () => {
    expect(show({ cards: [] }).container.textContent).toBe('');
  });

  it('the glance is the card itself: turned, marked and on to the next', () => {
    show(deck, true);
    expect(screen.getByText('ser')).toBeTruthy();
    expect(screen.queryByText('to be')).toBeNull();
    press('Show the answer');
    expect(screen.getByText('to be')).toBeTruthy();
    press('Good, tomorrow');
    expect(screen.getByText('ir')).toBeTruthy();
    expect(loadProgress(id)).toMatchObject({ known: [0], review: [], cards: { 0: { every: 1, seen: 1 } } });
  });

  it('when everything is put away it says when the next one comes back, and lets one go on', () => {
    show(deck, true);
    press('Show the answer');
    press('Good, tomorrow');
    press('Show the answer');
    press('Good, tomorrow');
    expect(screen.getByText('Done for today. 2 cards come back tomorrow.')).toBeTruthy();
    press('Go on anyway');
    expect(screen.getByRole('button', { name: 'Show the answer' })).toBeTruthy();
  });

  it('listens to the keyboard: space turns, 1 to 4 mark', () => {
    show(deck);
    const card = screen.getByText('ser');
    fireEvent.keyDown(card, { key: '3' });
    expect(loadProgress(id)).toBeNull();
    fireEvent.keyDown(card, { key: ' ' });
    fireEvent.keyDown(screen.getByText('to be'), { key: '1' });
    expect(loadProgress(id)).toMatchObject({ known: [], review: [0], cards: { 0: { every: 0, missed: 1 } } });
  });

  it('checks a typed answer and points at how to mark it', () => {
    show(deck);
    press('Type the answers');
    fireEvent.change(screen.getByRole('textbox', { name: 'Your answer' }), { target: { value: 'to go' } });
    press('Check');
    expect(screen.getByRole('status').textContent).toBe('Not this time. You wrote “to go”.');
    expect(screen.getByRole('button', { name: 'Again, in 10 min' }).hasAttribute('data-deck-next')).toBe(true);
  });

  it('asks from the back, and keeps that memory apart', () => {
    show(deck);
    fireEvent.click(screen.getByRole('radio', { name: 'Back first' }));
    expect(screen.getByText('to be')).toBeTruthy();
    press('Show the answer');
    press('Easy, in 4 days');
    expect(Object.keys(loadProgress(id)!.cards!)).toEqual(['0b']);
  });

  it('forgets on request, and takes that back', () => {
    saveProgress(id, { known: [0], review: [], updatedAt: Date.now() });
    show(deck);
    press('Every card and when it comes back');
    expect(screen.getAllByText('tomorrow').length).toBe(1);
    press('Forget my progress');
    expect(loadProgress(id)?.known).toEqual([]);
    press('Put my progress back');
    expect(loadProgress(id)?.known).toEqual([0]);
  });
});
