// What a source says, in a small panel beside the link: who, when, the exact words, and the two ways on. The words are
// the ones that came with the answer. Only a source that has none asks its page how it describes itself, once, after
// the panel has been open a moment; nothing is ever asked because a pointer passed over a link.
import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, BookOpen } from 'lucide-react';
import { copyWords, matchedRun } from '../../shared/citations';
import { cn } from '../../lib/utils';
import { fileLink } from '../../services/reader/fileLink';
import { Button, buttonClasses, labelChildren } from '../ds/Button';
import { Skeleton } from '../ds/Skeleton';
import type { HoverPanelState } from '../ds/HoverPanel';
import { safeHref } from './artifacts/kit/format';
import type { PreviewRule } from './sourcesContext';
import { canReadHere, checkedWords, publishedWords, siteOf, sourceCount, tileLetter, type LinkSource } from './sourceText';
import { FOCUS_RING, MUTED, WRAP_TEXT } from './studioDesign';

/** The panel has been open this long before a page is asked: a glance on the way past asks nothing. */
export const PREVIEW_DWELL_MS = 350;

const TILE_SIZE = { sm: 'size-4', md: 'size-6' } as const;

/** A source's mark: its first letter on a quiet tile, drawn here. No icon is fetched from anywhere. */
export const SourceTile: React.FC<{ site: string; size?: keyof typeof TILE_SIZE; number?: number; className?: string }> = ({ site, size = 'md', number, className }) => (
  <span
    aria-hidden="true"
    className={cn(
      'inline-flex shrink-0 select-none items-center justify-center rounded-[var(--ds-radius-sm)] bg-[var(--ds-hairline)] text-xs font-semibold leading-none tabular-nums text-[var(--ds-ink)]',
      TILE_SIZE[size],
      className
    )}
  >
    {number ?? tileLetter(site)}
  </span>
);

/** The part of the page's words that says what we say, marked. Neutral on purpose: a quote can hold a price. */
const MARK = 'box-decoration-clone rounded-[var(--ds-radius-sm)] bg-[color:color-mix(in_srgb,var(--ds-ink)_12%,transparent)] px-0.5 text-[var(--ds-ink)]';

/** `quiet`: one of several, where the words that match should be what stands out. `exact`: the words to mark, when they are known. */
export const SourceQuote: React.FC<{ words: string; claim?: string; exact?: string; id?: string; quiet?: boolean; className?: string }> = ({ words, claim, exact, id, quiet = false, className }) => {
  const known = exact ? words.indexOf(exact) : -1;
  const run = known >= 0 ? { at: known, end: known + exact!.length } : claim ? matchedRun(words, claim) : null;
  return (
    <blockquote id={id} className={cn('m-0 text-[length:var(--ds-text-sm)] leading-5', run || quiet ? MUTED : 'text-[var(--ds-ink)]', WRAP_TEXT, className)}>
      {'“'}
      {run ? <>{words.slice(0, run.at)}<mark className={MARK}>{words.slice(run.at, run.end)}</mark>{words.slice(run.end)}</> : words}
      {'”'}
    </blockquote>
  );
};

/** The address is a file itself, not a page about one. */
const isFile = (url: string): boolean => {
  const file = fileLink(url);
  return Boolean(file) && !file!.page;
};

type Preview = { state: 'asking' | 'ask' | 'none' } | { state: 'found'; words: string; title?: string };

/** The page's own description, when nothing came with the link. */
const usePreview = (source: LinkSource, rule: PreviewRule): { preview: Preview | null; ask(): void } => {
  // A file does not describe itself: its name and its kind say more.
  const needed = !source.snippet && !isFile(source.url);
  const [asked, setAsked] = useState(rule === 'auto');
  const [preview, setPreview] = useState<Preview>({ state: rule === 'auto' ? 'asking' : 'ask' });
  const now = useRef(false);
  const { url } = source;
  useEffect(() => {
    if (!needed || !asked) return;
    let gone = false;
    const timer = window.setTimeout(() => {
      void import('../../services/chatApi')
        .then(({ unfurlLink }) => unfurlLink(url))
        .then((page) => {
          if (gone) return;
          const words = copyWords(page.description);
          setPreview(words ? { state: 'found', words, title: page.title } : { state: 'none' });
        })
        .catch(() => {
          if (!gone) setPreview({ state: 'none' });
        });
    }, now.current ? 0 : PREVIEW_DWELL_MS);
    return () => {
      gone = true;
      window.clearTimeout(timer);
    };
  }, [needed, asked, url]);
  return {
    preview: needed ? preview : null,
    ask: () => {
      now.current = true;
      setPreview({ state: 'asking' });
      setAsked(true);
    }
  };
};

/** Who said it and when they said it. */
const Head: React.FC<{ source: LinkSource; children?: React.ReactNode }> = ({ source, children }) => {
  const site = siteOf(source);
  const published = publishedWords(source.publishedAt);
  return (
    <div className="flex min-w-0 items-center gap-2">
      <SourceTile site={site} />
      <span className={cn('flex-1 text-[length:var(--ds-text-sm)] font-medium leading-5 text-[var(--ds-ink)]', WRAP_TEXT)}>{children ?? site}</span>
      {published ? <span className={cn('shrink-0 text-xs leading-4 tabular-nums', MUTED)}>{published}</span> : null}
    </div>
  );
};

const Fineprint: React.FC<{ children: React.ReactNode }> = ({ children }) => <p className={cn('m-0 text-xs leading-4 tabular-nums', MUTED, WRAP_TEXT)}>{children}</p>;

export interface SourcePanelProps {
  source: LinkSource;
  state: HoverPanelState;
  /** What our text says where the link stands: the matching part of the words is marked. */
  claim?: string;
  /** The words of the link itself, so its title is not said twice. */
  said?: string;
  preview?: PreviewRule;
  onRead?: () => void;
}

export const SourcePanel: React.FC<SourcePanelProps> = ({ source, state, claim, said, preview: rule = 'auto', onRead }) => {
  const { preview, ask } = usePreview(source, rule);
  const href = safeHref(source.url);
  const file = isFile(source.url) ? fileLink(source.url) : null;
  const title = source.title ?? (preview?.state === 'found' ? preview.title : file?.name);
  const site = siteOf(source);
  const shownTitle = title && title.trim() !== site && title.trim() !== said?.trim() ? title : null;
  const checked = [source.snippet ? checkedWords(source.readAt) : '', source.credit].filter(Boolean).join(' · ');
  return (
    <div className="flex flex-col gap-2.5 p-3.5">
      <Head source={source} />
      {shownTitle ? <p className={cn('m-0 line-clamp-3 text-[length:var(--ds-text-base)] font-semibold leading-5 text-[var(--ds-ink)]', WRAP_TEXT)}>{shownTitle}</p> : null}
      {source.snippet ? <SourceQuote id={state.wordsId} words={source.snippet} claim={claim} /> : null}
      {preview?.state === 'found' ? (
        <>
          <SourceQuote id={state.wordsId} words={preview.words} claim={claim} />
          <Fineprint>The page describes itself this way.</Fineprint>
        </>
      ) : null}
      {preview?.state === 'asking' ? (
        <div role="status" aria-label="Asking the page what it says" className="flex h-[3.75rem] flex-col justify-between py-0.5">
          <Skeleton shape="text" className="h-3 w-full" />
          <Skeleton shape="text" className="h-3 w-[92%]" />
          <Skeleton shape="text" className="h-3 w-[64%]" />
        </div>
      ) : null}
      {preview?.state === 'none' ? <p id={state.wordsId} className={cn('m-0 text-[length:var(--ds-text-sm)] leading-5', MUTED)}>This page gives no preview. Open it to see what it says.</p> : null}
      {preview?.state === 'ask' ? <Fineprint>Nothing from this page has been read yet.</Fineprint> : null}
      {file && !source.snippet ? <p id={state.wordsId} className={cn('m-0 text-[length:var(--ds-text-sm)] leading-5', MUTED)}>{file.ending.toUpperCase()} file. You can read it here.</p> : null}
      {checked || state.openedBy === 'keyboard' ? (
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          {checked ? <Fineprint>{checked}</Fineprint> : null}
          {state.openedBy === 'keyboard' ? <Fineprint>Down arrow to go in</Fineprint> : null}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        {preview?.state === 'ask' ? <Button type="button" variant="outline" size="sm" onClick={ask}>Preview</Button> : null}
        {onRead && canReadHere(source.url) ? (
          <Button type="button" variant={preview?.state === 'ask' ? 'ghost' : 'outline'} size="sm" onClick={() => { state.close(); onRead(); }}>
            <BookOpen aria-hidden />Read here
          </Button>
        ) : null}
        {href ? (
          <a href={href} target="_blank" rel="noopener noreferrer" onClick={state.close} className={buttonClasses({ variant: 'ghost', size: 'sm' })}>
            {labelChildren('Open site')}<ArrowUpRight aria-hidden /><span className="sr-only">(opens in a new tab)</span>
          </a>
        ) : null}
      </div>
    </div>
  );
};

const QUIET_ACTION = cn('inline-flex items-center rounded-[var(--ds-radius-sm)] text-xs font-medium leading-5 text-[var(--ds-ink)] underline decoration-[color:color-mix(in_srgb,currentColor_35%,transparent)] underline-offset-[3px] hover:decoration-current coarse:min-h-[var(--ds-density-touch)]', FOCUS_RING);

/** Several sources for one fact: each with its own words, one under the other. */
export const SourceListPanel: React.FC<{ sources: readonly LinkSource[]; state: HoverPanelState; claim?: string; onRead(source: LinkSource): void }> = ({ sources, state, claim, onRead }) => (
  <div className="p-3.5">
    <p id={state.wordsId} className={cn('m-0 mb-1 text-xs leading-4', MUTED)}>{sourceCount(sources.length)}</p>
    <ul className="m-0 list-none divide-y divide-[var(--ds-hairline-soft)] p-0">
      {sources.map((source) => {
        const href = safeHref(source.url);
        const site = siteOf(source);
        const checked = [source.snippet ? checkedWords(source.readAt) : '', source.credit].filter(Boolean).join(' · ');
        return (
          <li key={source.url} className="flex flex-col gap-1.5 py-3 last:pb-0">
            <Head source={source} />
            {source.snippet ? <SourceQuote words={source.snippet} claim={claim} quiet /> : source.title ? <p className={cn('m-0 text-[length:var(--ds-text-sm)] leading-5', WRAP_TEXT)}>{source.title}</p> : null}
            {checked ? <Fineprint>{checked}</Fineprint> : null}
            <div className="flex flex-wrap items-center gap-x-4">
              {canReadHere(source.url) ? (
                <button type="button" className={QUIET_ACTION} onClick={() => { state.close(); onRead(source); }}>Read here<span className="sr-only">, {site}</span></button>
              ) : null}
              {href ? (
                <a href={href} target="_blank" rel="noopener noreferrer" className={QUIET_ACTION} onClick={state.close}>Open site<span className="sr-only">, {site} (opens in a new tab)</span></a>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  </div>
);
