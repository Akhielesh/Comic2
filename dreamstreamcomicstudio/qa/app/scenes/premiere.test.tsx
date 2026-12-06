// The `premiere` QA scene (fn-premiere): one <main>, the owner's Read tab under "Your comic is ready" the first time
// every page is drawn. The layer marks the comic premiered once (one book patch, off the undo stack); Read it opens the
// real reader on its cover intro, ending on the owner's next steps (a share of the usage on the allowance, never
// dollars; the kids' three for a young creator); once premiered, Replay premiere shows it again and writes nothing.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { premiereDue } from '../../../shared/comic/finish';
import { __resetAllowanceStore } from '../../../services/usageAllowance';
import { pageImageCache } from '../../../components/comicstudio/immersive/pageImageCache';
import { qaOps, clearQaOps } from '../../../components/comicstudio/testing/qaController';
import { PREMIERE_HEADING } from '../../../components/comicstudio/premiere/PremiereLayer';
import scene, { premiereSceneDoc } from './premiere';

const NO_DOLLARS = /\$\s?\d/;
const at = (search: string) => window.history.replaceState(null, '', `/qa/comic-qa.html?surface=app&scene=premiere${search}`);

const realMatchMedia = window.matchMedia;
beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: query.includes('prefers-reduced-motion'),
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false
  })) as unknown as typeof window.matchMedia;
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 844, configurable: true });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(new Blob(['img'], { type: 'image/png' }), { status: 200 })));
  let n = 0;
  (URL as unknown as { createObjectURL: (b: Blob) => string }).createObjectURL = () => `blob:test/${(n += 1)}`;
  (URL as unknown as { revokeObjectURL: (u: string) => void }).revokeObjectURL = () => undefined;
  (HTMLImageElement.prototype as unknown as { decode: () => Promise<void> }).decode = () => Promise.resolve();
  vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  window.matchMedia = realMatchMedia;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
  pageImageCache.clear();
  __resetAllowanceStore();
  clearQaOps();
  at('');
});

const premierePatches = () =>
  qaOps().filter((op) => op.kind === 'patch' && JSON.stringify((op.payload as { ops?: unknown }).ops ?? '').includes('premieredAt'));

/** Read it, then past the cover intro to The End. */
const readToTheEnd = async () => {
  fireEvent.click(within(await screen.findByRole('dialog', { name: PREMIERE_HEADING })).getByRole('button', { name: 'Read it' }));
  const reader = screen.getByTestId('immersive-reader');
  fireEvent.keyDown(reader, { key: 'ArrowRight' });
  fireEvent.keyDown(reader, { key: 'End' });
  return screen.findByTestId('end-card');
};

describe('premiere QA scene', () => {
  it('is a finished comic due its premiere, unless it already played', () => {
    expect(premiereDue(premiereSceneDoc())).toBe(true);
    expect(premiereSceneDoc().gate).toBeNull();
    expect(premiereDue(premiereSceneDoc({ played: true }))).toBe(false);
  });

  it('plays once on the allowance: one patch off the undo stack, then the reader ends on the steps with a share of the usage', async () => {
    at('');
    render(<scene.Scene />);
    expect(scene.id).toBe('premiere');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    const layer = await screen.findByRole('dialog', { name: PREMIERE_HEADING });
    expect(within(layer).getByRole('button', { name: 'Read it' })).toHaveAttribute('data-variant', 'default');
    await waitFor(() => expect(premierePatches()).toHaveLength(1));
    expect((premierePatches()[0].payload as { opts?: { undo?: boolean } }).opts?.undo).toBe(false);

    const end = await readToTheEnd();
    const steps = end.querySelector('[data-part="premiere-steps"]') as HTMLElement;
    expect(steps).toBeTruthy();
    expect(within(steps).getByRole('button', { name: /Share a private link/ })).toBeInTheDocument();
    expect(within(steps).getByRole('button', { name: /Publish to the Library/ })).toBeInTheDocument();
    const cover = within(steps).getByRole('button', { name: /Make a cover · / });
    expect(cover.textContent).toMatch(/usage/);
    expect(end.textContent).not.toMatch(NO_DOLLARS);
    fireEvent.click(cover);
    await waitFor(() => expect(qaOps().some((op) => op.kind === 'act' && (op.payload as { type?: string }).type === 'render_cover')).toBe(true));
    // Still one premiere write: reading it never writes again.
    expect(premierePatches()).toHaveLength(1);
  });

  it('an own key reads dollars', async () => {
    at('&who=key');
    render(<scene.Scene />);
    const end = await readToTheEnd();
    expect(within(end).getByRole('button', { name: /Make a cover · / }).textContent).toMatch(/\$\d/);
  });

  it('a young creator ends on Read it again and Make another, with no Library and no price', async () => {
    at('&who=young');
    render(<scene.Scene />);
    const end = await readToTheEnd();
    const steps = end.querySelector('[data-part="premiere-steps"]') as HTMLElement;
    expect(steps).toHaveAttribute('data-kids');
    expect(end.textContent).not.toMatch(/Library|Publish|Make a cover|\$|¢/);
    fireEvent.click(within(steps).getByRole('button', { name: 'Make another' }));
    expect(qaOps().some((op) => op.kind === 'client' && (op.payload as { type?: string }).type === 'new_comic')).toBe(true);
  });

  it('already premiered: no layer, and Replay premiere shows it again without writing', async () => {
    at('&played=1&cover=drawn');
    render(<scene.Scene />);
    expect(screen.queryByRole('dialog', { name: PREMIERE_HEADING })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Replay premiere' }));
    const layer = await screen.findByRole('dialog', { name: PREMIERE_HEADING });
    expect(layer.querySelector('[data-part="premiere-still"]')).toBeTruthy();
    expect(premierePatches()).toHaveLength(0);
  });
});
