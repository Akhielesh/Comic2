// The chat's code playground on touch (fx-chatcompose, ux-app-python-playground-touch): 44 px controls under a coarse
// pointer, no keyboard-only hint there, and a Reset that never silently throws the person's edits away (and whose Undo
// never throws away what was typed after it).
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../services/jsRunner', () => ({ runJavaScript: vi.fn(async () => ({ logs: [] })) }));
vi.mock('../../../services/pyRunner', () => ({ runPython: vi.fn(async () => ({ logs: [] })), isPythonRuntimeLoaded: () => true }));

import { CodePlayground } from './CodePlayground';
import { CodeEditor } from './learn/CodeEditor';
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

  it('the small view has room for ten whole lines, and does not cut the tenth in half', () => {
    render(<CodeEditor value={Array.from({ length: 10 }, (_, i) => `line ${i + 1}`).join('\n')} onChange={() => undefined} lang="javascript" label="Code" short />);
    const frame = screen.getByRole('textbox', { name: 'Code' }).closest('.isolate')!;
    const room = Number(/max-h-\[([\d.]+)rem\]/.exec(frame.className)?.[1]);
    // Ten lines of 1.5 rem, the space over and under them, and the edge.
    expect(room).toBeGreaterThanOrEqual(10 * 1.5 + 1 + 0.125);
  });

  it('Reset keeps keyboard focus: the same button becomes Undo reset, and pressing it puts the edit back', () => {
    const box = setup();
    const edit = 'print("mine")';
    fireEvent.change(box, { target: { value: edit } });
    const button = screen.getByRole('button', { name: 'Reset to starter code' }) as HTMLButtonElement;
    button.focus();
    fireEvent.click(button);
    expect(box.value).toBe(STARTER);
    // Focus never fell to <body>: it is still on the one button, which now offers the Undo right where it is.
    expect(document.activeElement).toBe(button);
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-label')).toBe('Undo reset');
    fireEvent.click(button);
    expect(box.value).toBe(edit);
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute('aria-label')).toBe('Reset to starter code');
    // The toast's Undo went with it (the card plays its exit).
    expect(screen.getByText('Code reset to the starter').closest('[data-state]')?.getAttribute('data-state')).toBe('closed');
  });

  it('typing after a Reset ends its Undo, so nothing typed after the reset can be thrown away', () => {
    const box = setup();
    fireEvent.change(box, { target: { value: 'print("first try")' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reset to starter code' }));
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy();
    const second = `${STARTER}\nprint("second try")`;
    fireEvent.change(box, { target: { value: second } });
    // The toast is dismissed (it plays its exit) and the button is Reset again.
    expect(screen.getByText('Code reset to the starter').closest('[data-state]')?.getAttribute('data-state')).toBe('closed');
    expect(screen.queryByRole('button', { name: 'Undo reset' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Reset to starter code' })).toBeTruthy();
    // Even an Undo caught mid-exit (still on screen while the card leaves) leaves the new attempt alone.
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(box.value).toBe(second);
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
