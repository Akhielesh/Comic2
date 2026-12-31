// A young creator's share sheet (KID-4, docs/features/simple-creation.md § Sharing): the family link, preselected on a
// comic never published; the creator's name kept off; and the Library only after "Everyone can read this. Check with a
// grown-up first.", on a first publish too. Every other comic's sheet is as it was. Synthetic comics and views only.
import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicationOwnerView } from '../../../shared/comic/publication';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities';
import { makeFakeStudio, makeSampleDoc } from '../conversation/testing/fixtures';
import { resetBackStack } from '../mobile/backStack';
import { ShareSheet, YOUNG_LIBRARY_CONFIRM, publishDefaultsFor } from './ShareSheet';

vi.mock('../studioApi', async (orig) => {
  const mod = await orig<typeof import('../studioApi')>();
  return { ...mod, publishComic: vi.fn(), updatePublication: vi.fn(), unpublishComic: vi.fn(), regeneratePublicationLink: vi.fn() };
});
import * as api from '../studioApi';

const SLUG = 'Kd4dEf6hIj9kLm2nP';
const YOUNG = { ...DEFAULT_CAPS, simple: true, youngCreator: true as const };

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
  readiness: {
    ok: true,
    drawnPages: 4,
    plannedPages: 4,
    missing: [],
    stalePages: [],
    safety: { status: 'cleared', blockedPages: [], reasons: [] },
    languages: [{ lang: 'en', publishable: true, blocking: [] }]
  },
  ...over
});
const NEVER_PUBLISHED = view({ visibility: 'private', status: null, slug: undefined, url: undefined, stats: undefined });

const studioWith = (v: PublicationOwnerView, caps = YOUNG) => {
  const doc = makeSampleDoc();
  if (v.slug) doc.publication = { visibility: v.visibility as 'unlisted', status: 'live', slug: v.slug, publishedRev: 4, publishedAt: 1, languages: ['en'] };
  return makeFakeStudio({ doc, publication: v, caps });
};

beforeEach(() => {
  window.matchMedia = ((q: string) => ({
    matches: q.includes('min-width: 1024px'),
    media: q,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    onchange: null,
    dispatchEvent: () => false
  })) as unknown as typeof window.matchMedia;
  resetBackStack();
});
afterEach(() => {
  vi.clearAllMocks();
  resetBackStack();
});

describe('publishDefaultsFor', () => {
  it('a young creator: the family link, preselected, a grown-up before the Library, the name off', () => {
    expect(publishDefaultsFor(makeSampleDoc(), YOUNG)).toEqual({ familyLink: true, preselectLink: true, grownUpFirst: true, bylineOff: true });
  });

  it('a handmade book keeps its family link; the byline and the Library are as they were', () => {
    expect(publishDefaultsFor({ handmade: {} as never }, DEFAULT_CAPS)).toEqual({
      familyLink: true,
      preselectLink: true,
      grownUpFirst: false,
      bylineOff: false
    });
  });

  it('everyone else (and an older server with no caps): the sheet as it was', () => {
    const none = { familyLink: false, preselectLink: false, grownUpFirst: false, bylineOff: false };
    expect(publishDefaultsFor(makeSampleDoc(), DEFAULT_CAPS)).toEqual(none);
    const grownUp: StudioCaps = { ...DEFAULT_CAPS, simple: true };
    expect(publishDefaultsFor(makeSampleDoc(), grownUp)).toEqual(none);
    expect(publishDefaultsFor(null, null)).toEqual(none);
  });
});

describe('ShareSheet for a young creator', () => {
  it('a comic never published opens on "Share with my family", with no "Show my username"; "Send to family" sends the name off', async () => {
    const studio = studioWith(NEVER_PUBLISHED);
    vi.mocked(api.publishComic).mockResolvedValue(view());
    render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    const family = await screen.findByRole('radio', { name: 'Share with my family' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send to family' })).toBeInTheDocument());
    expect(family).toHaveAttribute('aria-checked', 'true');
    expect(screen.queryByRole('radio', { name: 'Anyone with the link' })).toBeNull();
    // A kid's form: no "More options", and never the username.
    expect(screen.queryByRole('button', { name: 'More options' })).toBeNull();
    expect(screen.queryByText('Show my username')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Send to family' }));
    await waitFor(() =>
      expect(api.publishComic).toHaveBeenCalledWith(
        studio.doc!.id,
        expect.objectContaining({ visibility: 'unlisted', allowDownload: true, showCreator: false })
      )
    );
  });

  it('a book with every page drawn says one thing before its tiles; with three pages missing it says that too', async () => {
    const book = (missing: number) => {
      const studio = studioWith(NEVER_PUBLISHED);
      const page = studio.doc!.pages[0]!;
      studio.doc!.pages = Array.from({ length: 4 }, (_, i) => ({
        ...page,
        id: `pg_${i + 1}`,
        n: i + 1,
        render: i < 4 - missing ? { status: 'ready' as const, history: [], asset: { path: `u/p/${i + 1}.webp`, source: 'generated' as const, at: 1 } } : { status: 'none' as const, history: [] }
      }));
      return studio;
    };
    const whole = render(<ShareSheet studio={book(0)} open onClose={vi.fn()} />);
    expect(screen.getByText('Private. Only you can see it.')).toBeInTheDocument();
    expect(screen.getByText(/^Pick who gets to read it\./).textContent).toBe('Pick who gets to read it.');
    whole.unmount();
    render(<ShareSheet studio={book(3)} open onClose={vi.fn()} />);
    expect(screen.getByText(/^Pick who gets to read it\./).textContent).toBe('Pick who gets to read it. 3 pages have no picture yet.');
    // The protections are as they were: the family link first, and the Library behind a grown-up.
    expect(await screen.findByRole('radio', { name: 'Share with my family' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('radio', { name: 'Put it in the Library' }));
    expect(screen.getByRole('alertdialog', { name: 'Check with a grown-up' })).toBeInTheDocument();
  });

  it('"Put it in the Library" asks for a grown-up first, before a first publish too; "Keep the family link" keeps it', async () => {
    const studio = studioWith(NEVER_PUBLISHED);
    render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole('radio', { name: 'Put it in the Library' }));
    const ask = screen.getByRole('alertdialog', { name: 'Check with a grown-up' });
    expect(ask).toHaveAccessibleDescription(YOUNG_LIBRARY_CONFIRM);
    fireEvent.click(within(ask).getByRole('button', { name: 'Keep the family link' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(api.publishComic).not.toHaveBeenCalled();
  });

  it('"A grown-up said yes" opens the Library publish, and it publishes with the name off', async () => {
    const studio = studioWith(NEVER_PUBLISHED);
    vi.mocked(api.publishComic).mockResolvedValue(view({ visibility: 'public' }));
    render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole('radio', { name: 'Put it in the Library' }));
    fireEvent.click(within(screen.getByRole('alertdialog', { name: 'Check with a grown-up' })).getByRole('button', { name: 'A grown-up said yes' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByRole('radio', { name: 'Put it in the Library' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(api.publishComic).toHaveBeenCalledWith(studio.doc!.id, expect.objectContaining({ visibility: 'public', showCreator: false })));
  });

  it('on a live family link: a grown-up first, then the usual "List it in the Library?" step', async () => {
    const studio = studioWith(view());
    vi.mocked(api.updatePublication).mockResolvedValue(view({ visibility: 'public' }));
    render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole('radio', { name: 'Library + link' }));
    fireEvent.click(within(screen.getByRole('alertdialog', { name: 'Check with a grown-up' })).getByRole('button', { name: 'A grown-up said yes' }));
    expect(screen.getByRole('alertdialog', { name: 'List it in the Library?' })).toBeInTheDocument();
    expect(api.updatePublication).not.toHaveBeenCalled();
  });

  it('a live link: "Show my username" is not offered, and an older "on" can only be turned off', async () => {
    const off = studioWith(view());
    const { unmount } = render(<ShareSheet studio={off} open onClose={vi.fn()} />);
    await screen.findByRole('radio', { name: 'Family link' });
    expect(screen.queryByText('Show my username')).toBeNull();
    unmount();

    const on = studioWith(view({ showCreator: true }));
    vi.mocked(api.updatePublication).mockResolvedValue(view());
    render(<ShareSheet studio={on} open onClose={vi.fn()} />);
    const toggle = await screen.findByRole('checkbox', { name: /Show my username/ });
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    await waitFor(() => expect(api.updatePublication).toHaveBeenCalledWith(on.doc!.id, { showCreator: false }));
  });

  it('a grown-up’s own simple account: the big picture choices, nothing preselected, and the Library with no grown-up check', async () => {
    const studio = studioWith(NEVER_PUBLISHED, { ...DEFAULT_CAPS, simple: true } as typeof YOUNG);
    render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    const family = await screen.findByRole('radio', { name: 'Share with my family' });
    expect(family).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('radio', { name: 'Put it in the Library' })).toHaveAccessibleDescription('Everyone can find it in the Library.');
    fireEvent.click(screen.getByRole('radio', { name: 'Put it in the Library' }));
    expect(screen.queryByRole('alertdialog', { name: 'Check with a grown-up' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Publish' })).toBeInTheDocument();
  });
  it('a grown-up’s own full account keeps "Show my username" under More options', async () => {
    const studio = studioWith(NEVER_PUBLISHED, DEFAULT_CAPS as typeof YOUNG);
    render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole('radio', { name: 'Everyone' }));
    expect(screen.queryByRole('alertdialog', { name: 'Check with a grown-up' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More options' }));
    expect(screen.getByText('Show my username')).toBeInTheDocument();
  });
});

describe('ShareSheet opened on the Library (the premiere End card’s "Publish to the Library")', () => {
  const GROWN = { ...DEFAULT_CAPS, simple: true } as typeof YOUNG;

  it('a comic never published opens on the Library choice with its Publish, in place of the link', async () => {
    const studio = studioWith(NEVER_PUBLISHED, GROWN);
    vi.mocked(api.publishComic).mockResolvedValue(view({ visibility: 'public' }));
    render(<ShareSheet studio={studio} open start="library" onClose={vi.fn()} />);
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Put it in the Library' })).toHaveAttribute('aria-checked', 'true'));
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(api.publishComic).toHaveBeenCalledWith(studio.doc!.id, expect.objectContaining({ visibility: 'public' })));
  });

  it('a live link asks first ("List it in the Library?"), as the tap does; nothing changes before the yes', async () => {
    const studio = studioWith(view(), GROWN);
    render(<ShareSheet studio={studio} open start="library" onClose={vi.fn()} />);
    expect(await screen.findByRole('alertdialog', { name: 'List it in the Library?' })).toBeInTheDocument();
    expect(api.updatePublication).not.toHaveBeenCalled();
  });

  it('already in the Library: the sheet shows it as it is', async () => {
    const studio = studioWith(view({ visibility: 'public' }), GROWN);
    render(<ShareSheet studio={studio} open start="library" onClose={vi.fn()} />);
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Library + link' })).toHaveAttribute('aria-checked', 'true'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('a young creator still meets the grown-up check first, never a straight Library publish', async () => {
    const studio = studioWith(NEVER_PUBLISHED);
    render(<ShareSheet studio={studio} open start="library" onClose={vi.fn()} />);
    expect(await screen.findByRole('alertdialog', { name: 'Check with a grown-up' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
    expect(api.publishComic).not.toHaveBeenCalled();
  });

  it('without `start` the sheet opens with nothing chosen', async () => {
    const studio = studioWith(NEVER_PUBLISHED, GROWN);
    render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    expect(await screen.findByRole('radio', { name: 'Share with my family' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('radio', { name: 'Put it in the Library' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
  });
});
