// Links and source numbers inside an answer. A link to a page the answer drew on shows that page's words; any other
// link still says where it goes. A long raw address is never shown: it reads as the site and the page's own name.
import React, { Children, isValidElement } from 'react';
import { cn } from '../../lib/utils';
import { COARSE_HIT_AREA } from '../ds/layout';
import { safeHref } from './artifacts/kit/format';
import { SourceLink, SourcesButton } from './SourceLink';
import { useAnswerSources } from './sourcesContext';
import { isBareUrl, readableUrl, siteOf, type LinkSource } from './sourceText';

const wordsOf = (children: React.ReactNode): string =>
  Children.toArray(children)
    .map((c) => (typeof c === 'string' || typeof c === 'number' ? String(c) : isValidElement<{ children?: React.ReactNode }>(c) ? wordsOf(c.props.children) : ''))
    .join('');

/** Heard, never seen or copied with the answer. */
const NewTab = <span className="sr-only select-none"> (opens in a new tab)</span>;

/** A number on a small tile, a little above the line, like a footnote. */
const CITE = cn(
  'relative -top-[0.2em] ml-0.5 inline-block min-w-4 rounded-[var(--ds-radius-sm)] bg-[var(--ds-hairline)] px-1 text-center text-xs font-medium leading-4 tabular-nums text-[var(--ds-ink)] no-underline hover:bg-[var(--ds-ink)] hover:text-[var(--ds-canvas)] data-[state=open]:bg-[var(--ds-ink)] data-[state=open]:text-[var(--ds-canvas)]',
  COARSE_HIT_AREA
);

/** "[2]" after a sentence. A number that no source answers to stays the text it was. */
export const CiteMark: React.FC<{ numbers: readonly number[]; said: React.ReactNode }> = ({ numbers, said }) => {
  const sources = useAnswerSources();
  const known = numbers.flatMap((n) => {
    const source = sources.at(n);
    return source ? [{ n, source }] : [];
  });
  if (!known.length || known.length < numbers.length) return <>{said}</>;
  if (known.length === 1) {
    const [{ n, source }] = known;
    return <SourceLink source={source} mark className={CITE} name={`Source ${n}: ${siteOf(source)} (opens in a new tab)`} preview={sources.preview}>{n}</SourceLink>;
  }
  return (
    <SourcesButton sources={known.map((k) => k.source)} className={CITE} inline name={`Sources ${known.map((k) => `${k.n}: ${siteOf(k.source)}`).join(', ')}`}>
      {known.map((k) => k.n).join(', ')}
    </SourcesButton>
  );
};

/** To a footnote and back, inside this answer: two answers in one chat both have a footnote 1. */
const goWithin = (event: React.MouseEvent<HTMLAnchorElement>, id: string) => {
  // The sanitizer puts its own prefix on an id and leaves the link to it alone.
  const all = event.currentTarget.closest('.message-body')?.querySelectorAll<HTMLElement>('[id]') ?? [];
  const target = [...all].find((el) => el.id === id || el.id === `user-content-${id}`);
  event.preventDefault();
  if (!target) return;
  if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'nearest' });
};

/**
 * "//site.com/page" (and "/\site.com", which a browser reads as the same) looks like a page of ours and opens another
 * site. Written out in full it is drawn, and named, as the link to that site it is.
 */
const inFull = (href: string | undefined): string | undefined => {
  if (!href?.startsWith('/')) return href;
  try {
    const at = new URL(href, window.location.origin);
    return at.origin === window.location.origin ? href : at.href;
  } catch {
    return undefined;
  }
};

export const AnswerLink: React.FC<{ href?: string; children?: React.ReactNode }> = ({ href, children }) => {
  const sources = useAnswerSources();
  const safe = inFull(safeHref(href));
  if (!safe) return <>{children}</>;
  const words = wordsOf(children).trim();
  if (safe.startsWith('#')) {
    const n = Number(words);
    // A footnote that is a source: the source itself is better than a trip to the bottom of the answer.
    if (safe.startsWith('#user-content-fn-') && Number.isInteger(n) && n > 0 && sources.at(n)) return <CiteMark numbers={[n]} said={words} />;
    return <a href={safe} onClick={(e) => goWithin(e, safe.slice(1))}>{children}</a>;
  }
  if (!/^https?:/i.test(safe)) {
    return <a href={safe} target="_blank" rel="noopener noreferrer">{children}</a>;
  }
  const known = sources.find(safe);
  // The address the answer wrote is the one that opens: it may point at a part of the page.
  const source: LinkSource = known ? { ...known, url: safe } : { url: safe };
  const preview = known ? 'auto' : sources.preview;
  if (/^\[?\d{1,3}\]?$/.test(words)) {
    const n = words.replace(/\D/g, '');
    return <SourceLink source={source} mark className={CITE} name={`Source ${n}: ${siteOf(source)} (opens in a new tab)`} preview={preview}>{n}</SourceLink>;
  }
  if (!words || !isBareUrl(words, safe)) return <SourceLink source={source} preview={preview}>{children}{NewTab}</SourceLink>;
  const { site, page } = readableUrl(safe);
  return (
    <SourceLink source={source} preview={preview}>
      {known?.title ? `${known.title}, ${siteOf(known)}` : page ? `${site}: ${page}` : site}
      {NewTab}
    </SourceLink>
  );
};
