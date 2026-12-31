// Share sheet, link card, QR and the share model (sharing.md §11 #32).
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicationOwnerView } from '../../../shared/comic/publication';
import { makeFakeStudio, makeSampleDoc } from '../conversation/testing/fixtures';
import { historyLayers, layerKey, openLayers, resetBackStack } from '../mobile/backStack';
import { qrMatrix, QrCode } from './QrCode';
import { ShareSheet, sheetLayout } from './ShareSheet';
import { ShareButton } from './ShareButton';
import { embedSnippet, fileNameFor, intentUrl, isInAppBrowser, middleEllipsis, shareLinkFor, statusLine } from './shareModel';
import { ShareLinkCard } from './ShareLinkCard';
import { encode } from 'uqr';

vi.mock('../studioApi', async (orig) => {
  const mod = await orig<typeof import('../studioApi')>();
  return { ...mod, publishComic: vi.fn(), updatePublication: vi.fn(), unpublishComic: vi.fn(), regeneratePublicationLink: vi.fn() };
});
import * as api from '../studioApi';

const SLUG = 'Ab3dEf6hIj9kLm2nP';
const view = (over: Partial<PublicationOwnerView> = {}): PublicationOwnerView => ({
  visibility: 'unlisted',
  status: 'live',
  slug: SLUG,
  url: `https://comics.dreamstreamstudio.ai/c/${SLUG}`,
  ogImageUrl: `https://comics.dreamstreamstudio.ai/og/K1234567890abcdefghijk/og-en-0123456789ab.jpg`,
  languages: ['en'],
  defaultLang: 'en',
  allowDownload: true,
  allowEmbed: true,
  showCreator: false,
  publishedRev: 4,
  docRev: 4,
  behind: false,
  readiness: { ok: true, drawnPages: 1, plannedPages: 3, missing: [], stalePages: [], safety: { status: 'cleared', blockedPages: [], reasons: [] }, languages: [{ lang: 'en', publishable: true, blocking: [] }] },
  stats: { views: 12, uniques7d: 5, completes7d: 2, byChannel7d: { whatsapp: 4, direct: 1 }, daily: [{ day: '2026-10-20', views: 3 }, { day: '2026-10-21', views: 9 }] },
  ...over
});

const setViewport = (maxWidth639: boolean, shortLandscape = false) => {
  window.matchMedia = ((q: string) => ({
    matches: q.includes('max-width: 639px') ? maxWidth639 : q.includes('max-height: 480px') ? shortLandscape : q.includes('min-width: 1024px') ? !maxWidth639 : false,
    media: q,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    onchange: null,
    dispatchEvent: () => false
  })) as unknown as typeof window.matchMedia;
};

const studioWith = (v: PublicationOwnerView | null) => {
  const doc = makeSampleDoc();
  if (v?.slug) doc.publication = { visibility: v.visibility as 'unlisted', status: 'live', slug: v.slug, publishedRev: 4, publishedAt: 1, languages: ['en'] };
  return makeFakeStudio({ doc, publication: v });
};

beforeEach(() => {
  setViewport(false);
  resetBackStack();
});
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  resetBackStack();
});

describe('ShareSheet', () => {
  it('Copy writes the clipboard (with ?via=copy) and announces it', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText }, userAgent: 'test' });
    render(<ShareSheet studio={studioWith(view())} open onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /^Copy$/ }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`https://comics.dreamstreamstudio.ai/c/${SLUG}?via=copy`));
    expect(await screen.findByText('Link copied')).toBeInTheDocument();
  });

  it('Share… uses navigator.share({title,text,url}); without it the fallback lists encoded intents', async () => {
    const share = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { ...navigator, share, userAgent: 'test' });
    const { unmount } = render(<ShareSheet studio={studioWith(view())} open onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Share…/ }));
    await waitFor(() => expect(share).toHaveBeenCalledWith(expect.objectContaining({ title: expect.any(String), url: `https://comics.dreamstreamstudio.ai/c/${SLUG}?via=native` })));
    unmount();
    vi.stubGlobal('navigator', { ...navigator, share: undefined, userAgent: 'test' });
    render(<ShareSheet studio={studioWith(view())} open onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Share…/ }));
    const wa = await screen.findByRole('link', { name: 'WhatsApp' });
    expect(wa.getAttribute('href')).toMatch(/^https:\/\/wa\.me\/\?text=/);
    expect(wa.getAttribute('href')).toContain(encodeURIComponent(`https://comics.dreamstreamstudio.ai/c/${SLUG}?via=whatsapp`));
    expect(wa.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('prepares a tagged release post from the published edition without sending or publishing', async () => {
    const writeText = vi.fn(async () => undefined);
    const share = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText }, share, userAgent: 'test' });
    const studio = studioWith(view({ behind: true, stats: undefined, rating: 'PG', card: { title: 'Published title', description: 'Published hook', pageCount: 3 } }));
    studio.doc!.brief.logline = 'Unreleased ending';
    render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    fireEvent.click(screen.getByText('Plan a release post'));
    fireEvent.change(screen.getByLabelText('Where will you share it?'), { target: { value: 'whatsapp' } });
    const body = 'Hey! I made a 3-page comic called “Published title”.\n\nPublished hook\n\nHere’s the link if you want to read it.';
    const expected = `${body}\n\nRated PG\nhttps://comics.dreamstreamstudio.ai/c/${SLUG}?via=whatsapp`;
    expect(screen.getByLabelText('Post text')).toHaveValue(body);
    expect(screen.getByText(/preview the version readers get/i)).toBeInTheDocument();
    expect(screen.getByText(/no reader activity figures/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Copy post' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expected));
    expect(share).not.toHaveBeenCalled();
    expect(api.publishComic).not.toHaveBeenCalled();
    expect(api.updatePublication).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /^Share…$/ }));
    await waitFor(() => expect(share).toHaveBeenCalledWith({ title: 'Published title', text: 'Published hook · Rated PG', url: `https://comics.dreamstreamstudio.ai/c/${SLUG}?via=native` }));
  });

  it.each(['suspended', 'unpublished'] as const)('does not offer a release post or reader activity for a %s publication', (status) => {
    render(<ShareSheet studio={studioWith(view({ status }))} open onClose={vi.fn()} />);
    expect(screen.queryByText('Plan a release post')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Reader stats' })).toBeNull();
  });

  it('reports events and daily reach without inventing a completion percentage', () => {
    render(<ShareSheet studio={studioWith(view({ stats: { views: 19, completes7d: 5, uniques7d: 2, byChannel7d: { email: 3, direct: 1 }, daily: [] } }))} open onClose={vi.fn()} />);
    const stats = screen.getByRole('region', { name: 'Reader stats' });
    expect(stats).toHaveTextContent('Link opens4');
    expect(stats).toHaveTextContent('Reader-days2');
    expect(stats).toHaveTextContent('Finishes5');
    expect(stats).toHaveTextContent('Lifetime reader-days: 19');
    expect(screen.getByText(/Email links recorded 3 opens in seven days/)).toBeInTheDocument();
    expect(stats).not.toHaveTextContent('%');
  });

  it('phone → bottom sheet with a drag handle; wide → centred dialog; Esc closes and focus returns to the trigger', async () => {
    setViewport(true);
    const studio = studioWith(view());
    const { unmount } = render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByTestId('share-drag-handle')).toBeInTheDocument();
    expect(document.querySelector('[data-share-layout="bottom"]')).not.toBeNull();
    unmount();
    setViewport(false);
    expect(sheetLayout()).toBe('wide');
    render(<ShareButton studio={studio} />);
    const trigger = screen.getByRole('button', { name: /Share \(Link only\)/ });
    trigger.focus();
    fireEvent.click(trigger);
    expect(screen.queryByTestId('share-drag-handle')).toBeNull();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });

  it('short landscape phones get a side sheet', () => {
    setViewport(true, true);
    expect(sheetLayout()).toBe('side');
  });

  it('private comic: choosing "Anyone with the link" opens the publish panel; Publish posts the request and refreshes', async () => {
    const studio = studioWith(view({ visibility: 'private', status: null, slug: undefined, url: undefined, stats: undefined }));
    vi.mocked(api.publishComic).mockResolvedValue(view());
    render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    expect(screen.getByText('Private. Only you can see it.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Anyone with the link' }));
    // The switches wait under "More options" (PUB-1): the defaults hold without opening it.
    expect(screen.queryByRole('checkbox', { name: /Readers can download/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More options' }));
    expect(screen.getByRole('checkbox', { name: /Readers can download/ })).toBeChecked(); // addendum default
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(api.publishComic).toHaveBeenCalledWith(studio.doc!.id, expect.objectContaining({ visibility: 'unlisted', allowDownload: true, showCreator: false })));
    await waitFor(() => expect(studio.refresh).toHaveBeenCalled());
  });

  it('a refused publish shows the honest server message', async () => {
    const studio = studioWith(view({ visibility: 'private', status: null, slug: undefined, url: undefined }));
    vi.mocked(api.publishComic).mockRejectedValue(new Error("Safety checks are unavailable right now, so nothing was published — your comic stays private."));
    render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Everyone' }));
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Safety checks are unavailable');
  });

  it('a refusal with no words of its own says so in the house style (typographic apostrophe)', async () => {
    const studio = studioWith(view({ visibility: 'private', status: null, slug: undefined, url: undefined }));
    vi.mocked(api.publishComic).mockRejectedValue(new Error(''));
    render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Anyone with the link' }));
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('That didn’t work. Nothing changed — try again.');
  });

  it('Private on a live link asks first, then unpublishes; "Get a new link" confirms too', async () => {
    const studio = studioWith(view());
    vi.mocked(api.unpublishComic).mockResolvedValue(view({ visibility: 'private', status: 'unpublished', slug: undefined }));
    vi.mocked(api.regeneratePublicationLink).mockResolvedValue(view({ slug: 'Zz3dEf6hIj9kLm2nP' }));
    render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Private' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Unpublish?' });
    expect(api.unpublishComic).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Unpublish' }));
    await waitFor(() => expect(api.unpublishComic).toHaveBeenCalledWith(studio.doc!.id));
    fireEvent.click(screen.getByRole('button', { name: /Get a new link/ }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Get new link' }));
    await waitFor(() => expect(api.regeneratePublicationLink).toHaveBeenCalled());
  });

  it('listing a live Link only comic in the Library asks first; "Keep it link only" changes nothing', async () => {
    const studio = studioWith(view());
    vi.mocked(api.updatePublication).mockResolvedValue(view({ visibility: 'public' }));
    render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Library + link' }));
    const dialog = screen.getByRole('alertdialog', { name: 'List it in the Library?' });
    // Focus lands on the safe choice so the question is announced.
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Keep it link only' }));
    expect(api.updatePublication).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep it link only' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(api.updatePublication).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('radio', { name: 'Library + link' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'List it in the Library' }));
    await waitFor(() => expect(api.updatePublication).toHaveBeenCalledWith(studio.doc!.id, { visibility: 'public' }));
  });

  it('a parent re-render with a new inline onClose never moves focus out of the field the user is in', async () => {
    const studio = studioWith(view());
    const { rerender } = render(<ShareSheet studio={studio} open onClose={() => undefined} />);
    await act(async () => new Promise((r) => setTimeout(r, 5)));
    const field = screen.getByLabelText('Read-only link');
    field.focus();
    expect(document.activeElement).toBe(field);
    rerender(<ShareSheet studio={studio} open onClose={() => undefined} />);
    await act(async () => new Promise((r) => setTimeout(r, 5)));
    expect(document.activeElement).toBe(field);
  });

  it('shows the preview mock, stats, embed (only when allowed) and an update banner when behind', () => {
    const { unmount } = render(<ShareSheet studio={studioWith(view({ behind: true }))} open onClose={vi.fn()} />);
    expect(screen.getByText('This is what people see before they tap.')).toBeInTheDocument();
    expect(screen.getByText('Embed on a website')).toBeInTheDocument();
    expect(screen.getByText(/changes since publishing/)).toBeInTheDocument();
    expect(screen.getByRole('list', { name: /Link opens by channel/ })).toBeInTheDocument();
    unmount();
    render(<ShareSheet studio={studioWith(view({ allowEmbed: false }))} open onClose={vi.fn()} />);
    expect(screen.queryByText('Embed on a website')).toBeNull();
  });

  it('Update resends the page exclusion the owner consented to, and offers nothing else when no new page is blocked', async () => {
    const blockedReadiness = { ok: false, drawnPages: 3, plannedPages: 3, missing: [], stalePages: [], safety: { status: 'blocked' as const, blockedPages: [3], reasons: ['violence'] }, languages: [{ lang: 'en', publishable: true, blocking: [] }] };
    const studio = studioWith(view({ behind: true, excludedPageIds: ['pg_3'], readiness: blockedReadiness }));
    vi.mocked(api.publishComic).mockResolvedValue(view());
    render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /Publish without page/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));
    await waitFor(() => expect(api.publishComic).toHaveBeenCalledWith(studio.doc!.id, { visibility: 'unlisted', languages: ['en'], excludePageIds: ['pg_3'] }));
  });

  it('an excluded page that was redrawn clean goes back in: Update sends no exclusion for it, even from a stale view', async () => {
    // The server stops listing it; an older view that still does must not keep the fix out forever.
    const studio = studioWith(view({ behind: true, excludedPageIds: ['pg_3'] }));
    vi.mocked(api.publishComic).mockResolvedValue(view());
    render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /Publish without page/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));
    await waitFor(() => expect(api.publishComic).toHaveBeenCalledWith(studio.doc!.id, { visibility: 'unlisted', languages: ['en'] }));
  });

  it('a page blocked since publishing: Update is refused with the honest 422 and the sheet offers "Publish without page N"', async () => {
    const blockedReadiness = { ok: false, drawnPages: 3, plannedPages: 3, missing: [], stalePages: [], safety: { status: 'blocked' as const, blockedPages: [3], reasons: ['violence'] }, languages: [{ lang: 'en', publishable: true, blocking: [] }] };
    const studio = studioWith(view({ behind: true, readiness: blockedReadiness }));
    vi.mocked(api.publishComic).mockRejectedValueOnce(new Error("Page 3 doesn't fit the content rules. Publish without it, or redraw it first."));
    render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));
    await waitFor(() => expect(api.publishComic).toHaveBeenCalledWith(studio.doc!.id, { visibility: 'unlisted', languages: ['en'] }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Page 3 doesn't fit/);
    vi.mocked(api.publishComic).mockResolvedValueOnce(view({ excludedPageIds: ['pg_3'] }));
    fireEvent.click(screen.getByRole('button', { name: 'Publish without page 3' }));
    await waitFor(() => expect(api.publishComic).toHaveBeenLastCalledWith(studio.doc!.id, { visibility: 'unlisted', languages: ['en'], excludePageIds: ['pg_3'] }));
  });

  it('PUB-5: Release now keeps the pages the owner chose to leave out, so the check passes as it did when scheduled', async () => {
    const blockedReadiness = { ok: false, drawnPages: 3, plannedPages: 3, missing: [], stalePages: [], safety: { status: 'blocked' as const, blockedPages: [3], reasons: ['violence'] }, languages: [{ lang: 'en', publishable: true, blocking: [] }] };
    const studio = studioWith(view({ excludedPageIds: ['pg_3'], readiness: blockedReadiness, releaseAt: Date.now() + 2 * 86_400_000, released: false }));
    vi.mocked(api.publishComic).mockResolvedValue(view());
    render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Release now' }));
    await waitFor(() =>
      expect(api.publishComic).toHaveBeenCalledWith(studio.doc!.id, {
        visibility: 'unlisted',
        languages: ['en'],
        excludePageIds: ['pg_3'],
        defaultLang: 'en',
        allowDownload: true,
        allowEmbed: true,
        showCreator: false,
        releaseAt: null
      })
    );
  });

  it('PUB-5: an issue’s When step offers its series’ usual day first, and the chips start from when the sheet opened', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(Date.UTC(2026, 11, 12, 10, 0)); // a Saturday
      const studio = studioWith(view({ visibility: 'private', status: null, slug: undefined, url: undefined, stats: undefined, seriesRhythm: { every: 'week', weekday: 5, hour: 17, tz: 'Europe/London' } }));
      studio.caps = { ...studio.caps, releaseScheduling: true };
      const openWhen = () => {
        if (!screen.queryByRole('button', { name: /^When/ })) fireEvent.click(screen.getByRole('radio', { name: 'Anyone with the link' }));
        const toggle = screen.getByRole('button', { name: /^When/ });
        if (toggle.getAttribute('aria-expanded') !== 'true') fireEvent.click(toggle);
      };
      const chip = (id: string) => document.querySelector(`[data-when-picker] [data-chip="${id}"]`);
      const { rerender } = render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
      openWhen();
      expect([...document.querySelectorAll('[data-when-picker] [data-chip]')].slice(0, 2).map((c) => c.getAttribute('data-chip'))).toEqual(['now', 'usual']);
      expect(chip('usual')).toHaveTextContent('Fri');
      // The series' 5 pm London slot, said in this device's zone (the test's), as every chip is.
      expect(chip('usual')).toHaveAttribute('aria-label', expect.stringMatching(/^Friday 18 December at 5:00 pm, .+ time, your usual day$/));
      expect(chip('tomorrow')).toHaveAttribute('aria-label', expect.stringMatching(/^Sunday 13 December/));
      // Closed, and opened again three days later (the sheet stays mounted): the chips start from the new "now".
      rerender(<ShareSheet studio={studio} open={false} onClose={vi.fn()} />);
      vi.setSystemTime(Date.UTC(2026, 11, 15, 10, 0));
      rerender(<ShareSheet studio={studio} open onClose={vi.fn()} />);
      openWhen();
      expect(chip('tomorrow')).toHaveAttribute('aria-label', expect.stringMatching(/^Wednesday 16 December/));
    } finally {
      vi.useRealTimers();
    }
  });

  it('once live, downloads / embedding / username change in place (one PATCH field each), and languages open the panel in update mode', async () => {
    const studio = studioWith(view());
    studio.doc!.i18n = { editions: { hi: { lang: 'hi', lines: {}, balloons: {}, register: 'everyday' } }, glossary: [] };
    vi.mocked(api.updatePublication).mockResolvedValue(view());
    render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /Update published version/ })).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: /Allow embedding/ }));
    await waitFor(() => expect(api.updatePublication).toHaveBeenLastCalledWith(studio.doc!.id, { allowEmbed: false }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Show my username/ }));
    await waitFor(() => expect(api.updatePublication).toHaveBeenLastCalledWith(studio.doc!.id, { showCreator: true }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Readers can download/ }));
    await waitFor(() => expect(api.updatePublication).toHaveBeenLastCalledWith(studio.doc!.id, { allowDownload: false }));
    expect(api.updatePublication).toHaveBeenCalledTimes(3);
    expect(api.publishComic).not.toHaveBeenCalled();
    // Languages need a republish (the snapshot must carry the edition): the panel, in update mode.
    fireEvent.click(screen.getByRole('button', { name: /Edit languages/ }));
    expect(screen.getByRole('checkbox', { name: /Hindi/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Update published version' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('button', { name: 'Update published version' })).toBeNull();
  });

  it('a published translation that went stale can be dropped from the sheet: "Edit languages…", untick it, Update publishes the original alone', async () => {
    const studio = studioWith(
      view({
        behind: true,
        languages: ['en', 'hi'],
        readiness: { ...view().readiness, ok: false, languages: [{ lang: 'en', publishable: true, blocking: [], requested: true }, { lang: 'hi', publishable: false, blocking: ['3 lines changed since translating.'], requested: true }] }
      })
    );
    studio.doc!.i18n = { editions: { hi: { lang: 'hi', lines: {}, balloons: {}, register: 'everyday' } }, glossary: [] };
    vi.mocked(api.publishComic).mockResolvedValue(view());
    render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Edit languages/ }));
    const hindi = screen.getByRole('checkbox', { name: /Hindi/ });
    expect(hindi).toBeChecked();
    expect(hindi).not.toBeDisabled();
    fireEvent.click(hindi);
    fireEvent.click(screen.getByRole('button', { name: 'Update published version' }));
    await waitFor(() => expect(api.publishComic).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.publishComic).mock.calls[0][1]).toMatchObject({ visibility: 'unlisted', languages: ['en'] });
  });

  it('the preview mock shows the FROZEN card with its rating (what chat apps render), never the live, unpublished text', () => {
    const previewFigure = () => screen.getByText('This is what people see before they tap.').closest('figure') as HTMLElement;
    const studio = studioWith(view({ behind: true, rating: 'PG', card: { title: 'The Saffron Thief', description: 'A courier races through a spice market.' } }));
    studio.doc!.brief.title = 'Brand new title nobody has seen';
    studio.doc!.brief.logline = 'A logline that is not published yet.';
    const { unmount } = render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    expect(previewFigure()).toHaveTextContent('The Saffron Thief');
    expect(previewFigure()).toHaveTextContent('A courier races through a spice market. · Rated PG');
    expect(previewFigure()).not.toHaveTextContent('Brand new title nobody has seen');
    expect(previewFigure()).not.toHaveTextContent('A logline that is not published yet.');
    expect(previewFigure().querySelector('img')?.getAttribute('src')).toBe(view().ogImageUrl);
    unmount();
    // No software-made card (its render failed): the cover, as og:image falls back to it.
    const COVER = `https://bdjfmxfmhqhzvgrhbbzm.supabase.co/storage/v1/object/public/comic-assets/pub/K1234567890abcdefghijk/cover-abc-w1080.webp`;
    render(<ShareSheet studio={studioWith(view({ ogImageUrl: undefined, card: { title: 'T', description: '', coverUrl: COVER } }))} open onClose={vi.fn()} />);
    expect(previewFigure().querySelector('img')?.getAttribute('src')).toBe(COVER);
  });

  it('a long title at 360 px never forces horizontal scroll (truncating title, min-w-0 rows)', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 360 });
    setViewport(true);
    const studio = studioWith(view());
    studio.doc!.brief.title = 'A'.repeat(300);
    render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    const heading = screen.getByRole('heading', { level: 2 });
    expect(heading.className).toContain('truncate');
    const dialog = screen.getByRole('dialog');
    expect(dialog.className).toContain('overflow-hidden');
    expect(dialog.querySelector('.overflow-x-hidden')).not.toBeNull();
    expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth);
  });
});

describe('ShareSheet: Library + link in one step (DS-R0)', () => {
  const privateView = () => view({ visibility: 'private', status: null, slug: undefined, url: undefined, stats: undefined });

  it('not shared yet: says it is private, asks who gets to read it, and names missing pages only when some have no picture', () => {
    const drawn = (n: number, of: number) => {
      const doc = makeSampleDoc();
      const page = doc.pages[0]!;
      doc.pages = Array.from({ length: of }, (_, i) => ({
        ...page,
        id: `pg_${i + 1}`,
        n: i + 1,
        // Changed since it was drawn, or being drawn again: each still has its picture.
        render: i < n ? { status: i % 2 ? ('stale' as const) : ('rendering' as const), history: [], asset: { path: `u/p/${i + 1}.webp`, source: 'generated' as const, at: 1 } } : { status: 'none' as const, history: [] }
      }));
      return doc;
    };
    const lineFor = (n: number, of: number, publication: PublicationOwnerView | null = privateView()) => {
      const { unmount } = render(<ShareSheet studio={makeFakeStudio({ doc: drawn(n, of), publication })} open onClose={vi.fn()} />);
      expect(screen.getByText('Private. Only you can see it.')).toBeInTheDocument();
      const said = screen.getByText(/^Pick who gets to read it\./).textContent;
      unmount();
      return said;
    };
    expect(lineFor(12, 12)).toBe('Pick who gets to read it.');
    expect(lineFor(9, 12)).toBe('Pick who gets to read it. 3 pages have no picture yet.');
    expect(lineFor(11, 12)).toBe('Pick who gets to read it. 1 page has no picture yet.');
    // Counted from the comic itself, so it is said before the server has answered too, and never moves when it does.
    expect(lineFor(9, 12, null)).toBe('Pick who gets to read it. 3 pages have no picture yet.');
  });

  it('a comic never published names two choices, Anyone with the link and Everyone, each with its hint, and never says "gallery"', () => {
    render(<ShareSheet studio={studioWith(privateView())} open onClose={vi.fn()} />);
    const radios = within(screen.getByRole('radiogroup', { name: 'Who can read it' })).getAllByRole('radio');
    expect(radios).toHaveLength(2);
    // Nothing is chosen for an adult: the first tap on a tile is the choice.
    expect(radios.every((r) => r.getAttribute('aria-checked') === 'false')).toBe(true);
    expect(screen.getByRole('radio', { name: 'Anyone with the link' })).toHaveAccessibleDescription('Anyone with the link can read it; it isn’t listed or searchable.');
    expect(screen.getByRole('radio', { name: 'Everyone' })).toHaveAccessibleDescription('Listed in the Library, with a link to share. Checked for PG-13 before it’s listed.');
    // Not published yet: one line asks for the choice; the tiles say what each one is.
    expect(screen.getByText(/^Pick who gets to read it\./)).toBeInTheDocument();
    expect(screen.getByRole('dialog').textContent).not.toMatch(/gallery/i);
    // Picking a way shows the panel's explainer.
    fireEvent.click(screen.getByRole('radio', { name: 'Everyone' }));
    expect(screen.getByRole('radio', { name: 'Everyone' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText(/It’s listed in the Library, and anyone with the link can read it\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Anyone with the link' }));
    expect(screen.getByText(/Anyone with the link can read it\. It isn’t listed or searchable\./)).toBeInTheDocument();
    expect(screen.getByRole('dialog').textContent).not.toMatch(/gallery/i);
  });

  it('choosing "Library + link" publishes ONE request with visibility public, then shows the link and the Library entry', async () => {
    const studio = studioWith(privateView());
    vi.mocked(api.publishComic).mockResolvedValue(view({ visibility: 'public' }));
    const onClose = vi.fn();
    const { rerender } = render(<ShareSheet studio={studio} open onClose={onClose} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Everyone' }));
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(api.publishComic).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.publishComic).mock.calls[0]).toEqual([studio.doc!.id, expect.objectContaining({ visibility: 'public', languages: ['en'], allowDownload: true })]);
    // The privacy confirm guards listing a LIVE link; from private, the panel is the one confirmation.
    expect(api.updatePublication).not.toHaveBeenCalled();
    await waitFor(() => expect(studio.refresh).toHaveBeenCalled());
    // The owner view comes back listed and live: the sheet leaves the panel and leads with the link.
    rerender(<ShareSheet studio={{ ...studio, publication: view({ visibility: 'public' }) }} open onClose={onClose} />);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull());
    expect(screen.getByLabelText('Read-only link')).toHaveValue(`https://comics.dreamstreamstudio.ai/c/${SLUG}`);
    expect(screen.getByRole('link', { name: 'See it in the Library' })).toHaveAttribute('href', '/?view=gallery');
    expect(api.publishComic).toHaveBeenCalledTimes(1);
  });

  it('published as Library + link: the read-only link comes first, then a 44 px "See it in the Library" link to the public Library', () => {
    const studio = studioWith(view({ visibility: 'public' }));
    render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    expect(screen.getByText('Published · In the Library + link')).toBeInTheDocument();
    const link = screen.getByLabelText('Read-only link') as HTMLInputElement;
    expect(link.value).toBe(`https://comics.dreamstreamstudio.ai/c/${SLUG}`);
    expect(screen.getByRole('button', { name: /^Copy$/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Share…/ })).toBeInTheDocument();
    const library = screen.getByRole('link', { name: 'See it in the Library' });
    // The same view StaticSiteHeader's Library item opens (App restores ?view=gallery).
    expect(library).toHaveAttribute('href', '/?view=gallery');
    expect(library.className).toContain('min-h-[44px]');
    expect(library).not.toHaveAttribute('target');
    const navigate = vi.fn((event: MouseEvent) => {
      expect(event.defaultPrevented).toBe(false);
      expect(event.target).toBe(library);
      event.preventDefault(); // jsdom does not implement full-page navigation.
    });
    window.addEventListener('click', navigate, { once: true });
    fireEvent.click(library);
    expect(navigate).toHaveBeenCalledOnce();
    // Link first, then the Library entry, then the choices.
    const group = screen.getByRole('radiogroup', { name: 'Who can read it' });
    expect(link.compareDocumentPosition(library) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(library.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Library + link' })).toHaveAttribute('aria-checked', 'true');
    // Readers still only read: downloads are the owner's toggle, nothing grants editing.
    expect(screen.getByRole('checkbox', { name: /Readers can download/ })).toBeChecked();
    expect(screen.getByRole('dialog').textContent).not.toMatch(/gallery|can edit/i);
  });

  it('published as Link only: the link comes first and there is no Library entry', () => {
    render(<ShareSheet studio={studioWith(view())} open onClose={vi.fn()} />);
    expect(screen.getByText('Published · Link only')).toBeInTheDocument();
    const link = screen.getByLabelText('Read-only link');
    expect(link.compareDocumentPosition(screen.getByRole('radiogroup', { name: 'Who can read it' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'See it in the Library' })).toBeNull();
    expect(screen.getByText('Anyone with the link can read it; it isn’t listed')).toBeVisible();
  });

  it('on a phone the QR sits in the link block that shows first, ahead of the choices and the settings', () => {
    setViewport(true);
    render(<ShareSheet studio={studioWith(view({ visibility: 'public' }))} open onClose={vi.fn()} />);
    expect(document.querySelector('[data-share-layout="bottom"]')).not.toBeNull();
    const link = screen.getByLabelText('Read-only link');
    const showQr = screen.getByRole('button', { name: 'Show QR code' });
    const group = screen.getByRole('radiogroup', { name: 'Who can read it' });
    expect(link.compareDocumentPosition(showQr) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(showQr.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(showQr.compareDocumentPosition(screen.getByRole('region', { name: 'Link settings' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Opened in place, the code itself is still ahead of the choices.
    fireEvent.click(showQr);
    const code = screen.getByRole('img', { name: /^QR code for / });
    expect(code.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByRole('img', { name: /^QR code for / })).toHaveLength(1);
  });

  it('on a tablet dialog (640–1023 px) the QR shows in the first block too; the wide dialog keeps it in its left column', () => {
    window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
    const { unmount } = render(<ShareSheet studio={studioWith(view())} open onClose={vi.fn()} />);
    expect(document.querySelector('[data-share-layout="dialog"]')).not.toBeNull();
    const group = () => screen.getByRole('radiogroup', { name: 'Who can read it' });
    expect(screen.getAllByRole('img', { name: /^QR code for / })).toHaveLength(1);
    expect(screen.getByRole('img', { name: /^QR code for / }).compareDocumentPosition(group()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    unmount();
    setViewport(false);
    render(<ShareSheet studio={studioWith(view())} open onClose={vi.fn()} />);
    expect(document.querySelector('[data-share-layout="wide"]')).not.toBeNull();
    expect(screen.getAllByRole('img', { name: /^QR code for / })).toHaveLength(1);
  });
});

// AH-1 (HONEST-PUBLISH): the sheet tells the truth while the owner view is on its way and when the check fails.
describe('ShareSheet: honest while the comic is being checked (AH-1)', () => {
  /** A refreshPublication the test settles by hand (the owner view is still on its way). */
  const deferred = () => {
    let resolve!: () => void;
    let reject!: (err: Error) => void;
    const promise = new Promise<void>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };
  const privateView = () => view({ visibility: 'private', status: null, slug: undefined, url: undefined, stats: undefined });
  const mirrorOf = (over: Partial<NonNullable<ReturnType<typeof makeSampleDoc>['publication']>> = {}) => ({ visibility: 'unlisted' as const, status: 'live' as const, slug: SLUG, publishedRev: 4, publishedAt: 1, languages: ['en'], ...over });

  it('while the owner view is on its way, choosing "Link only" shows "Checking your comic…", never "Draw at least one page"', async () => {
    const pending = deferred();
    const studio = makeFakeStudio({ publication: null, refreshPublication: vi.fn(() => pending.promise) });
    const { rerender } = render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Anyone with the link' }));
    const checking = screen.getByRole('button', { name: 'Checking your comic…' });
    expect(checking).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
    expect(screen.getByRole('dialog').textContent).not.toMatch(/Draw at least one page/);
    // The one readiness line says it is checking; every row waits under More options, and the row and the button agree:
    // the sample comic has one drawn page of three.
    expect(within(screen.getByTestId('readiness-line')).getByText('Checking your comic…')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'More options' }));
    expect(screen.getByText('1 of 3 pages drawn — undrawn pages are left out')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    // The owner view arrives: the button is Publish, and it works.
    await act(async () => pending.resolve());
    rerender(<ShareSheet studio={{ ...studio, publication: privateView() }} open onClose={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Checking your comic…' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Publish' })).toBeEnabled();
  });

  it('the studio already fetching the owner view reads as checking too (the sheet\'s check shares that request)', async () => {
    const studio = makeFakeStudio({ publication: null, publicationLoading: true, refreshPublication: vi.fn(() => new Promise<void>(() => undefined)) });
    render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    await act(async () => undefined);
    fireEvent.click(screen.getByRole('radio', { name: 'Anyone with the link' }));
    expect(screen.getByRole('button', { name: 'Checking your comic…' })).toBeDisabled();
    expect(screen.getByRole('dialog').textContent).not.toMatch(/Draw at least one page/);
  });

  it('a failed check says "Couldn’t check your comic." with Try again, which checks again', async () => {
    const refreshPublication = vi.fn<() => Promise<void>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    const studio = makeFakeStudio({ publication: null, refreshPublication });
    const { rerender } = render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Couldn’t check your comic.');
    expect(refreshPublication).toHaveBeenCalledTimes(1);
    // Inside the publish panel the same alert shows, Publish waits, and nothing claims the comic has no pages.
    fireEvent.click(screen.getByRole('radio', { name: 'Anyone with the link' }));
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t check your comic.');
    expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled();
    expect(screen.getByRole('dialog').textContent).not.toMatch(/Draw at least one page/);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refreshPublication).toHaveBeenCalledTimes(2);
    // While it checks again the alert gives way to "Checking your comic…".
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Checking your comic…' })).toBeDisabled();
    await act(async () => undefined);
    rerender(<ShareSheet studio={{ ...studio, publication: privateView() }} open onClose={vi.fn()} />);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Publish' })).toBeEnabled();
  });

  it('a published comic never reads "Private" before its owner view arrives: the status line and the selected choice come from the doc’s own mirror', async () => {
    const pending = deferred();
    const doc = makeSampleDoc();
    doc.publication = mirrorOf();
    const studio = makeFakeStudio({ doc, publication: undefined as unknown as null, refreshPublication: vi.fn(() => pending.promise) });
    const { rerender } = render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog');
    expect(screen.getByText('Published · Link only')).toBeInTheDocument();
    expect(dialog.textContent).not.toMatch(/Private\.|Only you can see/);
    expect(screen.getByRole('radio', { name: 'Link only' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Private' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText('Checking your comic…')).toBeInTheDocument();
    // Its own choice does nothing (it never offers to publish a published comic again)…
    fireEvent.click(screen.getByRole('radio', { name: 'Link only' }));
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Checking your comic…' })).toBeNull();
    // …and listing it in the Library still asks first.
    fireEvent.click(screen.getByRole('radio', { name: 'Library + link' }));
    expect(screen.getByRole('alertdialog', { name: 'List it in the Library?' })).toBeInTheDocument();
    expect(api.publishComic).not.toHaveBeenCalled();
    expect(api.updatePublication).not.toHaveBeenCalled();
    // The owner view arrives and takes over (link first, as before).
    await act(async () => pending.resolve());
    rerender(<ShareSheet studio={{ ...studio, publication: view() }} open onClose={vi.fn()} />);
    expect(screen.queryByText('Checking your comic…')).toBeNull();
    expect(screen.getByLabelText('Read-only link')).toHaveValue(`https://comics.dreamstreamstudio.ai/c/${SLUG}`);
  });

  it('the mirror also names a listed comic and a paused one, and a failed check on a published comic still never says "Private"', async () => {
    const doc = makeSampleDoc();
    doc.publication = mirrorOf({ visibility: 'public' });
    const failing = makeFakeStudio({ doc, publication: null, refreshPublication: vi.fn(async () => Promise.reject(new Error('offline'))) });
    const { unmount } = render(<ShareSheet studio={failing} open onClose={vi.fn()} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t check your comic.');
    expect(screen.getByText('Published · In the Library + link')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Library + link' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('dialog').textContent).not.toMatch(/Private\.|Only you can see/);
    unmount();
    const paused = makeSampleDoc();
    paused.publication = mirrorOf({ status: 'suspended' });
    render(<ShareSheet studio={makeFakeStudio({ doc: paused, publication: null, refreshPublication: vi.fn(() => new Promise<void>(() => undefined)) })} open onClose={vi.fn()} />);
    expect(screen.getByText(/Paused by review/)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Library + link' })).toBeDisabled();
    expect(screen.getByRole('dialog').textContent).not.toMatch(/Private\.|Only you can see/);
  });

  it('a private comic with no mirror still reads "Private" while it is checked (that is true), and a server view with no drawn page keeps today’s message', async () => {
    const pending = deferred();
    const studio = makeFakeStudio({ publication: null, refreshPublication: vi.fn(() => pending.promise) });
    const { rerender } = render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    expect(screen.getByText('Private. Only you can see it.')).toBeInTheDocument();
    // Never published: the Publish sheet's two tiles, neither chosen yet.
    expect(within(screen.getByRole('radiogroup', { name: 'Who can read it' })).getAllByRole('radio').map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'false']);
    expect(screen.getByText(/^Pick who gets to read it\./)).toBeInTheDocument();
    await act(async () => pending.resolve());
    const none = privateView();
    none.readiness = { ...none.readiness, ok: false, drawnPages: 0 };
    rerender(<ShareSheet studio={{ ...studio, publication: none }} open onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Anyone with the link' }));
    expect(screen.getByText('Draw at least one page to publish.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled();
  });
});

// Review of AH-1: the mirror only stands in until the server answers; Try again keeps focus in the sheet; only the
// sheet's own check reads as checking.
describe('ShareSheet: once the server has answered, its answer wins (AH-1 review)', () => {
  const mirrorOf = () => ({ visibility: 'unlisted' as const, status: 'live' as const, slug: SLUG, publishedRev: 4, publishedAt: 1, languages: ['en'] });
  const privateView = () => view({ visibility: 'private', status: null, slug: undefined, url: undefined, stats: undefined });

  it('the server says "not published" (no owner view after a good check): Private, even with a stale mirror, and Everyone opens the publish panel', async () => {
    const doc = makeSampleDoc();
    doc.publication = mirrorOf(); // stale: unpublished on another device, or the doc refresh has not landed
    const studio = makeFakeStudio({ doc, publication: null, refreshPublication: vi.fn(async () => undefined) });
    render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    await act(async () => undefined);
    expect(screen.getByText('Private. Only you can see it.')).toBeInTheDocument();
    // Not published: the first-publish tiles, never the live sheet's three-way choice.
    expect(screen.queryByRole('radio', { name: 'Private' })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Everyone' }));
    expect(screen.queryByRole('alertdialog', { name: 'List it in the Library?' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Publish' })).toBeInTheDocument();
    expect(api.updatePublication).not.toHaveBeenCalled();
  });

  it('after Unpublish the sheet says Private even when the doc refresh fails and its mirror still says live', async () => {
    vi.mocked(api.unpublishComic).mockResolvedValueOnce(null as never);
    const doc = makeSampleDoc();
    doc.publication = mirrorOf();
    const studio = makeFakeStudio({ doc, publication: view(), refresh: vi.fn(async () => Promise.reject(new Error('offline'))) });
    const { rerender } = render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    await act(async () => undefined);
    fireEvent.click(within(screen.getByRole('region', { name: 'Danger zone' })).getByRole('button', { name: 'Unpublish' }));
    fireEvent.click(within(screen.getByRole('alertdialog', { name: 'Unpublish?' })).getByRole('button', { name: 'Unpublish' }));
    await waitFor(() => expect(studio.refresh).toHaveBeenCalled());
    // The server's owner view is gone (useStudio maps the 404 to null); the doc still holds the old mirror.
    rerender(<ShareSheet studio={{ ...studio, publication: null }} open onClose={vi.fn()} />);
    expect(screen.getByText('Private. Only you can see it.')).toBeInTheDocument();
    // Back to never published: the tiles to publish again (a new link), neither chosen.
    expect(screen.getByRole('radio', { name: 'Anyone with the link' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByRole('radio', { name: 'Private' })).toBeNull();
  });

  it('after Try again the focus stays inside the dialog (the alert and its button unmount), on the "Checking your comic…" line', async () => {
    let fail = true;
    const refreshPublication = vi.fn(() => (fail ? Promise.reject(new Error('offline')) : new Promise<void>(() => undefined)));
    const studio = makeFakeStudio({ publication: null, refreshPublication });
    render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    const retry = await screen.findByRole('button', { name: 'Try again' });
    retry.focus();
    fail = false;
    fireEvent.click(retry);
    expect(refreshPublication).toHaveBeenCalledTimes(2);
    const dialog = screen.getByRole('dialog');
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole('status'));
    expect(screen.getByRole('status')).toHaveTextContent('Checking your comic…');
  });

  it('Try again on a published comic that fails again puts the focus back on the new Try again (never <body>)', async () => {
    // Offline: every check fails. The "Checking your comic…" line that held the focus unmounts when the alert comes back.
    const refreshPublication = vi.fn(() => Promise.reject(new Error('offline')));
    const doc = makeSampleDoc();
    doc.publication = { visibility: 'unlisted' as const, status: 'live' as const, slug: SLUG, publishedRev: 4, publishedAt: 1, languages: ['en'] };
    render(<ShareSheet studio={makeFakeStudio({ doc, publication: null, refreshPublication })} open onClose={vi.fn()} />);
    const retry = await screen.findByRole('button', { name: 'Try again' });
    retry.focus();
    await act(async () => {
      fireEvent.click(retry);
    });
    expect(refreshPublication).toHaveBeenCalledTimes(2);
    const again = await screen.findByRole('button', { name: 'Try again' });
    expect(document.activeElement).toBe(again);
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
  });

  it('Try again on a private comic that fails again keeps the focus in the dialog too', async () => {
    const refreshPublication = vi.fn(() => Promise.reject(new Error('offline')));
    render(<ShareSheet studio={makeFakeStudio({ publication: null, refreshPublication })} open onClose={vi.fn()} />);
    const retry = await screen.findByRole('button', { name: 'Try again' });
    retry.focus();
    await act(async () => {
      fireEvent.click(retry);
    });
    await screen.findByRole('button', { name: 'Try again' });
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(document.body);
  });

  it('Try again inside the publish panel keeps the focus in the dialog too', async () => {
    let fail = true;
    const refreshPublication = vi.fn(() => (fail ? Promise.reject(new Error('offline')) : new Promise<void>(() => undefined)));
    render(<ShareSheet studio={makeFakeStudio({ publication: null, refreshPublication })} open onClose={vi.fn()} />);
    await screen.findByRole('button', { name: 'Try again' });
    fireEvent.click(screen.getByRole('radio', { name: 'Anyone with the link' }));
    const retry = screen.getByRole('button', { name: 'Try again' });
    retry.focus();
    fail = false;
    fireEvent.click(retry);
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
  });

  it('a refetch after a good check (publicationLoading) never turns Publish back into a disabled "Checking your comic…"', async () => {
    const studio = makeFakeStudio({ publication: privateView() });
    const { rerender } = render(<ShareSheet studio={studio} open onClose={vi.fn()} />);
    await act(async () => undefined);
    fireEvent.click(screen.getByRole('radio', { name: 'Anyone with the link' }));
    expect(screen.getByRole('button', { name: 'Publish' })).toBeEnabled();
    // A never-published comic: the studio refetches (after a refusal, or a doc change) and its owner view is null meanwhile.
    rerender(<ShareSheet studio={{ ...studio, publication: null, publicationLoading: true }} open onClose={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Checking your comic…' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Publish' })).not.toHaveAttribute('aria-busy');
  });
});

// AH-1 (N-h): the sheet is a back layer, so the browser's or the phone's Back closes it instead of leaving the app.
describe('ShareSheet: Back closes the sheet (AH-1)', () => {
  /** Lets a history traversal land (jsdom delivers popstate on a later task). */
  const settle = async () => {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
  };
  /** A fresh entry to open the sheet from: it is the last one, so the next push adds exactly one. */
  const openFrom = () => {
    const opening = { __shareBackTest: Math.random() };
    window.history.pushState(opening, '');
    return opening;
  };

  it('opening pushes ONE history entry, and Back closes the sheet and lands on the page it was opened from', async () => {
    await settle();
    const opening = openFrom();
    const before = window.history.length;
    render(<ShareButton studio={studioWith(view())} />);
    expect(window.history.length).toBe(before); // a closed sheet owns no entry
    fireEvent.click(screen.getByRole('button', { name: /Share \(Link only\)/ }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(window.history.length).toBe(before + 1);
    expect(historyLayers().map(layerKey)).toEqual(['share-sheet']);
    expect(openLayers()).toEqual(['share-sheet']);
    await act(async () => {
      window.history.back();
    });
    await settle();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(window.history.state).toEqual(opening); // still inside the app, on the entry under the sheet
    expect(openLayers()).toEqual([]);
  });

  it('closing from the sheet (Close, Esc, the scrim) takes its entry with it, so a later Back never lands on a dead one', async () => {
    await settle();
    const opening = openFrom();
    const before = window.history.length;
    render(<ShareButton studio={studioWith(view())} />);
    fireEvent.click(screen.getByRole('button', { name: /Share \(Link only\)/ }));
    expect(window.history.length).toBe(before + 1);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await settle();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(window.history.state).toEqual(opening);
    // Opening it again reuses the freed slot: the history never fills with dead entries.
    fireEvent.click(screen.getByRole('button', { name: /Share \(Link only\)/ }));
    expect(window.history.length).toBe(before + 1);
    expect(historyLayers().map(layerKey)).toEqual(['share-sheet']);
  });
});

describe('ShareLinkCard options', () => {
  it('language and start page chips update the link', () => {
    render(<ShareLinkCard view={view({ languages: ['en', 'hi'] })} title="T" pageCount={3} />);
    const input = screen.getByLabelText('Read-only link') as HTMLInputElement;
    expect(input.value).toBe(`https://comics.dreamstreamstudio.ai/c/${SLUG}`);
    fireEvent.click(screen.getByRole('button', { name: /Link options/ }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'hi' } });
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '2' } });
    expect(input.value).toBe(`https://comics.dreamstreamstudio.ai/c/${SLUG}?p=2&lang=hi`);
  });
});

describe('QrCode', () => {
  it('renders an <svg> whose module matrix round-trips the exact URL', () => {
    const url = `https://comics.dreamstreamstudio.ai/c/${SLUG}?via=qr`;
    render(<QrCode value={url} downloadable />);
    const svg = screen.getByRole('img', { name: `QR code for ${url}` });
    expect(svg.tagName.toLowerCase()).toBe('svg');
    expect(qrMatrix(url)).toEqual(encode(url, { ecc: 'M', border: 4 }).data);
    expect(Number(svg.getAttribute('data-qr-size'))).toBe(qrMatrix(url).length);
    expect(screen.getByRole('button', { name: /Download PNG/ })).toBeInTheDocument();
  });
});

describe('shareModel', () => {
  it('builds canonical links, intents and a safe embed snippet', () => {
    expect(shareLinkFor(view(), { via: 'x' })).toBe(`https://comics.dreamstreamstudio.ai/c/${SLUG}?via=x`);
    expect(shareLinkFor(view({ slug: undefined }))).toBeNull();
    expect(intentUrl('x', 'https://a.b/c?d=1', 'Hi & bye')).toBe('https://twitter.com/intent/tweet?url=https%3A%2F%2Fa.b%2Fc%3Fd%3D1&text=Hi%20%26%20bye');
    expect(intentUrl('email', 'https://a.b', 'T')).toMatch(/^mailto:\?subject=T&body=/);
    const snippet = embedSnippet(`https://comics.dreamstreamstudio.ai/c/${SLUG}`, '"><script>x</script>', '4:5');
    expect(snippet).toContain(`src="https://comics.dreamstreamstudio.ai/c/${SLUG}/embed"`);
    expect(snippet).toContain('title="&quot;&gt;&lt;script&gt;x&lt;/script&gt;"');
    expect(snippet).toContain('aspect-ratio:4/5');
    expect(statusLine(view()).label).toBe('Published · Link only');
    expect(statusLine(view({ visibility: 'public' })).label).toBe('Published · In the Library + link');
    expect(statusLine(null).label).toMatch(/Private/);
    // AH-1: with no owner view yet, the doc's own mirror names a published comic (absent mirror = private).
    const mirror = { visibility: 'unlisted' as const, status: 'live' as const, slug: SLUG, publishedRev: 4, publishedAt: 1, languages: ['en'] };
    expect(statusLine(null, mirror)).toEqual({ label: 'Published · Link only', tone: 'unlisted' });
    expect(statusLine(undefined, { ...mirror, visibility: 'public' })).toEqual({ label: 'Published · In the Library + link', tone: 'public' });
    expect(statusLine(null, { ...mirror, status: 'suspended' }).tone).toBe('warn');
    expect(statusLine(null, null).label).toBe('Private. Only you can see it.');
    // The owner view, once here, always wins over the mirror.
    expect(statusLine(view({ visibility: 'private', status: null, slug: undefined }), mirror).label).toBe('Private. Only you can see it.');
    expect(middleEllipsis('abcdefghijklmnopqrstuvwxyz', 10)).toHaveLength(10);
    expect(isInAppBrowser('Mozilla/5.0 Instagram 300.0')).toBe(true);
    expect(fileNameFor('../Spice: Run?/', 'pdf')).toBe('Spice-Run.pdf');
  });
});

describe('ShareButton', () => {
  it('opens on the global open-share event, shows the status dot, and works as a reader share button', async () => {
    const studio = studioWith(view({ visibility: 'public' }));
    studio.doc!.publication = { ...studio.doc!.publication!, visibility: 'public' };
    const { unmount } = render(<ShareButton studio={studio} compact />);
    expect(screen.getByRole('button', { name: 'Share (Library + link)' })).toBeInTheDocument();
    act(() => {
      window.dispatchEvent(new CustomEvent('ds:open-share'));
    });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    unmount();
    vi.stubGlobal('navigator', { ...navigator, share: undefined, userAgent: 'test' });
    render(<ShareButton target={{ url: `https://comics.dreamstreamstudio.ai/c/${SLUG}`, title: 'T' }} />);
    fireEvent.click(screen.getByRole('button', { name: /Share/ }));
    expect(await screen.findByRole('menu')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Telegram' }).getAttribute('href')).toContain('t.me/share/url');
  });
});
