// "What now?" has one answer (docs/features/comic-studio-v4.md): for the same book, the step on the strip, the line under
// the name on a phone, the board and the chat's first chip name the same thing, and where it costs something the board and
// the chat name the same price. One book in each state, from the offer to the finished comic. Synthetic comics only.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities';
import { coverSpecHash, emptyRender, pageSpecHash, sheetSpecHash, type ComicDoc, type Gate, type NextStep, type PanelCuts, type WorkPlan } from '../../../shared/comic/doc';
import { directEdit } from '../../../shared/comic/direct/ops';
import { pageChanged } from '../../../shared/comic/direct/pictured';
import { partsOf } from '../../../shared/comic/parts';
import { applyOps, type DocOp } from '../../../shared/comic/ops';
import { formatUsd } from '../../../shared/comic/models';
import { comicStage, stageFacts } from '../../../shared/comic/stage';
// The two files say what sign-in adds to a request: the server code below is type-checked with the website here.
import type {} from '../../../server/src/middleware/auth';
import type {} from '../../../server/src/middleware/requireAdmin';
import { closingSteps } from '../../../server/src/comic/closingSteps';
import { withPictureMarks } from '../../../server/src/comic/jobs';
import { registryPriceBook } from '../../../server/src/comic/models/index';
import { plannedDoc } from '../../../server/src/comic/orchestrator.fakes';
import { liveStep } from '../stage/liveStep';
import { phoneStep } from '../stage/stageMarks';
import { makeStudio } from './__fixtures__/sampleDoc';
import { PagesTab } from './PagesTab';

/** Three panels: one wide on top, two below. */
const BOXES = [{ x: 0, y: 0, w: 1, h: 0.45 }, { x: 0, y: 0.5, w: 0.48, h: 0.5 }, { x: 0.52, y: 0.5, w: 0.48, h: 0.5 }];
const drawn = (path: string, specHash: string) => ({ ...emptyRender(), status: 'ready' as const, asset: { path, source: 'generated' as const, at: 1 }, specHash });
const chosen = (doc: ComicDoc): ComicDoc => {
  doc.style = { ...doc.style, status: 'locked', chosen: true };
  doc.planStatus = 'approved';
  return doc;
};
/** Every character, page and the cover drawn from the comic as it is. */
const finished = (): ComicDoc => {
  const doc = chosen(plannedDoc());
  doc.cast.forEach((c) => (c.sheet = drawn(`${c.id}.webp`, sheetSpecHash(doc, c))));
  doc.pages.forEach((p) => (p.render = drawn(`${p.id}.webp`, pageSpecHash(doc, p))));
  doc.cover.render = drawn('cover.webp', coverSpecHash(doc));
  return doc;
};
const change = (doc: ComicDoc, ops: DocOp[]) => applyOps(doc, withPictureMarks(doc, ops));
const book = (status: WorkPlan['status'], pages: 'todo' | 'running' = 'todo'): WorkPlan => ({
  id: 'wp_1',
  kind: 'book',
  status,
  createdAt: 1,
  steps: [
    { id: 's1', kind: 'pages', label: 'Draw 3 pages', count: 3, usd: 0.3, status: pages },
    { id: 's2', kind: 'cover', label: 'Make the cover', count: 1, usd: 0.08, status: 'todo' }
  ]
});
const offered = (): ComicDoc => {
  const doc = chosen(plannedDoc());
  doc.workPlan = book('proposed');
  return doc;
};

const MONEY = /\$|¢/;
interface Answers {
  /** The strip's step, and its words under the name on a phone. */
  strip: [string, string];
  chip: NextStep | undefined;
  /** What every button on the board that spends says, with the price beside it. */
  selling: string[];
  board: string;
}
const answersOf = async (doc: ComicDoc): Promise<Answers> => {
  const { next } = comicStage(doc);
  const [chip] = closingSteps({ after: doc, shown: doc, cards: [], voice: 'balanced', byok: true, prices: registryPriceBook() });
  const studio = Object.assign(makeStudio(doc, { caps: { ...DEFAULT_CAPS, byok: true } }), { byok: true });
  render(<PagesTab studio={studio} doc={doc} />);
  if (doc.pages.some((p) => pageChanged(doc, p))) await screen.findByTestId('redraw-tray');
  const selling = screen
    .queryAllByRole('button')
    .map((b) => [b.textContent ?? '', document.getElementById(b.getAttribute('aria-describedby') ?? '')?.textContent ?? ''].join(' ').trim())
    .filter((t) => MONEY.test(t));
  return { strip: [next.label, liveStep(doc, stageFacts(doc))?.words ?? phoneStep(next)], chip, selling, board: document.body.textContent ?? '' };
};
/** The board sells one thing: the chat's first chip, by the same name and at the same price. */
const expectOneOffer = ({ chip, selling }: Answers) => {
  expect(selling).toHaveLength(1);
  expect(selling[0].startsWith(chip!.label)).toBe(true);
  expect(/\$[\d.]+/.exec(selling[0])![0]).toBe(/\$[\d.]+/.exec(formatUsd(chip!.usd!))![0]);
};

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('one answer to "what now?"', () => {
  it('the book is offered: everything points at the Book card, and only the card has the price', async () => {
    const a = await answersOf(offered());
    expect(a.strip).toEqual(['See your book', 'Waiting for your yes']);
    expect(a.chip?.label).toBe('See your book');
    expect(a.selling).toEqual([]);
    expect(a.board).toContain('Your Book card has the price. Approve it in the chat.');
    expect(screen.getByRole('button', { name: 'See your book' })).toBeInTheDocument();
  });

  it('the looks wait for a yes: that comes first, and nothing points past it at the book', async () => {
    const doc = offered();
    doc.gate = { id: 'g', action: { type: 'render_style_options' }, title: 'Four looks', summary: '', estimateUsd: 0.1, imageCount: 4, model: 'x', createdAt: 1, status: 'open', reason: 'policy' } as Gate;
    const a = await answersOf(doc);
    expect(a.strip).toEqual(['Check the price', 'Waiting for your yes']);
    // Nothing under the reply competes with the approval: its own buttons are the next step.
    expect(a.chip).toBeUndefined();
    expect(a.selling).toEqual([]);
    expect(a.board).toContain('Pick a look in the chat first.');
    expect(screen.queryByRole('button', { name: 'See your book' })).toBeNull();
  });

  it('the book waits for something else first: the board says that, never "approve it in the chat"', async () => {
    const doc = offered();
    doc.gate = { id: 'g', action: { type: 'render_sheets' }, title: 'Draw Maya', summary: '', estimateUsd: 0.1, imageCount: 1, model: 'x', createdAt: 1, status: 'open', reason: 'policy' } as Gate;
    const a = await answersOf(doc);
    expect(a.board).toContain('Your book waits for your answer.');
    expect(a.board).not.toContain('Approve it in the chat');
    expect(a.chip).toBeUndefined();
    expect(a.selling).toEqual([]);
  });

  it('the looks are being drawn: nobody waits for a yes, and nothing is for sale', async () => {
    const doc = offered();
    doc.style = { ...doc.style, status: 'drafted', chosen: false };
    doc.style.options = [{ id: 'lk_1', name: 'Noir ink', spec: 'ink', pageId: doc.pages[0].id, render: { ...emptyRender(), status: 'rendering' } }];
    const a = await answersOf(doc);
    expect(a.strip[1]).toBe('Drawing your looks');
    expect(a.board).toContain('Pick a look in the chat first.');
    expect(a.chip).toBeUndefined();
    expect(a.selling).toEqual([]);
  });

  it('the run draws its cover last: that is said, not "ready to publish"', async () => {
    const doc = finished();
    doc.cover.render = { ...emptyRender(), status: 'rendering' };
    doc.workPlan = { ...book('running'), steps: book('running').steps.map((s) => ({ ...s, status: s.kind === 'cover' ? ('running' as const) : ('done' as const) })) };
    const a = await answersOf(doc);
    expect(a.strip[1]).toBe('Drawing your cover');
    expect(a.selling).toEqual([]);
    expect(a.board).toContain('Your cover is being drawn.');
  });

  it('the book is being drawn: everything says so, and nothing is for sale', async () => {
    const doc = offered();
    doc.workPlan = book('running', 'running');
    doc.pages[0].render = { ...emptyRender(), status: 'rendering' };
    const a = await answersOf(doc);
    expect(a.strip).toEqual(['Watch the pages draw', 'Drawing your pages']);
    expect(a.chip?.action).toBeUndefined();
    expect(a.selling).toEqual([]);
    expect(a.board).toContain('Your pages are being drawn, one step after another.');
  });

  it('several pages changed: one job, one name, one price', async () => {
    const a = await answersOf(change(finished(), [{ op: 'character', id: 'c_maya', patch: { look: { summary: 'Young courier in a long green coat' } } }]));
    expect(a.strip).toEqual(['Redraw the changed pages', 'Next: redraw pages']);
    expect(a.chip?.label).toBe('Redraw the changed pages');
    expectOneOffer(a);
  });

  it('pages changed and no cover yet: the pages, and no price for the cover beside them', async () => {
    const doc = change(finished(), [{ op: 'character', id: 'c_maya', patch: { look: { summary: 'Young courier in a long green coat' } } }]);
    doc.cover.render = emptyRender();
    const a = await answersOf(doc);
    expect(a.chip?.label).toBe('Redraw the changed pages');
    expectOneOffer(a);
  });

  it('pages changed and one has no picture yet: all of them, never "the rest"', async () => {
    const doc = change(finished(), [{ op: 'character', id: 'c_maya', patch: { look: { summary: 'Young courier in a long green coat' } } }]);
    doc.pages[2].render = emptyRender();
    const a = await answersOf(doc);
    expect(a.strip).toEqual(['Draw the pages', 'Next: draw the pages']);
    expect(a.chip?.label).toBe('Draw all pages');
    expect(a.selling.filter((t) => t.startsWith('Draw all pages'))).toHaveLength(1);
    expect(/\$[\d.]+/.exec(a.selling.find((t) => t.startsWith('Draw all pages'))!)![0]).toBe(/\$[\d.]+/.exec(formatUsd(a.chip!.usd!))![0]);
  });

  it('a redraw failed and the page keeps its picture: that page, at one price', async () => {
    const doc = finished();
    doc.pages[1].render = { ...doc.pages[1].render, status: 'failed' };
    const a = await answersOf(doc);
    expect(a.chip?.label).toBe('Redraw page 2');
    expect(a.selling).toHaveLength(1);
    expect(a.selling[0]).toMatch(/^Try again/);
    expect(/\$[\d.]+/.exec(a.selling[0])![0]).toBe(/\$[\d.]+/.exec(formatUsd(a.chip!.usd!))![0]);
  });

  it('one page changed: it goes by its number, on the board and in the chat', async () => {
    const doc = finished();
    const a = await answersOf(change(doc, [{ op: 'panel', pageId: doc.pages[1].id, id: doc.pages[1].panels[0].id, patch: { action: 'They run for the roof' } }]));
    expect(a.strip).toEqual(['Redraw the changed page', 'Next: redraw a page']);
    expect(a.chip?.label).toBe('Redraw page 2');
    expectOneOffer(a);
  });

  it('one panel can be drawn on its own: the board sells that, and the chat opens the board without a price', async () => {
    const doc = finished();
    const page = doc.pages[1];
    // Where each panel stands in the drawing, and what each was drawn from.
    const cuts: PanelCuts = { status: 'ok', by: 'user', at: 1, cuts: page.panels.map((p, i) => ({ panelId: p.id, drawn: i + 1, box: BOXES[i], conf: 1 })) };
    page.render = { ...page.render, asset: { path: 'p2.webp', w: 1000, h: 1500, source: 'generated', at: 1 }, cuts, parts: partsOf(doc, page) };
    const edit = directEdit(doc, { pageId: page.id, panelId: page.panels[1].id }, { kind: 'shot', shot: 'close_up' });
    if (edit.ok === false) throw new Error(edit.reason);
    const changed = change(doc, edit.ops);
    const a = await answersOf(changed);
    expect(a.selling).toEqual([expect.stringMatching(/^Redraw panel 2/)]);
    expect(a.chip).toEqual({ label: 'See what changed', client: { type: 'open_tab', tab: 'pages' } });
    // The same when the person says that page looks wrong: never the dearer price of the whole page.
    const [mend] = closingSteps({ after: changed, shown: changed, cards: [], voice: 'balanced', byok: true, prices: registryPriceBook(), about: [page.id] });
    expect(mend).toEqual(a.chip);
  });

  it('only the cover is left', async () => {
    const doc = finished();
    doc.cover.render = emptyRender();
    const a = await answersOf(doc);
    expect(a.strip).toEqual(['Make the cover', 'Next: make the cover']);
    expect(a.chip?.label).toBe('Make the cover');
    expectOneOffer(a);
  });

  it('finished: read it, and nothing is for sale', async () => {
    const a = await answersOf(finished());
    expect(a.strip).toEqual(['Read and publish', 'Next: read it']);
    expect(a.chip?.label).toBe('Read it');
    expect(a.selling).toEqual([]);
  });
});
