import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ALargeSmall, ArrowLeft, ArrowRight, ArrowUpRight, Bookmark, BookmarkCheck, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Copy, Headphones, MessageSquareText, Minus, Plus, Search, Square, X } from 'lucide-react';
import type { NewsItem } from '../../../apiTypes';
import type { ArticleAccess, ReadArticleResult } from '../../../shared/article';
import { peekArticle, readArticle } from '../../../services/chatApi';
import { keepPlace, onStoriesChanged, removeSavedStory, savedStory, saveStory } from '../../../services/savedStories';
import { cn } from '../../../lib/utils';
import { announce } from '../../ds/announce';
import { Button, buttonClasses } from '../../ds/Button';
import { IconButton } from '../../ds/IconButton';
import { Popover, PopoverContent, PopoverTrigger } from '../../ds/Popover';
import { SearchField } from '../../ds/SearchField';
import { Segmented } from '../../ds/Segmented';
import { Skeleton } from '../../ds/Skeleton';
import { toast } from '../../ds/Toast';
import { useReducedMotion } from '../../ds/useReducedMotion';
import { useMediaQuery } from '../../studio/kit/useMediaQuery';
import { CLIP_TEXT, DENSITY, FADE_IN, FOCUS_RING, FONT_DISPLAY, OVERLAY, OVERLINE, RADIUS_CONTROL, TWO_LINE_TEXT, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WRAP_TEXT } from '../studioDesign';
import { SourceTile } from '../SourcePanel';
import { GlanceMeta, relativeTime, useCoarsePointer } from './kit';
import { ArticleBody, Picture, pictureSrc } from './news/ArticleBody';
import { askAbout, findInArticle, firstLines, minutesLeft, quoteWithSource, sourceOf, type Found } from './news/articleText';
import { OpenPieces, useOpenPieces } from './news/OpenPieces';
import { DEFAULT_LOOK, lookStyle, READER_SIZES, useReaderLook, type ReaderLook } from './news/readerLook';
import { useListen, type Listen } from './news/useListen';

// The reading room: one article as a clean page. Its own type, no ads, and everything a reader reaches for close by:
// how the page looks, find, listen, save, ask. The way to the original is always in the bar. When a page is closed to
// us the room says so in one line and shows the same story from publishers that are open to read.

const NONE: ReadArticleResult['blocks'] = [];
const PASSING: ReadonlySet<ArticleAccess> = new Set(['unreachable', 'empty']);

const useArticle = (url: string): { article: ReadArticleResult | null; again: () => void } => {
  const [state, setState] = useState<{ url: string; article: ReadArticleResult | null }>(() => ({ url, article: peekArticle(url) ?? null }));
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let gone = false;
    const have = peekArticle(url);
    setState({ url, article: have ?? null });
    if (!have) {
      void readArticle(url).then((article) => {
        if (!gone) setState({ url, article });
      });
    }
    return () => {
      gone = true;
    };
  }, [url, turn]);
  // Never the last article's words under the next one's name while the effect catches up.
  return { article: state.url === url ? state.article : null, again: () => setTurn((n) => n + 1) };
};

const siteName = (item: NewsItem, article: ReadArticleResult | null): string => sourceOf(item, article).source || 'the site';

const WHY: Record<Exclude<ArticleAccess, 'open'>, (site: string) => string> = {
  subscribers: (site) => `${site} keeps this story for its subscribers.`,
  account: (site) => `${site} asks for an account to read this story.`,
  refused: (site) => `${site} does not let other apps show its stories.`,
  gone: () => 'This page is no longer there.',
  empty: () => 'This page has no text to show here.',
  unreachable: (site) => `${site} did not answer.`,
  unsafe: () => 'This address cannot be opened here.'
};
const ORIGINAL_NOTE: Partial<Record<ArticleAccess, string>> = { subscribers: ' (for subscribers)', account: ' (needs an account)' };

const day = (iso: string | undefined): string => {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  const today = d.toDateString() === new Date().toDateString();
  return today ? `Today, ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
};
/** "Updated" is worth a word when it came at least an hour after the first version. */
const updated = (a: ReadArticleResult | null): string =>
  a?.modifiedAt && (!a.publishedAt || Date.parse(a.modifiedAt) - Date.parse(a.publishedAt) > 3_600_000) ? `Updated ${relativeTime(a.modifiedAt) || day(a.modifiedAt)}` : '';

// ── How the page looks ───────────────────────────────────────────────────────────────────────────────────────────────

const Choice = <T extends string>({ name, value, options, onChange }: { name: string; value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void }) => (
  <div>
    <p aria-hidden="true" className={cn('m-0 mb-1', WIDGET_LABEL)}>{name}</p>
    <Segmented label={name} value={value} onChange={onChange} options={options} size="sm" fullWidth className="flex w-full" />
  </div>
);

const LookButton: React.FC<{ look: ReaderLook; onChange: (look: ReaderLook) => void }> = ({ look, onChange }) => {
  const set = (patch: Partial<ReaderLook>) => onChange({ ...look, ...patch });
  const usual = (Object.keys(DEFAULT_LOOK) as (keyof ReaderLook)[]).every((k) => look[k] === DEFAULT_LOOK[k]);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <IconButton label="Text and page"><ALargeSmall /></IconButton>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Text and page" className="w-72 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <span className={WIDGET_LABEL}>Text size</span>
          <span className="flex items-center gap-1">
            <IconButton label="Smaller text" size="sm" variant="outline" disabled={look.size === 0} onClick={() => set({ size: look.size - 1 })}><Minus /></IconButton>
            <span aria-live="polite" className="w-12 text-center text-[length:var(--ds-text-sm)] tabular-nums">{READER_SIZES[look.size]} px</span>
            <IconButton label="Larger text" size="sm" variant="outline" disabled={look.size === READER_SIZES.length - 1} onClick={() => set({ size: look.size + 1 })}><Plus /></IconButton>
          </span>
        </div>
        <Choice name="Letters" value={look.face} onChange={(face) => set({ face })} options={[{ value: 'serif', label: 'Serif' }, { value: 'sans', label: 'Sans' }]} />
        <Choice name="Page" value={look.tone} onChange={(tone) => set({ tone })} options={[{ value: 'app', label: 'As the app' }, { value: 'paper', label: 'Paper' }, { value: 'night', label: 'Dark' }]} />
        <Choice name="Line length" value={look.width} onChange={(width) => set({ width })} options={[{ value: 'narrow', label: 'Short' }, { value: 'normal', label: 'Medium' }, { value: 'wide', label: 'Long' }]} />
        <Choice name="Line spacing" value={look.spacing} onChange={(spacing) => set({ spacing })} options={[{ value: 'close', label: 'Close' }, { value: 'normal', label: 'Medium' }, { value: 'open', label: 'Open' }]} />
        <Button variant="ghost" size="sm" disabled={usual} onClick={() => onChange(DEFAULT_LOOK)}>Back to the usual</Button>
      </PopoverContent>
    </Popover>
  );
};

// ── A second bar, while finding or listening ─────────────────────────────────────────────────────────────────────────

const BAR = 'flex shrink-0 items-center gap-1 border-b border-[var(--ds-hairline)] px-3 py-1.5 sm:px-4';

const FindBar: React.FC<{ query: string; onQuery: (q: string) => void; count: number; at: number; onStep: (by: 1 | -1) => void; onClose: () => void }> = ({ query, onQuery, count, at, onStep, onClose }) => {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => root.current?.querySelector('input')?.focus(), []);
  const words = !query.trim() ? '' : count ? `${at + 1} of ${count}` : 'Not found';
  return (
    <div
      ref={root}
      className={cn(BAR, FADE_IN)}
      onKeyDownCapture={(e) => {
        if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement) || !count) return;
        e.preventDefault();
        onStep(e.shiftKey ? -1 : 1);
      }}
    >
      <SearchField label="Find in this article" placeholder="Find in this article" value={query} onChange={onQuery} resultText={words} className="max-w-sm flex-1" />
      <span aria-live="polite" className={cn('min-w-16 shrink-0 text-center', WIDGET_CAPTION)}>{words}</span>
      <IconButton label="Match before" size="sm" disabled={!count} onClick={() => onStep(-1)}><ChevronUp /></IconButton>
      <IconButton label="Next match" size="sm" disabled={!count} onClick={() => onStep(1)}><ChevronDown /></IconButton>
      <IconButton label="Close find" size="sm" onClick={onClose} className="ms-auto"><X /></IconButton>
    </div>
  );
};

const ListenBar: React.FC<{ listen: Listen }> = ({ listen }) => (
  <div role="group" aria-label="Reading aloud" className={cn(BAR, FADE_IN)}>
    <IconButton label="Stop reading aloud" size="sm" onClick={listen.stop}><Square className="fill-current" /></IconButton>
    <IconButton label="Paragraph before" size="sm" disabled={listen.at <= 1} onClick={() => listen.step(-1)}><ChevronLeft className="rtl:-scale-x-100" /></IconButton>
    <IconButton label="Next paragraph" size="sm" disabled={listen.at >= listen.of} onClick={() => listen.step(1)}><ChevronRight className="rtl:-scale-x-100" /></IconButton>
    <span className={cn('min-w-0 flex-1 truncate ps-1', WIDGET_CAPTION)}>Reading aloud, {listen.at} of {listen.of}</span>
    <Button variant="ghost" size="sm" onClick={listen.nextRate} aria-label={`Reading speed ${listen.rate} times. Change it`} className="tabular-nums">{listen.rate}×</Button>
  </div>
);

// ── Words the person marked ──────────────────────────────────────────────────────────────────────────────────────────

interface Marked {
  words: string;
  /** The block it starts in. */
  block: number;
  /** Where the little bar goes, in the page's own px. */
  top: number;
  left: number;
}

const useMarkedWords = (page: React.RefObject<HTMLElement | null>, body: React.RefObject<HTMLElement | null>): [Marked | null, () => void] => {
  const [marked, setMarked] = useState<Marked | null>(null);
  useEffect(() => {
    let frame = 0;
    const read = () => {
      const sel = window.getSelection();
      const root = body.current;
      const box = page.current;
      const words = sel && !sel.isCollapsed ? sel.toString().trim() : '';
      if (!sel?.rangeCount || !root || !box || words.length < 2 || !root.contains(sel.anchorNode) || !root.contains(sel.focusNode)) return setMarked(null);
      const range = sel.getRangeAt(0);
      const from = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
      const r = typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect() : box.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      setMarked({ words, block: Number(from?.closest<HTMLElement>('[data-block]')?.dataset.block ?? 0), top: r.top - b.top, left: r.left - b.left + r.width / 2 });
    };
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(read);
    };
    document.addEventListener('selectionchange', later);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('selectionchange', later);
    };
  }, [page, body]);
  const clear = useCallback(() => {
    window.getSelection()?.removeAllRanges();
    setMarked(null);
  }, []);
  return [marked, clear];
};

const copy = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};

// ── While it loads ───────────────────────────────────────────────────────────────────────────────────────────────────

const Loading: React.FC<{ picture: boolean }> = ({ picture }) => (
  <div role="status" aria-label="Loading the article" className="mt-[1.6em] space-y-3">
    {picture ? <Skeleton className="aspect-[16/9] w-full" /> : null}
    {['w-full', 'w-[94%]', 'w-full', 'w-[97%]', 'w-3/5'].map((w, i) => <Skeleton key={i} shape="text" className={cn('h-4', w)} />)}
  </div>
);

// ── The room ─────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface ArticleRoomProps {
  item: NewsItem;
  /** The story after this one, offered at the end. */
  next?: NewsItem;
  /** Goes to another story in the same room. */
  onRead: (item: NewsItem) => void;
  /** Back to the story this one was opened from. */
  onBack?: () => void;
  onClose?: () => void;
  /** Starts a message about the article. The person finishes and sends it. */
  onAsk: (text: string) => void;
  /** Set while Esc closes something inside the room first. Returns true when it did. */
  escape?: React.MutableRefObject<(() => boolean) | null>;
  className?: string;
}

export const ArticleRoom: React.FC<ArticleRoomProps> = ({ item, next, onRead, onBack, onClose, onAsk, escape, className }) => {
  const { article, again } = useArticle(item.url);
  const coarse = useCoarsePointer();
  const phone = useMediaQuery('(max-width: 639px)');
  const still = useReducedMotion();
  const [look, setLook] = useReaderLook();
  const from = sourceOf(item, article);
  const site = siteName(item, article);
  const open = article?.ok ?? false;
  const access: ArticleAccess = article ? (article.ok ? 'open' : (article.access ?? 'unreachable')) : 'open';
  const blocks = article?.blocks ?? NONE;
  const minutes = article?.readMinutes ?? item.readMinutes;
  const title = article?.title || item.title;

  const scroller = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);

  // How far down the article's own end is; what comes after it is not part of the reading.
  const reach = () => {
    const el = scroller.current;
    const end = body.current;
    return el && end ? Math.max(0, end.offsetTop + end.offsetHeight - el.clientHeight * 0.8) : 0;
  };
  const [place, setPlace] = useState(0);
  const placeNow = useRef(0);
  const onScroll = () => {
    const el = scroller.current;
    const most = reach();
    if (!el || !open) return;
    const at = most > 0 ? Math.min(1, Math.max(0, el.scrollTop / most)) : 0;
    placeNow.current = at;
    setPlace((was) => (Math.abs(was - at) >= 0.005 || at === 1 || at === 0 ? at : was));
  };

  // A new story starts at the top; one that was saved half read opens where it was left.
  useLayoutEffect(() => {
    placeNow.current = 0;
    setPlace(0);
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [item.url]);
  useLayoutEffect(() => {
    if (!open) return;
    const left = (savedStory(from.url) ?? savedStory(item.url))?.place ?? 0;
    if (left > 0.04 && left < 0.95 && scroller.current) {
      scroller.current.scrollTop = left * reach();
      placeNow.current = left;
      setPlace(left);
    }
    return () => {
      keepPlace(from.url, placeNow.current);
      if (item.url !== from.url) keepPlace(item.url, placeNow.current);
    };
  }, [open, from.url, item.url]); // eslint-disable-line react-hooks/exhaustive-deps

  // Find
  const [finding, setFinding] = useState(false);
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const found = useMemo<Found[]>(() => (finding ? findInArticle(blocks, query) : []), [finding, blocks, query]);
  useEffect(() => setAt(0), [query, blocks]);
  useEffect(() => {
    setFinding(false);
    setQuery('');
  }, [item.url]);
  useEffect(() => {
    if (found.length) body.current?.querySelector(`[data-match="${at}"]`)?.scrollIntoView?.({ block: 'center', behavior: still ? 'auto' : 'smooth' });
  }, [found, at, still]);
  const stopFinding = () => {
    setFinding(false);
    setQuery('');
    scroller.current?.focus({ preventScroll: true });
  };

  // Listen
  const listen = useListen(open ? blocks : NONE, title, article?.lang);
  useEffect(() => {
    if (listen.block !== null) body.current?.querySelector(`[data-block="${listen.block}"]`)?.scrollIntoView?.({ block: 'nearest', behavior: still ? 'auto' : 'smooth' });
  }, [listen.block, still]);
  useEffect(() => {
    if (listen.notice) toast({ title: listen.notice, tone: 'attention' });
  }, [listen.notice]);

  // Save
  const readSaved = useCallback(() => Boolean(savedStory(from.url) ?? savedStory(item.url)), [from.url, item.url]);
  const [saved, setSaved] = useState(readSaved);
  useEffect(() => {
    setSaved(readSaved());
    return onStoriesChanged(() => setSaved(readSaved()));
  }, [readSaved]);
  const toggleSaved = () => {
    if (saved) {
      removeSavedStory(from.url);
      removeSavedStory(item.url);
      return toast({ title: 'Taken out of your library' });
    }
    const image = pictureSrc(article?.lead?.src ?? article?.image ?? item.image);
    const dek = firstLines(article ?? undefined) || item.snippet;
    const kept = saveStory({ url: from.url, title, ...(from.source ? { source: from.source } : {}), ...(image ? { image } : {}), ...(article?.publishedAt ?? item.publishedAt ? { publishedAt: article?.publishedAt ?? item.publishedAt } : {}), ...(dek ? { dek } : {}), ...(minutes ? { readMinutes: minutes } : {}) });
    toast(kept ? { title: 'Saved to your library', message: 'Find it under Stories.' } : { title: 'Not saved', message: 'This browser’s storage is full.', tone: 'attention' });
  };

  // Marked words
  const [marked, clearMarked] = useMarkedWords(page, body);
  const copyQuote = async () => {
    if (!marked) return;
    const ok = await copy(quoteWithSource(marked.words, from));
    toast(ok ? { title: 'Copied with its source' } : { title: 'Not copied', message: 'Your browser did not allow it.', tone: 'attention' });
    if (ok) clearMarked();
  };

  // Esc: what is open inside the room goes first.
  useEffect(() => {
    if (!escape) return;
    escape.current = () => {
      if (marked) clearMarked();
      else if (finding) stopFinding();
      else return false;
      return true;
    };
    return () => {
      escape.current = null;
    };
  });

  const wantsOpen = article !== null && !article.ok && access !== 'unsafe';
  const others = useOpenPieces(item, article, wantsOpen);
  const lead = article?.lead ?? (pictureSrc(article?.image ?? item.image) ? { src: (article?.image ?? item.image)! } : undefined);
  // The page's own first picture is often the lead one again.
  const leadIsFirst = lead && blocks[0]?.type === 'img' && blocks[0].src === lead.src;
  const left = minutesLeft(minutes, place);
  const same = (item.related ?? []).filter((r) => r.url !== item.url).slice(0, 5);

  const tools = (
    <>
      {listen.can ? <IconButton label={listen.playing ? 'Stop reading aloud' : 'Listen'} onClick={() => (listen.playing ? listen.stop() : listen.play())}><Headphones /></IconButton> : null}
      {open ? <IconButton label="Find in this article" aria-pressed={finding} onClick={() => (finding ? stopFinding() : setFinding(true))}><Search /></IconButton> : null}
      <LookButton look={look} onChange={setLook} />
      <IconButton label={saved ? 'Saved. Take it out of your library' : 'Save for later'} onClick={toggleSaved}>{saved ? <BookmarkCheck /> : <Bookmark />}</IconButton>
      <IconButton label="Ask about this article" onClick={() => onAsk(askAbout(from))}><MessageSquareText /></IconButton>
    </>
  );

  return (
    <div className={cn('flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--ds-canvas)] text-[var(--ds-ink)]', className)} style={lookStyle(look)} data-reader-tone={look.tone}>
      <div className="relative flex min-h-12 shrink-0 items-center gap-1 border-b border-[var(--ds-hairline)] px-1.5 sm:px-3">
        {onBack ? <IconButton label="Back to the story before" onClick={onBack}><ArrowLeft className="rtl:-scale-x-100" /></IconButton> : null}
        <a
          href={from.url}
          target="_blank"
          rel="noopener noreferrer"
          title={`Open the original at ${site}`}
          className={cn('flex min-w-0 items-center gap-2 px-1.5 py-1 can-hover:hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, DENSITY.coarse, FOCUS_RING)}
        >
          <SourceTile site={site} />
          <span className={cn('text-[length:var(--ds-text-sm)] font-medium leading-5', CLIP_TEXT)}>{site}</span>
          <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0 text-[var(--ds-muted)] rtl:-scale-x-100" />
          <span className="sr-only">(the original, opens in a new tab)</span>
        </a>
        {open && left > 0 ? <span className={cn('shrink-0 ps-1', WIDGET_CAPTION)}>{left} min left</span> : null}
        <span className="ms-auto flex shrink-0 items-center">
          {phone ? null : tools}
          {onClose ? <IconButton label="Close the article" onClick={onClose} className="sm:ms-1"><X /></IconButton> : null}
        </span>
        <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 -bottom-px h-0.5 overflow-hidden">
          <span data-progress="" className="block h-full origin-left bg-[var(--ds-ink)] rtl:origin-right" style={{ transform: `scaleX(${open ? place : 0})` }} />
        </span>
      </div>

      {finding ? <FindBar query={query} onQuery={setQuery} count={found.length} at={at} onStep={(by) => setAt((n) => (n + by + found.length) % found.length)} onClose={stopFinding} /> : null}
      {listen.playing ? <ListenBar listen={listen} /> : null}

      <div ref={scroller} onScroll={onScroll} tabIndex={0} role="region" aria-label={`Article: ${title}`} data-reader-page="" className={cn('relative min-h-0 flex-1 overflow-y-auto overscroll-contain', FOCUS_RING, '-outline-offset-4')}>
        <div ref={page} className="relative">
          <article
            key={item.url}
            lang={article?.lang}
            dir={article?.dir ?? 'auto'}
            className={cn('mx-auto max-w-[var(--read-measure)] px-5 pb-16 pt-8 text-[length:var(--read-size)] leading-[var(--read-leading)] sm:px-8 sm:pt-12', look.face === 'serif' ? 'font-serif' : 'font-sans', FADE_IN)}
          >
            {article?.section ? <p className={cn('m-0 mb-3 font-sans', OVERLINE)}>{article.section}</p> : null}
            <h2 className={cn('m-0 text-balance text-[1.85em] font-semibold leading-[1.18] tracking-[-0.02em] text-[var(--ds-ink)]', look.face === 'sans' && FONT_DISPLAY, WRAP_TEXT)}>{title}</h2>
            {article?.dek ? <p className={cn('m-0 mt-[0.6em] text-pretty text-[1.12em] leading-[1.45] text-[var(--ds-muted)]', WRAP_TEXT)}>{article.dek}</p> : null}
            <GlanceMeta className="mt-4 font-sans" items={[article?.byline, day(article?.publishedAt ?? item.publishedAt), updated(article), minutes ? `${minutes} min read` : null]} />

            {!article ? (
              <Loading picture={!!pictureSrc(item.image)} />
            ) : open ? (
              <>
                {lead && !leadIsFirst ? <Picture picture={lead} eager className="mt-[1.6em]" /> : null}
                <div ref={body} className="mt-[1.6em]">
                  <ArticleBody blocks={blocks} found={found} now={at} reading={listen.block} />
                </div>
              </>
            ) : (
              <div className="mt-6 space-y-7 font-sans">
                <div>
                  <p className="m-0 text-[length:var(--ds-text-md)] leading-6">{WHY[access as keyof typeof WHY](site)}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {access !== 'unsafe' ? (
                      <a href={from.url} target="_blank" rel="noopener noreferrer" className={buttonClasses({ variant: 'outline' })}>
                        <ArrowUpRight aria-hidden="true" /> Open at {site}{ORIGINAL_NOTE[access] ?? ''}
                      </a>
                    ) : null}
                    {PASSING.has(access) ? <Button variant="ghost" onClick={again}>Try again</Button> : null}
                  </div>
                </div>
                {wantsOpen ? <OpenPieces {...others} onRead={onRead} /> : null}
                {blocks.length || item.snippet ? (
                  <section aria-label="What the page shows everyone">
                    <p className={cn('m-0 mb-2', WIDGET_LABEL)}>{blocks.length ? `What ${site} shows everyone` : 'From the news list'}</p>
                    <div ref={body} className={cn('text-[length:var(--read-size)] leading-[var(--read-leading)]', look.face === 'serif' && 'font-serif')}>
                      {blocks.length ? <ArticleBody blocks={blocks} /> : <p className="m-0">{item.snippet}</p>}
                    </div>
                  </section>
                ) : null}
              </div>
            )}

            {open ? (
              <footer className="mt-12 space-y-7 border-t border-[var(--ds-hairline)] pt-5 font-sans">
                <p className={cn('m-0', WIDGET_LABEL)}>
                  From {site}, shown here for reading.{' '}
                  <a href={from.url} target="_blank" rel="noopener noreferrer" className={cn('font-medium text-[var(--ds-ink)] underline decoration-[color:var(--ds-faint)] underline-offset-4 can-hover:hover:decoration-[color:var(--ds-ink)]', FOCUS_RING)}>Read the original</a>
                </p>
                {same.length ? (
                  <section aria-label="How others tell it">
                    <h3 className="m-0 text-[length:var(--ds-text-md)] font-semibold leading-6">How others tell it</h3>
                    <ul className="m-0 mt-1 list-none p-0">
                      {same.map((r) => (
                        <li key={r.url}>
                          <button type="button" onClick={() => onRead(r)} className={cn('-mx-2 block w-[calc(100%+1rem)] px-2 py-2 text-start can-hover:hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, DENSITY.coarse, FOCUS_RING, '-outline-offset-2')}>
                            <span className={cn('block', WIDGET_BODY, TWO_LINE_TEXT)}>{r.title}</span>
                            <GlanceMeta items={[r.source ?? r.sourceDomain, relativeTime(r.publishedAt), r.paywall ? 'For subscribers' : null]} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}
              </footer>
            ) : null}
            {article && next ? (
              <button type="button" onClick={() => onRead(next)} className={cn('mt-8 flex w-full items-center gap-4 border border-[var(--ds-hairline)] p-4 text-start font-sans can-hover:hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, FOCUS_RING)}>
                <span className="min-w-0 flex-1">
                  <span className={cn('block', WIDGET_CAPTION)}>Next story</span>
                  <span className={cn('mt-0.5 block text-[length:var(--ds-text-md)] font-semibold leading-6', TWO_LINE_TEXT)}>{next.title}</span>
                  <GlanceMeta className="mt-0.5" items={[next.source, relativeTime(next.publishedAt)]} />
                </span>
                <ArrowRight aria-hidden="true" className="size-5 shrink-0 rtl:-scale-x-100" />
              </button>
            ) : null}
          </article>

          {marked && !coarse ? (
            <div className="pointer-events-none absolute inset-x-0" style={{ top: Math.max(8, marked.top - 48) }}>
              <MarkedBar marked={marked} listen={listen} onCopy={copyQuote} onAsk={() => onAsk(askAbout(from, marked.words))} onListen={() => { listen.play(marked.block); clearMarked(); }} style={{ left: `clamp(9.5rem, ${Math.round(marked.left)}px, calc(100% - 9.5rem))` }} className="absolute -translate-x-1/2" />
            </div>
          ) : null}
        </div>
      </div>

      {/* A finger's own selection menu sits by the words, so ours stays at the foot. */}
      {marked && coarse ? (
        <div className="flex shrink-0 justify-center border-t border-[var(--ds-hairline)] p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <MarkedBar marked={marked} listen={listen} onCopy={copyQuote} onAsk={() => onAsk(askAbout(from, marked.words))} onListen={() => { listen.play(marked.block); clearMarked(); }} />
        </div>
      ) : phone ? (
        // On a phone the tools are under the thumb, and the bar on top has room for the name of the site.
        <div className="flex shrink-0 items-center justify-around border-t border-[var(--ds-hairline)] px-2 pb-[env(safe-area-inset-bottom)]">{tools}</div>
      ) : null}
    </div>
  );
};

const MarkedBar: React.FC<{ marked: Marked; listen: Listen; onCopy: () => void; onAsk: () => void; onListen: () => void; className?: string; style?: React.CSSProperties }> = ({ listen, onCopy, onAsk, onListen, className, style }) => {
  useEffect(() => announce('Words marked. You can copy them with their source, or ask about them.'), []);
  return (
    // Pressing here must not lose the words.
    <div role="toolbar" aria-label="The words you marked" onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} style={style} className={cn('pointer-events-auto flex items-center gap-0.5 p-1', OVERLAY, FADE_IN, className)}>
      <Button variant="ghost" size="sm" onClick={onCopy}><Copy /> Copy</Button>
      <Button variant="ghost" size="sm" onClick={onAsk}><MessageSquareText /> Ask</Button>
      {listen.can ? <Button variant="ghost" size="sm" onClick={onListen}><Headphones /> Listen</Button> : null}
    </div>
  );
};
