import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CommandPalette } from './CommandPalette';
import { createEmptySession } from '../../services/chatStorage';
import type { CommandContext } from './commandActions';

const setup = () => {
  const commands: CommandContext = {
    newChat: vi.fn(), chooseModel: vi.fn(), openView: vi.fn(), openSettings: vi.fn(), openBoard: vi.fn(), openComic: vi.fn(), setTheme: vi.fn(),
    theme: 'light', boards: [{ id: 'b1', name: 'Morning money' }], comics: []
  };
  const on = { onClose: vi.fn(), onResume: vi.fn(), onAsk: vi.fn() };
  const chat = createEmptySession({ id: 's1', title: 'Rent in Lisbon', turns: [{ id: 't', role: 'user', content: 'How much is a flat near the river?', createdAt: 1 }] });
  render(<CommandPalette open sessions={[chat]} commands={commands} {...on} />);
  return { commands, ...on, box: screen.getByRole('combobox') };
};

describe('CommandPalette', () => {
  it('Enter runs the best match: a board by its name, without touching the mouse', () => {
    const { box, commands, onClose } = setup();
    fireEvent.change(box, { target: { value: 'morn' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(commands.openBoard).toHaveBeenCalledWith('b1');
    expect(onClose).toHaveBeenCalled();
  });

  it('finds a chat by what was said in it, and arrows move the choice', () => {
    const { box, onResume, onAsk } = setup();
    fireEvent.change(box, { target: { value: 'river' } });
    expect(screen.getAllByRole('option').map((o) => o.getAttribute('aria-selected'))).toEqual(['true', 'false']);
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onAsk).toHaveBeenCalledWith('river');
    expect(onResume).not.toHaveBeenCalled();
  });

  it('with no match, what was typed can still be asked; an unfinished IME word never runs anything', () => {
    const { box, onAsk } = setup();
    fireEvent.change(box, { target: { value: 'zzz' } });
    expect(screen.getAllByRole('option')).toHaveLength(1);
    fireEvent.keyDown(box, { key: 'Enter', isComposing: true });
    expect(onAsk).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('option', { name: 'Ask “zzz” in a new chat' }));
    expect(onAsk).toHaveBeenCalledWith('zzz');
  });
});
