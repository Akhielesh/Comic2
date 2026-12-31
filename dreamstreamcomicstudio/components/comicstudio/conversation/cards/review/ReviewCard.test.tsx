// The review in the chat (docs/features/comic-studio-v4.md § 6.11 In the chat): a fixed fault leaves the card, "Fix panel"
// opens that panel's fixes and spends nothing, a person on an allowance never sees a dollar sign, a long book stays short,
// and a comic saved before this card opens as it was. Synthetic comics only.
import React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { DEFAULT_CAPS, type StudioCaps } from '../../../../../shared/comic/capabilities';
import { bookReview, cardLines } from '../../../../../shared/comic/bookReview';
import { coverSpecHash, normalizeDoc, pageSpecHash, variantFor, type AssetRef, type ComicDoc, type Page } from '../../../../../shared/comic/doc';
import { applyOps, type DocOp, type StudioAction } from '../../../../../shared/comic/ops';
import { partsOf } from '../../../../../shared/comic/parts';
import type { ReviewCard as ReviewData } from '../../../../../shared/comic/review/card';
import { makeQaDoc } from '../../../testing/qaFixtures';
import type { StudioController } from '../../../types';
import { COMPOSE_EVENT, type ComposeRequest } from '../../composerBus';
import { REVIEW_FAILED } from '../../../review/reviewModel';
import { REVIEW_LINES_SHOWN, ReviewCard } from './ReviewCard';

vi.mock('../../../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-review-card' } }) }));

// The two screens a button opens are lazy chunks: load them first, so a wait below is for the opening itself.
beforeAll(async () => {
  await import('../../../layout/direct/PanelSheet');
  await import('../../../review/ReviewScreen');
});
beforeEach(() => {
  window.matchMedia = ((q: string) => ({ matches: q.includes('reduced-motion'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined })) as never;
  try {
    window.localStorage.clear();
  } catch {
    /* no storage */
  }
});
afterEach(cleanup);

const AT = 1_700_000_000_000;
type Finding = { id: string; panel: number; severity: 'minor' | 'major'; note: string };

/** A finished wordless book: every page and the cover drawn from what the comic says now, every page checked, nothing noted. */
const finished = (pages = 4): ComicDoc => {
  const doc = makeQaDoc('deep-40p');
  doc.pages = doc.pages.slice(0, pages).map((p) => ({ ...p, balloons: [], panels: p.panels.map((x) => ({ ...x, lines: [] })) }) as Page);
  for (const p of doc.pages) {
    const qc = { score: 0.9, issues: [], checkedAt: AT, findings: [], boxesFrom: 'vision', panelBoxes: p.panels.map((_, i) => ({ x: 0, y: i / p.panels.length, w: 1, h: 1 / p.panels.length })), beats: p.panels.map((_, i) => i + 1), crosses: [], panelShapes: p.panels.map(() => 'rect') };
    p.render = { ...p.render, status: 'ready', specHash: pageSpecHash(doc, p), parts: partsOf(doc, p), qc } as Page['render'];
  }
  doc.cover = { ...doc.cover, render: { ...doc.pages[0].render, qc: undefined, parts: undefined, specHash: coverSpecHash(doc) } };
  return { ...doc, gate: null, workPlan: undefined } as ComicDoc;
};
const page = (doc: ComicDoc, n: number, edit: (p: Page) => Page): ComicDoc => ({ ...doc, pages: doc.pages.map((p) => (p.n === n ? edit(p) : p)) });
const noted = (doc: ComicDoc, n: number, findings: Finding[]): ComicDoc =>
  page(doc, n, (p) => ({ ...p, render: { ...p.render, qc: { ...p.render.qc, findings: findings.map((f) => ({ ...f, kind: 'identity' as const })) } } }) as Page);
const cardOf = (doc: ComicDoc, extra: Partial<ReviewData> = {}): ReviewData => ({ type: 'review', id: 'rv_1', lines: cardLines(bookReview(doc).lines), ...extra });

const GOVERNED: StudioCaps = { ...DEFAULT_CAPS, usage: { governed: true, pctLeft: 62, exhausted: false, pctPerStandardPage: 2 } } as StudioCaps;
const OWN_KEY: StudioCaps = { ...DEFAULT_CAPS, byok: true };

interface Log {
  ops: DocOp[][];
  actions: StudioAction[];
  sent: string[];
  client: unknown[];
}
const newLog = (): Log => ({ ops: [], actions: [], sent: [], client: [] });
/** A live studio over one comic that records what the card asked for; `set` changes the comic as the studio would. */
const Live: React.FC<{ doc: ComicDoc; log: Log; caps?: StudioCaps; over?: Partial<Record<keyof StudioController, unknown>>; children: (studio: StudioController, set: (edit: (d: ComicDoc) => ComicDoc) => void) => React.ReactNode }> = ({ doc: first, log, caps = GOVERNED, over, children }) => {
  const [doc, setDoc] = React.useState(first);
  const studio = {
    doc,
    caps,
    byok: !!caps.byok,
    busy: false,
    // As the signer answers: the smallest stored copy that is wide enough, or the path it was asked for.
    urlFor: (asset?: AssetRef | string | null, opts?: { width?: number }) => {
      if (!asset) return undefined;
      return `https://pictures.test/${typeof asset === 'string' ? asset : variantFor(asset, opts?.width ?? Infinity).path}`;
    },
    patch: async (ops: DocOp[]) => {
      log.ops.push(ops);
      setDoc((d) => applyOps(d, ops));
    },
    act: async (action: StudioAction) => {
      log.actions.push(action);
      return { ok: true, aborted: false, retryable: false, gated: false };
    },
    send: async (text: string) => {
      log.sent.push(text);
      return 'sent';
    },
    runClientAction: (action: unknown) => void log.client.push(action),
    ...over
  } as unknown as StudioController;
  return <>{children(studio, setDoc)}</>;
};
const setup = (doc: ComicDoc, card: ReviewData, opts: { caps?: StudioCaps; over?: Partial<Record<keyof StudioController, unknown>> } = {}) => {
  const log = newLog();
  let set: (edit: (d: ComicDoc) => ComicDoc) => void = () => undefined;
  const view = render(
    <Live doc={doc} log={log} {...opts}>
      {(studio, change) => {
        set = change;
        return <ReviewCard card={card} studio={studio} />;
      }}
    </Live>
  );
  return { log, view, change: (edit: (d: ComicDoc) => ComicDoc) => act(async () => set(edit)) };
};
const lineTexts = (): string[] => screen.queryAllByTestId('review-line').map((l) => l.querySelector('p')!.textContent ?? '');

const LANTERN: Finding = { id: 'f1', panel: 2, severity: 'major', note: 'the lantern is in the wrong hand' };
const DARK: Finding = { id: 'f2', panel: 0, severity: 'major', note: 'The page reads very dark' };

describe('ReviewCard', () => {
  it('lists the faults page by page: a small picture, the fault in plain words, one button each', () => {
    const doc = noted(noted(finished(), 3, [DARK]), 2, [LANTERN]);
    const { log } = setup(doc, cardOf(doc));
    const groups = screen.getAllByTestId('review-group');
    expect(groups.map((g) => g.querySelector('p')!.textContent)).toEqual(['Page 2', 'Page 3']);
    expect(lineTexts()).toEqual(['Panel 2: the lantern is in the wrong hand', 'The page reads very dark']);
    expect(groups.map((g) => within(g).getAllByRole('button').map((b) => b.textContent))).toEqual([['Fix panel 2'], ['Open page 3']]);
    // The heading beside it says which page: the picture itself is silent, and small.
    const img = groups[0].querySelector('img')!;
    expect(img.getAttribute('alt')).toBe('');
    expect(img.closest('[aria-hidden]')).not.toBeNull();
    expect(img.getAttribute('srcset')).toMatch(/ 480w$/);
    expect(img.hasAttribute('data-heavy-img')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Open page 3' }));
    expect(log.client).toEqual([{ type: 'open_page', pageId: doc.pages[2].id }]);
  });

  it('a fixed fault leaves the card, and so does one that was set aside', async () => {
    const doc = noted(noted(finished(), 3, [DARK]), 2, [LANTERN]);
    const { change } = setup(doc, cardOf(doc));
    expect(lineTexts()).toHaveLength(2);
    // The page was drawn again and its new check notes nothing.
    await change((d) => noted(d, 2, []));
    await waitFor(() => expect(lineTexts()).toEqual(['The page reads very dark']));
    expect(screen.getByText(/1 left/)).toBeInTheDocument();
    await change((d) => page(d, 3, (p) => ({ ...p, render: { ...p.render, qc: { ...p.render.qc, findings: [{ ...DARK, kind: 'identity', dismissed: true }] } } }) as Page));
    await waitFor(() => expect(lineTexts()).toEqual([]));
    expect(screen.getByText('Nothing left to look at here.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'See the whole review' })).toBeInTheDocument();
  });

  it('a page being drawn again is said, not called fixed', async () => {
    const doc = noted(finished(), 2, [LANTERN]);
    const { change } = setup(doc, cardOf(doc));
    await change((d) => page(d, 2, (p) => ({ ...p, render: { ...p.render, status: 'rendering' } }) as Page));
    await waitFor(() => expect(screen.getByText('Page 2 is being drawn again.')).toBeInTheDocument());
    expect(screen.queryByText('Nothing left to look at here.')).toBeNull();
  });

  it('a new drawing that failed is said, not called fixed; the rest of the list stays beside it', async () => {
    const doc = noted(noted(finished(), 3, [DARK]), 2, [LANTERN]);
    const { change } = setup(doc, cardOf(doc));
    const status = (n: number, s: string) => change((d) => page(d, n, (p) => ({ ...p, render: { ...p.render, status: s } }) as Page));
    await status(2, 'rendering');
    await waitFor(() => expect(screen.getByText('Page 2 is being drawn again.')).toBeInTheDocument());
    expect(lineTexts()).toEqual(['The page reads very dark']);
    await status(2, 'failed');
    await waitFor(() => expect(screen.getByText('Page 2 could not be drawn again, so the old drawing is still there.')).toBeInTheDocument());
    expect(lineTexts()).toEqual(['The page reads very dark']);
    await status(3, 'failed');
    await waitFor(() => expect(screen.getByText('2 pictures could not be drawn again, so the old ones are still there.')).toBeInTheDocument());
    expect(screen.queryByText('Nothing left to look at here.')).toBeNull();
  });

  it('keyboard: closing the panel’s fixes gives focus back to the button that opened them', async () => {
    const doc = noted(finished(), 2, [LANTERN]);
    setup(doc, cardOf(doc));
    const button = screen.getByRole('button', { name: 'Fix panel 2, page 2' });
    button.focus();
    await act(async () => void fireEvent.click(button));
    await screen.findByTestId('panel-sheet');
    await act(async () => void fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' }));
    await waitFor(() => expect(screen.queryByTestId('panel-sheet')).toBeNull());
    expect(document.activeElement).toBe(button);
  });

  it('"Fix panel" opens that panel’s fixes and spends nothing', async () => {
    const doc = noted(finished(), 2, [LANTERN]);
    const { log } = setup(doc, cardOf(doc));
    const button = screen.getByRole('button', { name: 'Fix panel 2, page 2' });
    await act(async () => void fireEvent.click(button));
    const sheet = await screen.findByTestId('panel-sheet');
    expect(within(sheet).getByRole('tab', { selected: true }).textContent).toMatch(/Fix/);
    expect(log.actions).toEqual([]);
    expect(log.ops).toEqual([]);
    expect(log.sent).toEqual([]);
  });

  it.each([
    ['on the allowance', GOVERNED],
    ['on their own key', OWN_KEY]
  ])('no dollar sign and no price anywhere on the card, %s', (_who, caps) => {
    const doc = noted(noted(finished(), 3, [DARK]), 2, [LANTERN]);
    const { view } = setup(doc, cardOf(doc), { caps });
    expect(view.container.textContent).not.toMatch(/[$¢]|\d\s?%/);
    expect(Array.from(view.container.querySelectorAll('[aria-label]')).map((n) => n.getAttribute('aria-label')).join(' ')).not.toMatch(/[$¢]|\d\s?%/);
  });

  // The big-picture Panel sheet (young and simple creators, and every comic for children) has no Fix tab.
  it.each<[string, StudioCaps, (doc: ComicDoc) => ComicDoc]>([
    ['a young creator', { ...GOVERNED, simple: true, youngCreator: true }, (d) => d],
    ['the simple voice', { ...GOVERNED, simple: true }, (d) => ({ ...d, settings: { ...d.settings, voice: 'simple' } })],
    ['an adult making a comic for children', GOVERNED, (d) => ({ ...d, brief: { ...d.brief, audience: 'ages 5 to 8' } })]
  ])('%s: a fault in a panel opens its page, whose own fixes are there, once per page', async (_who, caps, made) => {
    const lost: Finding = { id: 'f3', panel: 1, severity: 'major', note: 'the kite is missing' };
    const doc = made(noted(finished(), 2, [LANTERN, lost]));
    const { log } = setup(doc, cardOf(doc), { caps });
    expect(lineTexts()).toHaveLength(2);
    const group = screen.getByTestId('review-group');
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual(['Open page 2']);
    await act(async () => void fireEvent.click(within(group).getByRole('button', { name: 'Open page 2' })));
    expect(log.client).toEqual([{ type: 'open_page', pageId: doc.pages[1].id }]);
    expect(screen.queryByTestId('panel-sheet')).toBeNull();
  });

  it('the panel’s fixes show an allowance as a share, never a dollar sign', async () => {
    const doc = noted(finished(), 2, [LANTERN]);
    setup(doc, cardOf(doc));
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Fix panel 2, page 2' })));
    expect((await screen.findByTestId('panel-sheet')).textContent).not.toMatch(/\$/);
  });

  it('a free fix runs, says so, and then offers the place to do it by hand when the note is still there', async () => {
    const doc = makeQaDoc('deep-40p');
    const small = bookReview(doc, { each: true }).lines.find((l) => l.note?.fix?.kind === 'relayout')!;
    expect(small.place.kind).toBe('page');
    const card: ReviewData = { type: 'review', id: 'rv_1', lines: [small.key], about: [(small.place as { pageId: string }).pageId] };
    const { log } = setup(doc, card);
    const n = (small.place as { n: number }).n;
    const button = within(screen.getByTestId('review-line')).getByRole('button');
    expect(button.textContent).toBe(`${small.act.label} · Free`);
    await act(async () => void fireEvent.click(button));
    expect(log.actions).toEqual([{ type: 'relayout_balloons', pageId: (small.place as { pageId: string }).pageId }]);
    expect(screen.getByRole('status').textContent).toBe('Done. Undo is in the studio.');
    expect(within(screen.getByTestId('review-line')).getByRole('button').textContent).toBe(`Open page ${n}`);
  });

  it('a free fix the studio refused never says "Done"', async () => {
    const doc = makeQaDoc('deep-40p');
    const small = bookReview(doc, { each: true }).lines.find((l) => l.note?.fix?.kind === 'relayout')!;
    const card: ReviewData = { type: 'review', id: 'rv_1', lines: [small.key], about: [(small.place as { pageId: string }).pageId] };
    setup(doc, card, { over: { act: async () => ({ ok: false, aborted: false, retryable: true, gated: false }) } });
    await act(async () => void fireEvent.click(within(screen.getByTestId('review-line')).getByRole('button')));
    expect(screen.getByRole('status').textContent).toBe(REVIEW_FAILED);
    expect(within(screen.getByTestId('review-line')).getByRole('button').textContent).toBe(`${small.act.label} · Free`);
  });

  it('a 24-page book with 40 notes shows its most serious few, then all of them on a tap', () => {
    let doc = finished(24);
    let left = 40;
    for (const p of doc.pages) {
      const count = Math.min(left, 2);
      left -= count;
      doc = noted(doc, p.n, Array.from({ length: count }, (_, i) => ({ id: `f${i}`, panel: i + 1, severity: p.n === 9 && i === 0 ? 'major' : 'minor', note: `the kite is a different shape (${p.n}.${i + 1})` })));
    }
    const all = bookReview(doc).lines;
    expect(all.length).toBeGreaterThanOrEqual(40);
    setup(doc, cardOf(doc));
    expect(lineTexts()).toHaveLength(REVIEW_LINES_SHOWN);
    // The one serious fault is on the short list although it is on page 9.
    expect(lineTexts().join(' ')).toContain('(9.1)');
    const more = screen.getByRole('button', { name: `Show all ${all.length}` });
    expect(more.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(more);
    expect(lineTexts()).toHaveLength(all.length);
    expect(screen.getAllByTestId('review-group').length).toBeLessThanOrEqual(25);
    const fewer = screen.getByRole('button', { name: 'Show fewer' });
    expect(fewer.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(fewer);
    expect(lineTexts()).toHaveLength(REVIEW_LINES_SHOWN);
  });

  it('a page and a cover that changed since they were drawn are listed too', () => {
    const doc = finished();
    doc.pages[3] = { ...doc.pages[3], panels: doc.pages[3].panels.map((p, i) => (i === 0 ? { ...p, action: 'The runner stops at the edge of a wet roof' } : p)) } as Page;
    const changed = { ...doc, cover: { ...doc.cover, title: 'Another title' } } as ComicDoc;
    setup(changed, cardOf(changed));
    const groups = screen.getAllByTestId('review-group');
    expect(groups.map((g) => g.querySelector('p')!.textContent)).toEqual(['Page 4', 'The cover']); // the cover shows the pages, so it comes last
    expect(within(groups[1]).getByRole('button').textContent).toBe('Open the cover');
    expect(lineTexts()[0]).toMatch(/^Changed since it was drawn: panel 1/);
  });

  it('"See the whole review" opens the full review over the studio, not inside the chat column', async () => {
    const doc = noted(finished(), 2, [LANTERN]);
    const { view, log } = setup(doc, cardOf(doc));
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'See the whole review' })));
    const dialog = await screen.findByRole('dialog', { name: 'Review my comic' });
    expect(view.container.contains(dialog)).toBe(false);
    expect(log.actions).toEqual([]);
  });

  it('with nothing noted on the page they named, it says what that means and offers a closer look', async () => {
    const doc = finished();
    const { log } = setup(doc, { type: 'review', id: 'rv_1', lines: [], about: [doc.pages[2].id] });
    expect(screen.getByText('Nothing noted on page 3. That is the check made when the page was drawn, not a new look at the picture.')).toBeInTheDocument();
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Look closer at page 3' })));
    expect(log.sent).toEqual(['Look closer at page 3 and tell me what you see.']);
    cleanup();
    // The Director has just looked at it: the same look is not offered again.
    setup(doc, { type: 'review', id: 'rv_1', lines: [], about: [doc.pages[2].id], looked: true });
    expect(screen.queryByRole('button', { name: /Look closer/ })).toBeNull();
  });

  it('a "Look closer" the studio could not take goes to the message box', async () => {
    const doc = finished();
    const composed: ComposeRequest[] = [];
    const heard = (e: Event) => void composed.push((e as CustomEvent<ComposeRequest>).detail);
    window.addEventListener(COMPOSE_EVENT, heard);
    try {
      setup(doc, { type: 'review', id: 'rv_1', lines: [], about: [doc.pages[0].id] }, { over: { send: async () => 'refused' } });
      await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Look closer at page 1' })));
      await waitFor(() => expect(composed.some((c) => c.text === 'Look closer at page 1 and tell me what you see.')).toBe(true));
    } finally {
      window.removeEventListener(COMPOSE_EVENT, heard);
    }
  });

  it('keyboard: when a fixed line leaves with its button, focus goes on to the next line', async () => {
    const base = makeQaDoc('deep-40p');
    const smalls = bookReview(base, { each: true }).lines.filter((l) => l.note?.fix?.kind === 'relayout').slice(0, 2);
    const about = smalls.map((l) => (l.place as { pageId: string }).pageId);
    const { change } = setup(base, { type: 'review', id: 'rv_1', lines: smalls.map((l) => l.key), about });
    const [first] = screen.getAllByTestId('review-line').map((l) => within(l).getByRole('button'));
    first.focus();
    await act(async () => void fireEvent.click(first));
    expect(document.activeElement).toBe(within(screen.getAllByTestId('review-line')[0]).getByRole('button'));
    await change((d) => page(d, (smalls[0].place as { n: number }).n, (p) => ({ ...p, balloons: [], panels: p.panels.map((x) => ({ ...x, lines: [] })) }) as Page));
    await waitFor(() => expect(screen.getAllByTestId('review-line')).toHaveLength(1));
    expect(document.activeElement).toBe(within(screen.getByTestId('review-line')).getByRole('button'));
  });

  it('a held-back picture is never shown on the card', () => {
    const doc = noted(finished(), 2, [LANTERN]);
    const held = page(doc, 2, (p) => ({ ...p, render: { ...p.render, asset: { ...p.render.asset!, safety: { quarantined: true } } } }) as unknown as Page);
    const { view: seen } = setup(doc, cardOf(doc));
    expect(seen.container.querySelectorAll('img')).toHaveLength(1);
    cleanup();
    const { view } = setup(held, { type: 'review', id: 'rv_1', lines: ['changed:cover', ...cardLines(bookReview(doc).lines)] });
    expect(view.container.querySelectorAll('img')).toHaveLength(0);
  });
});

describe('a comic saved before this card', () => {
  it('opens unchanged, and a broken review card is dropped, never the conversation', () => {
    const old = makeQaDoc('chat-14');
    const before = JSON.stringify(normalizeDoc(old).conversation);
    expect(before).not.toContain('"review"');
    expect(JSON.stringify(normalizeDoc(JSON.parse(JSON.stringify(old))).conversation)).toBe(before);
    const last = old.conversation[old.conversation.length - 1];
    const broken = { ...old, conversation: [...old.conversation.slice(0, -1), { ...last, cards: [...(last.cards ?? []), { type: 'review' }, { type: 'review', id: 'rv', lines: ['changed:cover', 4] }] }] } as unknown as ComicDoc;
    const cards = normalizeDoc(broken).conversation.at(-1)!.cards!;
    expect(cards.filter((c) => c.type === 'review')).toEqual([{ type: 'review', id: 'rv', lines: ['changed:cover'] }]);
  });
});
