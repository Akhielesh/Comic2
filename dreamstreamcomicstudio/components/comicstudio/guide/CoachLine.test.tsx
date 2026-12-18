// The first-comic coach on screen (docs/features/first-comic-coach.md): the trail line with Skip, and a tip docked in the
// row on a phone at 360 or pointing at its control at 1024, dismissed by Got it, its close mark or Esc.

import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CoachLine } from './CoachLine';

const setViewport = (width: number, height: number) => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: height });
};

const rect = (top: number, left: number, width: number, height: number) =>
  ({ top, left, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

describe('CoachLine', () => {
  beforeEach(() => setViewport(1024, 768));
  afterEach(() => document.body.querySelectorAll('[data-test-anchor]').forEach((n) => n.remove()));

  it('shows one sentence and Skip; Skip turns the coach off', () => {
    const onSkip = vi.fn();
    render(<CoachLine step="plan" sentence="Read your plan. Nothing is drawn yet." tip={null} voice="balanced" phone={false} onSkip={onSkip} onDismissTip={() => undefined} />);
    const line = screen.getByRole('region', { name: 'First-comic coach' });
    expect(within(line).getByText('Read your plan. Nothing is drawn yet.')).toBeInTheDocument();
    const skip = within(line).getByRole('button', { name: 'Skip the first-comic coach' });
    // On touch, Skip is a whole 44 × 44 px target: the short word alone is narrower than a fingertip.
    expect(skip.className).toContain('coarse:h-11');
    expect(skip.className).toContain('coarse:min-w-11');
    fireEvent.click(skip);
    expect(onSkip).toHaveBeenCalledTimes(1);
    // It hides while the keyboard is up, like the stage strip.
    expect(line.className).toContain('[html.kb-open_&]:hidden');
  });

  it('renders nothing without a sentence (not a first comic, skipped, or published)', () => {
    const { container } = render(<CoachLine step={null} sentence={null} tip="first_page" voice="balanced" phone={false} onSkip={() => undefined} onDismissTip={() => undefined} />);
    expect(container).toBeEmptyDOMElement();
    expect(document.querySelector('[data-coach-tip]')).toBeNull();
  });

  it('docks the tip in its own row on a phone at 360, even when its control is on screen', () => {
    setViewport(360, 740);
    const read = document.createElement('button');
    read.setAttribute('data-action', 'read');
    read.setAttribute('data-test-anchor', '');
    read.getBoundingClientRect = () => rect(4, 300, 44, 44);
    document.body.appendChild(read);
    render(<CoachLine step="publish" sentence="Read it through." tip="first_read" voice="balanced" phone onSkip={() => undefined} onDismissTip={() => undefined} />);
    const tip = screen.getByRole('group', { name: 'Tip' });
    expect(tip).toHaveAttribute('data-coach-placement', 'inline');
    expect(screen.getByRole('region', { name: 'First-comic coach' })).toContainElement(tip);
    expect(tip).toHaveTextContent('Read shows your comic the way readers will see it.');
    // The row's own live region says it (a live region added with its words is not read out).
    const live = screen.getByRole('region', { name: 'First-comic coach' }).querySelector('[aria-live="polite"]');
    expect(live).toHaveTextContent('Tip: Read shows your comic the way readers will see it.');
  });

  it('moves back into the row when its control goes (the board shown again hides the header’s Read)', () => {
    const read = document.createElement('button');
    read.setAttribute('data-action', 'read');
    read.setAttribute('data-test-anchor', '');
    read.getBoundingClientRect = () => rect(12, 900, 64, 32);
    document.body.appendChild(read);
    const props = { step: 'publish' as const, sentence: 'Read it through.', tip: 'first_read' as const, voice: 'balanced' as const, phone: false, onSkip: () => undefined, onDismissTip: () => undefined };
    const { rerender } = render(<CoachLine {...props} />);
    expect(screen.getByRole('group', { name: 'Tip' })).toHaveAttribute('data-coach-placement', 'anchored');
    read.remove();
    rerender(<CoachLine {...props} />);
    expect(screen.getByRole('group', { name: 'Tip' })).toHaveAttribute('data-coach-placement', 'inline');
  });

  it('points at its control at 1024: fixed below the Read button, end edges aligned, outside the coach row', () => {
    const read = document.createElement('button');
    read.setAttribute('data-action', 'read');
    read.setAttribute('data-test-anchor', '');
    read.getBoundingClientRect = () => rect(12, 900, 64, 32);
    document.body.appendChild(read);
    render(<CoachLine step="publish" sentence="Read it through." tip="first_read" voice="balanced" phone={false} reducedMotion onSkip={() => undefined} onDismissTip={() => undefined} />);
    const tip = screen.getByRole('group', { name: 'Tip' });
    expect(tip).toHaveAttribute('data-coach-placement', 'anchored');
    expect(tip.style.top).toBe('52px');
    expect(tip.style.left).toBe('644px');
    expect(screen.getByRole('region', { name: 'First-comic coach' })).not.toContainElement(tip);
    expect(tip.querySelector('[data-coach-arrow="below"]')).not.toBeNull();
    // Reduced motion: no rise.
    expect(tip.className).not.toContain('ds-rise-in');
  });

  it('docks a tip with no control (the first page) at 1024 too', () => {
    render(<CoachLine step="fix" sentence="Tap a panel to fix just that part." tip="first_page" voice="balanced" phone={false} onSkip={() => undefined} onDismissTip={() => undefined} />);
    expect(screen.getByRole('group', { name: 'Tip' })).toHaveAttribute('data-coach-placement', 'inline');
  });

  it('Got it, the close mark and Esc each dismiss it for good; focus that was in it goes to Skip', () => {
    const onDismissTip = vi.fn();
    const { rerender } = render(<CoachLine step="fix" sentence="Tap a panel." tip="first_page" voice="balanced" phone onSkip={() => undefined} onDismissTip={onDismissTip} />);
    const gotIt = screen.getByRole('button', { name: 'Got it' });
    gotIt.focus();
    fireEvent.click(gotIt);
    expect(onDismissTip).toHaveBeenLastCalledWith('first_page');
    expect(screen.getByRole('button', { name: 'Skip the first-comic coach' })).toHaveFocus();
    rerender(<CoachLine step="fix" sentence="Tap a panel." tip="first_balloon" voice="balanced" phone onSkip={() => undefined} onDismissTip={onDismissTip} />);
    fireEvent.click(screen.getByRole('button', { name: 'Close tip' }));
    expect(onDismissTip).toHaveBeenLastCalledWith('first_balloon');
    rerender(<CoachLine step="fix" sentence="Tap a panel." tip="first_read" voice="balanced" phone onSkip={() => undefined} onDismissTip={onDismissTip} />);
    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });
    expect(onDismissTip).toHaveBeenLastCalledWith('first_read');
  });

  it('leaves Esc to an open sheet, dialog or menu that has the keyboard', () => {
    const onDismissTip = vi.fn();
    const sheet = document.createElement('div');
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('data-test-anchor', '');
    const field = document.createElement('input');
    sheet.appendChild(field);
    document.body.appendChild(sheet);
    render(<CoachLine step="fix" sentence="Tap a panel." tip="first_page" voice="balanced" phone onSkip={() => undefined} onDismissTip={onDismissTip} />);
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(onDismissTip).not.toHaveBeenCalled();
  });

  it('words a young creator’s tip in everyday words', () => {
    render(<CoachLine step="fix" sentence="Tap a picture to fix just that part." tip="first_page" voice="young" phone onSkip={() => undefined} onDismissTip={() => undefined} />);
    expect(screen.getByRole('group', { name: 'Tip' })).toHaveTextContent('Fixing a picture draws only that picture again. The rest of the page stays as it is.');
  });

  it('never takes the Esc that only cancels an input method’s composition (Japanese, Chinese, Korean)', () => {
    const onDismissTip = vi.fn();
    render(<CoachLine step="fix" sentence="Tap a panel." tip="first_page" voice="balanced" phone onSkip={() => undefined} onDismissTip={onDismissTip} />);
    act(() => {
      fireEvent.keyDown(document, { key: 'Escape', isComposing: true });
      fireEvent.keyDown(document, { key: 'Escape', keyCode: 229 });
    });
    expect(onDismissTip).not.toHaveBeenCalled();
    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });
    expect(onDismissTip).toHaveBeenCalledWith('first_page');
  });

  it('sits on the chrome layer beside its control (under every sheet, dialog and the page editor) and hides with the keyboard', () => {
    const share = document.createElement('button');
    share.setAttribute('data-coach-anchor', 'share');
    share.setAttribute('data-test-anchor', '');
    share.getBoundingClientRect = () => rect(12, 940, 40, 32);
    document.body.appendChild(share);
    render(<CoachLine step="publish" sentence="Read it through." tip="first_publish" voice="balanced" phone={false} onSkip={() => undefined} onDismissTip={() => undefined} />);
    const tip = screen.getByRole('group', { name: 'Tip' });
    expect(tip).toHaveAttribute('data-coach-placement', 'anchored');
    expect(tip.className).toContain('z-[var(--ds-z-chrome)]');
    expect(tip.className).not.toContain('z-[var(--ds-z-popover)]');
    expect(tip.className).toContain('[html.kb-open_&]:hidden');
  });

  it('is done once the person uses the control it points at (Share opens its sheet with no tip over it)', () => {
    const onDismissTip = vi.fn();
    const share = document.createElement('button');
    share.setAttribute('data-coach-anchor', 'share');
    share.setAttribute('data-test-anchor', '');
    share.innerHTML = '<svg></svg>';
    share.getBoundingClientRect = () => rect(12, 940, 40, 32);
    document.body.appendChild(share);
    render(<CoachLine step="publish" sentence="Read it through." tip="first_publish" voice="balanced" phone={false} onSkip={() => undefined} onDismissTip={onDismissTip} />);
    fireEvent.click(share.querySelector('svg')!);
    expect(onDismissTip).toHaveBeenCalledWith('first_publish');
  });

  it('on a short screen (a phone on its side) takes the row’s one line instead of a card under it', () => {
    setViewport(568, 320);
    const onDismissTip = vi.fn();
    render(<CoachLine step="fix" sentence="Tap a panel to fix just that part." tip="first_page" voice="balanced" phone short onSkip={() => undefined} onDismissTip={onDismissTip} />);
    const line = screen.getByRole('region', { name: 'First-comic coach' });
    const tip = within(line).getByRole('group', { name: 'Tip' });
    expect(tip).toHaveAttribute('data-coach-slim');
    // One row: the tip, its Got it and Skip side by side; no card, no close mark, the sentence waits for the tip to go.
    expect(line.querySelector('[data-coach-sentence]')).toBeNull();
    expect(within(line).queryByRole('button', { name: 'Close tip' })).toBeNull();
    expect(tip.parentElement).toBe(within(line).getByRole('button', { name: 'Skip the first-comic coach' }).parentElement);
    fireEvent.click(within(tip).getByRole('button', { name: 'Got it' }));
    expect(onDismissTip).toHaveBeenCalledWith('first_page');
  });
});
