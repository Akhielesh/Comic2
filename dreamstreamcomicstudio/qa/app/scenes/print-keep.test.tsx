// The `print-keep` QA scene (PUB-4): each view is one page with exactly one <main> that stays in the accessibility tree
// (the panel is laid out in the page, so the layout smoke measures it), `&sheet=1` opens the real sheet, and nothing
// reaches the network.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import scene from './print-keep';

const at = (search: string) => window.history.replaceState(null, '', `/qa/comic-qa.html?surface=app&scene=print-keep${search}`);
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('the scene must not fetch'))));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  at('');
});

describe('print-keep QA scene', () => {
  it('the owner, the reader, each tile and the Extras row: one main each, nothing fetched', async () => {
    expect(scene.id).toBe('print-keep');
    for (const view of ['', '&tile=home', '&tile=keepsake', '&kids=1', '&view=reader']) {
      at(view);
      render(<scene.Scene />);
      await flush();
      // The panel sits in the page, so the page keeps its one landmark for assistive tech (and for the layout smoke).
      expect(screen.getAllByRole('main')).toHaveLength(1);
      expect(document.querySelector('[data-part="print-keep-panel"] [data-part="print-footer"]')).toBeTruthy();
      expect(document.querySelector('[data-part="print-keep"]')).toBeNull();
      cleanup();
    }
    // &sheet=1: the real sheet, open (modal), and the only panel on the page.
    for (const view of ['&sheet=1', '&sheet=1&view=reader']) {
      at(view);
      render(<scene.Scene />);
      await flush();
      expect(document.querySelectorAll('main')).toHaveLength(1);
      expect(document.querySelector('[data-part="print-keep"]')).toBeTruthy();
      expect(document.querySelector('[data-part="print-keep-panel"]')).toBeNull();
      expect(document.querySelectorAll('[data-part="print-footer"]')).toHaveLength(1);
      cleanup();
    }
    at('&view=extras');
    render(<scene.Scene />);
    await flush();
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(document.querySelector('[data-part="extras-row"]')).toBeTruthy();
    expect(screen.getByText('Publish Extras after The End')).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });
});
