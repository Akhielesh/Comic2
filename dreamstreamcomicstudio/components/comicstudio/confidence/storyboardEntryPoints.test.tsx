// "Read the plan" (dr-storyboard) is offered wherever the owner meets a plan with pages still to draw: the plan card in
// the conversation (the breakdown and its fallback list), the Pages tab's plan header, and the Read tab (its actions,
// and its empty reader when nothing is drawn yet). Each asks the Read tab for the Storyboard reader
// (`open_reader {storyboard: true}`); the Read tab opens it. A fully drawn book offers none of them.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { emptyRender, type Card, type ComicDoc } from '../../../shared/comic/doc';
import { PagesTab } from '../board/PagesTab';
import { ReaderTab } from '../board/ReaderTab';
import { SAMPLE_NOW, makeSampleDoc as makeBoardDoc, makeStudio } from '../board/__fixtures__/sampleDoc';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { pageImageCache } from '../immersive/pageImageCache';
import { CardRenderer } from '../conversation/cards/CardRenderer';
import { PlanList } from '../conversation/cards/PlanCard';
import { makeFakeStudio, makeSampleDoc as makeConversationDoc, resetUsageStatus } from '../conversation/testing/fixtures';
import { storyboardOffered } from './storyboardModel';

const ASK = { type: 'open_reader', storyboard: true };
const readPlan = () => document.querySelectorAll('[data-action="read-plan"]');
const plan: Extract<Card, { type: 'plan' }> = { type: 'plan', id: 'card_p' };

/** Every page drawn: nothing is left to read as a plan. */
const allDrawn = (doc: ComicDoc): ComicDoc => ({ ...doc, pages: doc.pages.filter((p) => p.render.status === 'ready' && p.render.asset) });
/** Nothing drawn: the cover and every page only planned. */
const noneDrawn = (doc: ComicDoc): ComicDoc => ({
  ...doc,
  cover: { ...doc.cover, render: emptyRender() },
  pages: doc.pages.map((p) => ({ ...p, render: emptyRender(), balloons: [] }))
});

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(SAMPLE_NOW);
  vi.stubGlobal('fetch', vi.fn(async () => new Response(new Blob(['img'], { type: 'image/png' }), { status: 200 })));
  let n = 0;
  (URL as unknown as { createObjectURL: (b: Blob) => string }).createObjectURL = () => `blob:test/${(n += 1)}`;
  (URL as unknown as { revokeObjectURL: (u: string) => void }).revokeObjectURL = () => undefined;
  (HTMLImageElement.prototype as unknown as { decode: () => Promise<void> }).decode = () => Promise.resolve();
  vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  window.sessionStorage.clear();
  pageImageCache.clear();
  resetUsageStatus();
});

describe('Read the plan: the plan card', () => {
  it('the breakdown offers it while a planned page is not drawn, and asks the Read tab for the storyboard', () => {
    const doc = makeConversationDoc();
    expect(storyboardOffered(doc)).toBe(true);
    const studio = makeFakeStudio({ doc });
    render(<CardRenderer card={plan} studio={studio} />);
    expect(readPlan()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Read the plan' }));
    expect(studio.runClientAction).toHaveBeenCalledWith(ASK);
    expect(studio.act).not.toHaveBeenCalled();
  });

  it('the fallback list offers it too; a fully drawn book does not', () => {
    const studio = makeFakeStudio({ doc: makeConversationDoc() });
    render(<PlanList card={plan} studio={studio} />);
    fireEvent.click(screen.getByRole('button', { name: 'Read the plan' }));
    expect(studio.runClientAction).toHaveBeenCalledWith(ASK);
    cleanup();
    const drawn = allDrawn(makeConversationDoc());
    expect(storyboardOffered(drawn)).toBe(false);
    render(<PlanList card={plan} studio={makeFakeStudio({ doc: drawn })} />);
    expect(readPlan()).toHaveLength(0);
  });
});

describe('Read the plan: the Pages tab', () => {
  it('the plan header offers it while a planned page is not drawn; a fully drawn book does not', () => {
    const studio = makeStudio();
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    expect(readPlan()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Read the plan' }));
    expect(studio.runClientAction).toHaveBeenCalledWith(ASK);
    cleanup();
    const drawn = makeStudio(allDrawn(makeBoardDoc()));
    render(<PagesTab studio={drawn} doc={drawn.doc!} />);
    expect(readPlan()).toHaveLength(0);
  });
});

describe('Read the plan: the Read tab', () => {
  const renderTab = (doc: ComicDoc, studio = makeStudio(doc)) =>
    render(
      <FormFactorProvider value={formFactorFor({ w: 1280, h: 800 })}>
        <ReaderTab studio={studio} doc={doc} />
      </FormFactorProvider>
    );
  const note = () => screen.queryByTestId('reader-hud-note')?.textContent ?? '';

  it('its actions open the Storyboard reader on a half-drawn book', async () => {
    renderTab(makeBoardDoc());
    fireEvent.click(screen.getByRole('button', { name: 'Read the plan' }));
    expect(await screen.findByTestId('immersive-reader')).toBeInTheDocument();
    expect(note()).toMatch(/^Storyboard/);
  });

  it('with nothing drawn yet, the empty reader offers it', async () => {
    renderTab(noneDrawn(makeBoardDoc()));
    expect(readPlan()).toHaveLength(1);
    // The one action on an empty reader shows its words at every width (never an unlabelled icon on a phone).
    const label = readPlan()[0].querySelector('[data-read-plan-label]') as HTMLElement;
    expect(label.textContent).toBe('Read the plan');
    expect(label.className).not.toMatch(/\b(hidden|sr-only)\b/);
    fireEvent.click(screen.getByRole('button', { name: 'Read the plan' }));
    expect(await screen.findByTestId('immersive-reader')).toBeInTheDocument();
    expect(note()).toBe('Storyboard: not drawn yet');
  });

  it('answers a plan card’s request by opening the Storyboard reader', async () => {
    const doc = makeBoardDoc();
    renderTab(doc, makeStudio(doc, { readerRequest: { seq: 1, immersive: false, guided: false, storyboard: true } }));
    expect(await screen.findByTestId('immersive-reader')).toBeInTheDocument();
    expect(note()).toMatch(/^Storyboard/);
  });

  it('a fully drawn book offers no plan to read, and a storyboard request opens nothing', () => {
    const doc = allDrawn(makeBoardDoc());
    renderTab(doc, makeStudio(doc, { readerRequest: { seq: 1, immersive: false, guided: false, storyboard: true } }));
    expect(readPlan()).toHaveLength(0);
    expect(screen.queryByTestId('immersive-reader')).toBeNull();
  });
});
