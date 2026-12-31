import React, { useMemo, useState } from 'react';
import type { ArticleBlock, ArticlePicture, ArticleSpan } from '../../../../shared/article';
import { cn } from '../../../../lib/utils';
import { FOCUS_RING, RADIUS_CONTROL, WRAP_TEXT } from '../../studioDesign';
import { safeHref } from '../kit';
import { piecesOf, type Found } from './articleText';

// An article's own words and pictures, set for reading. The sizes come from the page around it (readerLook.ts): every
// measure here is in the text's own ems, so one step larger is larger everywhere.

/** Only pictures from public https addresses are asked for, and never with the address of this page. */
export const pictureSrc = (src: string | undefined): string | undefined => (src && /^(?:https:\/\/|\/assets\/)/i.test(src) ? src : undefined);

/** Under the text's size and quieter: captions, credits, table heads, dates. */
const SMALL = 'text-[0.8em] leading-[1.45] text-[var(--ds-muted)]';
const LINK = `underline decoration-[color:var(--ds-faint)] decoration-1 underline-offset-[0.2em] transition-colors duration-[var(--ds-motion-fast)] can-hover:hover:decoration-[color:var(--ds-ink)] ${FOCUS_RING}`;
const MARK = 'rounded-[var(--ds-radius-sm)] bg-[color:color-mix(in_srgb,var(--ds-ink)_16%,transparent)] text-[var(--ds-ink)] [box-decoration-break:clone]';
const MARK_NOW = 'rounded-[var(--ds-radius-sm)] bg-[var(--ds-ink)] text-[var(--ds-canvas)] [box-decoration-break:clone]';

export const Picture: React.FC<{ picture: ArticlePicture; eager?: boolean; className?: string; children?: React.ReactNode }> = ({ picture, eager, className, children }) => {
  const src = pictureSrc(picture.src);
  const [failed, setFailed] = useState(false);
  if (!src || failed) return null;
  const { width, height } = picture;
  // A small picture keeps its size; a tall one never takes more than a screen.
  const small = width !== undefined && width < 480;
  return (
    <figure className={cn('m-0', className)}>
      <img
        src={src}
        alt={picture.alt ?? ''}
        referrerPolicy="no-referrer"
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        {...(width && height ? { width, height } : {})}
        onError={() => setFailed(true)}
        className={cn('mx-auto block h-auto max-h-[80vh] max-w-full overflow-hidden bg-[var(--ds-well)] object-contain', small ? 'w-auto' : 'w-full', RADIUS_CONTROL)}
      />
      {children ?? picture.caption ?? picture.credit ? (
        <figcaption className={cn('mt-[0.6em]', SMALL, WRAP_TEXT)}>
          {children ?? picture.caption}
          {picture.credit ? <span className="block opacity-90">{/^(?:photo|picture|image|credit|©)/i.test(picture.credit) ? picture.credit : `Picture: ${picture.credit}`}</span> : null}
        </figcaption>
      ) : null}
    </figure>
  );
};

type Mark = { at: number; end: number; match: number };

const Words: React.FC<{ of: { text: string; spans?: ArticleSpan[] }; marks?: Mark[]; now?: number }> = ({ of, marks = [], now }) => (
  <>
    {piecesOf(of, marks).map((p, i) => {
      let node: React.ReactNode = p.match === undefined ? p.text : <mark data-match={p.match} className={p.match === now ? MARK_NOW : MARK}>{p.text}</mark>;
      if (p.code) node = <code className="rounded-[var(--ds-radius-sm)] bg-[var(--ds-well)] px-[0.3em] py-[0.1em] font-mono text-[0.88em]">{node}</code>;
      if (p.em) node = <em>{node}</em>;
      if (p.strong) node = <strong className="font-semibold">{node}</strong>;
      const href = p.href ? safeHref(p.href) : undefined;
      if (href) node = <a href={href} target="_blank" rel="noopener noreferrer" className={LINK}>{node}</a>;
      return <React.Fragment key={i}>{node}</React.Fragment>;
    })}
  </>
);

const HEAD = { 2: 'text-[1.3em] leading-[1.3]', 3: 'text-[1.12em] leading-[1.35]', 4: 'text-[1em] leading-[1.4]' } as const;

const Block: React.FC<{ block: ArticleBlock; marks: (unit: number) => Mark[] | undefined; now?: number }> = ({ block: b, marks, now }) => {
  switch (b.type) {
    case 'h': {
      const level = b.level ?? 2;
      // The page's own name is the dialog's heading, so the article's start one step below it.
      const Tag = `h${level + 1}` as 'h3' | 'h4' | 'h5';
      return <Tag className={cn('m-0 text-balance font-semibold tracking-[-0.01em]', HEAD[level], WRAP_TEXT)}><Words of={b} marks={marks(0)} now={now} /></Tag>;
    }
    case 'list': {
      const List = b.ordered ? 'ol' : 'ul';
      return (
        <List className={cn('m-0 space-y-[0.45em] ps-[1.5em]', b.ordered ? 'list-decimal' : 'list-disc', 'marker:text-[color:var(--ds-muted)]')}>
          {b.items.map((item, i) => <li key={i} className={cn('ps-[0.2em]', WRAP_TEXT)}><Words of={item} marks={marks(i)} now={now} /></li>)}
        </List>
      );
    }
    case 'quote':
      return (
        <blockquote className={cn('m-0 border-s-2 border-[var(--ds-ink)] ps-[1em] text-[1.08em]', WRAP_TEXT)}>
          <Words of={b} marks={marks(0)} now={now} />
          {b.cite ? <footer className={cn('mt-[0.4em]', SMALL)}>{b.cite}</footer> : null}
        </blockquote>
      );
    case 'code':
      return <pre tabIndex={0} className={cn('m-0 overflow-x-auto whitespace-pre bg-[var(--ds-well)] p-[1em] font-mono text-[0.82em] leading-[1.55]', RADIUS_CONTROL, FOCUS_RING)}><Words of={b} marks={marks(0)} now={now} /></pre>;
    case 'table': {
      const columns = b.head?.length ?? 0;
      let at = 1 + columns;
      return (
        <div role="region" aria-label={b.caption || 'Table'} tabIndex={0} className={cn('overflow-x-auto', FOCUS_RING)}>
          <table className="w-full border-collapse text-start text-[0.85em] leading-[1.45] tabular-nums">
            {b.caption ? <caption className={cn('caption-top pb-[0.6em] text-start', SMALL)}><Words of={{ text: b.caption }} marks={marks(0)} now={now} /></caption> : null}
            {b.head ? (
              <thead>
                <tr>{b.head.map((cell, i) => <th key={i} scope="col" className="border-b border-[var(--ds-muted)] py-[0.5em] pe-[1em] text-start align-bottom font-semibold"><Words of={{ text: cell }} marks={marks(1 + i)} now={now} /></th>)}</tr>
              </thead>
            ) : null}
            <tbody>
              {b.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, i) => {
                    const unit = at;
                    at += 1;
                    return <td key={i} className="border-b border-[var(--ds-hairline)] py-[0.5em] pe-[1em] align-top"><Words of={{ text: cell }} marks={marks(unit)} now={now} /></td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    case 'img':
      return <Picture picture={b}>{b.caption ? <Words of={{ text: b.caption }} marks={marks(0)} now={now} /> : undefined}</Picture>;
    default:
      return <p className={cn('m-0 text-pretty hyphens-auto', WRAP_TEXT)}><Words of={b} marks={marks(0)} now={now} /></p>;
  }
};

const SPACE: Partial<Record<ArticleBlock['type'], string>> = { h: 'mt-[1.9em]', img: 'my-[1.7em]', table: 'my-[1.7em]', quote: 'my-[1.5em]', code: 'my-[1.4em]' };

interface ArticleBodyProps {
  blocks: readonly ArticleBlock[];
  found?: readonly Found[];
  /** The match being looked at, an index into `found`. */
  now?: number;
  /** The block being read aloud. */
  reading?: number | null;
}

export const ArticleBody: React.FC<ArticleBodyProps> = ({ blocks, found, now, reading = null }) => {
  const byUnit = useMemo(() => {
    const map = new Map<string, Mark[]>();
    found?.forEach((f, match) => {
      const key = `${f.block}.${f.unit}`;
      const list = map.get(key) ?? [];
      list.push({ at: f.at, end: f.end, match });
      map.set(key, list);
    });
    return map;
  }, [found]);
  return (
    <>
      {blocks.map((b, i) => (
        <div
          key={i}
          data-block={i}
          data-reading={reading === i || undefined}
          className={cn(
            i > 0 && (SPACE[b.type] ?? 'mt-[1.05em]'),
            'first:mt-0 scroll-my-24 transition-colors duration-[var(--ds-motion-medium)]',
            reading === i && 'rounded-[var(--ds-radius-sm)] bg-[var(--ds-hover)] shadow-[0_0_0_0.5rem_var(--ds-hover)]'
          )}
        >
          <Block block={b} marks={(unit) => byUnit.get(`${i}.${unit}`)} now={now} />
        </div>
      ))}
    </>
  );
};
