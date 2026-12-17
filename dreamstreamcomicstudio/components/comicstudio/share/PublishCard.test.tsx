// Publish / share conversation cards (sharing.md §11 #35) and the public-reader hook.
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Card, Msg } from '../../../shared/comic/doc';
import { makeFakeStudio, makeSampleDoc } from '../conversation/testing/fixtures';
import { createEmptyDoc, normalizeDoc, type ComicDoc } from '../../../shared/comic/doc';
import { applyOps } from '../../../shared/comic/ops';
import { bylineTokenHashes } from '../../../shared/comic/handmade/privacy';
import { maskPlanOf } from '../../../shared/comic/handmade/publicCover';
import { synthBook } from '../../../shared/comic/handmade/__fixtures__/synthBook';
import type { Box1000 } from '../../../shared/comic/handmade/types';
import { PublishCard } from './PublishCard';
import { ShareCardView } from './ShareCardView';
import { readShareBoot, usePublicComic } from './usePublicComic';
import { feature } from './index';

vi.mock('../studioApi', async (orig) => {
  const mod = await orig<typeof import('../studioApi')>();
  return { ...mod, loadPublicComicBySlug: vi.fn(), trackPublicEvent: vi.fn(async () => undefined) };
});
import * as api from '../studioApi';

type PublishCardData = Extract<Card, { type: 'publish' }>;
const msg: Msg = { id: 'm1', role: 'assistant', text: '', at: 1 };
const SLUG = 'Ab3dEf6hIj9kLm2nP';
const card = (over: Partial<PublishCardData> = {}): PublishCardData => ({ type: 'publish', id: 'c1', mode: 'publish', status: 'pending', request: { visibility: 'unlisted' }, ...over });

afterEach(() => vi.clearAllMocks());

describe('PublishCard', () => {
  it('registers the publish/share cards, the release look card (PUB-1) and the header slot', () => {
    expect(feature.cards?.map((c) => c.type)).toEqual(['publish', 'share', 'release_look']);
    expect(feature.headerSlots?.map((s) => s.id)).toEqual(['share']);
  });

  it('the Publish tap sends the publish action with the card id (the director never acts)', async () => {
    const studio = makeFakeStudio();
    render(<PublishCard card={card()} message={msg} studio={studio} />);
    expect(screen.getByText(/Publish “/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'publish', cardId: 'c1', request: { visibility: 'unlisted' } }));
  });

  it('an Update card says honestly whether readers will see new edits', () => {
    const behind = makeFakeStudio({ publication: { behind: true } as never });
    const { unmount } = render(<PublishCard card={card({ mode: 'update' })} message={msg} studio={behind} />);
    expect(screen.getByText(/including any edits since you published/)).toBeInTheDocument();
    unmount();
    const same = makeFakeStudio({ publication: { behind: false } as never });
    render(<PublishCard card={card({ mode: 'update' })} message={msg} studio={same} />);
    expect(screen.getByText(/published pages stay the same/)).toBeInTheDocument();
  });

  it('a failed card with no words of its own says so in the house style (typographic apostrophe)', () => {
    render(<PublishCard card={card({ status: 'failed' })} message={msg} studio={makeFakeStudio()} />);
    expect(screen.getByRole('alert')).toHaveTextContent('That didn’t work. Nothing changed.');
  });

  it('Not now declines', async () => {
    const studio = makeFakeStudio();
    render(<PublishCard card={card()} message={msg} studio={studio} />);
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'decline_publish', cardId: 'c1' }));
  });

  it('Unpublish needs two taps', async () => {
    const studio = makeFakeStudio();
    render(<PublishCard card={card({ mode: 'unpublish', request: undefined })} message={msg} studio={studio} />);
    fireEvent.click(screen.getByRole('button', { name: 'Unpublish' }));
    expect(studio.act).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Tap again to confirm' }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'unpublish', cardId: 'c1' }));
  });

  it('a young creator’s Library card asks for a grown-up first; Keep the family link turns it into a family link', async () => {
    const young = { ...makeFakeStudio().caps, youngCreator: true as const, simple: true };
    const studio = makeFakeStudio({ caps: young });
    render(<PublishCard card={card({ request: { visibility: 'public', showCreator: true } })} message={msg} studio={studio} />);
    expect(screen.getByText('Library + link')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    // Nothing is sent yet: the Share sheet's one extra step, with focus on its safe choice.
    const ask = screen.getByRole('alertdialog', { name: 'Check with a grown-up' });
    expect(ask).toHaveTextContent('Everyone can read this. Check with a grown-up first.');
    expect(studio.act).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Keep the family link' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep the family link' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByText('Family link')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    // The family link, and their name stays off.
    await waitFor(() =>
      expect(studio.act).toHaveBeenCalledWith({ type: 'publish', cardId: 'c1', request: { visibility: 'unlisted', showCreator: false } })
    );
  });

  it('a young creator’s Library card goes to the Library once a grown-up said yes; a young link reads Family link', async () => {
    const young = { ...makeFakeStudio().caps, youngCreator: true as const, simple: true };
    const studio = makeFakeStudio({ caps: young });
    const { unmount } = render(<PublishCard card={card({ request: { visibility: 'public' } })} message={msg} studio={studio} />);
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    fireEvent.click(screen.getByRole('button', { name: 'A grown-up said yes' }));
    await waitFor(() =>
      expect(studio.act).toHaveBeenCalledWith({ type: 'publish', cardId: 'c1', request: { visibility: 'public', showCreator: false } })
    );
    unmount();
    // A link card (not the Library) needs no grown-up step, and reads as the family link.
    render(<PublishCard card={card()} message={msg} studio={makeFakeStudio({ caps: young })} />);
    expect(screen.getByText('Family link')).toBeInTheDocument();
  });

  it('a grown-up’s Library card publishes at once (no grown-up step)', async () => {
    const studio = makeFakeStudio();
    render(<PublishCard card={card({ request: { visibility: 'public' } })} message={msg} studio={studio} />);
    expect(screen.getByText('Library + link')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'publish', cardId: 'c1', request: { visibility: 'public' } }));
  });

  it('a failed card shows the reason and Retry, plus "Publish without page N" for safety blocks', async () => {
    const doc = makeSampleDoc();
    const studio = makeFakeStudio({ doc });
    const pageId = doc.pages[1].id;
    render(
      <PublishCard
        card={card({ status: 'failed', result: { error: "Page 2 doesn't fit the content rules.", blockers: [{ target: { kind: 'page', id: pageId }, status: 'blocked', categories: [] }] } })}
        message={msg}
        studio={studio}
      />
    );
    expect(screen.getByRole('alert')).toHaveTextContent("Page 2 doesn't fit");
    fireEvent.click(screen.getByRole('button', { name: 'Publish without page 2' }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'publish', cardId: 'c1', request: { visibility: 'unlisted', excludePageIds: [pageId] } }));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledTimes(2));
  });

  it('hides an old conversation link after publication is turned off', () => {
    const studio = makeFakeStudio();
    render(<PublishCard card={card({ status: 'done', result: { url: `https://comics.dreamstreamstudio.ai/c/${SLUG}` } })} message={msg} studio={studio} />);
    expect(screen.queryByLabelText('Share link')).toBeNull();
    expect(screen.getByRole('button', { name: 'Check current sharing options' })).toBeInTheDocument();
  });

  it('done shows the link with Copy / Share… / Open Share sheet; running shows honest progress', () => {
    const doc = makeSampleDoc();
    doc.publication = { status: 'live', visibility: 'unlisted', slug: SLUG, publishedRev: 1, publishedAt: 1, languages: ['en'] };
    const studio = makeFakeStudio({ doc });
    const { rerender } = render(<PublishCard card={card({ status: 'running' })} message={msg} studio={studio} />);
    expect(screen.getByRole('status')).toHaveTextContent('Publishing…');
    rerender(<PublishCard card={card({ status: 'done', result: { url: `https://comics.dreamstreamstudio.ai/c/${SLUG}` } })} message={msg} studio={studio} />);
    expect((screen.getByLabelText('Share link') as HTMLInputElement).value).toBe(`https://comics.dreamstreamstudio.ai/c/${SLUG}`);
    expect(screen.getByRole('button', { name: 'Open Share sheet' })).toBeInTheDocument();
  });
});

describe('PublishCard with a release time (PUB-5)', () => {
  const NOW = Date.UTC(2026, 11, 12, 10, 0); // a Saturday morning in London
  const SUNDAY_9 = Date.UTC(2026, 11, 13, 9, 0);
  afterEach(() => vi.useRealTimers());

  it('"release it now" reaches the server as releaseAt null, so a scheduled link really comes out', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const doc = makeSampleDoc();
    doc.publication = { visibility: 'unlisted', status: 'live', slug: SLUG, publishedRev: 1, publishedAt: 1, languages: ['en'], releaseAt: SUNDAY_9 };
    const studio = makeFakeStudio({ doc });
    render(<PublishCard card={card({ mode: 'update', request: { visibility: 'unlisted', releaseAt: null } })} message={msg} studio={studio} />);
    expect(screen.getByText(/Release “.*” now\?/)).toBeInTheDocument();
    expect(screen.getByText(/instead of the Coming soon page/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Release now' }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'publish', cardId: 'c1', request: { visibility: 'unlisted', releaseAt: null } }));
  });

  it('a time still ahead schedules it, with the time and zone the Director read', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const studio = makeFakeStudio();
    render(<PublishCard card={card({ request: { visibility: 'unlisted', releaseAt: SUNDAY_9, releaseTz: 'Europe/London' } })} message={msg} studio={studio} />);
    fireEvent.click(screen.getByRole('button', { name: 'Schedule · Sun 13 Dec, 9:00 am' }));
    await waitFor(() =>
      expect(studio.act).toHaveBeenCalledWith({ type: 'publish', cardId: 'c1', request: { visibility: 'unlisted', releaseAt: SUNDAY_9, releaseTz: 'Europe/London' } })
    );
  });

  it('a card tapped after its time (or under five minutes before it) says so first, then publishes now; never a refused time', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(SUNDAY_9 - 60 * 60_000);
    const studio = makeFakeStudio();
    render(<PublishCard card={card({ request: { visibility: 'unlisted', releaseAt: SUNDAY_9, releaseTz: 'Europe/London' } })} message={msg} studio={studio} />);
    const button = screen.getByRole('button', { name: 'Schedule · Sun 13 Dec, 9:00 am' });
    // The chat stayed open: the tap comes three minutes before the time, inside the server's five-minute limit.
    vi.setSystemTime(SUNDAY_9 - 3 * 60_000);
    fireEvent.click(button);
    expect(studio.act).not.toHaveBeenCalled();
    expect(screen.getByText(/The time you picked has passed, so it goes out as soon as you publish/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'publish', cardId: 'c1', request: { visibility: 'unlisted', releaseAt: null } }));
  });
});

describe('PublishCard for a handmade book', () => {
  const HM = 'doc-card-hm';
  /** A synthetic handmade comic, its cover the child's, its invented by-line hashed (never a real child's name). */
  const handmade = (opts: { byline?: boolean; title?: string }): ComicDoc => {
    const book = synthBook({ docId: HM, cover: 'The Moon Picnic' });
    book.cover = { ...book.cover!, ...(opts.byline !== false ? { byline: { box: [300, 880, 400, 60] as Box1000, tokenHashes: bylineTokenHashes('by Ottilie Brambleby', HM) } } : {}) };
    const base = normalizeDoc({ ...createEmptyDoc(HM, opts.title ?? 'The Moon Picnic', 1), handmade: book });
    const doc: ComicDoc = { ...base, brief: { ...base.brief, title: opts.title ?? 'The Moon Picnic' }, cover: { ...base.cover, render: { status: 'ready', origin: 'adopted', asset: book.photos[0].flat!, history: [] } } };
    const plan = maskPlanOf(doc);
    return plan ? applyOps(doc, [{ op: 'handmade_public_flat', ...(plan.photo ? { photoId: plan.photo.id } : {}), key: plan.key, publicFlat: { path: `u/u1/p/${HM}/ref/cover-public.webp`, source: 'derived', at: 2 } }]) : doc;
  };

  it('runs Names in this story first: the name in the words holds Publish until the family chooses to share it', async () => {
    const studio = makeFakeStudio({ doc: handmade({ title: 'Ottilie’s Moon Picnic' }) });
    render(<PublishCard card={card()} message={msg} studio={studio} />);
    expect(screen.getByText('Family link')).toBeInTheDocument();
    expect(screen.getByText('Names in this story')).toBeInTheDocument();
    const publish = screen.getByRole('button', { name: 'Publish' });
    expect(publish).toBeDisabled();
    expect(screen.getByText('The artist’s name is in the words. Change them, or share with the name in it.')).toBeInTheDocument();
    fireEvent.click(publish);
    expect(studio.act).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Share with the name in it' }));
    expect(screen.getByRole('button', { name: 'Publish' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'publish', cardId: 'c1', request: { visibility: 'unlisted' } }));
  });

  it('with no box over the name, sends the family to the Share sheet instead of publishing', () => {
    const studio = makeFakeStudio({ doc: handmade({ byline: false }) });
    render(<PublishCard card={card()} message={msg} studio={studio} />);
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Open the Share sheet' })).toBeInTheDocument();
    expect(screen.getByText('Draw a box over the artist’s name to hide it, or choose to show the name.')).toBeInTheDocument();
  });
});

describe('ShareCardView', () => {
  it('shows the live link from the doc mirror, or an honest private note', () => {
    const doc = makeSampleDoc();
    doc.publication = { visibility: 'unlisted', status: 'live', slug: SLUG, publishedRev: 1, publishedAt: 1, languages: ['en'] };
    const { rerender } = render(<ShareCardView card={{ type: 'share', id: 's1' }} message={msg} studio={makeFakeStudio({ doc })} />);
    expect((screen.getByLabelText('Share link') as HTMLInputElement).value).toBe(`https://comics.dreamstreamstudio.ai/c/${SLUG}`);
    // The tag names the choice the way the Share sheet does (DS-R0): Link only / Library + link.
    expect(screen.getByText('Link only')).toBeInTheDocument();
    const listed = makeSampleDoc();
    listed.publication = { ...doc.publication, visibility: 'public' };
    rerender(<ShareCardView card={{ type: 'share', id: 's1' }} message={msg} studio={makeFakeStudio({ doc: listed })} />);
    expect(screen.getByText('Library + link')).toBeInTheDocument();
    rerender(<ShareCardView card={{ type: 'share', id: 's1' }} message={msg} studio={makeFakeStudio()} />);
    expect(screen.getByText(/Only you can see this comic/)).toBeInTheDocument();
  });
});

describe('usePublicComic', () => {
  const Probe: React.FC<{ slug: string; owner?: boolean }> = ({ slug, owner }) => {
    const r = usePublicComic(slug, { isOwner: owner });
    return (
      <div>
        <span data-testid="status">{r.status}</span>
        <span data-testid="boot">{r.boot?.card.title || ''}</span>
        <button type="button" onClick={() => r.track('view')}>
          view
        </button>
      </div>
    );
  };

  it('reads the boot card before the fetch resolves, then loads; a 404 reads as not_found; views sent once, never for the owner', async () => {
    const el = document.createElement('script');
    el.type = 'application/json';
    el.id = 'ds-share-boot';
    el.textContent = JSON.stringify({ slug: SLUG, lang: 'en', card: { title: 'Playtime', coverUrl: 'javascript:alert(1)', aspect: '4:5' } });
    document.head.appendChild(el);
    let resolve!: (v: unknown) => void;
    vi.mocked(api.loadPublicComicBySlug).mockReturnValue(new Promise((r) => (resolve = r)) as never);
    const { unmount } = render(<Probe slug={SLUG} />);
    expect(screen.getByTestId('boot')).toHaveTextContent('Playtime');
    expect(readShareBoot(SLUG)?.card.coverUrl).toBeUndefined(); // only https cover URLs
    expect(screen.getByTestId('status')).toHaveTextContent('loading');
    resolve({ publication: { slug: SLUG }, doc: makeSampleDoc(), urls: {} });
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('ready'));
    fireEvent.click(screen.getByRole('button', { name: 'view' }));
    fireEvent.click(screen.getByRole('button', { name: 'view' }));
    expect(api.trackPublicEvent).toHaveBeenCalledTimes(1);
    unmount();
    el.remove();

    vi.mocked(api.loadPublicComicBySlug).mockRejectedValue(Object.assign(new Error('gone'), { status: 404, kind: 'not_found' }));
    render(<Probe slug={SLUG} owner />);
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('not_found'));
    fireEvent.click(screen.getByRole('button', { name: 'view' }));
    expect(api.trackPublicEvent).toHaveBeenCalledTimes(1);
    expect(readShareBoot('Zz3dEf6hIj9kLm2nP')).toBeNull();
  });
});
