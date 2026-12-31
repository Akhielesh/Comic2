// The End card's actions (sharepage SPEC §5.0.5, SP-3): exactly one filled button, chosen in a fixed order
// (the next issue, then Up next, then Browse the Library; Read again only when the host gives none of them), an
// outlined "Make comics like this" link beside it, a ghost row for everything else, the display face for
// "The End" (no Bangers), 44 px targets, and the paper's focus ring on every control.
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ComicDoc } from '../../../shared/comic/doc';
import { FONT_DISPLAY } from '../../chat/studioDesign';
import { makeSampleDoc } from '../board/__fixtures__/sampleDoc';
import type { ReaderLanguageSlot } from '../i18n/ReaderLanguagePicker';
import { EndCard, type EndCardActions } from './EndCard';

const LIBRARY = 'https://comics.example.test/library';
const REGISTER = 'https://comics.example.test/#register';
const UP_NEXT: NonNullable<EndCardActions['upNext']> = {
  href: '/c/brick-bridge?src=up_next',
  title: 'Brick Bridge',
  logline: 'Two rivals have one night to rebuild a bridge before the river rises.',
  coverUrl: 'https://media.example.test/pub/brick-bridge/cover-w480.webp'
};
const NEXT_ISSUE: NonNullable<EndCardActions['nextIssue']> = {
  href: '/c/saffron-thief-2',
  label: 'Issue 2',
  title: 'The Saffron Thief: The Return',
  coverUrl: 'https://media.example.test/pub/saffron-thief-2/cover-w480.webp'
};

const LANGUAGE: ReaderLanguageSlot = {
  current: 'en',
  options: [
    { code: 'en', label: 'English', status: 'ready' },
    { code: 'hi', label: 'Hindi', native: 'हिन्दी', status: 'ready' }
  ],
  onChange: () => undefined
};

const renderCard = (endCard: EndCardActions | undefined, extra: Partial<React.ComponentProps<typeof EndCard>> = {}, doc: ComicDoc = makeSampleDoc()) =>
  render(
    <EndCard
      doc={doc}
      endCard={endCard}
      active={false}
      chapters={[]}
      language={LANGUAGE}
      onReadAgain={() => undefined}
      onShare={() => undefined}
      onDownload={() => undefined}
      dense={false}
      {...extra}
    />
  );

const card = () => screen.getByTestId('end-card');
const primaries = () => Array.from(card().querySelectorAll('[data-primary]'));
const controls = () => Array.from(card().querySelectorAll<HTMLElement>('a, button'));
const FILLED = 'bg-[var(--ds-reader-ink)]';
const filled = () => controls().filter((el) => el.className.split(/\s+/).includes(FILLED));

describe('EndCard: one filled button, in order of preference', () => {
  it('PUB-3: the next story of a collection wins over a next issue: "Next story: {title}", a same-origin link only', () => {
    renderCard({ nextStory: { href: '/c/BBBBBBBBBBBBBBBBB?in=CCCCCCCCCCCCCCCCC', title: 'Night Bus' }, nextIssue: NEXT_ISSUE, browseLibraryHref: LIBRARY });
    expect(primaries()).toHaveLength(1);
    const primary = screen.getByRole('link', { name: 'Next story: Night Bus' });
    expect(primary).toHaveAttribute('href', '/c/BBBBBBBBBBBBBBBBB?in=CCCCCCCCCCCCCCCCC');
    expect(screen.queryByRole('link', { name: 'Next: Issue 2' })).toBeNull();
  });
  it('PUB-3: an unsafe next-story address is dropped (the next issue leads instead)', () => {
    renderCard({ nextStory: { href: 'javascript:alert(1)', title: 'Bad' }, nextIssue: NEXT_ISSUE });
    expect(screen.getByRole('link', { name: 'Next: Issue 2' })).toBeInTheDocument();
  });

  it('a next issue wins over Up next and the Library: "Next: {label}" is the one filled link', () => {
    renderCard({ nextIssue: NEXT_ISSUE, upNext: UP_NEXT, browseLibraryHref: LIBRARY, makeLikeThisHref: REGISTER });
    expect(primaries()).toHaveLength(1);
    const primary = screen.getByRole('link', { name: 'Next: Issue 2' });
    expect(primary).toHaveAttribute('data-primary');
    expect(primary).toHaveAttribute('href', NEXT_ISSUE.href);
    expect(filled()).toEqual([primary]);
    expect(within(card()).getByText(NEXT_ISSUE.title)).toBeInTheDocument();
    // Up next and the Library step aside: neither is offered beside the next issue.
    expect(screen.queryByRole('link', { name: 'Read next' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Browse the Library' })).toBeNull();
  });

  it('Up next wins over the Library: a card with the cover, title and one-line logline, and the filled "Read next"', () => {
    renderCard({ upNext: UP_NEXT, browseLibraryHref: LIBRARY, makeLikeThisHref: REGISTER });
    expect(primaries()).toHaveLength(1);
    const primary = screen.getByRole('link', { name: 'Read next' });
    expect(primary).toHaveAttribute('data-primary');
    expect(primary).toHaveAttribute('href', UP_NEXT.href);
    expect(primary).toHaveAccessibleDescription(`${UP_NEXT.title} ${UP_NEXT.logline}`);
    expect(filled()).toEqual([primary]);
    const upNext = card().querySelector('[data-part="up-next"]') as HTMLElement;
    expect(upNext).toBeTruthy();
    expect(within(upNext).getByText('Up next')).toBeInTheDocument();
    expect(within(upNext).getByText(UP_NEXT.title)).toBeInTheDocument();
    const logline = within(upNext).getByText(UP_NEXT.logline!);
    expect(logline.className).toMatch(/\btruncate\b/);
    expect(screen.queryByRole('link', { name: 'Browse the Library' })).toBeNull();
  });

  it('with neither, "Browse the Library" is the one filled link', () => {
    renderCard({ browseLibraryHref: LIBRARY, makeLikeThisHref: REGISTER });
    expect(primaries()).toHaveLength(1);
    const primary = screen.getByRole('link', { name: 'Browse the Library' });
    expect(primary).toHaveAttribute('data-primary');
    expect(primary).toHaveAttribute('href', LIBRARY);
    expect(filled()).toEqual([primary]);
    expect(card().querySelector('[data-part="up-next"]')).toBeNull();
  });

  it('a host that gives none of them (the studio’s own reader) keeps Read again as the one filled button', () => {
    const onReadAgain = vi.fn();
    renderCard({}, { onReadAgain });
    expect(primaries()).toHaveLength(1);
    const again = screen.getByRole('button', { name: /Read again/ });
    expect(again).toHaveAttribute('data-primary');
    expect(filled()).toEqual([again]);
    fireEvent.click(again);
    expect(onReadAgain).toHaveBeenCalledTimes(1);
    renderCard(undefined);
    expect(screen.getAllByTestId('end-card').at(-1)!.querySelectorAll('[data-primary]')).toHaveLength(1);
  });

  it('Read again, Share, Read in … and Download sit in the ghost row beside a filled link: never filled', () => {
    const onShare = vi.fn();
    const onDownload = vi.fn();
    renderCard({ browseLibraryHref: LIBRARY }, { onShare, onDownload });
    for (const name of [/Read again/, /Share/, /Read in Hindi/, /Download/]) {
      const ghost = screen.getByRole('button', { name });
      expect(ghost).not.toHaveAttribute('data-primary');
      expect(ghost.className.split(/\s+/)).not.toContain(FILLED);
    }
    fireEvent.click(screen.getByRole('button', { name: /Share/ }));
    fireEvent.click(screen.getByRole('button', { name: /Download/ }));
    expect(onShare).toHaveBeenCalledTimes(1);
    expect(onDownload).toHaveBeenCalledTimes(1);
  });

  it('a link that is not a path or an http(s) address is never rendered: the next choice takes the filled slot', () => {
    renderCard({
      nextIssue: { ...NEXT_ISSUE, href: 'javascript:alert(1)' },
      upNext: { ...UP_NEXT, href: 'javascript:alert(1)' },
      browseLibraryHref: '//elsewhere.example.test/',
      makeLikeThisHref: 'data:text/html,hi'
    });
    expect(primaries()).toHaveLength(1);
    expect(screen.getByRole('button', { name: /Read again/ })).toHaveAttribute('data-primary');
    expect(card().querySelectorAll('a')).toHaveLength(0);
  });

  // The URL parser drops tab, CR and LF anywhere and reads "\" as "/", so each of these becomes //host.
  it.each(['/\t/elsewhere.example/', '/\n/elsewhere.example/', '/\r\\elsewhere.example/', '/\\elsewhere.example/', '\t//elsewhere.example/'])(
    'a path the browser would read as another host (%j) is never rendered, as a link or as a cover',
    (bad) => {
      renderCard({
        nextIssue: { ...NEXT_ISSUE, href: bad },
        upNext: { ...UP_NEXT, href: bad },
        browseLibraryHref: bad,
        makeLikeThisHref: bad
      });
      expect(card().querySelectorAll('a')).toHaveLength(0);
      expect(screen.getByRole('button', { name: /Read again/ })).toHaveAttribute('data-primary');
      cleanup();
      renderCard({ upNext: { ...UP_NEXT, coverUrl: bad } });
      expect(card().querySelector('img')).toBeNull();
    }
  );

  it('plain paths and http(s) addresses still render as typed', () => {
    renderCard({ upNext: UP_NEXT, makeLikeThisHref: '/#register' });
    expect(screen.getByRole('link', { name: 'Read next' })).toHaveAttribute('href', UP_NEXT.href);
    expect(screen.getByRole('link', { name: 'Make comics like this' })).toHaveAttribute('href', '/#register');
    expect(card().querySelector('img')).toHaveAttribute('src', UP_NEXT.coverUrl);
  });
});

describe('EndCard: the Up next card hands a tap to its one link', () => {
  // The card sits inside the reader's tap-to-turn zones (BookStage, WebtoonStage and the inline reader let a tap
  // on a link through): a tap on the cover must open the comic, never turn the page back.
  it.each([
    ['Up next', { upNext: UP_NEXT }, 'Read next', UP_NEXT],
    ['the next issue', { nextIssue: NEXT_ISSUE }, 'Next: Issue 2', NEXT_ISSUE]
  ] as const)('%s: every part of the card is inside a hidden copy of the filled link (no second tab stop)', (_label, actions, name, next) => {
    renderCard(actions);
    const primary = screen.getByRole('link', { name });
    const part = card().querySelector<HTMLElement>('[data-part="up-next"]')!;
    expect(part.tagName).toBe('A');
    expect(part).toHaveAttribute('href', primary.getAttribute('href'));
    expect(part).toHaveAttribute('tabindex', '-1');
    expect(part).toHaveAttribute('aria-hidden', 'true');
    for (const el of [part, ...Array.from(part.querySelectorAll<HTMLElement>('*'))]) expect(el.closest('a')).toBe(part);
    expect(part.querySelector('img')).toBeTruthy();
    expect(within(part).getByText(next.title).closest('a')).toBe(part);
    // Screen readers meet the comic once, on the filled link: its title (and logline) are the link's description.
    expect(screen.getAllByRole('link').filter((a) => a.getAttribute('href') === next.href)).toEqual([primary]);
    expect(primary).toHaveAccessibleDescription('logline' in next ? `${next.title} ${next.logline}` : next.title);
  });
});

describe('EndCard: "Make comics like this"', () => {
  it('is an outlined link to register interest, beside the filled one', () => {
    renderCard({ browseLibraryHref: LIBRARY, makeLikeThisHref: REGISTER });
    const make = screen.getByRole('link', { name: 'Make comics like this' });
    expect(make.tagName).toBe('A');
    expect(make).toHaveAttribute('href', REGISTER);
    expect(make).not.toHaveAttribute('data-primary');
    const classes = make.className.split(/\s+/);
    expect(classes).toContain('border');
    expect(classes).toContain('border-[var(--ds-reader-ink)]');
    expect(classes).toContain('bg-transparent');
    expect(classes).not.toContain(FILLED);
    // It shares the row with the filled link.
    expect(make.parentElement).toBe(screen.getByRole('link', { name: 'Browse the Library' }).parentElement);
  });

  it('is absent when the host gives no address (the owner, an embed)', () => {
    renderCard({ browseLibraryHref: LIBRARY });
    expect(screen.queryByRole('link', { name: 'Make comics like this' })).toBeNull();
  });

  it('the accent "Make your own comic" is gone, and nothing on the card reads the app accent', () => {
    renderCard({ upNext: UP_NEXT, browseLibraryHref: LIBRARY, makeLikeThisHref: REGISTER });
    expect(within(card()).queryByText(/Make your own/)).toBeNull();
    for (const el of [card(), ...Array.from(card().querySelectorAll<HTMLElement>('*'))]) {
      expect(String(el.getAttribute('class') ?? '')).not.toMatch(/--ds-accent/);
    }
  });
});

describe('EndCard: a Studio Original’s look actions (STY-5)', () => {
  const LOOK: NonNullable<EndCardActions['lookActions']> = {
    title: 'West of the Glass Hills',
    startHref: '/?view=dashboard&look=DSOriginalWest001',
    useHref: '/?view=gallery&uselook=DSOriginalWest001'
  };

  it('"Start a comic like this" and "Use this look" take the place of register interest, outlined, in the filled one’s row', () => {
    renderCard({ browseLibraryHref: LIBRARY, makeLikeThisHref: REGISTER, lookActions: LOOK });
    expect(screen.queryByRole('link', { name: 'Make comics like this' })).toBeNull();
    const start = screen.getByRole('link', { name: 'Start a comic like West of the Glass Hills' });
    const use = screen.getByRole('link', { name: 'Use the look of West of the Glass Hills' });
    expect(start.textContent).toBe('Start a comic like this');
    expect(use.textContent).toBe('Use this look');
    expect(start).toHaveAttribute('href', LOOK.startHref);
    expect(use).toHaveAttribute('href', LOOK.useHref);
    // Start first, then Use; neither is filled, both outlined.
    expect(start.compareDocumentPosition(use) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    for (const el of [start, use]) {
      const classes = el.className.split(/\s+/);
      expect(classes).toContain('border-[var(--ds-reader-ink)]');
      expect(classes).not.toContain(FILLED);
      expect(classes).toContain('min-h-11');
      expect(el).not.toHaveAttribute('data-primary');
    }
    // One row: the group is display: contents inside the filled link's row.
    const row = screen.getByRole('link', { name: 'Browse the Library' }).parentElement!;
    const group = start.closest('[data-look-actions]')!;
    expect(group.parentElement).toBe(row);
    expect(group.className.split(/\s+/)).toContain('contents');
    expect(filled()).toHaveLength(1);
  });

  it('a link that is not a path or an http(s) address is never rendered, and register interest comes back when both are gone', () => {
    renderCard({ browseLibraryHref: LIBRARY, makeLikeThisHref: REGISTER, lookActions: { ...LOOK, useHref: 'javascript:alert(1)' } });
    expect(screen.getByRole('link', { name: /Start a comic like/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Use the look of/ })).toBeNull();
    cleanup();
    renderCard({ browseLibraryHref: LIBRARY, makeLikeThisHref: REGISTER, lookActions: { ...LOOK, startHref: 'data:text/html,hi', useHref: '//evil.example' } });
    expect(screen.queryByRole('link', { name: /Start a comic like|Use the look of/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'Make comics like this' })).toBeInTheDocument();
  });

  it('the owner’s premiere steps replace them too', () => {
    renderCard({ browseLibraryHref: LIBRARY, lookActions: LOOK }, { ownerSteps: <button type="button">Owner step</button> });
    expect(screen.queryByRole('link', { name: /Start a comic like|Use the look of/ })).toBeNull();
  });

  it('in English in an Arabic edition too (owner decision 24), in the same order', () => {
    renderCard({ browseLibraryHref: LIBRARY, lookActions: LOOK }, {}, makeSampleDoc((d) => {
      d.format = { ...d.format, language: 'ar' };
    }));
    expect(card()).toHaveAttribute('dir', 'ltr');
    const start = within(card()).getByRole('link', { name: 'Start a comic like West of the Glass Hills' });
    const use = within(card()).getByRole('link', { name: 'Use the look of West of the Glass Hills' });
    expect(start.textContent).toBe('Start a comic like this');
    expect(use.textContent).toBe('Use this look');
    expect(start.compareDocumentPosition(use) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('EndCard: "Use this page design" on a Studio Original (LAY-5)', () => {
  const LOOK: NonNullable<EndCardActions['lookActions']> = {
    title: 'The Harbor That Listened',
    startHref: '/?view=dashboard&look=DSOriginalHarb001',
    useHref: '/?view=gallery&uselook=DSOriginalHarb001',
    designHref: '/?view=dashboard&design=DSOriginalHarb001'
  };

  it('sits third in the same row, outlined, never filled; its spoken name drops the "The"', () => {
    renderCard({ browseLibraryHref: LIBRARY, lookActions: LOOK });
    const design = screen.getByRole('link', { name: "Use Harbor That Listened's page design" });
    expect(design.textContent).toBe('Use this page design');
    expect(design).toHaveAttribute('href', LOOK.designHref);
    const group = design.closest('[data-look-actions]')!;
    expect(Array.from(group.querySelectorAll('a')).map((a) => a.textContent)).toEqual(['Start a comic like this', 'Use this look', 'Use this page design']);
    const classes = design.className.split(/\s+/);
    expect(classes).toContain('border-[var(--ds-reader-ink)]');
    expect(classes).not.toContain(FILLED);
    expect(classes).toContain('min-h-11');
    expect(filled()).toHaveLength(1);
  });

  it('absent when the host gives none (composed pages off, the owner, an embed) or an unsafe link', () => {
    renderCard({ browseLibraryHref: LIBRARY, lookActions: { ...LOOK, designHref: undefined } });
    expect(screen.queryByRole('link', { name: /page design/ })).toBeNull();
    cleanup();
    renderCard({ browseLibraryHref: LIBRARY, lookActions: { ...LOOK, designHref: 'javascript:alert(1)' } });
    expect(screen.queryByRole('link', { name: /page design/ })).toBeNull();
    cleanup();
    renderCard({ browseLibraryHref: LIBRARY, lookActions: LOOK }, { ownerSteps: <button type="button">Owner step</button> });
    expect(screen.queryByRole('link', { name: /page design/ })).toBeNull();
  });

  it('in English in a Spanish edition too', () => {
    renderCard({ browseLibraryHref: LIBRARY, lookActions: LOOK }, {}, makeSampleDoc((d) => {
      d.format = { ...d.format, language: 'es' };
    }));
    const design = within(card()).getByRole('link', { name: "Use Harbor That Listened's page design" });
    expect(design.textContent).toBe('Use this page design');
  });
});

describe('EndCard: type, images, targets and focus', () => {
  it('"The End" is in the display face; no inline style names Bangers', () => {
    renderCard({ upNext: UP_NEXT, browseLibraryHref: LIBRARY, makeLikeThisHref: REGISTER });
    const heading = screen.getByRole('heading', { name: 'The End' });
    expect(heading.className.split(/\s+/)).toContain(FONT_DISPLAY);
    const styled = [card(), ...Array.from(card().querySelectorAll<HTMLElement>('[style]'))];
    for (const el of styled) expect(el.getAttribute('style') ?? '').not.toMatch(/bangers/i);
  });

  it('the Up next and next-issue covers load lazily and are decorative', () => {
    const { unmount } = renderCard({ upNext: UP_NEXT, browseLibraryHref: LIBRARY });
    const img = card().querySelector('[data-part="up-next"] img') as HTMLImageElement;
    expect(img).toBeTruthy();
    expect(img).toHaveAttribute('src', UP_NEXT.coverUrl);
    expect(img).toHaveAttribute('loading', 'lazy');
    expect(img).toHaveAttribute('decoding', 'async');
    expect(img).toHaveAttribute('alt', '');
    unmount();
    renderCard({ nextIssue: NEXT_ISSUE });
    const next = card().querySelector('[data-part="up-next"] img') as HTMLImageElement;
    expect(next).toHaveAttribute('src', NEXT_ISSUE.coverUrl);
    expect(next).toHaveAttribute('loading', 'lazy');
  });

  it('a card without a cover shows no image (no broken image box)', () => {
    renderCard({ upNext: { ...UP_NEXT, coverUrl: undefined } });
    expect(card().querySelector('[data-part="up-next"]')).toBeTruthy();
    expect(card().querySelector('img')).toBeNull();
  });

  it('every action is at least 44 px tall (min-h-11), in the dense layout too', () => {
    for (const dense of [false, true]) {
      const { unmount } = renderCard({ upNext: UP_NEXT, browseLibraryHref: LIBRARY, makeLikeThisHref: REGISTER }, { dense });
      expect(controls().length).toBeGreaterThanOrEqual(6);
      for (const el of controls()) expect(el.className.split(/\s+/), el.textContent ?? '').toContain('min-h-11');
      unmount();
    }
  });

  it('every action takes the paper’s focus ring (the End card is a page), never the app ring', () => {
    renderCard({ nextIssue: NEXT_ISSUE, makeLikeThisHref: REGISTER });
    for (const el of controls()) {
      const classes = el.className.split(/\s+/);
      expect(classes, el.textContent ?? '').toContain('focus-visible:ring-[var(--ds-reader-focus)]');
      expect(classes, el.textContent ?? '').toContain('focus-visible:ring-offset-[var(--ds-reader-paper-back)]');
      expect(el.className).not.toMatch(/--ds-focus\b|--ds-ring\b/);
    }
  });

  it('focus lands on "The End" when the reader arrives, and credits and cast still show', () => {
    renderCard({ authorName: 'A. Writer', browseLibraryHref: LIBRARY }, { active: true });
    expect(screen.getByRole('heading', { name: 'The End' })).toHaveFocus();
    expect(within(card()).getByText(/Starring/)).toBeInTheDocument();
    expect(within(card()).getByText('Made with DreamStream')).toBeInTheDocument();
  });
});

// Owner decision 24: the End card's words are the app's (English) in every edition; only the comic's own words on it
// (its title, chapter names) say their language.
describe('EndCard stays English in every edition', () => {
  it('a Hindi edition: the heading, the actions and the credits in English; the card says en', () => {
    const doc = makeSampleDoc((d) => {
      d.format = { ...d.format, language: 'hi' };
    });
    renderCard({ browseLibraryHref: LIBRARY, makeLikeThisHref: REGISTER, authorName: 'mira' }, {}, doc);
    expect(card()).toHaveAttribute('lang', 'en');
    expect(card()).toHaveAttribute('dir', 'ltr');
    expect(within(card()).getByRole('heading', { name: 'The End' })).toBeInTheDocument();
    expect(within(card()).getByRole('link', { name: 'Browse the Library' })).toHaveAttribute('data-primary');
    expect(within(card()).getByRole('link', { name: 'Make comics like this' })).toBeInTheDocument();
    for (const name of [/Read again/, /Share/, /Download/, /Read in Hindi/]) expect(within(card()).getByRole('button', { name })).toBeInTheDocument();
    expect(within(card()).getByText('Made with DreamStream')).toBeInTheDocument();
    expect(card().textContent).not.toMatch(/\p{Script=Devanagari}/u);
  });

  it('an Urdu edition keeps the card left to right, in English', () => {
    renderCard(undefined, {}, makeSampleDoc((d) => {
      d.format = { ...d.format, language: 'ur' };
    }));
    expect(card()).toHaveAttribute('dir', 'ltr');
    expect(within(card()).getByRole('heading', { name: 'The End' })).toBeInTheDocument();
  });

  it('the title and chapter names say the language they are written in; "Read next" points the way the words read', () => {
    const ar = makeSampleDoc((d) => {
      d.format = { ...d.format, language: 'ar' };
      d.cover.title = 'الجسر';
    });
    renderCard({ upNext: UP_NEXT }, { titleLang: 'ar', chapters: [{ n: 1, title: 'البداية' }, { n: 4, title: 'النهاية' }], chapterLang: 'ar' }, ar);
    expect(within(card()).getByText('الجسر')).toHaveAttribute('lang', 'ar');
    expect(within(card()).getByText('الجسر')).toHaveAttribute('dir', 'rtl');
    expect(within(card()).getByText('البداية')).toHaveAttribute('lang', 'ar');
    expect(within(card()).getByText('البداية')).toHaveAttribute('dir', 'rtl');
    const readNext = within(card()).getByRole('link', { name: 'Read next' });
    expect(readNext.querySelector('svg.lucide-arrow-right')).not.toBeNull();
    expect(readNext.querySelector('svg.lucide-arrow-left')).toBeNull();
  });
});

describe('EndCard: the owner’s premiere steps (fn-premiere)', () => {
  it('replace the filled and outlined row, Up next, Read again and Share; another language and Download stay', () => {
    const onShare = vi.fn();
    renderCard({ upNext: UP_NEXT, browseLibraryHref: LIBRARY, makeLikeThisHref: REGISTER }, { onShare, ownerSteps: <button type="button">Owner step</button> });
    expect(within(card()).getByRole('button', { name: 'Owner step' })).toBeInTheDocument();
    expect(primaries()).toHaveLength(0);
    expect(within(card()).queryByRole('link', { name: 'Read next' })).toBeNull();
    expect(within(card()).queryByRole('link', { name: /Library/ })).toBeNull();
    expect(within(card()).queryByRole('link', { name: /Make comics like this/ })).toBeNull();
    expect(within(card()).queryByRole('button', { name: /Read again/ })).toBeNull();
    expect(within(card()).queryByRole('button', { name: /Share/ })).toBeNull();
    expect(within(card()).getByRole('button', { name: /Download/ })).toBeInTheDocument();
    expect(onShare).not.toHaveBeenCalled();
  });
});

describe('EndCard: what the last page says', () => {
  const book = (over: Partial<NonNullable<ComicDoc['book']>>): ComicDoc => ({
    ...makeSampleDoc(),
    createdAt: Date.UTC(2027, 2, 9),
    book: { titlePage: false, endPage: true, backCover: 'auto', firstPageRight: true, uniformTrim: true, ...over }
  });
  const text = () => card().textContent ?? '';

  it('a new comic: the maker, the cast and the month, as its printed last page says; without a name, the byline the host gives', () => {
    const signed = renderCard({ authorName: 'moss_reader' }, {}, book({ auto: [], author: 'Mina Vale' }));
    expect(screen.getByRole('heading', { name: 'The End' })).toBeInTheDocument();
    expect(text()).toContain('Story by Mina Vale');
    expect(text()).toContain('March 2027');
    expect(text()).not.toContain('Created by');
    expect(text().match(/Starring/g)).toHaveLength(1);
    signed.unmount();
    renderCard({ authorName: 'moss_reader' }, {}, book({ auto: [] }));
    expect(text()).toContain('Created by moss_reader');
  });

  it('the person’s own credits stand alone, and an empty list stays empty', () => {
    const own = renderCard({ authorName: 'moss_reader' }, {}, book({ auto: [], credits: ['Drawn on a rainy week', 'For the harbour cats'] }));
    expect(text()).toContain('Drawn on a rainy week');
    expect(text()).toContain('For the harbour cats');
    expect(text()).not.toMatch(/Starring|Created by|2027/);
    own.unmount();
    renderCard(undefined, {}, book({ auto: [], credits: [] }));
    expect(text()).not.toMatch(/Starring|Created by|2027/);
  });

  it('with The End taken out the printed credits stay unsaid, here as in the book', () => {
    renderCard({ authorName: 'moss_reader' }, {}, book({ auto: [], endPage: false, author: 'Mina Vale', credits: ['For my sister'] }));
    expect(text()).not.toMatch(/Mina Vale|For my sister|Starring|2027/);
    expect(text()).toContain('Created by moss_reader');
  });

  it('a published copy, whose lines are finished words, reads the same', () => {
    renderCard(undefined, {}, book({ auto: [], credits: ['Story by Mina Vale', 'Starring Wren', 'March 2027'] }));
    expect(text()).toContain('Story by Mina Vale');
    expect(text()).toContain('March 2027');
    expect(text().match(/Starring/g)).toHaveLength(1);
  });

  it('"To be continued" replaces The End', () => {
    renderCard(undefined, {}, book({ auto: [], closing: 'to_be_continued' }));
    expect(screen.getByRole('heading', { name: 'To be continued' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'The End' })).toBeNull();
  });

  it('an older comic keeps the card it had, whatever its printed credits say', () => {
    const doc = book({ credits: ['Story: Asha'] });
    renderCard({ authorName: 'moss_reader' }, {}, doc);
    expect(text()).toContain('Created by moss_reader');
    expect(text()).not.toMatch(/Story: Asha|2027/);
  });
});
