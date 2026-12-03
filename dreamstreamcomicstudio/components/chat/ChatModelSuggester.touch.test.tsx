// "Not sure which model?" on touch (fx-chatcompose): open, its Cancel, Suggest models and each "Start chat with this
// model" are 44 px under a coarse pointer, and the goal field is 16 px there (no iOS zoom as it takes focus).
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../services/chatSuggest', () => ({
  recommendModels: () => [{ model: { id: 'qa/model-a', name: 'Model A' }, reasons: ['solid general-purpose model'] }]
}));
vi.mock('../../services/modelCatalog', () => ({
  sourceLabel: () => 'OpenRouter',
  providerOrigin: () => 'openrouter',
  costLabel: () => 'Free'
}));

import { ChatModelSuggester } from './ChatModelSuggester';

const TOUCH = 'coarse:min-h-[var(--ds-density-touch)]';

describe('ChatModelSuggester on touch', () => {
  it('every control is 44 px and the goal field is 16 px under a coarse pointer', () => {
    const onStart = vi.fn();
    render(<ChatModelSuggester models={[{ id: 'qa/model-a' } as never]} onStart={onStart} />);
    const open = screen.getByRole('button', { name: /Not sure which model/ });
    expect(open.className).toContain(TOUCH);
    fireEvent.click(open);

    const goal = screen.getByRole('textbox', { name: 'Describe your goal' });
    expect(goal.className).toContain('coarse:text-base');
    expect(goal.className).toMatch(/(^|\s)text-base(\s|$)/);
    fireEvent.change(goal, { target: { value: 'debug a React component' } });

    expect(screen.getByRole('button', { name: 'Cancel' }).className).toContain(TOUCH);
    const suggest = screen.getByRole('button', { name: 'Suggest models' });
    expect(suggest.className).toContain(TOUCH);
    fireEvent.click(suggest);

    const start = screen.getByRole('button', { name: 'Start chat with this model' });
    expect(start.className).toContain(TOUCH);
    fireEvent.click(start);
    expect(onStart).toHaveBeenCalledWith(expect.objectContaining({ id: 'qa/model-a' }), 'debug a React component');

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: /Not sure which model/ })).toBeTruthy();
  });
});
