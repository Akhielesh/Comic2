// @vitest-environment jsdom
// The model chip is honest about a Settings lock (fx-chatmodels, code-chat-hidden-picker-dead-actions): an Auto chat
// answered by the locked model names that model and says "Locked", with a "no key" state when its service has no
// usable key, instead of "Auto · best per message".
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';

const keys = vi.hoisted(() => ({ usable: true }));
vi.mock('../../services/apiKeys', async (orig) => ({
  ...(await orig<typeof import('../../services/apiKeys')>()),
  isModelSourceUsable: () => keys.usable
}));

import { ChatModelChip } from './ChatModelChip';
import { __resetModelHealthForTests, noteModelAttempt } from '../../services/modelHealth';

afterEach(() => {
  cleanup();
  keys.usable = true;
});

const LOCK = { id: 'vendor/steady-model', name: 'Steady Model', source: 'openrouter' };

describe('ChatModelChip with a Settings lock', () => {
  it('an Auto chat without a lock still reads Auto', () => {
    render(<ChatModelChip modelId={null} autoMode onClick={() => {}} />);
    expect(screen.getByRole('button')).toHaveTextContent(/^Auto/);
    expect(screen.getByRole('button')).toHaveTextContent('best per message');
  });

  it('names the locked model and says Locked, never Auto', () => {
    render(<ChatModelChip modelId={null} autoMode locked={LOCK} onClick={() => {}} />);
    const chip = screen.getByRole('button');
    expect(chip).toHaveTextContent('Steady Model');
    expect(chip).toHaveTextContent('Locked ·');
    expect(chip).not.toHaveTextContent('Auto');
    expect(chip.getAttribute('title')).toContain('Settings → General → Model');
  });

  it('shows "Locked · no key" when the locked model’s service has no usable key', () => {
    keys.usable = false;
    render(<ChatModelChip modelId={null} autoMode locked={LOCK} onClick={() => {}} />);
    const chip = screen.getByRole('button');
    expect(chip).toHaveTextContent('Locked · no key');
    expect(chip.getAttribute('title')).toMatch(/no .* key/);
  });
});

describe('a model that just failed, in the message box', () => {
  afterEach(() => __resetModelHealthForTests());
  it('is named with what happened, at once and without a request', () => {
    render(<ChatModelChip modelId="vendor/large" modelName="Vendor: Large" source="openrouter" onClick={() => {}} />);
    act(() => noteModelAttempt({ provider: 'openrouter', model: 'vendor/large', ok: false, code: 'MODEL_DOWN', ms: 1 }));
    expect(screen.getByRole('button').textContent).toMatch(/^Large\s*did not answer/);
    act(() => noteModelAttempt({ provider: 'openrouter', model: 'vendor/large', ok: false, code: 'MODEL_DOWN', ms: 1 }));
    expect(screen.getByRole('button').textContent).toMatch(/not answering/);
    act(() => noteModelAttempt({ provider: 'openrouter', model: 'vendor/large', ok: true, ttftMs: 500, ms: 900 }));
    expect(screen.getByRole('button').textContent).not.toMatch(/answer/);
  });
});
