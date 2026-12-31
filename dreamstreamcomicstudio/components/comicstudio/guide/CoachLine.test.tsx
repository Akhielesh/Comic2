// The first-comic coach on screen (docs/features/first-comic-coach.md): one line that says one thing, the sentence with Skip
// or the tip that is due with Got it. No card, no close mark, nothing over the work.

import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CoachLine, type CoachLineProps } from './CoachLine';

const none = () => undefined;
const publish: CoachLineProps = { step: 'publish', sentence: 'Read it through, then share it.', tip: null, voice: 'balanced', onSkip: none, onDismissTip: none };
const line = () => screen.getByRole('region', { name: 'First-comic coach' });

describe('CoachLine', () => {
  afterEach(() => document.body.querySelectorAll('[data-test-anchor]').forEach((n) => n.remove()));

  it('shows one sentence and Skip; Skip turns the coach off', () => {
    const onSkip = vi.fn();
    render(<CoachLine {...publish} step="plan" sentence="Read your plan. Nothing is drawn yet." onSkip={onSkip} />);
    expect(within(line()).getByText('Read your plan. Nothing is drawn yet.')).toBeInTheDocument();
    const skip = within(line()).getByRole('button', { name: 'Skip the first-comic coach' });
    // On touch, Skip is a whole 44 × 44 px target: the short word alone is narrower than a fingertip.
    expect(skip.className).toContain('coarse:h-11');
    expect(skip.className).toContain('coarse:min-w-11');
    fireEvent.click(skip);
    expect(onSkip).toHaveBeenCalledTimes(1);
    // It hides while the keyboard is up, like the stage strip.
    expect(line().className).toContain('[html.kb-open_&]:hidden');
  });

  it('renders nothing without a sentence (not a first comic, skipped, or published)', () => {
    const { container } = render(<CoachLine {...publish} step={null} sentence={null} tip="first_read" />);
    expect(container).toBeEmptyDOMElement();
    expect(document.querySelector('[data-coach-tip]')).toBeNull();
  });

  it('a tip takes the whole line: its words and Got it, no sentence, no Skip, no close mark, no arrow, nothing beside its control', () => {
    // The control it is about is on screen: the tip still stays in its line.
    const read = document.createElement('button');
    read.setAttribute('data-action', 'read');
    read.setAttribute('data-test-anchor', '');
    read.getBoundingClientRect = () => ({ top: 12, left: 900, width: 64, height: 32, right: 964, bottom: 44, x: 900, y: 12, toJSON: () => ({}) }) as DOMRect;
    document.body.appendChild(read);
    render(<CoachLine {...publish} tip="first_read" />);
    const tip = screen.getByRole('group', { name: 'Tip' });
    expect(line()).toContainElement(tip);
    expect(tip).toHaveTextContent('Tip · Read shows your comic the way readers will see it.');
    expect(within(line()).getAllByRole('button').map((b) => b.textContent)).toEqual(['Got it']);
    expect(line().querySelector('[data-coach-sentence]')).toBeNull();
    // In flow, one row, and no words cut: it wraps on a narrow phone.
    expect(tip.className).not.toMatch(/fixed|absolute|shadow|line-clamp|truncate/);
    expect(tip.querySelector('p')!.className).not.toMatch(/line-clamp|truncate/);
    // The row's own live region says it (a live region added with its words is not read out).
    expect(line().querySelector('[aria-live="polite"]')).toHaveTextContent('Tip: Read shows your comic the way readers will see it.');
  });

  it('Got it and Esc each dismiss it for good; focus that was on Got it goes to the button that takes its place', () => {
    const onDismissTip = vi.fn();
    const { rerender } = render(<CoachLine {...publish} tip="first_read" onDismissTip={onDismissTip} />);
    const gotIt = screen.getByRole('button', { name: 'Got it' });
    gotIt.focus();
    fireEvent.click(gotIt);
    expect(onDismissTip).toHaveBeenLastCalledWith('first_read');
    // The next tip comes: its Got it.
    rerender(<CoachLine {...publish} tip="first_publish" onDismissTip={onDismissTip} />);
    expect(screen.getByRole('button', { name: 'Got it' })).toHaveFocus();
    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });
    expect(onDismissTip).toHaveBeenLastCalledWith('first_publish');
    // No tip left: the sentence is back, and Skip has the focus.
    rerender(<CoachLine {...publish} onDismissTip={onDismissTip} />);
    expect(line().querySelector('[data-coach-sentence]')).toHaveTextContent('Read it through, then share it.');
    expect(screen.getByRole('button', { name: 'Skip the first-comic coach' })).toHaveFocus();
  });

  it('a tip that comes or goes never takes focus from the person’s work', () => {
    const field = document.createElement('input');
    field.setAttribute('data-test-anchor', '');
    document.body.appendChild(field);
    const { rerender } = render(<CoachLine {...publish} />);
    field.focus();
    rerender(<CoachLine {...publish} tip="first_read" />);
    expect(field).toHaveFocus();
    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });
    rerender(<CoachLine {...publish} />);
    expect(field).toHaveFocus();
  });

  it('leaves Esc to an open sheet, dialog or menu that has the keyboard', () => {
    const onDismissTip = vi.fn();
    const sheet = document.createElement('div');
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('data-test-anchor', '');
    const field = document.createElement('input');
    sheet.appendChild(field);
    document.body.appendChild(sheet);
    render(<CoachLine {...publish} tip="first_read" onDismissTip={onDismissTip} />);
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(onDismissTip).not.toHaveBeenCalled();
  });

  it('never takes the Esc that only cancels an input method’s composition (Japanese, Chinese, Korean)', () => {
    const onDismissTip = vi.fn();
    render(<CoachLine {...publish} tip="first_read" onDismissTip={onDismissTip} />);
    act(() => {
      fireEvent.keyDown(document, { key: 'Escape', isComposing: true });
      fireEvent.keyDown(document, { key: 'Escape', keyCode: 229 });
    });
    expect(onDismissTip).not.toHaveBeenCalled();
    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });
    expect(onDismissTip).toHaveBeenCalledWith('first_read');
  });

  it('rises in, and stands still with reduced motion', () => {
    const { rerender } = render(<CoachLine {...publish} tip="first_read" />);
    expect(screen.getByRole('group', { name: 'Tip' }).className).toContain('ds-rise-in');
    rerender(<CoachLine {...publish} tip="first_read" reducedMotion />);
    expect(screen.getByRole('group', { name: 'Tip' }).className).not.toContain('ds-rise-in');
  });
});
