// The `collection-studio` QA scene (PUB-3): each view is one page with exactly one <main> and reaches no network.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import scene from './collection-studio';

const at = (search: string) => window.history.replaceState(null, '', `/qa/comic-qa.html?surface=app&scene=collection-studio${search}`);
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

describe('collection-studio QA scene', () => {
  it('the studio, the page and the shelves: one main each, nothing fetched', async () => {
    expect(scene.id).toBe('collection-studio');
    for (const view of ['', '&view=page', '&view=shelves']) {
      at(view);
      render(<scene.Scene />);
      await flush();
      expect(screen.getAllByRole('main')).toHaveLength(1);
      cleanup();
    }
    expect(fetch).not.toHaveBeenCalled();
  });
});
