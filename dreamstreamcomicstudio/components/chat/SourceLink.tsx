// A link that shows the words it stands on, and the small marks after a fact. Resting on one (or reaching it with the
// keyboard, or a first tap) opens a panel with what the page says; a press goes there, as on any link.
import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { canonicalUrl } from '../../shared/citations';
import { cn } from '../../lib/utils';
import { fileLink } from '../../services/reader/fileLink';
import { openBookInReader } from '../../services/reader/openFile';
import { ErrorBoundary } from '../ds/ErrorBoundary';
import { HoverPanel, type HoverPanelTrigger } from '../ds/HoverPanel';
import { COARSE_HIT_AREA } from '../ds/layout';
import { toast } from '../ds/Toast';
import { safeHref } from './artifacts/kit/format';
import { SourceListPanel, SourcePanel, SourceTile } from './SourcePanel';
import type { PreviewRule } from './sourcesContext';
import { claimAround, siteOf, sourceCount, type LinkSource } from './sourceText';
import { FOCUS_RING, MUTED } from './studioDesign';

export type { LinkSource } from './sourceText';

const ArticleReader = lazy(() => import('./artifacts/ArticleReader').then((m) => ({ default: m.ArticleReader })));

/** A file at the end of a link opens in the reader for files, which stays beside the chat. */
const FileReader: React.FC<{ source: LinkSource; onClose(): void }> = ({ source, onClose }) => {
  const asked = useRef(false);
  useEffect(() => {
    const file = fileLink(source.url);
    if (asked.current || !file) return;
    asked.current = true;
    openBookInReader({ url: file.url, title: source.title?.trim() || file.name.replace(/\.[a-z0-9]+$/i, ''), name: file.name, licence: file.licence, source: { name: file.from ?? siteOf(source), url: file.page ?? source.url } });
    onClose();
  }, [source, onClose]);
  return null;
};

/** The page itself, read here: the same reader the news cards use. */
export const SourceReader: React.FC<{ source: LinkSource; onClose(): void }> = ({ source, onClose }) => fileLink(source.url) ? <FileReader source={source} onClose={onClose} /> : (
  <ErrorBoundary
    fallback={null}
    onError={() => {
      toast({ title: 'The reader did not open', message: 'Use Open site instead.', tone: 'error' });
      onClose();
    }}
  >
    <Suspense fallback={null}>
      <ArticleReader
        item={{
          title: source.title ?? siteOf(source),
          url: source.url,
          source: siteOf(source),
          ...(source.publishedAt ? { publishedAt: source.publishedAt } : {}),
          ...(source.snippet ? { snippet: source.snippet } : {})
        }}
        onClose={onClose}
      />
    </Suspense>
  </ErrorBoundary>
);

/** The underline every one of these links has: it says "link" without colour, and firms up when it is answered. */
export const SOURCE_LINK = cn(
  'rounded-[var(--ds-radius-sm)] underline decoration-[color:color-mix(in_srgb,currentColor_35%,transparent)] decoration-1 underline-offset-[3px] hover:decoration-current data-[state=open]:decoration-current',
  FOCUS_RING
);

/** The panel's trigger, with its element kept so the sentence around it can be read when the panel opens. */
const keep = (trigger: HoverPanelTrigger, el: React.RefObject<HTMLElement | null>) => ({
  ...trigger,
  ref: (node: HTMLElement | null) => {
    el.current = node;
    trigger.ref(node);
  }
});

export interface SourceLinkProps {
  source: LinkSource;
  children: React.ReactNode;
  className?: string;
  /** What our text says here. Left out, it is the sentence the link stands in (`data-fact` on an element says it too). */
  fact?: string;
  /** Without words of its own: `auto` asks the page for its description once open, `ask` waits for a press. */
  preview?: PreviewRule;
  /** The name a screen reader gives it, when its words are only a number. */
  name?: string;
  /** It follows a fact instead of being part of the sentence. */
  mark?: boolean;
}

/** A link that shows the words it stands on: on hover, on focus, on the first tap. */
export const SourceLink: React.FC<SourceLinkProps> = ({ source, children, className, fact, preview = 'auto', name, mark = false }) => {
  const el = useRef<HTMLElement | null>(null);
  const [reading, setReading] = useState(false);
  const href = safeHref(source.url);
  if (!href) return <span className={className}>{children}</span>;
  const stop = () => {
    setReading(false);
    el.current?.focus({ preventScroll: true });
  };
  return (
    <>
      <HoverPanel
        label={`What ${siteOf(source)} says`}
        panel={(state) => (
          <SourcePanel source={source} state={state} claim={fact ?? claimAround(el.current)} said={el.current?.textContent ?? undefined} preview={preview} onRead={() => setReading(true)} />
        )}
      >
        {(trigger) => (
          <a {...keep(trigger, el)} href={href} target="_blank" rel="noopener noreferrer" aria-label={name} data-source-mark={mark ? '' : undefined} className={cn(SOURCE_LINK, className)}>
            {children}
          </a>
        )}
      </HoverPanel>
      {reading ? <SourceReader source={source} onClose={stop} /> : null}
    </>
  );
};

const MARK = cn('text-xs font-normal leading-4', MUTED, 'hover:text-[var(--ds-ink)] data-[state=open]:text-[var(--ds-ink)]', COARSE_HIT_AREA, 'coarse:before:-inset-y-3.5');

/** Several sources behind one mark: a press (or resting on it) shows each with its words. `inline`: it stands in a sentence. */
export const SourcesButton: React.FC<{ sources: readonly LinkSource[]; children: React.ReactNode; className?: string; fact?: string; name?: string; inline?: boolean }> = ({ sources, children, className, fact, name, inline }) => {
  const el = useRef<HTMLElement | null>(null);
  const [reading, setReading] = useState<LinkSource | null>(null);
  const stop = () => {
    setReading(null);
    el.current?.focus({ preventScroll: true });
  };
  const sites = [...new Set(sources.map(siteOf))];
  return (
    <>
      <HoverPanel
        kind="button"
        label={sources.length === 1 ? 'What 1 source says' : `What ${sources.length} sources say`}
        className="max-h-[min(26rem,var(--radix-popover-content-available-height))] overflow-y-auto"
        panel={(state) => <SourceListPanel sources={sources} state={state} claim={fact ?? claimAround(el.current)} onRead={setReading} />}
      >
        {(trigger) => (
          <button {...keep(trigger, el)} type="button" data-source-mark="" data-hit-exempt={inline ? 'in a sentence, held to the height of its line: 44 px would lie over the lines around it (WCAG 2.5.8, inline)' : undefined} className={cn('rounded-[var(--ds-radius-sm)]', FOCUS_RING, className)}>
            <span className="sr-only select-none">{name ?? `${sourceCount(sources.length)}: ${sites.join(', ')}`}</span>
            <span aria-hidden="true" className="contents">{children}</span>
          </button>
        )}
      </HoverPanel>
      {reading ? <SourceReader source={reading} onClose={stop} /> : null}
    </>
  );
};

/** At most this many tiles in a stack: the count says the rest. */
const STACKED = 3;

/** The tiles of several sources, one over the edge of the next. */
export const TileStack: React.FC<{ sites: readonly string[]; size?: 'sm' | 'md'; max?: number }> = ({ sites, size = 'sm', max = STACKED }) => (
  <span aria-hidden="true" className="inline-flex shrink-0 items-center">
    {sites.slice(0, max).map((site, i) => (
      // The ring is the page: it cuts each tile out of the one behind it.
      <span key={site} className={cn('inline-flex rounded-[var(--ds-radius-sm)] bg-[var(--ds-surface-strong)] ring-1 ring-[var(--ds-surface-strong)]', i > 0 && '-ml-0.5')}><SourceTile site={site} size={size} /></span>
    ))}
  </span>
);

export interface SourceMarksProps {
  /** The keys of the sources behind this fact. */
  src: readonly string[];
  sources: readonly (LinkSource & { key: string })[];
  className?: string;
  /** What our text says here, when the mark does not stand right after it. */
  fact?: string;
}

/** The pages behind a fact, each once: one page is one source, whatever way two parts of the research wrote its address. */
export const pagesOf = <T extends LinkSource & { key: string }>(src: readonly string[], sources: readonly T[]): T[] => {
  const seen = new Set<string>();
  return src.flatMap((key) => sources.find((s) => s.key === key) ?? []).filter((s) => {
    const page = canonicalUrl(s.url);
    return safeHref(s.url) && !seen.has(page) && Boolean(seen.add(page));
  });
};

/** The small source marks after a fact: the site's name for one source, a stack with a count for several. */
export const SourceMarks: React.FC<SourceMarksProps> = ({ src, sources, className, fact }) => {
  const mine = useMemo(() => pagesOf(src, sources), [src, sources]);
  if (!mine.length) return null;
  if (mine.length === 1) return <SourceLink source={mine[0]} fact={fact} mark className={cn(MARK, className)}>{siteOf(mine[0])}</SourceLink>;
  return (
    <SourcesButton sources={mine} fact={fact} className={cn('inline-flex items-center gap-1 align-middle', MARK, className)}>
      <TileStack sites={[...new Set(mine.map(siteOf))]} />
      <span className="tabular-nums">{mine.length} sources</span>
    </SourcesButton>
  );
};
