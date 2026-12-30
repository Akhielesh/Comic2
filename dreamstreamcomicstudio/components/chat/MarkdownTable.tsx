import React, { useMemo, useState } from 'react';
import { ArrowUpDown, ArrowUp, ArrowDown, Search, Copy, Check, BarChart3 } from 'lucide-react';
import { cn } from '../../lib/utils';
import { TONE_FILL, TONE_TEXT } from './studioDesign';
import { LONG_TEXT, barSpan, compareCells, describeColumn, isFigure, isMissing, labelColumn, readNumber } from './tableColumns';

// react-markdown hands component renderers the underlying hast `node`. We pull the
// table's headers and rows out of it so we can render an interactive data grid —
// column sort, free-text filter, numeric-aware alignment, CSV copy, and pagination —
// instead of a static table. Inline emphasis is flattened to text for sort/search;
// links are preserved for display.
//
// tableColumns.ts decides what a column holds. Only a change (+3%, -1.2) is coloured, green up
// and red down; every other number is ink. Bars are asked for (Show bars), start at zero, and
// say what they mean in a line under the table.
//
// Styled as a macOS list view: rounded hairline container, sticky hairline header,
// tabular-nums right-aligned numbers, hover row tint, hairline dividers (no zebra).

interface Cell {
  text: string;
  href?: string;
}

/** A footnote's little number (remark-gfm: a link to #user-content-fn-1). */
const isFootnote = (node: any): boolean => node?.tagName === 'a' && /^#(?:user-content-)?fn/.test(String(node.properties?.href ?? ''));

const nodeText = (node: any): string => {
  if (!node) return '';
  if (node.type === 'text') return node.value || '';
  // Set apart, or a 12 with footnote 1 reads as 121.
  if (isFootnote(node)) return ` [${(node.children ?? []).map(nodeText).join('')}]`;
  if (Array.isArray(node.children)) return node.children.map(nodeText).join('');
  return '';
};

const findHref = (node: any): string | undefined => {
  if (!node || typeof node !== 'object') return undefined;
  if (node.tagName === 'a' && node.properties?.href && !isFootnote(node)) return String(node.properties.href);
  if (Array.isArray(node.children)) {
    for (const c of node.children) {
      const h = findHref(c);
      if (h) return h;
    }
  }
  return undefined;
};

const childElements = (node: any, tag: string): any[] =>
  Array.isArray(node?.children) ? node.children.filter((c: any) => c.tagName === tag) : [];

const extractTable = (node: any): { headers: string[]; rows: Cell[][] } => {
  const thead = childElements(node, 'thead')[0];
  const tbody = childElements(node, 'tbody')[0];
  const headerRow = thead ? childElements(thead, 'tr')[0] : undefined;
  const headers = headerRow ? childElements(headerRow, 'th').map(nodeText) : [];
  const rows = (tbody ? childElements(tbody, 'tr') : []).map((tr: any) =>
    childElements(tr, 'td').map((td: any): Cell => ({ text: nodeText(td).trim(), href: findHref(td) }))
  );
  return { headers, rows };
};

const DEFAULT_VISIBLE = 12;

export const MarkdownTable: React.FC<{ node?: any; children?: React.ReactNode }> = ({ node, children }) => {
  const { headers, rows } = useMemo(() => extractTable(node), [node]);
  const [query, setQuery] = useState('');
  const [sortedBy, setSort] = useState<{ col: number; dir: 'asc' | 'desc' } | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [showBars, setShowBars] = useState(false);
  const [copied, setCopied] = useState(false);

  const columns = useMemo(() => headers.map((h, ci) => describeColumn(h, rows.map((r) => r[ci]?.text ?? ''))), [headers, rows]);
  // Another version of the answer can put a narrower table in this one's place: a sort by a column that is gone is no sort.
  const sort = sortedBy && sortedBy.col < columns.length ? sortedBy : null;
  const hasNumbers = useMemo(() => rows.some((r) => r.some((c) => /\d/.test(c.text))), [rows]);
  const barColumns = columns.filter((c) => c.bars);
  const barsOn = showBars && barColumns.length > 0;
  const labelCol = useMemo(() => labelColumn(headers, columns, rows.map((r) => r.map((c) => c.text))), [headers, columns, rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = q ? rows.filter((r) => r.some((c) => c.text.toLowerCase().includes(q))) : rows;
    if (!sort) return base;
    return [...base].sort((ra, rb) => compareCells(columns[sort.col], ra[sort.col]?.text ?? '', rb[sort.col]?.text ?? '', sort.dir));
  }, [rows, query, sort, columns]);

  const visible = showAll ? filtered : filtered.slice(0, DEFAULT_VISIBLE);

  // Fall back to the default-rendered table if extraction yielded nothing usable.
  if (!headers.length || !rows.length) {
    return <table>{children}</table>;
  }

  const toggleSort = (col: number) =>
    setSort((prev) => (prev?.col === col ? (prev.dir === 'asc' ? { col, dir: 'desc' } : null) : { col, dir: 'asc' }));

  const copyCsv = async () => {
    const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
    const csv = [headers.map(esc).join(','), ...filtered.map((r) => headers.map((_, ci) => esc(r[ci]?.text ?? '')).join(','))].join('\n');
    try {
      await navigator.clipboard.writeText(csv);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard may be blocked; no-op */
    }
  };

  const showSearch = rows.length > 5;

  return (
    <div className="my-2 not-prose">
      {(showSearch || hasNumbers) && (
        <div className="mb-1.5 flex flex-wrap items-center gap-2">
          {showSearch && (
            <div className="relative max-w-xs flex-1">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ds-muted)]" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Filter ${rows.length} rows…`}
                className="w-full rounded-lg border border-[var(--ds-hairline)] bg-[var(--ds-surface)] py-1 pl-7 pr-2 text-xs text-[var(--ds-ink)] placeholder:text-[var(--ds-muted)] transition-colors duration-200 focus:border-[var(--ds-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--ds-hairline-soft)]"
              />
            </div>
          )}
          <span className="text-[11px] tabular-nums text-[var(--ds-muted)]">
            {query ? `${filtered.length} of ${rows.length}` : `${rows.length} rows`}
          </span>
          <div className="ml-auto flex items-center gap-1">
            {barColumns.length > 0 && (
              <button
                onClick={() => setShowBars((v) => !v)}
                className="flex items-center gap-1 rounded-md border border-[var(--ds-hairline)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--ds-muted)] transition-colors duration-200 hover:bg-[var(--ds-well)] hover:text-[var(--ds-ink)]"
              >
                <BarChart3 className="h-3 w-3" aria-hidden />
                {barsOn ? 'Hide bars' : 'Show bars'}
              </button>
            )}
            <button
              onClick={copyCsv}
              title="Copy as CSV"
              className="flex items-center gap-1 rounded-md border border-[var(--ds-hairline)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--ds-muted)] transition-colors duration-200 hover:bg-[var(--ds-well)] hover:text-[var(--ds-ink)]"
            >
              {copied ? <Check className="h-3 w-3 text-[var(--ds-success-text)]" /> : <Copy className="h-3 w-3" />}
              {copied ? 'Copied' : 'CSV'}
            </button>
          </div>
        </div>
      )}

      <div className="max-h-[420px] overflow-auto rounded-xl border border-[var(--ds-hairline)] bg-[var(--ds-surface)] shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
        {/* `!`: .message-body styles a bare table as a scrolling block, and this one has a card that scrolls. */}
        <table className="!my-0 !table w-full border-collapse text-sm [overflow-wrap:normal] [word-break:normal]">
          <thead className="sticky top-0 z-10">
            <tr>
              {headers.map((h, i) => {
                const active = sort?.col === i;
                const Icon = !active ? ArrowUpDown : sort!.dir === 'asc' ? ArrowUp : ArrowDown;
                return (
                  <th key={i} aria-sort={!active ? undefined : sort!.dir === 'asc' ? 'ascending' : 'descending'} className="!border-0 bg-[var(--ds-well)] !p-0">
                    <button
                      onClick={() => toggleSort(i)}
                      className={`flex w-full items-center gap-1 px-3 py-2 text-[length:var(--ds-text-xs)] font-semibold transition-colors duration-200 ${
                        active ? 'text-[var(--ds-ink)]' : 'text-[var(--ds-muted)] hover:text-[var(--ds-ink)]'
                      } ${columns[i].kind === 'text' ? 'text-left' : 'justify-end text-right'}`}
                      title="Sort"
                    >
                      <span className="truncate">{h}</span>
                      <Icon className={`h-3 w-3 shrink-0 ${active ? 'text-[var(--ds-ink)]' : 'text-[var(--ds-faint)]'}`} />
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {visible.map((row, ri) => (
              <tr key={ri} className="group/row transition-colors duration-200 hover:bg-[var(--ds-well)]">
                {headers.map((_, ci) => {
                  const cell = row[ci];
                  const text = cell?.text ?? '';
                  const column = columns[ci];
                  const words = column.kind === 'text';
                  const figure = !words && isFigure(text, column);
                  const n = column.kind === 'measure' || column.kind === 'change' ? readNumber(text, column)?.value ?? null : null;
                  const tone = column.kind !== 'change' || !n ? 'neutral' : n > 0 ? 'success' : 'danger';
                  const bar = barsOn && column.bars && n !== null ? barSpan(column, n) : null;
                  return (
                    <td
                      key={ci}
                      className={cn(
                        '!border-x-0 !border-b-0 !border-t !bg-transparent !px-3 !py-2 align-top',
                        words ? 'text-[var(--ds-muted)]' : '!text-right font-medium tabular-nums text-[var(--ds-ink)]',
                        tone !== 'neutral' && TONE_TEXT[tone],
                        ci === labelCol && 'font-medium text-[var(--ds-ink)]',
                        // A short name stays on one line too: a narrow screen broke "GPT-6.3" at its dash.
                        ci === labelCol && (text.length > 12 ? 'min-w-28' : 'truncate'),
                        // A figure stays on one line ("$4 / $20"). A sentence wraps, with room to read it: the card scrolls sideways.
                        figure && 'truncate',
                        text.length > LONG_TEXT && !figure && 'min-w-48',
                        (words ? isMissing(text, 'text') : !figure) && 'font-normal text-[var(--ds-muted)]'
                      )}
                    >
                      <span>
                        {cell?.href ? (
                          <a href={cell.href} target="_blank" rel="noopener noreferrer" className="text-[var(--ds-accent)] underline-offset-2 transition-colors duration-200 hover:underline">
                            {text}
                          </a>
                        ) : (
                          text
                        )}
                      </span>
                      {bar && (
                        <span className="pointer-events-none relative ml-auto mt-0.5 block h-[3px] w-16 max-w-full" aria-hidden>
                          <span
                            data-table-bar={tone}
                            className={cn('absolute inset-y-0 rounded-full', TONE_FILL[tone])}
                            style={{ left: `${bar.left * 100}%`, width: `${bar.width * 100}%` }}
                          />
                          {column.low < 0 && <span className="absolute -inset-y-0.5 w-px bg-[var(--ds-ink)]" style={{ left: `${bar.zero * 100}%` }} />}
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {barsOn && (
        <p className="!mb-0 !mt-1.5 text-xs text-[var(--ds-muted)]">
          {barColumns.some((c) => c.low < 0)
            ? 'The longer the bar, the further the number is from zero, compared within its own column. The small line marks zero.'
            : 'The longer the bar, the bigger the number, compared within its own column.'}
          {barColumns.some((c) => c.kind === 'change') && ' Green is up, red is down.'}
        </p>
      )}

      {filtered.length > DEFAULT_VISIBLE && (
        <button
          onClick={() => setShowAll((v) => !v)}
          className="mt-1.5 w-full rounded-lg border border-[var(--ds-hairline)] bg-[var(--ds-well)] py-1 text-[11px] font-semibold text-[var(--ds-muted)] transition-colors duration-200 hover:bg-[var(--ds-well-strong)] hover:text-[var(--ds-ink)]"
        >
          {showAll ? 'Show less' : `Show all ${filtered.length} rows`}
        </button>
      )}
    </div>
  );
};
