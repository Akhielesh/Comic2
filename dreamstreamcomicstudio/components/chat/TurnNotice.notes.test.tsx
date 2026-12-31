// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ReadFirst, TurnNote } from './TurnNotice';
import type { AnswerNote } from './turnNotes';

afterEach(cleanup);

const note = (message: string, more: Partial<AnswerNote> = {}): AnswerNote => ({ level: 'warn', message, count: 1, ...more });

describe('Before you read', () => {
  it('is a named group, and nothing at all without notes', () => {
    const { container, rerender } = render(<ReadFirst notes={[]} />);
    expect(container.innerHTML).toBe('');
    rerender(<ReadFirst notes={[note('One source did not answer.', { count: 3, fix: 'Ask again later.' })]} />);
    const group = screen.getByRole('group', { name: 'Before you read' });
    expect(group.textContent).toContain('One source did not answer.');
    expect(group.textContent).toContain('×3');
    expect(group.textContent).toContain('Ask again later.');
  });

  it('reads out two and keeps the rest behind a line', () => {
    render(<ReadFirst notes={['a', 'b', 'c', 'd'].map((m) => note(m))} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    const more = screen.getByRole('button', { name: '2 more' });
    expect(more.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(more);
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByRole('button', { name: 'Show fewer' })).toBeTruthy();
  });

  it('opens the key settings itself instead of explaining the way there', () => {
    const open = vi.fn();
    const keys = note('No picture was made.', { fix: 'Add a key in API Configuration.' });
    const { rerender } = render(<ReadFirst notes={[keys]} onOpenKeys={open} />);
    expect(screen.queryByText(/API Configuration/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open API settings' }));
    expect(open).toHaveBeenCalledTimes(1);
    rerender(<ReadFirst notes={[keys]} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText(/API Configuration/)).toBeTruthy();
  });
});

describe('the end of an answer that is not finished', () => {
  it('says so in words, with the way on beside them; the line is only a picture of it', () => {
    render(<TurnNote steps={['done', 'failed']} actions={<button type="button">Continue</button>}>This answer ran out of steps.</TurnNote>);
    expect(screen.getByText('This answer ran out of steps.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeTruthy();
    expect(document.querySelector('[data-turn-note] [aria-hidden]')).toBeTruthy();
  });
});
