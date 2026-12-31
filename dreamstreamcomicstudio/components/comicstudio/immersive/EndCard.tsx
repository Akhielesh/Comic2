// The End card (reader.md §6.3; sharepage SPEC §5.0.5): the last page of the book. "The End" in the display
// face, the title, the creator's credits line (or the public author name — never an email), who starred, and
// what to do next. Exactly one filled button, in this order of preference: the next issue of a series, Up next
// (a comic to read next, with its cover), Browse the Library; Read again only when the host gives none of them.
// Beside it, an outlined "Make comics like this" (register interest; the host leaves it out for the owner and in
// embeds). Everything else (Read again, Share, another language, Download) is a ghost row. Focus lands on the
// heading when the reader arrives here. Its words are the app's (English, owner decision 24) in every edition: only the
// comic's own words on it (the title, the cast's names, a credits line the creator wrote, chapter names) are in the
// comic's language, and say so. The End card is a page: its focus ring is the paper's
// (--ds-reader-focus, ≥ 4.5:1 on the paper in both themes), never the app accent, and it takes no colour.
//
// The Up next / next-issue card is drawn here, not with components/ds/ComicCard (variant "end"), on purpose:
// that card is app chrome (--ds-surface / --ds-ink / --ds-muted, which turn dark in the dark theme, on a card
// that sits on the always-light paper; the app's --ds-focus outline; LIFT; a tinted CoverImage box), its title is
// a second link to the same comic beside the filled one, and it has no logline. It keeps ComicCard's tap rule:
// the whole card hands a tap to the one filled link (a copy of it, out of the tab order and hidden from screen
// readers, which meet the comic once, on the filled link: title and logline are its description). That copy is
// also what keeps a tap on the cover from turning the page: the stages let a tap on a link through.

import React from 'react';
import { ArrowLeft, ArrowRight, CalendarPlus, Download, Languages, LibraryBig, RotateCcw, Share2 } from 'lucide-react';
import { deviceZone, icsFileName, icsFor, isUnreleased, outShort } from '../../../shared/comic/release/schedule';
import type { ComicDoc } from '../../../shared/comic/doc';
import { readerOf, readerShowsParts } from '../../../shared/comic/doc';
import { automaticCredits, closingWords, endCardLinesOf } from '../../../shared/comic/book';
import { appDir, appLanguage } from '../../../shared/appLanguage';
import { dirOf } from '../../../shared/comic/languages';
import { shortTitle } from '../../../shared/comic/originals';
import { FONT_DISPLAY, RADIUS_PANEL, RADIUS_ROUND } from '../../chat/studioDesign';
import type { ReaderLanguageSlot } from '../i18n/ReaderLanguagePicker';
import { appT, withoutFullStop, type ReaderT } from '../i18n/readerStrings';

/**
 * What the host offers after the last page (ImmersiveReaderEndCard is this type). Every address is optional:
 * an absent one hides its action, and only a same-origin path or an http(s) address is ever rendered.
 */
export interface EndCardActions {
  /** The public author name: "Created by {name}" when the comic carries no credits line. */
  authorName?: string;
  /** The link Share passes on (the reader's own share: Web Share, else the clipboard). */
  shareUrl?: string;
  /** PUB-3: the next story of the collection this story is read in: the filled "Next story: {title}". */
  nextStory?: { href: string; title: string; coverUrl?: string };
  /**
   * The next issue of a series (the studio program's series): the filled "Next: {label}". PUB-5: one still to come
   * (`availableAt` ahead) is "Issue 3 · Out Fri 5 Dec" with Add to calendar, and the filled action is "See the series".
   */
  nextIssue?: { href: string; label: string; title: string; coverUrl?: string; availableAt?: number; seriesHref?: string };
  /** A comic to read next on this device (the w480 cover): the filled "Read next". */
  upNext?: { href: string; title: string; logline?: string; coverUrl?: string };
  /** The public Library: the filled button when there is nothing to read next. */
  browseLibraryHref?: string;
  /** Register interest on the comics landing: the outlined "Make comics like this". */
  makeLikeThisHref?: string;
  /**
   * A published Studio Original read by a signed-in reader who is not its owner (STY-5): its look actions, outlined, in
   * the row beside the filled one and in place of "Make comics like this" ("Start a comic like this" opens New comic led
   * by the look; "Use this look" opens the Library's sheet on that book). Their names say the book.
   */
  lookActions?: { title: string; startHref: string; useHref: string; designHref?: string };
}

export interface EndCardProps {
  doc: ComicDoc;
  /** The language the title is written in (the edition's when it translated it, else the source's: fieldLanguage). */
  titleLang?: string;
  endCard?: EndCardActions;
  active: boolean;
  chapters: { n: number; title: string }[];
  /**
   * The language of the comic's own words that are never translated (chapter names, the cast's names, the credits line
   * the creator wrote): the comic's source language, which the edition on screen may not be.
   */
  chapterLang?: string;
  language?: ReaderLanguageSlot;
  onReadAgain(): void;
  onShare?: () => void;
  onDownload?: () => void;
  downloadBusy?: boolean;
  /** Compact type for small page boxes. */
  dense: boolean;
  /**
   * The owner's next steps after their premiere (fn-premiere, the studio's own reader only: never a shared, public or
   * embedded one). They replace the filled and outlined row and the ghost row's Read again and Share; another
   * language and Download stay.
   */
  ownerSteps?: React.ReactNode;
}

/** The card's words in one place, in the app's language (i18n/readerStrings), whatever edition is on screen. */
const copyFor = (t: ReaderT) => ({
  theEnd: withoutFullStop(t('theEnd')),
  toBeContinued: withoutFullStop(t('toBeContinued')),
  createdBy: (name: string) => t('createdBy', { name }),
  /** "Starring {names}" around the names, split on the placeholder so any word order holds. */
  starring: t('starring').split('{names}') as [string, string?],
  upNext: t('upNext'),
  readNext: t('readNext'),
  nextIssue: (label: string) => t('nextIssue', { label }),
  browseLibrary: t('browseLibrary'),
  makeComicsLikeThis: t('makeComicsLikeThis'),
  startComicLikeThis: t('startComicLikeThis'),
  useThisLook: t('useThisLook'),
  startComicLike: (title: string) => t('startComicLike', { title }),
  useLookOf: (title: string) => t('useLookOf', { title }),
  useThisDesign: t('useThisDesign'),
  useDesignOf: (title: string) => t('useDesignOf', { title: shortTitle(title) }),
  readAgain: t('readAgain'),
  share: t('share'),
  readIn: (name: string) => t('readIn', { name }),
  download: t('download'),
  preparing: t('preparing'),
  madeWith: t('madeWith', { name: 'DreamStream' })
});
type Copy = ReturnType<typeof copyFor>;

/** Resolves a path to check it stays on the page's own origin (any fixed origin does: only "same or not" matters). */
const PATH_BASE = 'https://end-card.invalid';

/**
 * A same-origin path or an http(s) address; anything else (javascript:, data:, a protocol-relative //host) is
 * dropped. Control characters and backslashes are refused outright: the URL parser drops tab, CR and LF anywhere
 * and reads "\" as "/", so "/\t/host" or "/\host" would become //host (services/safeNext.ts has the same rule). A
 * path must then resolve to the same origin, and an address must parse as http(s).
 */
const safeHref = (href: string | undefined): string | undefined => {
  const h = href?.trim();
  if (!h || /[\u0000-\u001f\u007f\\]/.test(h)) return undefined;
  try {
    if (h.startsWith('/')) return !h.startsWith('//') && new URL(h, PATH_BASE).origin === PATH_BASE ? h : undefined;
    return /^https?:\/\//i.test(h) && /^https?:$/.test(new URL(h).protocol) ? h : undefined;
  } catch {
    return undefined;
  }
};

type Primary =
  | { kind: 'nextIssue'; href: string; label: string; title: string; coverUrl?: string; upcoming?: { line: string; at: number; teaserHref: string } }
  | { kind: 'nextStory'; href: string; label: string; title: string; coverUrl?: string }
  | { kind: 'upNext'; href: string; label: string; title: string; logline?: string; coverUrl?: string }
  | { kind: 'library'; href: string; label: string }
  | { kind: 'readAgain' };

/** The one filled action (SPEC §5.0.5): next story > next issue > Up next > Browse the Library > Read again. */
const primaryOf = (a: EndCardActions | undefined, copy: Copy, now: number = Date.now(), tz: string = deviceZone()): Primary => {
  const story = a?.nextStory && safeHref(a.nextStory.href);
  // English chrome (owner decision 24); the title is the story's own.
  if (story && a?.nextStory) return { kind: 'nextStory', href: story, label: `Next story: ${a.nextStory.title}`, title: a.nextStory.title, coverUrl: safeHref(a.nextStory.coverUrl) };
  const next = a?.nextIssue && safeHref(a.nextIssue.href);
  // PUB-5: the next issue is not out yet: say when (the reader's own zone), and lead to the series page. English chrome.
  if (next && a?.nextIssue && isUnreleased(a.nextIssue.availableAt, now)) {
    const at = a.nextIssue.availableAt!;
    const series = safeHref(a.nextIssue.seriesHref);
    return { kind: 'nextIssue', href: series ?? next, label: series ? 'See the series' : `${a.nextIssue.label} · ${outShort(at, tz)}`, title: a.nextIssue.title, coverUrl: safeHref(a.nextIssue.coverUrl), upcoming: { line: `${a.nextIssue.label} · ${outShort(at, tz)}`, at, teaserHref: next } };
  }
  if (next && a?.nextIssue) return { kind: 'nextIssue', href: next, label: copy.nextIssue(a.nextIssue.label), title: a.nextIssue.title, coverUrl: safeHref(a.nextIssue.coverUrl) };
  const up = a?.upNext && safeHref(a.upNext.href);
  if (up && a?.upNext) return { kind: 'upNext', href: up, label: copy.readNext, title: a.upNext.title, logline: a.upNext.logline, coverUrl: safeHref(a.upNext.coverUrl) };
  const library = safeHref(a?.browseLibraryHref);
  if (library) return { kind: 'library', href: library, label: copy.browseLibrary };
  return { kind: 'readAgain' };
};

/** PUB-5: the next issue's release as a calendar file, made on this device (nothing is sent). */
const addToCalendar = (title: string, href: string, at: number) => {
  try {
    const url = new URL(href, typeof window === 'undefined' ? PATH_BASE : window.location.origin).toString();
    const ics = icsFor({ uid: `${href.replace(/[^A-Za-z0-9]/g, '')}@comics.dreamstreamstudio.ai`, title: `${title} comes out`, url, at, now: Date.now() });
    const blobUrl = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = icsFileName(title);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  } catch {
    /* a calendar file is a nicety; the card still says when */
  }
};

/** The paper's focus ring (offset on the paper, so it reads on any page colour), never the app ring. */
const PAPER_FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-reader-focus)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--ds-reader-paper-back)]';
/** Every action: a 44 px pill with the paper's focus ring. */
const BTN = `press inline-flex min-h-11 max-w-full items-center justify-center gap-2 ${RADIUS_ROUND} font-medium transition-colors ${PAPER_FOCUS}`;
/** The Up next card: the wash, the panel radius, at least a 44 px target. */
const NEXT_CARD = `mt-2 flex min-h-11 w-full max-w-[22rem] items-center gap-3 ${RADIUS_PANEL} bg-[var(--ds-reader-wash)] p-2 text-start transition-colors hover:bg-[var(--ds-reader-wash-strong)] ${PAPER_FOCUS}`;
/** The one filled action: ink on the paper. */
const FILLED = `${BTN} px-5 text-[14px] bg-[var(--ds-reader-ink)] text-[var(--ds-reader-paper-back)] hover:opacity-90`;
/** The outlined action beside it: an ink hairline, no fill. */
const OUTLINED = `${BTN} px-5 text-[14px] border border-[var(--ds-reader-ink)] bg-transparent text-[var(--ds-reader-ink)] hover:bg-[var(--ds-reader-wash)]`;
/** The ghost row: words and an icon, a wash only on hover. */
const GHOST = `${BTN} px-4 text-[13px] bg-transparent text-[var(--ds-reader-ink)] hover:bg-[var(--ds-reader-wash)]`;

/** The card's recipes, for another page of the book drawn the same way (the Storyboard's last page: ink on paper). */
export const END_CARD_RECIPES = { focus: PAPER_FOCUS, filled: FILLED, outlined: OUTLINED, ghost: GHOST } as const;

export const EndCard: React.FC<EndCardProps> = ({ doc, titleLang, endCard, active, chapters, chapterLang, language, onReadAgain, onShare: shareProp, onDownload, downloadBusy, dense, ownerSteps }) => {
  // The owner's premiere steps carry their own Share (the private link) and Read again.
  const onShare = ownerSteps ? undefined : shareProp;
  const copy = React.useMemo(() => copyFor(appT), []);
  // "Read next" points the way the card's words read (the app's direction, whatever the edition).
  const Forward = appDir() === 'rtl' ? ArrowLeft : ArrowRight;
  const heading = React.useRef<HTMLHeadingElement>(null);
  const nextTitleId = React.useId();
  const nextLoglineId = React.useId();
  React.useEffect(() => {
    if (active) heading.current?.focus({ preventScroll: true });
  }, [active]);
  const reader = readerOf(doc);
  // The creator's own credits line is the comic's words; "Created by {name}" is the app's sentence around a name.
  // A comic made since books start with all their parts says here what its printed last page says (creditLinesOf): the
  // person's own lines alone, or the automatic ones (who made it, else today's "Created by", the cast, the month). An
  // older comic keeps its card, plus the maker's name once they give one. The last page switched off takes them out.
  const lines = endCardLinesOf(doc);
  const whole = readerShowsParts(doc);
  const automatic = whole && automaticCredits(lines);
  const story = whole ? (automatic ? lines.find((l) => /^Story by \S/.test(l.text)) : undefined) : reader.credits ? undefined : lines.find((l) => l.key === 'story');
  const byline = story?.text || (endCard?.authorName ? copy.createdBy(endCard.authorName) : undefined);
  // The person's own words come first; with a list of them, nothing of the software's is added.
  const own = whole ? (automatic ? [] : lines.map((l) => l.text)) : reader.credits ? [reader.credits] : [];
  const cast = doc.cast.filter((c) => c.tier === 'lead' || c.tier === 'support').map((c) => c.name).filter(Boolean);
  const stars = !whole || (automatic && lines.some((l) => /^Starring \S/.test(l.text))) ? cast : [];
  const date = automatic ? lines.find((l) => l !== story && !/^(?:Story by|Starring) /.test(l.text)) : undefined;
  const ownDir = chapterLang ? dirOf(chapterLang) : undefined;
  const [starringBefore, starringAfter = ''] = copy.starring;
  const title = doc.cover.title || doc.brief.title;
  // An edition without a status is a published one (the slot only marks 'ready' explicitly when it can).
  const otherLang = language && language.options.find((o) => o.code !== language.current && (o.status === undefined || o.status === 'ready'));
  const primary = primaryOf(endCard, copy);
  const startLookHref = safeHref(endCard?.lookActions?.startHref);
  const useLookHref = safeHref(endCard?.lookActions?.useHref);
  const designHref = safeHref(endCard?.lookActions?.designHref);
  const lookTitle = endCard?.lookActions?.title || title;
  // A signed-in reader of a Studio Original gets its look actions; register interest is for everyone else.
  const makeHref = startLookHref || useLookHref ? undefined : safeHref(endCard?.makeLikeThisHref);
  const next = primary.kind === 'nextIssue' || primary.kind === 'nextStory' || primary.kind === 'upNext' ? primary : null;
  const nextLogline = next?.kind === 'upNext' ? next.logline : undefined;
  const readAgain = (
    <button type="button" onClick={onReadAgain} className={primary.kind === 'readAgain' ? FILLED : GHOST} data-primary={primary.kind === 'readAgain' ? '' : undefined}>
      <RotateCcw className="h-4 w-4" aria-hidden /> {copy.readAgain}
    </button>
  );
  return (
    <div
      className="absolute inset-0 overflow-y-auto overscroll-contain text-[var(--ds-reader-ink)]"
      style={{ containerType: 'inline-size' }}
      data-testid="end-card"
      // A page of the book that holds the app's words: it says their language, whatever the edition around it.
      lang={appLanguage()}
      dir={appDir()}
    >
      <div className={`flex min-h-full flex-col items-center justify-center ${dense ? 'gap-2' : 'gap-3'} px-[8%] py-[8%] text-center`}>
        <h2
          ref={heading}
          tabIndex={-1}
          className={`${FONT_DISPLAY} font-semibold tracking-[-0.02em] outline-none`}
          style={{ fontSize: dense ? 'clamp(28px, 9cqw, 44px)' : 'clamp(36px, 10cqw, 64px)', lineHeight: 1 }}
        >
          {closingWords(doc) === 'The End' ? copy.theEnd : copy.toBeContinued}
        </h2>
        {title && (
          <p className="max-w-full text-[15px] font-semibold [overflow-wrap:anywhere]" lang={titleLang} dir={titleLang ? dirOf(titleLang) : undefined}>
            {title}
          </p>
        )}
        {/* The creator's credits line is the comic's words, in its language; any line orders itself (dir auto). */}
        {own.map((line, i) => (
          <p key={i} dir="auto" lang={chapterLang} className="max-w-full text-[13px] text-[var(--ds-reader-ink-soft)] [overflow-wrap:anywhere]">
            {line}
          </p>
        ))}
        {!own.length && byline && (
          <p dir="auto" className="max-w-full text-[13px] text-[var(--ds-reader-ink-soft)] [overflow-wrap:anywhere]">
            {byline}
          </p>
        )}
        {stars.length > 0 && (
          <p className="max-w-full text-[12px] text-[var(--ds-reader-ink-soft)] [overflow-wrap:anywhere]">
            {starringBefore}
            {stars.slice(0, 6).map((name, i) => (
              <React.Fragment key={i}>
                {i > 0 && ', '}
                {/* A cast name is the comic's own word (never translated): its own language and direction. */}
                <span lang={chapterLang} dir={ownDir}>
                  {name}
                </span>
              </React.Fragment>
            ))}
            {starringAfter}
          </p>
        )}
        {date && <p className="max-w-full text-[12px] text-[var(--ds-reader-ink-soft)]">{date.text}</p>}
        {chapters.length > 1 && !dense && (
          <ol className="max-w-full text-[12px] text-[var(--ds-reader-ink-soft)]">
            {chapters.slice(0, 8).map((c) => (
              <li key={c.n} className="truncate">
                p{c.n} ·{' '}
                <span lang={chapterLang} dir={ownDir}>
                  {c.title}
                </span>
              </li>
            ))}
          </ol>
        )}
        {!ownerSteps && next && (
          // A copy of the filled link (see the header): a tap anywhere on the card opens it, with no second tab stop.
          <a
            href={next.kind === 'nextIssue' && next.upcoming ? next.upcoming.teaserHref : next.href}
            tabIndex={-1}
            aria-hidden="true"
            data-part="up-next"
            className={NEXT_CARD}
          >
            {next.coverUrl && (
              <img
                src={next.coverUrl}
                alt=""
                loading="lazy"
                decoding="async"
                className={`${dense ? 'w-10' : 'w-14'} aspect-[2/3] shrink-0 rounded-[var(--ds-radius-sm)] bg-[var(--ds-reader-wash-strong)] object-cover`}
              />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-medium text-[var(--ds-reader-ink-soft)]">{next.kind === 'nextIssue' && next.upcoming ? <span lang="en">{next.upcoming.line}</span> : copy.upNext}</p>
              <p id={nextTitleId} dir="auto" className="line-clamp-2 text-[14px] font-semibold [overflow-wrap:anywhere]">
                {next.title}
              </p>
              {nextLogline && (
                <p id={nextLoglineId} dir="auto" className="truncate text-[12px] text-[var(--ds-reader-ink-soft)]">
                  {nextLogline}
                </p>
              )}
            </div>
          </a>
        )}
        {ownerSteps ?? (
        <div className="mt-2 flex max-w-full flex-wrap justify-center gap-2">
          {primary.kind === 'readAgain' ? (
            readAgain
          ) : (
            <a href={primary.href} className={FILLED} data-primary="" aria-describedby={next ? (nextLogline ? `${nextTitleId} ${nextLoglineId}` : nextTitleId) : undefined}>
              {primary.kind === 'library' ? <LibraryBig className="h-4 w-4" aria-hidden /> : null}
              {primary.label}
              {next ? <Forward className="h-4 w-4" aria-hidden /> : null}
            </a>
          )}
          {makeHref && (
            <a href={makeHref} className={OUTLINED}>
              {copy.makeComicsLikeThis}
            </a>
          )}
          {(startLookHref || useLookHref) && (
            // The book's look actions, items of this same row ("Use this page design" when composed pages are on, LAY-5).
            <div className="contents" data-look-actions="">
              {startLookHref && (
                <a href={startLookHref} className={OUTLINED} aria-label={copy.startComicLike(lookTitle)}>
                  {copy.startComicLikeThis}
                </a>
              )}
              {useLookHref && (
                <a href={useLookHref} className={OUTLINED} aria-label={copy.useLookOf(lookTitle)}>
                  {copy.useThisLook}
                </a>
              )}
              {designHref && (
                <a href={designHref} className={OUTLINED} aria-label={copy.useDesignOf(lookTitle)} data-use-design="">
                  {copy.useThisDesign}
                </a>
              )}
            </div>
          )}
        </div>
        )}
        {((!ownerSteps && primary.kind !== 'readAgain') || onShare || otherLang || onDownload) && (
          <div className="flex max-w-full flex-wrap justify-center gap-1">
            {!ownerSteps && primary.kind !== 'readAgain' && readAgain}
            {!ownerSteps && primary.kind === 'nextIssue' && primary.upcoming && (
              <button type="button" lang="en" onClick={() => addToCalendar(primary.title, primary.upcoming!.teaserHref, primary.upcoming!.at)} className={GHOST}>
                <CalendarPlus className="h-4 w-4" aria-hidden /> Add to calendar
              </button>
            )}
            {onShare && (
              <button type="button" onClick={onShare} className={GHOST}>
                <Share2 className="h-4 w-4" aria-hidden /> {copy.share}
              </button>
            )}
            {otherLang && (
              <button type="button" onClick={() => language!.onChange(otherLang.code)} className={GHOST}>
                <Languages className="h-4 w-4" aria-hidden /> {copy.readIn(otherLang.label)}
              </button>
            )}
            {onDownload && (
              <button type="button" onClick={onDownload} disabled={downloadBusy} className={`${GHOST} disabled:opacity-50`}>
                <Download className="h-4 w-4" aria-hidden /> {downloadBusy ? copy.preparing : copy.download}
              </button>
            )}
          </div>
        )}
        <p className="mt-2 text-[11px] tracking-wide text-[var(--ds-reader-ink-faint)]">{copy.madeWith}</p>
      </div>
    </div>
  );
};

export default EndCard;
