// The `typing-help` QA scene (KID-5): one <main>; the box right after a pause with "Fixed 3 words · Undo" under it,
// the list open (sheet or popover), "Fix my typing" off, and the page mirrored. Undo and Change back are recorded ops;
// nothing reaches the network (the shipped word list is never fetched).
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { clearQaOps } from '../../../components/comicstudio/testing/qaController';
import { DEMO_TYPED } from '../../../components/comicstudio/typing/TypingHelpGallery';
import scene from './typing-help';

const at = (search: string) => window.history.replaceState(null, '', `/qa/comic-qa.html?surface=app&scene=typing-help${search}`);
const ops = () => (window as unknown as { __qaOps?: { kind: string; payload: unknown }[] }).__qaOps ?? [];
const box = () => screen.getByLabelText('What happens in your story?') as HTMLTextAreaElement;

let fetchSpy: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchSpy = vi.fn();
  vi.stubGlobal('fetch', fetchSpy);
});
afterEach(() => {
  cleanup();
  clearQaOps();
  vi.unstubAllGlobals();
  at('');
});

describe('typing-help QA scene', () => {
  it('row: one <main>, the fixed box, Fixed 3 words · Undo in the Tab order, Undo recorded', () => {
    at('');
    render(<scene.Scene />);
    expect(scene.id).toBe('typing-help');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(box().value).toBe('a dragon who is scared of the dark ');
    const fixed = screen.getByRole('button', { name: 'Fixed 3 words' });
    const undo = screen.getByRole('button', { name: /^Undo/ });
    expect(fixed.compareDocumentPosition(undo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    for (const b of [fixed, undo]) expect(b.getAttribute('tabindex')).not.toBe('-1');
    fireEvent.click(undo);
    expect(box().value).toBe(DEMO_TYPED);
    expect(JSON.stringify(ops())).toContain('typing_undo');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('list: the changes open as the popover, Change back recorded', () => {
    at('&state=list&as=popover');
    render(<scene.Scene />);
    const list = document.querySelector('[data-typing-help-list]') as HTMLElement;
    expect(list).not.toBeNull();
    fireEvent.click(within(list).getByRole('button', { name: 'Change back: the to teh' }));
    expect(box().value).toBe('a dragon who is scared of teh dark ');
    expect(JSON.stringify(ops())).toContain('typing_change_back');
  });

  it('list as the phone’s sheet', () => {
    at('&state=list&as=sheet');
    render(<scene.Scene />);
    expect(screen.getByRole('dialog', { name: 'Words I fixed' })).toBeInTheDocument();
    expect(within(screen.getByRole('dialog', { name: 'Words I fixed' })).getAllByRole('button', { name: /^Change back/ })).toHaveLength(3);
  });

  it('off: every word as typed, no row', () => {
    at('&state=off');
    render(<scene.Scene />);
    expect(box().value).toBe(DEMO_TYPED);
    expect(screen.queryByRole('button', { name: /^Fixed/ })).toBeNull();
    expect(screen.getByText(/Fix my typing” is off in Preferences/)).toBeInTheDocument();
  });

  it('dir=rtl: the page mirrors, and so does the list portalled out of it (its arrows turn round)', () => {
    at('&dir=rtl&state=list&as=popover');
    render(<scene.Scene />);
    expect(screen.getByRole('main')).toHaveAttribute('dir', 'rtl');
    const list = document.querySelector('[data-typing-help-list]') as HTMLElement;
    // Portalled to the body, outside <main dir="rtl">: the list carries the row's direction itself.
    expect(list.closest('main')).toBeNull();
    expect(list).toHaveAttribute('dir', 'rtl');
    expect(list.querySelector('svg')?.getAttribute('class')).toContain('rtl:rotate-180');
  });

  it('dir=ltr: the list stays left to right', () => {
    at('&state=list&as=popover');
    render(<scene.Scene />);
    expect(document.querySelector('[data-typing-help-list]')).toHaveAttribute('dir', 'ltr');
  });
});
