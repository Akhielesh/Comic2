// @vitest-environment jsdom
// Where the server's remarks about an answer stand: what to know first above it, "not finished" at its end with the way
// on, and what the model got past only as a broken bar in the line above (turnNotes.ts decides, tests there).
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatTurn } from '../../services/chatStorage';
import { ChatMessageView } from './ChatMessageView';

afterEach(cleanup);

const answer = (more: Partial<ChatTurn>): ChatTurn => ({ id: 't', role: 'assistant', content: 'The tide turns at noon.', createdAt: 1, ...more });
const show = (turn: ChatTurn, props: Partial<React.ComponentProps<typeof ChatMessageView>> = {}) =>
  render(<ChatMessageView turn={turn} isLast onBranch={() => {}} {...props} />);
const before = (a: Element, b: Element): boolean => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

const LOST = { tool: 'tides', level: 'warn' as const, message: 'One tide table did not load.' };
const STEPS = { tool: 'step_limit', level: 'warn' as const, message: 'Reached the 9-step tool limit for this turn.' };

describe('notices about an answer', () => {
  it('what to know first stands above the words', () => {
    show(answer({ notices: [LOST] }));
    const group = screen.getByRole('group', { name: 'Before you read' });
    expect(group.textContent).toContain('One tide table did not load.');
    expect(before(group, screen.getByText('The tide turns at noon.'))).toBe(true);
    expect(document.querySelector('[data-turn-note]')).toBeNull();
  });

  it('an answer out of steps says so at its end, never in the server\'s words', () => {
    show(answer({ notices: [STEPS], toolEvents: [{ tool: 'web_search', ok: true }] as ChatTurn['toolEvents'] }));
    const end = document.querySelector('[data-turn-note]')!;
    expect(end.textContent).toContain('This answer ran out of steps.');
    expect(before(screen.getByText('The tide turns at noon.'), end)).toBe(true);
    expect(document.body.textContent).not.toContain('tool limit');
    expect(screen.queryByRole('group', { name: 'Before you read' })).toBeNull();
  });

  it('both keep their places in one answer, and Continue asks for the rest', () => {
    const onContinue = vi.fn();
    show(answer({ notices: [STEPS, LOST] }), { onContinue });
    expect(before(screen.getByRole('group', { name: 'Before you read' }), document.querySelector('[data-turn-note]')!)).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onContinue).toHaveBeenCalledTimes(1);
  });
});
