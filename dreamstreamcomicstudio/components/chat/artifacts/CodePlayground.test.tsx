// The chat's code playground on touch (fx-chatcompose, ux-app-python-playground-touch): 44 px controls under a coarse
// pointer, no keyboard-only hint there, and a Reset that never silently throws the person's edits away.
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../services/jsRunner', () => ({ runJavaScript: vi.fn(async () => ({ logs: [] })) }));
vi.mock('../../../services/pyRunner', () => ({ runPython: vi.fn(async () => ({ logs: [] })), isPythonRuntimeLoaded: () => true }));

import { CodePlayground } from './CodePlayground';
import { ToastHost, resetToastsForTests } from '../../ds/Toast';

afterEach(() => {
  act(() => resetToastsForTests());
});

const STARTER = 'print("hello")';
const setup = () => {
  render(
    <>
      <CodePlayground data={{ language: 'python', title: 'Loops', starterCode: STARTER, task: 'Print 1 to 3.' } as never} />
      <ToastHost />
    </>
  );
  return screen.getByPlaceholderText('Write code here…') as HTMLTextAreaElement;
};

describe('CodePlayground', () => {
  it('Reset is off until the code changes; then it restores the starter with an Undo that puts the edit back', () => {
    const box = setup();
    const reset = screen.getByRole('button', { name: 'Reset to starter code' }) as HTMLButtonElement;
    expect(reset.disabled).toBe(true);
    fireEvent.change(box, { target: { value: 'for i in range(3):\n    print(i + 1)' } });
    expect(reset.disabled).toBe(false);
    fireEvent.click(reset);
    expect(box.value).toBe(STARTER);
    expect(screen.getByText('Code reset to the starter')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(box.value).toBe('for i in range(3):\n    print(i + 1)');
  });

  it('every control is 44 px on touch, and the ⌘/Ctrl + Enter hint is hidden there', () => {
    setup();
    const touch = 'coarse:min-h-[var(--ds-density-touch)]';
    expect(screen.getByRole('button', { name: /Run/ }).className).toContain(touch);
    for (const name of ['Copy code', 'Reset to starter code']) {
      const b = screen.getByRole('button', { name });
      expect(b.className, name).toContain(touch);
      expect(b.className, name).toContain('coarse:min-w-[var(--ds-density-touch)]');
    }
    expect(screen.getByText('⌘/Ctrl + Enter').className).toContain('coarse:hidden');
  });

  it('the copied check reads the success ink token, never a spelled hue', async () => {
    Object.assign(navigator, { clipboard: { writeText: vi.fn(async () => undefined) } });
    setup();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy code' }));
    });
    const copied = screen.getByRole('button', { name: 'Copied' });
    expect(copied.innerHTML).toContain('text-[var(--ds-success-text)]');
    expect(copied.innerHTML).not.toMatch(/text-emerald/);
  });
});
