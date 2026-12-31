// The blocks of a document or a book, drawn. Everything a file says arrives here as plain records and leaves as text in
// React elements: there is no way for its markup to come through. What is pressed is told by attributes and answered in
// one place (FlowView.tsx): `data-link`, `data-to`, `data-note`, `data-picture`, `data-mark`.
import React, { createContext, memo, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ownText } from '../../../packages/platform-read/src/blocks';
import type { Block, TableRow, TextRun } from '../../../packages/platform-read/src/contract';
import type { Chunk, FlowDoc, Unit } from './flowDoc';
import { shapeOf, type TableBlock } from './tableShape';
import { cutAt, type FlowMarks, type MarkPiece } from './flowMarks';

export interface FlowDraw {
  doc: FlowDoc;
  /** Null where nothing is marked and no place counts: a note beside its sign, a page for the printer. */
  marks: FlowMarks | null;
  /** On sheets as wide as paper, with a gap where the file starts a new page. */
  sheet: boolean;
  /** How far a table of many parts is moved sideways, so its parts move as one. */
  sideways: Map<string, number>;
}
export const FlowContext = createContext<FlowDraw>(null!);

// ── Words ────────────────────────────────────────────────────────────────────────────────────────────────────────────

const NO_MARKS: readonly MarkPiece[] = [];
const useMarks = (block: string): readonly MarkPiece[] => {
  const { marks } = useContext(FlowContext);
  const listen = useCallback((on: () => void) => marks?.listen(block, on) ?? (() => undefined), [marks, block]);
  const now = () => marks?.of(block) ?? NO_MARKS;
  return useSyncExternalStore(listen, now, now);
};

const marked = (text: string, on: readonly MarkPiece[], end: number, key: React.Key): React.ReactNode =>
  on.reduceRight<React.ReactNode>(
    (inside, p) => (
      <mark key={key} data-mark={p.id} data-as={p.as} {...(p.as === 'highlight' ? { 'data-hue': p.hue } : {})}>
        {inside}
        {p.sign && p.to === end ? <span data-out="" className="flow-sign" role="img" aria-label="Has a note or an answer" /> : null}
      </mark>
    ),
    text
  );

/** The file's own colours, thinned towards the ink or the page so they can be read in every tone. */
const paint = (run: TextRun): React.CSSProperties | undefined =>
  run.color || run.mark
    ? {
        ...(run.color ? { color: `color-mix(in srgb, ${run.color} 55%, var(--ds-ink))` } : {}),
        ...(run.mark ? { backgroundColor: `color-mix(in srgb, ${run.mark} 34%, transparent)` } : {})
      }
    : undefined;

const Run: React.FC<{ run: TextRun; from: number; marks: readonly MarkPiece[] }> = ({ run, from, marks }) => {
  if (run.note)
    return (
      <a role="button" tabIndex={0} data-out="" data-note={run.note} aria-label={`Note ${run.text.trim()}`}>
        {run.text.trim() || '*'}
      </a>
    );
  const pieces = cutAt(marks, from, from + run.text.length);
  let inside: React.ReactNode = pieces.length === 1 && !pieces[0].on.length ? run.text : pieces.map((p) => marked(run.text.slice(p.from - from, p.to - from), p.on, p.to, p.from));
  if (run.over) inside = <ruby>{inside}<rt data-out="">{run.over}</rt></ruby>;
  if (run.code) inside = <code>{inside}</code>;
  if (run.shift) inside = run.shift === 'up' ? <sup>{inside}</sup> : <sub>{inside}</sub>;
  if (run.bold) inside = <strong>{inside}</strong>;
  if (run.italic) inside = <em>{inside}</em>;
  if (run.strike) inside = <s>{inside}</s>;
  if (run.underline && !run.link && !run.to) inside = <u>{inside}</u>;
  const style = paint(run);
  if (style) inside = <span style={style}>{inside}</span>;
  // Shown before it is followed, and never followed by the page itself.
  if (run.link) return <a href={run.link} data-link={run.link} title={run.link} rel="noopener noreferrer nofollow" referrerPolicy="no-referrer">{inside}</a>;
  if (run.to) return <a role="link" tabIndex={0} data-to={run.to}>{inside}</a>;
  return <>{inside}</>;
};

const Runs: React.FC<{ runs: readonly TextRun[]; marks: readonly MarkPiece[] }> = ({ runs, marks }) => {
  let at = 0;
  return (
    <>
      {runs.map((run, i) => {
        const from = at;
        if (!run.note) at += run.text.length;
        return <Run key={i} run={run} from={from} marks={marks} />;
      })}
    </>
  );
};

/** A block that is only letters: code, a formula. */
const Letters: React.FC<{ text: string; marks: readonly MarkPiece[] }> = ({ text, marks }) => (
  <>{cutAt(marks, 0, text.length).map((p) => (p.on.length ? marked(text.slice(p.from, p.to), p.on, p.to, p.from) : text.slice(p.from, p.to)))}</>
);

// ── Pictures ─────────────────────────────────────────────────────────────────────────────────────────────────────────

const Picture: React.FC<{ block: Extract<Block, { as: 'picture' }>; style: React.CSSProperties }> = ({ block, style }) => {
  const { doc, marks: store } = useContext(FlowContext);
  const marks = useMarks(block.id);
  const drawing = doc.drawing(block.picture);
  const [broken, setBroken] = useState(false);
  const width = block.width ?? drawing?.width;
  const height = block.height ?? (block.width && drawing?.width && drawing.height ? (block.width * drawing.height) / drawing.width : drawing?.height);
  const ratio = width && height ? width / height : undefined;
  const say = block.alt || 'Picture';
  return (
    <figure className="flow-picture" data-at={store ? block.id : undefined} style={style} data-side={doc.kind === 'doc' && width && width < 240 ? '' : undefined}>
      {drawing && !broken ? (
        <button
          type="button"
          data-picture={block.id}
          aria-label={`Open larger: ${say}`}
          // Its room is kept before it is there, so nothing under it jumps; never taller than the page.
          style={ratio ? { width: `min(100%, ${Math.round(width as number)}px${ratio > 0.45 ? `, calc(var(--flow-tall, 80vh) * ${ratio.toFixed(4)})` : ''})`, aspectRatio: String(ratio) } : undefined}
        >
          <img src={drawing.url} alt={say} decoding="async" draggable={false} referrerPolicy="no-referrer" data-clear={drawing.clear ? '' : undefined} onError={() => setBroken(true)} />
        </button>
      ) : (
        <p className="flow-missing">{block.alt ? `A picture that cannot be shown: ${block.alt}` : 'A picture that cannot be shown'}</p>
      )}
      {block.caption?.length ? (
        <figcaption className="flow-caption" dir="auto" data-b={store ? block.id : undefined}><Runs runs={block.caption} marks={marks} /></figcaption>
      ) : null}
    </figure>
  );
};

// ── Tables ───────────────────────────────────────────────────────────────────────────────────────────────────────────

const Cells: React.FC<{ row: TableRow; head: boolean }> = ({ row, head }) => (
  <tr>
    {row.cells.map((cell, i) => {
      const Tag = head ? 'th' : 'td';
      return (
        <Tag key={i} {...(head ? { scope: 'col' as const } : {})} colSpan={cell.across} rowSpan={cell.down} style={cell.fill ? { backgroundColor: `color-mix(in srgb, ${cell.fill} 22%, var(--ds-surface))` } : undefined}>
          {cell.blocks.map((block, k) => <OneBlock key={block.id} block={block} before={cell.blocks[k - 1]} inCell />)}
        </Tag>
      );
    })}
  </tr>
);

const Table: React.FC<{ block: TableBlock; rows: readonly TableRow[]; caption: boolean; part?: boolean; style: React.CSSProperties }> = ({ block, rows, caption, part, style }) => {
  const { sideways, marks: store } = useContext(FlowContext);
  const marks = useMarks(block.id);
  const box = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState<'end' | 'start' | 'both' | undefined>();
  const look = useCallback(() => {
    const el = box.current;
    if (!el) return;
    const at = Math.abs(el.scrollLeft);
    const rest = el.scrollWidth - el.clientWidth - at;
    setMore(rest > 4 ? (at > 4 ? 'both' : 'end') : at > 4 ? 'start' : undefined);
  }, []);
  useLayoutEffect(() => {
    if (box.current && part) box.current.scrollLeft = sideways.get(block.id) ?? 0;
    look();
  }, [block.id, part, sideways, look]);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(look);
    watch.observe(el);
    return () => watch.disconnect();
  }, [look]);
  const { columns, shares, width, least } = shapeOf(block, Boolean(part));
  const fits = columns <= 4;
  return (
    <div className="flow-table" data-at={store && caption ? block.id : undefined} style={style} data-more={more} data-fits={fits ? '' : undefined}>
      {caption && block.caption?.length ? <p className="flow-table-caption" dir="auto" data-b={store ? block.id : undefined}><Runs runs={block.caption} marks={marks} /></p> : null}
      <div
        ref={box}
        data-table={part ? block.id : undefined}
        {...(more ? { tabIndex: 0, role: 'region', 'aria-label': 'Table, wider than the page' } : {})}
        onScroll={(e) => {
          const el = e.currentTarget;
          look();
          if (!part) return;
          sideways.set(block.id, el.scrollLeft);
          for (const other of el.closest('.flow')?.querySelectorAll<HTMLElement>('[data-table]') ?? []) if (other !== el && other.dataset.table === block.id && Math.abs(other.scrollLeft - el.scrollLeft) > 1) other.scrollLeft = el.scrollLeft;
        }}
      >
        <table
          style={{
            ...(part ? { width: '100%' } : width ? { width: `min(100%, ${Math.round(width)}px)` } : {}),
            minWidth: `${least.toFixed(1)}em`,
            ...(part ? { tableLayout: 'fixed' } : {})
          }}
        >
          {shares ? <colgroup>{shares.map((s, i) => <col key={i} style={{ width: `${(s * 100).toFixed(2)}%` }} />)}</colgroup> : null}
          {rows[0]?.head ? <thead>{rows.filter((r) => r.head).map((row, i) => <Cells key={i} row={row} head />)}</thead> : null}
          <tbody>{(rows[0]?.head ? rows.filter((r) => !r.head) : rows).map((row, i) => <Cells key={i} row={row} head={false} />)}</tbody>
        </table>
      </div>
    </div>
  );
};

// ── One block ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Room above a block, in the size of the text. All room is above, so stretches can be put together and taken apart. */
const roomAbove = (block: Block, before: Block | undefined, novel: boolean, inCell?: boolean): number => {
  if (!before) return 0;
  if (inCell) return block.as === 'item' && before.as === 'item' ? 0.15 : 0.5;
  if (block.as === 'heading') return before.as === 'heading' ? 0.7 : block.level <= 1 ? 2.6 : block.level === 2 ? 2.1 : 1.6;
  if (before.as === 'heading') return block.as === 'text' || block.as === 'item' ? 0.6 : 1;
  if (block.as === 'item') return before.as === 'item' ? 0.3 : 0.6;
  if (block.as === 'page' || before.as === 'page') return 2.4;
  if (block.as === 'text' && before.as === 'text') return novel ? 0 : 0.85;
  if (block.as === 'text' && before.as === 'item') return 0.85;
  if (block.as === 'quote' && before.as === 'quote') return 0;
  return 1.35;
};

/** No word of any language is this long. A browser looking for the places to part one of a million letters stands still for
 *  half a minute, so where such a run stands the words are not parted; the lines still break. */
const MOST_IN_A_WORD = 1000;
const unparted = (block: Block): React.CSSProperties | undefined => {
  const text = ownText(block);
  for (let from = 0; text.length - from > MOST_IN_A_WORD; ) {
    let at = from + MOST_IN_A_WORD;
    while (at >= from && !/\s/.test(text[at])) at -= 1;
    if (at < from) return { hyphens: 'manual', WebkitHyphens: 'manual' };
    from = at + 1;
  }
  return undefined;
};

const OneBlock: React.FC<{ block: Block; before: Block | undefined; inCell?: boolean }> = memo(({ block, before, inCell }) => {
  const { doc, marks: store } = useContext(FlowContext);
  const marks = useMarks(block.id);
  const above = roomAbove(block, before, doc.novel, inCell);
  // Kept as they are only where the writer set words apart with them.
  const spaced = 'runs' in block && block.runs.some((r) => /\t| {2}/.test(r.text)) ? '' : undefined;
  const style: React.CSSProperties = { ...(above ? { marginTop: `calc(var(--read-size, 17px) * ${above})` } : {}), ...unparted(block) };
  const id = store ? block.id : undefined;
  const dir = block.direction ?? 'auto';
  switch (block.as) {
    case 'heading': {
      const Tag = `h${block.level}` as 'h1';
      return <Tag className="flow-b flow-h" data-level={block.level} data-align={block.align} data-b={id} data-spaced={spaced} dir={dir} style={style}><Runs runs={block.runs} marks={marks} /></Tag>;
    }
    case 'text': {
      const indent = block.indent ? { paddingInlineStart: `${Math.min(6, block.indent) * 1.6}em` } : null;
      const step = doc.novel && before?.as === 'text' && !block.align && !block.indent && !inCell;
      return <p className="flow-b" data-align={block.align} data-step={step ? '' : undefined} data-b={id} data-spaced={spaced} dir={dir} style={{ ...style, ...indent }}><Runs runs={block.runs} marks={marks} /></p>;
    }
    case 'item':
      return (
        <div role="listitem" aria-level={block.depth + 1} className="flow-item" dir={dir} style={{ ...style, ...(block.depth ? { marginInlineStart: `${Math.min(8, block.depth) * 1.7}em` } : {}) }}>
          <span data-out="" aria-hidden={block.mark ? undefined : true}>{block.mark ?? (block.depth % 2 ? '\u2013' : '\u2022')}</span>
          <div className="flow-b" data-b={id} data-spaced={spaced}><Runs runs={block.runs} marks={marks} /></div>
        </div>
      );
    case 'quote':
      return <blockquote className="flow-b flow-quote" data-b={id} data-spaced={spaced} dir={dir} style={{ ...style, ...(before?.as === 'quote' ? { paddingTop: 'calc(var(--read-size, 17px) * 0.85)' } : {}) }}><Runs runs={block.runs} marks={marks} /></blockquote>;
    case 'code':
      return <pre className="flow-code" data-b={id} style={style} tabIndex={0} translate="no" aria-label={block.language ? `Code, ${block.language}` : 'Code'}><Letters text={block.text} marks={marks} /></pre>;
    case 'formula':
      return <p className="flow-formula" data-b={id} style={style}><Letters text={block.text} marks={marks} /></p>;
    case 'picture':
      return <Picture block={block} style={style} />;
    case 'table':
      return <Table block={block} rows={block.rows} caption style={style} />;
    case 'rule':
      return <hr className="flow-rule" data-at={id} style={style} />;
    case 'page':
      return <div role="separator" aria-label="New page" className="flow-break" data-at={id} style={style} />;
    case 'missing':
      return <p className="flow-missing" dir="auto" data-at={id} style={style}>{block.what}.</p>;
  }
});
OneBlock.displayName = 'OneBlock';

/** Blocks on their own: a note beside its sign. */
export const BlockList: React.FC<{ blocks: readonly Block[] }> = ({ blocks }) => <>{grouped(blocks.map((block, i) => ({ block, before: blocks[i - 1] })))}</>;

/** Items that follow each other are one list to a screen reader. */
const grouped = (list: readonly { block: Block; before: Block | undefined }[]): React.ReactNode[] => {
  const out: React.ReactNode[] = [];
  for (let i = 0; i < list.length; ) {
    let to = i;
    while (to < list.length && list[to].block.as === 'item') to += 1;
    if (to > i) {
      out.push(<div role="list" key={list[i].block.id}>{list.slice(i, to).map(({ block, before }) => <OneBlock key={block.id} block={block} before={before} />)}</div>);
      i = to;
    } else {
      out.push(<OneBlock key={list[i].block.id} block={list[i].block} before={list[i].before} />);
      i += 1;
    }
  }
  return out;
};

const blockBefore = (doc: FlowDoc, unit: number): Block | undefined => {
  const now = doc.units[unit];
  const before = doc.units[unit - 1];
  return before && before.chapter === now.chapter && (before.as === 'block' || before.as === 'rows') ? before.block : undefined;
};

/** Some units in a row. */
export const Units: React.FC<{ from: number; to: number }> = memo(({ from, to }) => {
  const { doc } = useContext(FlowContext);
  const out: React.ReactNode[] = [];
  for (let i = from; i < to; ) {
    const unit: Unit = doc.units[i];
    if (unit.as === 'block') {
      const run: { block: Block; before: Block | undefined }[] = [];
      for (let next = doc.units[i]; i < to && next.as === 'block'; next = doc.units[i]) {
        run.push({ block: next.block, before: blockBefore(doc, i) });
        i += 1;
        if (i >= to) break;
      }
      out.push(...grouped(run));
      continue;
    }
    if (unit.as === 'rows') {
      const first = unit.from === 0;
      const above = first ? roomAbove(unit.block, blockBefore(doc, i), doc.novel) : 0;
      out.push(<Table key={`${unit.block.id}/${unit.from}`} block={unit.block} rows={unit.block.rows.slice(unit.from, unit.to)} caption={first} part style={{ marginTop: first ? `calc(var(--read-size, 17px) * ${above})` : '-1px', ...unparted(unit.block) }} />);
    } else if (unit.as === 'notes') out.push(<h2 key="notes" className="flow-notes" style={{ marginTop: 'calc(var(--read-size, 17px) * 2.6)' }}>Notes</h2>);
    else
      out.push(
        <div key={`note ${unit.id}`} className="flow-note" role="note" style={{ marginTop: 'calc(var(--read-size, 17px) * 0.6)' }}>
          {unit.back ? <a role="link" tabIndex={0} data-out="" data-to={unit.back.block} data-letter={unit.back.offset} aria-label={`Back to where note ${unit.sign} stands`}>{unit.sign || '\u2191'}</a> : <span data-out="">{unit.sign}</span>}
          <div><BlockList blocks={unit.blocks} /></div>
        </div>
      );
    i += 1;
  }
  return <>{out}</>;
});
Units.displayName = 'Units';

export const ChunkBox: React.FC<{ chunk: Chunk; className?: string; children?: React.ReactNode }> = memo(({ chunk, className, children }) => (
  <div data-chunk={chunk.index} className={className} style={{ display: 'var(--flow-box, flow-root)' }}>
    <Units from={chunk.from} to={chunk.to} />
    {children}
  </div>
));
ChunkBox.displayName = 'ChunkBox';
