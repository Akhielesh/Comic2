// The three structure cards on the gallery's synthetic comic: what each shows, what a tap does, and that nothing spends
// or changes a drawn page before its Approve.

import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { applyOps, type DocOp, type StudioAction } from '../../../../../shared/comic/ops';
import type { ComicDoc } from '../../../../../shared/comic/doc';
import { DEFAULT_CAPS } from '../../../../../shared/comic/capabilities';
import { ideasCard, ideasFor } from '../../../../../shared/comic/ideas/doctor';
import type { StudioActOutcome, StudioController } from '../../../types';
import { featureModules } from '../../../features';
import { changeThenDraw, structureOptionsFor } from './edits';
import { IdeasCard } from './IdeasCard';
import { StructureCard } from './StructureCard';
import { StructureGallery, structureGalleryDoc, structureStory, versionsOf } from './StructureGallery';
import { VariationsCard } from './VariationsCard';
import { planPlaced } from '../../../../../shared/comic/structure/edit';

beforeAll(() => {
  if (!window.matchMedia) window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
});
afterEach(cleanup);

const OK: StudioActOutcome = { ok: true, aborted: false, retryable: false, gated: false };
/** What useStudio answers when the server said no before anything was drawn. */
const REFUSED: StudioActOutcome = { ...OK, ok: false, refused: true, code: 'BILLING_DENIED', error: "Not enough credit, so I haven't started page 1: it needs ≈ $0.07 and your OpenRouter key has $0.01 left. Nothing was charged." };
const DOWN: StudioActOutcome = { ...OK, ok: false, refused: true, code: 'PROVIDER_ERROR', error: "I haven't started page 1: the model is down right now. Nothing was charged." };
/** The stream dropped while the server carried on; the studio stopped listening; no answer came back at all. */
const NO_ANSWER: [string, StudioActOutcome][] = [
  ['the connection drops', { ...OK, ok: false, lost: true, retryable: true, error: 'The connection dropped before the studio answered, so this may have gone through.' }],
  ['the stream is cut off', { ...OK, ok: false, aborted: true, retryable: true }],
  ['no answer comes back', { ...OK, ok: false, unanswered: true, retryable: true, error: "Couldn't reach the studio server." }]
];

/** A live studio over one comic that records what the card asked for. `draws`: what a drawing resolves to. */
const Live: React.FC<{ doc: ComicDoc; log: { ops: DocOp[][]; actions: StudioAction[]; sent: string[] }; draws?: StudioActOutcome; children: (studio: StudioController, land: (doc: (d: ComicDoc) => ComicDoc) => void) => React.ReactNode }> = ({ doc: first, log, draws, children }) => {
  const [doc, setDoc] = React.useState(first);
  const studio = {
    doc,
    caps: { ...DEFAULT_CAPS, byok: true },
    byok: true,
    busy: false,
    urlFor: () => undefined,
    patch: async (ops: DocOp[]) => {
      log.ops.push(ops);
      setDoc((d) => applyOps(d, ops));
    },
    act: async (action: StudioAction) => {
      log.actions.push(action);
      return action.type === 'render_pages' && draws ? draws : OK;
    },
    send: async (text: string) => {
      log.sent.push(text);
      return 'sent';
    }
  } as unknown as StudioController;
  return <>{children(studio, setDoc)}</>;
};
const newLog = () => ({ ops: [] as DocOp[][], actions: [] as StudioAction[], sent: [] as string[] });

describe('StructureGallery', () => {
  it('shows every state; the allowance demo never reads a dollar', () => {
    const { container } = render(<StructureGallery />);
    const figures = Array.from(container.querySelectorAll('figure'));
    expect(figures).toHaveLength(10);
    expect(screen.getByText('Swapped panels 1 and 2 on page 1.')).toBeInTheDocument();
    const [allowance, key] = figures.filter((f) => f.querySelector('[data-testid="structure-approve"]'));
    expect(allowance.textContent).not.toMatch(/\$/);
    expect(key.querySelector('[data-testid="structure-approve"]')!.textContent).toMatch(/^Approve · .*\$/);
    // What moved is said as well as drawn.
    expect(within(figures[0]).getByRole('img').getAttribute('aria-label')).toMatch(/^Before: page 1, pictures 1, 2 and 3\. After: page 1, pictures 2, 1 and 3\.$/);
  });

  it('the versions: a tap lays an undrawn page out and Undo puts it back', async () => {
    const { container } = render(<StructureGallery />);
    const demo = Array.from(container.querySelectorAll('figure')).find((f) => /three versions of page 1/.test(f.textContent ?? ''))!;
    const tiles = within(demo as HTMLElement).getAllByTestId('variation-tile');
    expect(tiles.length).toBeGreaterThanOrEqual(2);
    expect(tiles.every((t) => t.getAttribute('aria-pressed') === 'false')).toBe(true);
    await act(async () => void fireEvent.click(tiles[1]));
    await waitFor(() => expect(tiles[1].getAttribute('aria-pressed')).toBe('true'));
    await act(async () => void fireEvent.click(within(demo as HTMLElement).getByTestId('variation-undo')));
    await waitFor(() => expect(tiles[1].getAttribute('aria-pressed')).toBe('false'));
  });

  it('a drawn page’s versions only pick; the price is on Approve', async () => {
    const { container } = render(<StructureGallery />);
    const demo = Array.from(container.querySelectorAll('figure')).find((f) => /Versions of a drawn page/.test(f.textContent ?? '')) as HTMLElement;
    expect(within(demo).queryByTestId('variation-approve')).toBeNull();
    await act(async () => void fireEvent.click(within(demo).getAllByTestId('variation-tile')[0]));
    expect(within(demo).getByTestId('variation-approve').textContent).toMatch(/^Approve · .*\$/);
  });
});

describe('StructureCard', () => {
  it('Undo and Do it again go through the receipt item', async () => {
    const doc = structureGalleryDoc([3, 2]);
    const story = structureStory(doc, [{ do: 'swap_panels', page: 1, a: 1, b: 2 }], 't_swap');
    const log = newLog();
    render(<Live doc={story.doc} log={log}>{(studio) => <StructureCard card={story.card} message={story.message} studio={studio} />}</Live>);
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Undo' })));
    expect(applyOps(story.doc, log.ops[0]).pages[0].panels.map((p) => p.id)).toEqual(doc.pages[0].panels.map((p) => p.id));
    expect(await screen.findByRole('button', { name: 'Do it again' })).toBeInTheDocument();
    expect(screen.getByRole('status').textContent).toBe('Back to how it was.');
    expect(log.actions).toEqual([]);
  });

  it('a change with no Undo says so on its card', () => {
    const story = structureStory(structureGalleryDoc([3, 2]), [{ do: 'swap_panels', page: 1, a: 1, b: 2 }], 't_fixed');
    const item = { ...story.message.receipt!.items[0], undoable: false, undo: undefined, check: undefined };
    render(<Live doc={story.doc} log={newLog()}>{(studio) => <StructureCard card={story.card} message={{ ...story.message, receipt: { items: [item] } }} studio={studio} />}</Live>);
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('This one has no Undo. Say what to put back and I’ll change it.');
  });

  const drawnStory = () => {
    const doc = structureGalleryDoc([3, 2]);
    const drawn = { ...doc, pages: doc.pages.map((p) => (p.n === 1 ? { ...p, render: { ...p.render, status: 'ready', asset: { path: 'a.webp' } } } : p)) } as unknown as ComicDoc;
    return structureStory(drawn, [{ do: 'swap_panels', page: 1, a: 1, b: 2 }], 't_drawn');
  };

  it('a drawn page changes and draws only on Approve, at the price shown', async () => {
    const story = drawnStory();
    const log = newLog();
    render(<Live doc={story.doc} log={log}>{(studio) => <StructureCard card={story.card} message={story.message} studio={studio} />}</Live>);
    expect(screen.getByText(/nothing has changed yet/)).toBeInTheDocument();
    expect(log.ops).toEqual([]);
    await act(async () => void fireEvent.click(screen.getByTestId('structure-approve')));
    expect(log.ops).toHaveLength(1);
    expect(log.actions[0]).toMatchObject({ type: 'render_pages', pageIds: ['pg_1'], force: true, quotedUsd: expect.any(Number) });
    expect((log.actions[0] as { quotedUsd: number }).quotedUsd).toBeGreaterThan(0);
    expect(log.actions[1]).toMatchObject({ type: 'note_quiet', key: 'structure:t_drawn', hash: 'approved' });
  });

  it('a drawing that is refused puts the page back and says why', async () => {
    const story = drawnStory();
    const log = newLog();
    render(<Live doc={story.doc} log={log} draws={REFUSED}>{(studio) => <StructureCard card={story.card} message={story.message} studio={studio} />}</Live>);
    await act(async () => void fireEvent.click(screen.getByTestId('structure-approve')));
    expect(log.ops).toHaveLength(2);
    const back = applyOps(applyOps(story.doc, log.ops[0]), log.ops[1]);
    expect(back.pages[0].panels.map((p) => p.id)).toEqual(story.doc.pages[0].panels.map((p) => p.id));
    expect(await screen.findByText('Not enough left for this drawing. The chat says how to go on. The pages are back as they were.')).toBeInTheDocument();
    // Not approved: it can be asked for again, at the same price.
    expect(log.actions.map((a) => a.type)).toEqual(['render_pages']);
    expect(screen.getByTestId('structure-approve')).toBeInTheDocument();
    cleanup();
    render(<Live doc={story.doc} log={newLog()} draws={DOWN}>{(studio) => <StructureCard card={story.card} message={story.message} studio={studio} />}</Live>);
    await act(async () => void fireEvent.click(screen.getByTestId('structure-approve')));
    expect(await screen.findByText(`${DOWN.error} The pages are back as they were.`)).toBeInTheDocument();
  });

  it.each(NO_ANSWER)('when %s the change stays, the card says the drawing may be running, and it never asks to pay again', async (_when, draws) => {
    const story = drawnStory();
    const log = newLog();
    let land!: (f: (d: ComicDoc) => ComicDoc) => void;
    render(
      <Live doc={story.doc} log={log} draws={draws}>
        {(studio, setDoc) => {
          land = setDoc;
          return <StructureCard card={story.card} message={story.message} studio={studio} />;
        }}
      </Live>
    );
    await act(async () => void fireEvent.click(screen.getByTestId('structure-approve')));
    // One save: the change. Nothing was put back, so the picture that lands matches its page.
    expect(log.ops).toHaveLength(1);
    expect(screen.getByRole('status').textContent).toBe('The connection dropped. The drawing may still be running. It shows here when it lands.');
    expect(screen.queryByTestId('structure-approve')).toBeNull();
    expect(log.actions.map((a) => a.type)).toEqual(['render_pages']);
    // The new picture lands: the card is answered as approved.
    await act(async () => land((d) => ({ ...d, pages: d.pages.map((p) => (p.id === 'pg_1' ? { ...p, render: { ...p.render, asset: { ...p.render.asset!, path: 'b.webp' } } } : p)) })));
    expect(log.actions[1]).toMatchObject({ type: 'note_quiet', key: 'structure:t_drawn', hash: 'approved' });
  });

  it('a put-back that does not save says the pages kept the change', async () => {
    const doc = drawnStory().doc;
    const plan = planPlaced(doc, [{ do: 'swap_panels', pageId: 'pg_1', a: 'pn_1_1', b: 'pn_1_2' }], structureOptionsFor(doc, DEFAULT_CAPS));
    if (plan.ok === false) throw new Error(plan.reason);
    let saves = 0;
    const studio = { doc, caps: DEFAULT_CAPS, patch: async (_ops: DocOp[], opts?: { onFailed?: () => void }) => void ((saves += 1) === 2 && opts?.onFailed?.()), act: async () => DOWN } as unknown as StudioController;
    expect(await changeThenDraw(studio, doc, plan.ops, plan.draw, 0.07, 'Swap')).toEqual({ end: 'refused', words: `${DOWN.error} The pages kept the change. Undo puts them back.` });
  });

  it('a young creator reads no price and no top-up when the drawing is refused', async () => {
    const doc = drawnStory().doc;
    const studio = { doc, caps: { ...DEFAULT_CAPS, youngCreator: true }, patch: async () => undefined, act: async () => REFUSED } as unknown as StudioController;
    const out = await changeThenDraw(studio, doc, [{ op: 'page', id: 'pg_1', patch: { summary: 'Now.' } }], ['pg_1'], 0.07, 'Swap');
    expect(out).toEqual({ end: 'refused', words: 'Not enough drawing time left. Ask a grown-up for more. The pages are back as they were.' });
  });

  it('Not now costs nothing and changes nothing; a page changed since asks again', async () => {
    const story = drawnStory();
    const log = newLog();
    const { unmount } = render(<Live doc={story.doc} log={log}>{(studio) => <StructureCard card={story.card} message={story.message} studio={studio} />}</Live>);
    await act(async () => void fireEvent.click(screen.getByTestId('structure-not-now')));
    expect(log.ops).toEqual([]);
    expect(log.actions).toEqual([{ type: 'note_quiet', key: 'structure:t_drawn', hash: 'not_now', how: 'snooze' }]);
    unmount();
    const moved = applyOps(story.doc, [{ op: 'panel', pageId: 'pg_1', id: 'pn_1_1', patch: { action: 'Something else.' } }]);
    render(<Live doc={moved} log={newLog()}>{(studio) => <StructureCard card={story.card} message={story.message} studio={studio} />}</Live>);
    expect(screen.queryByTestId('structure-approve')).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('have changed since');
  });
});

describe('VariationsCard', () => {
  it('an approved version with no answer stays laid out, says so, and is not offered again', async () => {
    const plain = structureGalleryDoc([3, 3]);
    const doc = { ...plain, pages: plain.pages.map((p) => (p.n === 1 ? { ...p, render: { ...p.render, status: 'ready', asset: { path: 'a.webp' } } } : p)) } as unknown as ComicDoc;
    const card = versionsOf(doc, 't_versions');
    const log = newLog();
    render(<Live doc={doc} log={log} draws={NO_ANSWER[0][1]}>{(studio) => <VariationsCard card={card} studio={studio} />}</Live>);
    await act(async () => void fireEvent.click(screen.getAllByTestId('variation-tile')[1]));
    await act(async () => void fireEvent.click(screen.getByTestId('variation-approve')));
    expect(log.ops).toHaveLength(1);
    expect(screen.getByRole('status').textContent).toMatch(/^The connection dropped\. The drawing may still be running\./);
    expect(screen.queryByTestId('variation-approve')).toBeNull();
  });
});

describe('IdeasCard', () => {
  const doc = structureGalleryDoc([3, 3, 3, 4, 4, 3, 4]);
  const card = ideasCard('t_ideas', ideasFor(doc, { now: 1 }))!;

  it('Apply makes a free idea at once with Undo beside it; Not now remembers it', async () => {
    const log = newLog();
    render(<Live doc={doc} log={log}>{(studio) => <IdeasCard card={card} studio={studio} />}</Live>);
    const rows = screen.getAllByTestId('idea');
    expect(rows.length).toBeGreaterThan(1);
    const free = rows.find((_, i) => card.ideas[i].edits)!;
    await act(async () => void fireEvent.click(within(free).getByTestId('idea-apply')));
    expect(log.ops).toHaveLength(1);
    expect(log.actions).toEqual([]);
    await act(async () => void fireEvent.click(within(free).getByTestId('idea-undo')));
    expect(applyOps(applyOps(doc, log.ops[0]), log.ops[1]).pages.map((p) => p.panels.length)).toEqual(doc.pages.map((p) => p.panels.length));
    const other = rows.find((r) => r !== free)!;
    await act(async () => void fireEvent.click(within(other).getByTestId('idea-not-now')));
    expect(log.actions[0]).toMatchObject({ type: 'note_quiet', how: 'snooze', key: `idea:${other.getAttribute('data-idea')}` });
    expect(within(other).getByRole('status').textContent).toContain('Set aside');
  });

  it('an approved idea with no answer stays, says so, and is not offered again', async () => {
    const drawn = { ...doc, pages: doc.pages.map((p) => ({ ...p, render: { ...p.render, status: 'ready', asset: { path: `${p.id}.webp` } } })) } as unknown as ComicDoc;
    const offered = ideasCard('t_drawn_ideas', ideasFor(drawn, { now: 1 }))!;
    const log = newLog();
    render(<Live doc={drawn} log={log} draws={NO_ANSWER[0][1]}>{(studio) => <IdeasCard card={offered} studio={studio} />}</Live>);
    const row = screen.getAllByTestId('idea').find((r) => /^Approve/.test(within(r).queryByTestId('idea-apply')?.textContent ?? ''))!;
    await act(async () => void fireEvent.click(within(row).getByTestId('idea-apply')));
    expect(log.ops).toHaveLength(1);
    expect(log.actions.map((a) => a.type)).toEqual(['render_pages']);
    expect(within(row).getByRole('status').textContent).toMatch(/^The connection dropped\. The drawing may still be running\./);
    expect(within(row).queryByTestId('idea-apply')).toBeNull();
  });

  it('an idea in words is sent to the Director', async () => {
    const log = newLog();
    const said = { ...card, ideas: [{ id: 'same_shots:pg_1', title: 'Move the camera on page 1', why: 'It would change the pace.', stamps: card.ideas[0].stamps, say: 'Open page 1 wide.' }] };
    render(<Live doc={doc} log={log}>{(studio) => <IdeasCard card={said} studio={studio} />}</Live>);
    await act(async () => void fireEvent.click(screen.getByTestId('idea-apply')));
    expect(log.sent).toEqual(['Open page 1 wide.']);
    expect(log.ops).toEqual([]);
  });
});

it('the three cards are registered', () => {
  const types = featureModules().flatMap((m) => m.cards ?? []).map((c) => c.type);
  expect(types).toEqual(expect.arrayContaining(['structure_change', 'variations', 'ideas']));
  vi.restoreAllMocks();
});
