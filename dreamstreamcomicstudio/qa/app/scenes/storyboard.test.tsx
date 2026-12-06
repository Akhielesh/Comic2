// The `storyboard` QA scene (dr-storyboard): one <main>, the real reader open in Storyboard mode on a twelve-page comic
// with two pages drawn, the planned pages in pencil with "Storyboard: not drawn yet", and the last page's one estimate
// and Approve (a share of the usage on the allowance, dollars on an own key), Approve recorded and never sent anywhere.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { __resetAllowanceStore } from '../../../services/usageAllowance';
import { pageImageCache } from '../../../components/comicstudio/immersive/pageImageCache';
import { qaOps, clearQaOps } from '../../../components/comicstudio/testing/qaController';
import scene, { STORYBOARD_SCENE_DRAWN, storyboardSceneDoc } from './storyboard';

const NO_DOLLARS = /\$\s?\d/;
const at = (search: string) => window.history.replaceState(null, '', `/qa/comic-qa.html?surface=app&scene=storyboard${search}`);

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

const reader = () => screen.getByTestId('immersive-reader');
const note = () => screen.queryByTestId('reader-hud-note')?.textContent ?? '';

describe('storyboard QA scene', () => {
  it('is a planned comic with two pages drawn and no approval open', () => {
    const doc = storyboardSceneDoc();
    expect(doc.pages).toHaveLength(12);
    expect(doc.pages.filter((p) => p.render.status === 'ready')).toHaveLength(STORYBOARD_SCENE_DRAWN);
    expect(doc.gate).toBeNull();
  });

  it('opens the reader in Storyboard mode on the allowance: plans in pencil, the estimate as a share, Approve recorded', async () => {
    at('');
    render(<scene.Scene />);
    expect(scene.id).toBe('storyboard');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(reader()).toBeInTheDocument();
    expect(note()).toMatch(/^Storyboard/);
    // To the last page: the planned pages read as plans, and the end holds the one estimate and the Approve.
    fireEvent.keyDown(reader(), { key: 'End' });
    const end = await screen.findByTestId('storyboard-end');
    expect(screen.getAllByTestId('storyboard-estimate')).toHaveLength(1);
    expect(screen.getByTestId('storyboard-estimate').textContent).toMatch(/of your usage/);
    expect(end.textContent).not.toMatch(NO_DOLLARS);
    fireEvent.click(screen.getByRole('button', { name: /^Approve & render/ }));
    await waitFor(() => expect(qaOps().some((op) => op.kind === 'act' && (op.payload as { type?: string }).type === 'approve_plan')).toBe(true));
  });

  it('an own key reads dollars', async () => {
    at('&who=key');
    render(<scene.Scene />);
    fireEvent.keyDown(reader(), { key: 'End' });
    await screen.findByTestId('storyboard-end');
    expect(screen.getByTestId('storyboard-estimate').textContent).toMatch(/\$\d/);
  });

  it('closed, the page behind it offers "Read the plan", which opens it', () => {
    at('&open=0');
    render(<scene.Scene />);
    expect(screen.queryByTestId('immersive-reader')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Read the plan' }));
    expect(reader()).toBeInTheDocument();
    expect(note()).toMatch(/^Storyboard/);
  });
});
