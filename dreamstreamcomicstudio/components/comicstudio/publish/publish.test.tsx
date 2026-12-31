// The Publish sheet's release look (PUB-1; docs/features/publishing-releases.md): the flow model (taps, summary,
// readiness line, suggestions, free ops), every link-card design drawn from the plan, the designers' free taps, the
// kids' picture pick, the published moment, the release look card's Undo, and the Share sheet's tap budgets (a kid
// publishes in 2 taps, anyone else in 3) with no price on the button. Synthetic comics only; nothing spends.
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComicDoc } from '../../../shared/comic/doc';
import { applyOps } from '../../../shared/comic/ops';
import type { PublicationOwnerView } from '../../../shared/comic/publication';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities';
import { CARD_TEMPLATES } from '../../../shared/comic/release/card';
import { releaseLookOf } from '../../../shared/comic/release/look';
import { estimateMeasure } from '../../../shared/comic/lettering/layout';
import { releaseDoc } from '../../../shared/comic/release/__fixtures__/releaseDoc';
import { copyCheck, copyFactsOf } from '../../../shared/comic/release/copyCheck';
import { makeFakeStudio, makeSampleDoc } from '../conversation/testing/fixtures';
import { resetBackStack } from '../mobile/backStack';
import type { StudioController } from '../types';
import { CardArt } from './CardArt';
import { CardDesigner } from './CardDesigner';
import { CoverDesigner } from './CoverDesigner';
import { KidsPicturePick } from './KidsPicturePick';
import { LookDesigner } from './LookDesigner';
import { PublishedMoment } from './PublishedMoment';
import { ReleaseLookChatCard } from './ReleaseLookCard';
import { nudgeBox } from './CropPicker';
import {
  audienceOf,
  badgeOps,
  cardOps,
  cardPlanFor,
  kickerOps,
  lineSuggestions,
  lookSummary,
  presetOps,
  readinessLine,
  templateStates,
  thirdNow,
  thirdOps
} from './publishFlowModel';

vi.mock('../studioApi', async (orig) => {
  const mod = await orig<typeof import('../studioApi')>();
  return { ...mod, publishComic: vi.fn(), updatePublication: vi.fn(), unpublishComic: vi.fn(), regeneratePublicationLink: vi.fn() };
});
import * as api from '../studioApi';
import { ShareSheet } from '../share/ShareSheet';
import { ShareButton } from '../share/ShareButton';

const SLUG = 'Pb1dEf6hIj9kLm2nP';
const view = (over: Partial<PublicationOwnerView> = {}): PublicationOwnerView => ({
  visibility: 'unlisted',
  status: 'live',
  slug: SLUG,
  url: `https://comics.dreamstreamstudio.ai/c/${SLUG}`,
  languages: ['en'],
  defaultLang: 'en',
  allowDownload: true,
  allowEmbed: true,
  showCreator: false,
  publishedRev: 4,
  docRev: 4,
  behind: false,
  readiness: { ok: true, drawnPages: 4, plannedPages: 4, missing: [], stalePages: [], safety: { status: 'cleared', blockedPages: [], reasons: [] }, languages: [{ lang: 'en', publishable: true, blocking: [] }] },
  ...over
});
const NEVER = view({ visibility: 'private', status: null, slug: undefined, url: undefined, stats: undefined });

/** A local studio over the release fixture: patches apply to the copy; acts are recorded. */
const localStudio = (doc: ComicDoc, caps: StudioCaps = DEFAULT_CAPS) => {
  const acts: unknown[] = [];
  const patches: unknown[][] = [];
  let current = doc;
  const studio = {
    get doc() {
      return current;
    },
    caps,
    publication: null,
    urlFor: (a?: { path?: string } | string | null) => (typeof a === 'string' ? a : a?.path ? `https://img.test/${a.path}` : undefined),
    patch: vi.fn(async (ops) => {
      patches.push(ops);
      current = applyOps(current, ops);
    }),
    act: vi.fn(async (a) => {
      acts.push(a);
      return undefined;
    })
  } as unknown as StudioController;
  return { studio, acts, patches, doc: () => current };
};

beforeEach(() => {
  window.matchMedia = ((q: string) => ({ matches: q.includes('min-width: 1024px'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  resetBackStack();
});
afterEach(() => {
  vi.clearAllMocks();
  resetBackStack();
});

describe('publishFlowModel', () => {
  it('a kid is anyone simple or young; everyone else gets the full sheet', () => {
    expect(audienceOf({ simple: true })).toBe('kid');
    expect(audienceOf({ youngCreator: true })).toBe('kid');
    expect(audienceOf(DEFAULT_CAPS)).toBe('adult');
  });

  it('sums the look up in one row, and says the first thing that is not ready', () => {
    const doc = releaseDoc();
    expect(lookSummary(doc)).toBe('Look · As drawn · Cover card');
    const designed = applyOps(doc, [...presetOps(doc, 'storybook'), ...cardOps(doc, { template: 'poster' })]);
    expect(lookSummary(designed)).toBe('Look · Poster card · Storybook title');
    expect(readinessLine([{ ok: true, text: '6 of 6 pages drawn' }, { ok: 'warn', text: 'No cover yet — the preview uses page 1' }])).toEqual({ text: 'No cover yet — the preview uses page 1', ready: false, fix: 'cover' });
    expect(readinessLine([{ ok: true, text: 'Cover ready' }])).toEqual({ text: 'Ready to publish', ready: true });
  });

  it('suggests at most three card lines, each naming someone or somewhere from the book and passing the copy rules', () => {
    const doc = releaseDoc();
    const lines = lineSuggestions(doc);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.length).toBeLessThanOrEqual(3);
    const facts = copyFactsOf(doc);
    for (const l of lines) expect(copyCheck(l, facts, { max: 40, needName: true }).ok).toBe(true);
    // Nothing from the ending (page 5: "The thief was the moon all along.").
    expect(lines.join(' ')).not.toMatch(/moon/);
  });

  it('every design tap is a free client op that round-trips: kicker, badge, third, preset, card', () => {
    const doc = releaseDoc();
    const a = applyOps(doc, [...kickerOps(doc, '  Book one '), ...badgeOps(doc, 'No. 2')]);
    expect([a.cover.kicker, a.cover.badge]).toEqual(['Book one', { kind: 'text', text: 'No. 2' }]);
    const b = applyOps(a, [...kickerOps(a, ''), ...badgeOps(a, '')]);
    expect(b.cover).not.toHaveProperty('kicker');
    expect(b.cover).not.toHaveProperty('badge');
    const c = applyOps(doc, thirdOps(doc, 'bottom'));
    expect(thirdNow(c)).toBe('bottom');
    expect(cardOps(doc, { template: 'cover' })).toEqual([{ op: 'release', card: null }]);
    expect(templateStates(doc).issue.ok).toBe(false);
    expect(templateStates(applyOps(doc, badgeOps(doc, 'No. 3'))).issue.ok).toBe(true);
  });
});

describe('CardArt', () => {
  it.each(CARD_TEMPLATES)('draws the %s design from its plan (pictures from the comic, words as planned)', (template) => {
    const doc = applyOps(releaseDoc(), badgeOps(releaseDoc(), 'No. 2'));
    const plan = cardPlanFor(doc, { rating: 'PG' } as PublicationOwnerView, { template, ...(template === 'poster' ? { line: 'Mira and the Lantern Market' } : {}) }, estimateMeasure);
    const { container } = render(<CardArt plan={plan} doc={doc} urlFor={(a) => (a && typeof a !== 'string' ? `https://img.test/${a.path}` : undefined)} squareGuide label="card" />);
    const svg = container.querySelector('svg[data-card-template]')!;
    expect(svg.getAttribute('data-card-template')).toBe(template);
    expect(svg.getAttribute('viewBox')).toBe('0 0 1200 630');
    expect(container.querySelectorAll('image').length).toBeGreaterThan(0);
    const words = [...container.querySelectorAll('text')].map((t) => t.textContent).join(' ');
    if (template !== 'quote') expect(words).toMatch(/Lantern/i);
    expect(words).toContain('Rated PG');
    expect(container.querySelector('[data-square-guide]')).not.toBeNull();
  });
});

describe('designers', () => {
  it('the cover designer: masthead tiles change the look for free; Use a page’s picture cuts a part of a page, free; another cover states its price', async () => {
    const doc = releaseDoc();
    doc.cover = { ...doc.cover, lettering: 'overlay' };
    const { studio, acts, doc: now } = localStudio(doc);
    render(<CoverDesigner studio={studio} doc={doc} />);
    fireEvent.click(screen.getByRole('radio', { name: /Storybook/ }));
    expect(releaseLookOf(now()).preset).toBe('storybook');
    fireEvent.click(screen.getByRole('button', { name: /^Use a page’s picture · Free$/ }));
    const pick = await screen.findByRole('radiogroup', { name: 'Pick a picture for the cover' });
    expect(within(pick).getAllByRole('radio').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /Use this picture · Free/ }));
    await waitFor(() => expect(acts).toEqual([expect.objectContaining({ type: 'cover_from_page', pageId: expect.stringMatching(/^pg_/) })]));
    const paint = screen.getByRole('button', { name: /^Make another cover · / });
    fireEvent.click(paint);
    await waitFor(() => expect(acts[1]).toMatchObject({ type: 'render_cover', quotedUsd: expect.any(Number) }));
  });

  it('"Back to the cover you had" only while the cover shows the cut that took its place', () => {
    const doc = releaseDoc();
    const asset = doc.cover.render.asset!;
    const cut = { ...asset, path: asset.path.replace(/[^/]+$/, 'cut.webp') };
    const source = { kind: 'page' as const, pageId: doc.pages[0].id, box: { x: 0, y: 0, w: 1, h: 1 }, prev: { path: asset.path } };
    const shown = { ...doc, cover: { ...doc.cover, source, render: { ...doc.cover.render, asset: cut, origin: 'derived' as const, parentPath: doc.pages[0].render.asset!.path, history: [asset] } } } as ComicDoc;
    const view = render(<CoverDesigner studio={localStudio(shown).studio} doc={shown} />);
    expect(screen.getByRole('button', { name: 'Back to the cover you had' })).toBeEnabled();
    // Another cover was painted since: there is nothing to go back from.
    const painted = { ...shown, cover: { ...shown.cover, render: { ...shown.cover.render, asset: { ...asset, path: asset.path.replace(/[^/]+$/, 'new.webp') }, origin: 'render' as const, parentPath: undefined, history: [cut, asset] } } } as ComicDoc;
    view.rerender(<CoverDesigner studio={localStudio(painted).studio} doc={painted} />);
    expect(screen.queryByRole('button', { name: 'Back to the cover you had' })).toBeNull();
  });

  it('on the allowance the painted cover reads as a share of the usage, never dollars', () => {
    const doc = releaseDoc();
    const { studio } = localStudio(doc, { ...DEFAULT_CAPS, usage: { governed: true, pctLeft: 60, exhausted: false, pctPerStandardPage: 2 } });
    render(<CoverDesigner studio={studio} doc={doc} />);
    const paint = screen.getByRole('button', { name: /^Make another cover/ });
    expect(paint.textContent).not.toMatch(/\$|¢|cents/);
  });

  it.each([
    ['on the person’s own key', { ...DEFAULT_CAPS, byok: true }],
    ['on the allowance', { ...DEFAULT_CAPS, usage: { governed: true, pctLeft: 60, exhausted: false, pctPerStandardPage: 2 } }]
  ])('%s: while the Book card or its run draws the comic, the cover has no price here; the free choices stay', (_, caps) => {
    const step = { id: 's1', kind: 'cover' as const, label: 'Paint the cover', count: 1, usd: 0.08, status: 'todo' as const };
    const at = (status: 'proposed' | 'running' | 'paused' | 'declined') => {
      const doc = releaseDoc();
      doc.workPlan = { id: 'wp_1', kind: 'run', status, createdAt: 1, steps: [step] };
      return <CoverDesigner studio={localStudio(doc, caps).studio} doc={doc} />;
    };
    const view = render(at('proposed'));
    for (const [status, line] of [
      ['proposed', 'Your Book card has the price. Approve it in the chat.'],
      ['running', 'Your cover is being drawn.'],
      ['paused', 'The drawing is paused. Resume or end it in the chat.']
    ] as const) {
      view.rerender(at(status));
      expect(screen.getByText(line)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Make (the|another) cover/ })).toBeNull();
      // Not on "Make the title editable" either: that draws the cover too.
      expect(view.container.textContent).not.toMatch(/\$|¢|% of your usage/);
      expect(screen.getByRole('button', { name: 'Use a page’s picture · Free' })).toBeEnabled();
    }
    view.rerender(at('declined'));
    expect(screen.getByRole('button', { name: /^Make another cover · / })).toBeEnabled();
  });

  it('a comic with no cover yet offers to make one', () => {
    const doc = releaseDoc();
    doc.cover = { ...doc.cover, render: { status: 'none', history: [] } };
    render(<CoverDesigner studio={localStudio(doc).studio} doc={doc} />);
    expect(screen.getByRole('button', { name: /^Make the cover · / })).toBeEnabled();
  });

  it('a book without a cover offers none to paint: it says where reading starts, and puts the cover back for free', async () => {
    const doc = releaseDoc();
    doc.book = { titlePage: false, endPage: true, backCover: 'auto', firstPageRight: true, uniformTrim: true, auto: [], cover: 'none' };
    const { studio, acts, doc: now } = localStudio(doc);
    render(<CoverDesigner studio={studio} doc={doc} />);
    expect(screen.getByText('Your book has no cover. Readers start on page 1.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Make |a page’s picture/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Put the cover back' }));
    await waitFor(() => expect(now().book?.cover).not.toBe('none'));
    expect(acts).toEqual([]);
  });

  it('a handmade book keeps its cover: no cover choices at all', () => {
    const doc = { ...releaseDoc(), handmade: { v: 1 } as unknown as ComicDoc['handmade'] };
    const { studio } = localStudio(doc);
    render(<CoverDesigner studio={studio} doc={doc} />);
    expect(screen.getByText(/kept exactly as drawn/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Make |a page’s picture/ })).toBeNull();
  });

  it('the card designer: a design the comic cannot draw says why; a line from the story applies at once', async () => {
    const doc = releaseDoc();
    const { studio, doc: now } = localStudio(doc);
    const { rerender } = render(<CardDesigner studio={studio} doc={doc} />);
    const issue = screen.getByRole('radio', { name: /Issue/ });
    expect(issue).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: /Poster/ }));
    expect(now().release?.card?.template).toBe('poster');
    rerender(<CardDesigner studio={studio} doc={now()} />);
    const lines = screen.getByRole('group', { name: 'Lines from your story' });
    const first = within(lines).getAllByRole('button')[0];
    fireEvent.click(first);
    expect(now().release?.card?.line).toBe(first.textContent);
  });

  it('kids pick their favourite picture: the card becomes that panel; with no cover it also becomes the cover, free', () => {
    const doc = releaseDoc();
    doc.cover = { ...doc.cover, render: { status: 'none', history: [] } };
    const { studio, acts, doc: now } = localStudio(doc, { ...DEFAULT_CAPS, simple: true });
    render(<KidsPicturePick studio={studio} doc={doc} />);
    const group = screen.getByRole('radiogroup', { name: 'Pick your favourite picture' });
    expect(within(group).getAllByRole('radio')).toHaveLength(3);
    fireEvent.click(within(group).getAllByRole('radio')[1]);
    expect(now().release?.card?.template).toBe('panel');
    expect(acts).toEqual([expect.objectContaining({ type: 'cover_from_page' })]);
    expect(document.body.textContent).not.toMatch(/visibility|unlisted|preview image|\$/i);
  });

  it('dragging the card’s picture saves once, when the drag ends (one change, one Undo)', () => {
    const doc = applyOps(releaseDoc(), [{ op: 'release', card: { template: 'panel' } }]);
    const { studio, patches } = localStudio(doc);
    render(<CardDesigner studio={studio} doc={doc} />);
    const frame = screen.getByRole('group', { name: /The chosen part/ });
    fireEvent.pointerDown(frame, { clientX: 10, clientY: 10, pointerId: 1 });
    for (let i = 1; i <= 12; i += 1) fireEvent.pointerMove(frame, { clientX: 10 + i * 3, clientY: 10 + i, pointerId: 1 });
    expect(patches).toHaveLength(0);
    fireEvent.pointerUp(frame, { pointerId: 1 });
    expect(patches).toHaveLength(1);
    expect(vi.mocked(studio.patch).mock.calls[0][1]).toMatchObject({ label: 'Change the card’s picture' });
  });

  it('an Enter that picks an IME candidate never saves a half-typed kicker, badge or card line', () => {
    const doc = releaseDoc();
    doc.cover = { ...doc.cover, lettering: 'overlay' };
    const { studio, patches } = localStudio(applyOps(doc, [{ op: 'release', card: { template: 'poster' } }]));
    render(<CoverDesigner studio={studio} doc={doc} />);
    const kicker = screen.getByRole('textbox', { name: 'Line above the title' });
    kicker.focus();
    fireEvent.change(kicker, { target: { value: 'ぶっく' } });
    fireEvent.keyDown(kicker, { key: 'Enter', isComposing: true, keyCode: 229 });
    expect(document.activeElement).toBe(kicker);
    expect(patches).toHaveLength(0);
    fireEvent.keyDown(kicker, { key: 'Enter' });
    expect(patches).toHaveLength(1);
  });

  it('the Quote design offers three spoken lines from the book, and a tap puts that line on the card', () => {
    const doc = applyOps(releaseDoc(), [{ op: 'release', card: { template: 'quote' } }]);
    const { studio, doc: now } = localStudio(doc);
    render(<CardDesigner studio={studio} doc={doc} />);
    const group = screen.getByRole('group', { name: 'The line on the card' });
    const lines = within(group).getAllByRole('button');
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.length).toBeLessThanOrEqual(3);
    expect(lines[0]).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(lines[1]);
    expect(now().release?.card?.quoteLineId).toMatch(/^ln_/);
    expect(now().release?.card?.template).toBe('quote');
  });

  it('says "Card preview updated" on every change, naming the design, even when the design stays the same', () => {
    const doc = releaseDoc();
    const { studio } = localStudio(doc);
    const panel = applyOps(doc, [{ op: 'release', card: { template: 'panel' } }]);
    const { rerender } = render(<LookDesigner studio={studio} doc={doc} />);
    const live = screen.getByRole('region', { name: 'Make it look great' }).querySelector(':scope > p[aria-live]')!;
    expect(live.textContent).toBe('');
    rerender(<LookDesigner studio={studio} doc={panel} />);
    expect(live.textContent).toMatch(/^Card preview updated: Panel/);
    const first = live.textContent;
    rerender(<LookDesigner studio={studio} doc={applyOps(panel, [{ op: 'release', card: { template: 'panel', tone: 'ink' } }])} />);
    expect(live.textContent).toMatch(/^Card preview updated: Panel/);
    expect(live.textContent).not.toBe(first);
  });

  it('nudging the chosen part keeps it inside the drawing and in its shape', () => {
    const box = { x: 0.8, y: 0.8, w: 0.3, h: 0.2 };
    const moved = nudgeBox(box, 0.5, 0.5);
    expect(moved.x + moved.w).toBeLessThanOrEqual(1);
    expect(moved.y + moved.h).toBeLessThanOrEqual(1);
    const zoomed = nudgeBox({ x: 0.2, y: 0.2, w: 0.4, h: 0.2 }, 0, 0, 0.5);
    expect(zoomed.w / zoomed.h).toBeCloseTo(2, 5);
  });
});

describe('the published moment and the release look card', () => {
  it('the moment offers WhatsApp and Email for the read-only link, and Done', () => {
    const onDone = vi.fn();
    render(<PublishedMoment view={view()} title="The Lantern Thief" onDone={onDone} />);
    expect(screen.getByRole('heading', { name: 'It’s live' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /WhatsApp/ }).getAttribute('href')).toMatch(/wa\.me|whatsapp/);
    expect(screen.getByRole('link', { name: /Email/ }).getAttribute('href')).toMatch(/^mailto:/);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onDone).toHaveBeenCalled();
  });

  it('the release look card puts the look back while the comic still has it, and only then', () => {
    const doc = releaseDoc();
    const after = { preset: 'storybook' as const, kicker: 'Book one' };
    const designed = applyOps(doc, [...presetOps(doc, 'storybook'), ...kickerOps(doc, 'Book one')]);
    const { studio, doc: now } = localStudio(designed);
    render(<ReleaseLookChatCard card={{ type: 'release_look', id: 'k', before: {}, after, beforeTitleStyle: null }} studio={studio} />);
    fireEvent.click(screen.getByRole('button', { name: /Undo/ }));
    expect(releaseLookOf(now())).toEqual({});
    // The title style comes back exactly as it was: none at all.
    expect(now().cover).not.toHaveProperty('titleStyle');
    expect(vi.mocked(studio.patch).mock.calls[0][1]).toMatchObject({ label: 'Put the earlier look back' });
    const moved = localStudio(applyOps(designed, kickerOps(designed, 'Book two')));
    render(<ReleaseLookChatCard card={{ type: 'release_look', id: 'k2', before: {}, after }} studio={moved.studio} />);
    expect(screen.getByText('The look has changed since.')).toBeInTheDocument();
  });
});

describe('Share sheet with the release look', () => {
  const studioWith = (v: PublicationOwnerView, caps: StudioCaps = DEFAULT_CAPS, doc: ComicDoc = makeSampleDoc()) => makeFakeStudio({ doc, publication: v, caps });
  /** Every tap from the closed sheet on, counted (the Share button is the first). */
  const tapper = () => {
    let taps = 0;
    return {
      tap: (el: HTMLElement) => {
        taps += 1;
        fireEvent.click(el);
      },
      count: () => taps
    };
  };
  const arabic = (): ComicDoc => {
    const doc = makeSampleDoc();
    doc.format = { ...doc.format, language: 'ar' };
    doc.brief = { ...doc.brief, title: 'لص الفوانيس' };
    return doc;
  };
  afterEach(() => {
    document.documentElement.removeAttribute('dir');
  });

  it.each([
    ['left to right', makeSampleDoc, 'ltr'],
    ['right to left (an Arabic comic)', arabic, 'rtl']
  ] as const)('an adult goes from Share to a live link in 3 taps (%s): Share, Anyone with the link, Publish; no price on the button, no question asked', async (_name, make, dir) => {
    document.documentElement.setAttribute('dir', dir);
    vi.mocked(api.publishComic).mockResolvedValue(view());
    const studio = studioWith(NEVER, DEFAULT_CAPS, make());
    const t = tapper();
    render(<ShareButton studio={studio} />);
    t.tap(screen.getByRole('button', { name: /^Share/ }));
    t.tap(await screen.findByRole('radio', { name: 'Anyone with the link' }));
    expect(await screen.findByRole('region', { name: 'Make it look great' })).toBeInTheDocument();
    const publish = screen.getByRole('button', { name: 'Publish' });
    expect(publish.textContent).not.toMatch(/\$|%|≈|¢/);
    t.tap(publish);
    await waitFor(() => expect(api.publishComic).toHaveBeenCalledWith(studio.doc!.id, expect.objectContaining({ visibility: 'unlisted' })));
    expect(t.count()).toBe(3);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it.each([
    ['left to right', makeSampleDoc, 'ltr'],
    ['right to left (an Arabic comic)', arabic, 'rtl']
  ] as const)('a kid goes from Share to a family link in 2 taps (%s): Share, Send to family; the picture pick replaces the designers', async (_name, make, dir) => {
    document.documentElement.setAttribute('dir', dir);
    vi.mocked(api.publishComic).mockResolvedValue(view());
    const studio = studioWith(NEVER, { ...DEFAULT_CAPS, simple: true, youngCreator: true }, make());
    const t = tapper();
    render(<ShareButton studio={studio} />);
    t.tap(screen.getByRole('button', { name: /^Share/ }));
    const send = await screen.findByRole('button', { name: 'Send to family' });
    expect(screen.getByRole('radio', { name: 'Share with my family' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.queryByRole('region', { name: 'Make it look great' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'More options' })).toBeNull();
    expect(screen.getByRole('dialog').textContent).not.toMatch(/visibility|unlisted|\$/i);
    await act(async () => {
      t.tap(send);
    });
    await waitFor(() => expect(api.publishComic).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ visibility: 'unlisted', showCreator: false })));
    expect(t.count()).toBe(2);
  });

  it('the readiness is one line with its fix; every row waits under More options', async () => {
    const noCover = view({ visibility: 'private', status: null, slug: undefined, url: undefined, stats: undefined, readiness: { ...NEVER.readiness, missing: [{ kind: 'cover', status: 'not drawn yet' }] } as PublicationOwnerView['readiness'] });
    const studio = studioWith(noCover);
    render(<ShareSheet studio={studio} open onClose={() => undefined} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Anyone with the link' }));
    const line = screen.getByTestId('readiness-line');
    expect(line).toHaveTextContent('No cover yet — the preview uses page 1');
    // "Pick a picture" opens the look and the cover picker in the sheet.
    fireEvent.click(within(line).getByRole('button', { name: 'Pick a picture' }));
    expect(await screen.findByRole('radiogroup', { name: 'Pick a picture for the cover' })).toBeInTheDocument();
    expect(screen.queryByText('Safety check passed')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More options' }));
    expect(screen.getByText('Safety check passed')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Readers can download/ })).toBeChecked();
  });

  it('Publish waits for an edit still on its way, so a kicker typed a moment ago goes out with it', async () => {
    vi.mocked(api.publishComic).mockResolvedValue(view());
    let saved!: () => void;
    const order: string[] = [];
    const studio = studioWith(NEVER);
    (studio as unknown as { whenSaved: () => Promise<void> }).whenSaved = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          saved = () => {
            order.push('saved');
            resolve();
          };
        })
    );
    vi.mocked(api.publishComic).mockImplementation(async () => {
      order.push('published');
      return view();
    });
    render(<ShareSheet studio={studio} open onClose={() => undefined} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Anyone with the link' }));
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await act(async () => undefined);
    expect(api.publishComic).not.toHaveBeenCalled();
    await act(async () => saved());
    await waitFor(() => expect(order).toEqual(['saved', 'published']));
  });

  it('a first publish ends on the published moment; Done returns to the live sheet', async () => {
    vi.mocked(api.publishComic).mockResolvedValue(view());
    const studio = makeFakeStudio({ doc: makeSampleDoc(), publication: NEVER, caps: DEFAULT_CAPS });
    // The live view arrives after the publish (refreshPublication).
    (studio as unknown as { refreshPublication: () => Promise<void> }).refreshPublication = vi.fn(async () => {
      if (vi.mocked(api.publishComic).mock.calls.length) (studio as unknown as { publication: PublicationOwnerView }).publication = view();
    });
    const { rerender } = render(<ShareSheet studio={studio} open onClose={() => undefined} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Anyone with the link' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    });
    rerender(<ShareSheet studio={{ ...studio, publication: view() } as StudioController} open onClose={() => undefined} />);
    expect(await screen.findByTestId('published-moment')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByTestId('published-moment')).toBeNull());
  });
});
