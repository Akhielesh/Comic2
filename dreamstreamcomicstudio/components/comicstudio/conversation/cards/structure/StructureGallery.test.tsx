// The three structure cards on the gallery's synthetic comic: what each shows, what a tap does, and that nothing spends
// or changes a drawn page before its Approve.

import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { applyOps, type DocOp, type StudioAction } from '../../../../../shared/comic/ops';
import type { ComicDoc } from '../../../../../shared/comic/doc';
import { DEFAULT_CAPS } from '../../../../../shared/comic/capabilities';
import { ideasCard, ideasFor } from '../../../../../shared/comic/ideas/doctor';
import type { StudioController } from '../../../types';
import { featureModules } from '../../../features';
import { IdeasCard } from './IdeasCard';
import { StructureCard } from './StructureCard';
import { StructureGallery, structureGalleryDoc, structureStory } from './StructureGallery';

beforeAll(() => {
  if (!window.matchMedia) window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
});
afterEach(cleanup);

/** A live studio over one comic that records what the card asked for. */
const Live: React.FC<{ doc: ComicDoc; log: { ops: DocOp[][]; actions: StudioAction[]; sent: string[] }; refuse?: boolean; children: (studio: StudioController) => React.ReactNode }> = ({ doc: first, log, refuse, children }) => {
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
      return action.type === 'render_pages' && refuse ? { ok: false, gated: false } : { ok: true, gated: false };
    },
    send: async (text: string) => {
      log.sent.push(text);
      return 'sent';
    }
  } as unknown as StudioController;
  return <>{children(studio)}</>;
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

  it('a drawing that is refused puts the page back', async () => {
    const story = drawnStory();
    const log = newLog();
    render(<Live doc={story.doc} log={log} refuse>{(studio) => <StructureCard card={story.card} message={story.message} studio={studio} />}</Live>);
    await act(async () => void fireEvent.click(screen.getByTestId('structure-approve')));
    expect(log.ops).toHaveLength(2);
    const back = applyOps(applyOps(story.doc, log.ops[0]), log.ops[1]);
    expect(back.pages[0].panels.map((p) => p.id)).toEqual(story.doc.pages[0].panels.map((p) => p.id));
    expect(await screen.findByText(/the pages are back as they were/)).toBeInTheDocument();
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
