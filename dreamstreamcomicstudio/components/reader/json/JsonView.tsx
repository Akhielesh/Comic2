// A data file in the reader: a tree to fold and look through, a list of alike objects as a table, and, when the file is not
// quite JSON, its words with the place where it goes wrong.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Area, SheetCells } from '../../../packages/platform-read/src/cells';
import { holds, JSON_KIND, nameOf, nodeAt, nodeAtText, pathOf, prettyOf, wordsAt, type JsonTape } from '../../../packages/platform-read/src/json';
import type { FindHit, OutlineItem, ReaderHandle, ReaderMark, ReaderPassage, ReaderPlace, ReaderPosition, ReaderViewProps } from '../../../services/reader/types';
import { cn } from '../../../lib/utils';
import { useCoarsePointer } from '../../chat/artifacts/kit/useCoarsePointer';
import { WIDGET_CAPTION } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { LoadingState } from '../../ds/LoadingState';
import { Segmented } from '../../ds/Segmented';
import { toast } from '../../ds/Toast';
import { LineDoc } from '../lines/lineDoc';
import { LinesView } from '../lines/LinesView';
import { copyWords } from '../marks';
import type { SheetDoc } from '../sheet/sheetBook';
import { SheetNote } from '../sheet/SheetFoot';
import { SheetPane } from '../sheet/SheetView';
import { useBar } from '../sheet/useBar';
import { findJson } from './findJson';
import type { Faulty, JsonDoc } from './jsonDoc';
import { closeUnder, glanceAt, layRows, openFirst, openTo, openUnder, pathOfRow, rowOf } from './jsonTree';
import { NodeLine } from './NodeLine';
import { linkOf, sizeWords, TreePane, type TreeHandle, type TreeMark, type TreePressed } from './TreePane';
import './json.css';

type ViewProps = ReaderViewProps<JsonDoc>;
const NARROW = 640;
/** What goes into a passage, and what an answer about "this page" is given. */
const PASSAGE_CHARS = 100_000;
const WORDS_CHARS = 40_000;
const MOST_PRINTED = 40_000;
const n = (value: number): string => value.toLocaleString('en-US');

/** What the tree was like when somebody went to the table and comes back. */
interface Kept {
  open: Set<number> | null;
  selected: number | null;
  scroll: number;
}
interface Shown {
  path: string;
  sheet: SheetDoc | null;
  start?: ReaderPlace;
  asked: boolean;
}
const tablePath = (place: ReaderPlace | undefined): string | null => (place?.in === 'cells' && place.sheet.startsWith('$') ? place.sheet.slice(1) : null);

export const JsonView: React.FC<ViewProps> = (props) => (props.doc.faulty ? <FaultView {...props} faulty={props.doc.faulty} /> : props.doc.tape ? <DataView {...props} tape={props.doc.tape} /> : null);

const DataView: React.FC<ViewProps & { tape: JsonTape }> = (props) => {
  const { doc, tape, file, start } = props;
  const kept = useRef<Kept>({ open: null, selected: null, scroll: 0 });
  const [first] = useState(() => tablePath(start));
  const [shown, setShown] = useState<Shown | null>(null);
  const [treeStart, setTreeStart] = useState<{ place?: ReaderPlace; asked: boolean }>({ place: first === null ? start : undefined, asked: Boolean(file.request.at || file.request.highlightId || file.request.show) });

  const openTable = useCallback(
    (path: string, to?: ReaderPlace, asked = false): void => {
      setShown({ path, sheet: null, asked, ...(to ? { start: to } : {}) });
      doc.table(path).then(
        (sheet) => setShown((was) => (was?.path === path ? { ...was, sheet } : was)),
        () => {
          setShown((was) => (was?.path === path ? null : was));
          toast({ title: 'This list could not be shown as a table', tone: 'attention' });
        }
      );
    },
    [doc]
  );
  useEffect(() => {
    if (first !== null && nodeAt(tape, first) !== null) openTable(first, start, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const toTree = useCallback((to?: ReaderPlace, asked = false): void => {
    setTreeStart({ place: to, asked });
    setShown(null);
  }, []);

  // What was marked in the one is not marked in the other: the menu beside it goes.
  const { onSelect } = props;
  const table = shown?.sheet ?? null;
  useEffect(() => onSelect(), [table, onSelect]);

  if (!shown) return <TreeView key="tree" {...props} kept={kept} start={treeStart.place} asked={treeStart.asked} onTable={openTable} />;
  const { path, sheet } = shown;
  if (!sheet)
    return (
      <div className="json justify-center">
        <LoadingState variant="inline" className="justify-center" title="Making the table…" />
      </div>
    );
  return <TableView key={path} {...props} path={path} sheet={sheet} start={shown.start} asked={shown.asked} onTable={openTable} onTree={toTree} />;
};

/** One list of the file, as a table. A place outside of it leads back to the tree. */
const TableView: React.FC<ViewProps & { path: string; sheet: SheetDoc; asked: boolean; onTable(path: string, start?: ReaderPlace, asked?: boolean): void; onTree(to?: ReaderPlace, asked?: boolean): void }> = ({ doc, path, sheet, onTable, onTree, onReady, onMove, ...props }) => {
  /** The object the first row in view stands for: where the tree is opened again. */
  const last = useRef(path);
  const placeOf = useCallback((s: SheetCells, area: Area): ReaderPlace => doc.placeIn(path, s, area), [doc, path]);
  const areaIn = useCallback(
    (place: ReaderPlace): { sheet: SheetCells; area: Area } | null => {
      const s = sheet.book.cells.sheets[0];
      const area = s && doc.areaIn(path, s, place);
      return area ? { sheet: s, area } : null;
    },
    [doc, path, sheet]
  );
  const ready = useCallback(
    (handle: ReaderHandle): void =>
      onReady({
        ...handle,
        goTo(to, how) {
          if (areaIn(to)) return handle.goTo(to, how);
          const other = tablePath(to);
          if (other !== null) onTable(other, to, true);
          else onTree(to, true);
        }
      }),
    [areaIn, onReady, onTable, onTree]
  );
  const moved = useCallback(
    (at: ReaderPosition): void => {
      const row = at.place.in === 'path' && at.place.path.startsWith(path) ? /^\[(\d+)\]/.exec(at.place.path.slice(path.length)) : null;
      last.current = row && row[1] !== '0' ? `${path}${row[0]}` : path;
      onMove(at);
    },
    [onMove, path]
  );
  return <SheetPane {...props} doc={sheet} placeOf={placeOf} areaIn={areaIn} onReady={ready} onMove={moved} foot={<Ways table onChange={() => onTree({ in: 'path', path: last.current })} />} />;
};

const Ways: React.FC<{ table?: boolean; onChange(): void }> = ({ table = false, onChange }) => (
  <Segmented label="Show as" size="sm" className="shrink-0" value={table ? 'table' : 'tree'} onChange={onChange} options={[{ value: 'tree', label: 'Tree' }, { value: 'table', label: 'Table' }]} />
);

const TreeView: React.FC<ViewProps & { tape: JsonTape; kept: React.RefObject<Kept>; asked: boolean; onTable(path: string, start?: ReaderPlace, asked?: boolean): void }> = ({ doc, tape, kept, start, asked, zoom: given, onReady, onMove, onSelect, onMark, onLink, onTable }) => {
  const scroller = useRef<HTMLDivElement>(null);
  const tree = useRef<TreeHandle>(null);
  const bar = useBar(scroller);
  const touch = useCoarsePointer();
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const look = (): void => setNarrow(el.clientWidth > 0 && el.clientWidth < NARROW);
    look();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(look);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const [scale, setScale] = useState(given);
  useEffect(() => setScale(given), [given]);
  const zoom = typeof scale === 'number' ? Math.min(3, Math.max(0.5, scale)) : 1;

  const [open, setOpen] = useState<Set<number>>(() => kept.current.open ?? openFirst(tape));
  const [selected, setSelected] = useState<number | null>(kept.current.selected);
  const rows = useMemo(() => layRows(tape, open), [tape, open]);
  const path = useMemo(() => (selected === null ? '' : pathOf(tape, selected)), [tape, selected]);
  const link = useMemo(() => (selected === null ? null : linkOf(tape, selected)), [tape, selected]);
  const askedNow = useRef(false);
  const now = useRef({ open, rows, selected, path });
  now.current = { open, rows, selected, path };
  useEffect(() => {
    const el = scroller.current;
    return () => {
      kept.current = { open: now.current.open, selected: now.current.selected, scroll: el?.scrollTop ?? 0 };
      askedNow.current = false;
    };
  }, [kept]);

  // ── Folding ────────────────────────────────────────────────────────────────────────────────────────────────────────
  const say = (whole: boolean): void => void (whole || toast({ title: 'Too much to open at once', message: 'Some of it stays folded.', tone: 'attention', duration: 4_000 }));
  const fold = (node: number, how: 'one' | 'all'): void => {
    const next = new Set(open);
    if (next.has(node) && how === 'one') next.delete(node);
    else if (how === 'one') next.add(node);
    else if (next.has(node)) {
      closeUnder(tape, node, next);
      next.delete(node);
    } else say(openUnder(tape, node, next));
    setOpen(next);
  };
  const openAll = (): void => {
    const next = new Set(open);
    say(openUnder(tape, 0, next));
    setOpen(next);
  };
  const closeAll = (): void => {
    setOpen(new Set([0]));
    if (scroller.current) scroller.current.scrollTop = 0;
  };

  // ── Going somewhere: what lies around it is opened, and once its row is there it is brought into view ────────────────
  const target = useRef<{ node: number; align: 'top' | 'center' } | null>(null);
  const go = useCallback(
    (node: number, mark: boolean, align: 'top' | 'center'): void => {
      target.current = { node, align };
      askedNow.current = false;
      if (mark) setSelected(node);
      setOpen((was) => {
        const next = new Set(was);
        return openTo(tape, node, next) ? next : was;
      });
    },
    [tape]
  );
  useLayoutEffect(() => {
    const to = target.current;
    if (!to) return;
    const row = rowOf(rows, to.node);
    if (row < 0) return;
    target.current = null;
    tree.current?.reveal(row, to.align);
  });

  const known = useRef(new Map<string, number | null>());
  const nodeOf = useCallback(
    (place: ReaderPlace): number | null => {
      if (place.in === 'words') return nodeAtText(tape, place.offset);
      if (place.in === 'line') {
        let at = 0;
        for (let line = 1; line < place.line && at >= 0; line += 1) at = tape.text.indexOf('\n', at) + 1 || -1;
        return at < 0 ? null : nodeAtText(tape, at);
      }
      const wanted = place.in === 'path' ? place.path : tablePath(place);
      if (wanted === null) return null;
      let node = known.current.get(wanted);
      if (node === undefined) known.current.set(wanted, (node = nodeAt(tape, wanted)));
      return node;
    },
    [tape]
  );
  useLayoutEffect(() => {
    const node = start ? nodeOf(start) : null;
    if (node !== null) go(node, asked, asked ? 'center' : 'top');
    else if (kept.current.scroll && scroller.current) scroller.current.scrollTop = kept.current.scroll;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── What is asked, copied and marked ───────────────────────────────────────────────────────────────────────────────
  const passage = useCallback((): ReaderPassage | null => {
    const { selected: node, path: at } = now.current;
    if (node === null || !askedNow.current) return null;
    const holder = holds(tape, node);
    const words = holder ? prettyOf(tape, node, PASSAGE_CHARS) : wordsAt(tape, node, PASSAGE_CHARS);
    if (!words.trim()) return null;
    const name = nameOf(tape, node);
    const up = at ? nodeAt(tape, at.replace(/(?:\.?[^.[\]"\s]+|\[\d+\]|\["(?:[^"\\]|\\.)*"\])$/, '')) : null;
    const beside = up !== null && !holder && tape.kind[up] === JSON_KIND.object ? `Beside it in the file: ${glanceAt(tape, up, 800)}` : '';
    const cut = holder && tape.end[node] - tape.start[node] > PASSAGE_CHARS ? `This holds ${sizeWords(tape, node)}; only the beginning is given.` : '';
    const context = [beside, cut].filter(Boolean).join('\n');
    return { text: words, from: { in: 'path', path: at }, label: at || 'The whole file', ...(name && !holder ? { before: `${name}: ` } : {}), ...(context ? { context } : {}) };
  }, [tape]);

  const copy = (words: string, said: string): void => void copyWords(words).then((ok) => toast(ok ? { title: said, duration: 2_500 } : { title: 'Not copied', message: 'Your browser did not allow it.', tone: 'attention' }));
  const copyValue = (node: number): void => copy(holds(tape, node) ? prettyOf(tape, node) : wordsAt(tape, node), 'Value copied');
  const ask = (): void => {
    askedNow.current = true;
    setTimeout(onSelect, 0);
  };
  const pressed = (how: TreePressed, node: number): void => {
    if (how === 'copy') return copyValue(node);
    if (how === 'follow') {
      const url = linkOf(tape, node);
      if (url) onLink({ url });
      return;
    }
    askedNow.current = false;
    now.current = { ...now.current, selected: node, path: pathOf(tape, node) };
    setSelected(node);
    if (how === 'menu') ask();
    else queueMicrotask(onSelect);
  };
  const [marks, setMarks] = useState<readonly ReaderMark[]>([]);
  const drawn = useMemo(() => {
    const out = new Map<number, TreeMark[]>();
    for (const m of marks) {
      const node = nodeOf(m.passage.from);
      if (node !== null) out.set(node, [...(out.get(node) ?? []), { id: m.id, as: m.as, ...(m.hue ? { hue: m.hue } : {}), ...(m.noted ? { noted: true } : {}) }]);
    }
    return out;
  }, [marks, nodeOf]);

  // ── What the shell steers it with ──────────────────────────────────────────────────────────────────────────────────
  const steer = useRef({ go, onTable });
  steer.current = { go, onTable };
  useEffect(() => {
    const names = tape.kind[0] === JSON_KIND.object && tape.size[0] > 1;
    const handle: ReaderHandle = {
      capabilities: { find: true, outline: names, thumbs: false, zoom: true, type: false, select: true, highlight: true, print: true, night: false, listen: false },
      goTo(to) {
        const table = tablePath(to);
        const node = nodeOf(to);
        if (node === null) return;
        if (table !== null && doc.isTable(node)) steer.current.onTable(table, to, true);
        else steer.current.go(node, true, 'center');
      },
      async *find(words, how): AsyncGenerator<FindHit> {
        for await (const hit of findJson(tape, words, how)) {
          if (hit.place.in === 'path') known.current.set(hit.place.path, Number(hit.id.slice(1)));
          yield hit;
        }
      },
      async outline() {
        const out: OutlineItem[] = [];
        const add = (node: number, depth: number): void => void out.push({ title: nameOf(tape, node) || '""', depth, place: { in: 'path', path: pathOf(tape, node) } });
        for (let c = 1; c < tape.next[0] && out.length < 400; c = tape.next[c]) {
          add(c, 0);
          if (tape.kind[c] === JSON_KIND.object && tape.size[c] <= 60) for (let d = c + 1; d < tape.next[c]; d = tape.next[d]) if (holds(tape, d) && tape.size[d]) add(d, 1);
        }
        return out;
      },
      setZoom: (z) => setScale(z),
      selection: passage,
      selectionBox: () => (now.current.selected === null ? null : (tree.current?.boxOf(rowOf(now.current.rows, now.current.selected)) ?? null)),
      setMarks: (next) => setMarks(next),
      async wordsAt(from) {
        const node = nodeOf(from) ?? 0;
        if (tape.text.length <= WORDS_CHARS) return tape.text;
        const at = pathOf(tape, node);
        return `${at ? `From ${at} on:\n` : ''}${tape.text.slice(tape.keyEnd[node] ? tape.keyStart[node] - 1 : tape.start[node]).slice(0, WORDS_CHARS)}`;
      },
      key: (key, shift) => tree.current?.press(key, shift) ?? false,
      async print() {
        const paper = new LineDoc({ text: prettyOf(tape, 0), as: 'code' });
        if (paper.rows('lines').count > MOST_PRINTED) throw new Error('too long to print');
        const { printLines } = await import('../lines/print');
        await printLines(paper, doc.name);
      }
    };
    onReady(handle);
  }, [doc, tape, nodeOf, onReady, passage]);

  // ── The list that is offered as a table: the one marked, or the one it lies in; else the longest of the file ────────
  const table = useMemo((): number | null => {
    if (selected !== null) {
      const row = rowOf(rows, selected);
      for (let r = row; r >= 0; r = rows.up[r]) if (doc.isTable(rows.node[r])) return rows.node[r];
    }
    if (doc.isTable(0)) return 0;
    let [looked, longest] = [0, null as number | null];
    if (tape.kind[0] === JSON_KIND.object) for (let c = 1; c < tape.next[0] && looked < 200; c = tape.next[c], looked += 1) if (doc.isTable(c) && (longest === null || tape.size[c] > tape.size[longest])) longest = c;
    return longest;
  }, [doc, tape, rows, selected]);
  const showTable = (node: number): void => {
    const at = pathOf(tape, node);
    const inside = selected !== null && selected > node && selected < tape.next[node];
    onTable(at, inside ? { in: 'path', path } : undefined, inside);
  };

  const broken = useMemo(() => {
    let count = 0;
    if (tape.lines) for (let c = 1; c < tape.next[0]; c = tape.next[c]) if (tape.kind[c] === JSON_KIND.broken) count += 1;
    return count;
  }, [tape]);
  const [closed, setClosed] = useState(false);
  const note = tape.cut ? `This file holds more than can be shown here. These are its first ${n(tape.count)} values. Download it to get the rest.` : broken ? `${broken === 1 ? 'One line is' : `${n(broken)} lines are`} not JSON and ${broken === 1 ? 'is' : 'are'} shown as written.` : '';
  const line = (
    <NodeLine
      tape={tape}
      node={selected}
      path={path}
      link={link}
      phone={narrow}
      onGo={(words) => {
        const node = nodeAt(tape, words);
        if (node === null) return false;
        go(node, true, 'center');
        tree.current?.focus();
        return true;
      }}
      onCopyPath={() => copy(path || '$', 'Address copied')}
      onCopyValue={() => selected !== null && copyValue(selected)}
      onLink={() => link && onLink({ url: link })}
      onAsk={ask}
    />
  );
  const folded = open.size <= 1;
  return (
    // A press on something beside the tree does not bring the menu of the marked value back.
    <div className="json" data-json="" onPointerDownCapture={(e) => { if (!scroller.current?.contains(e.target as Element)) askedNow.current = false; }}>
      {narrow ? null : line}
      <div className="json-stage">
        <TreePane
          ref={tree}
          scroller={scroller}
          tape={tape}
          name={doc.name}
          rows={rows}
          open={open}
          selected={selected}
          marks={drawn}
          zoom={zoom}
          touch={touch}
          bar={bar}
          isTable={(node) => doc.isTable(node)}
          onFold={fold}
          onPressed={pressed}
          onMark={onMark}
          onTable={showTable}
          onTop={({ row, percent }) => {
            const at = pathOfRow(tape, now.current.rows, row);
            onMove({ place: { in: 'path', path: at }, percent: Math.round(percent * 10) / 10, label: at || sizeWords(tape, 0) });
          }}
        />
      </div>
      {note && !closed ? <SheetNote say={note} onClose={() => setClosed(true)} /> : null}
      {narrow ? line : null}
      <div className="flex min-h-9 shrink-0 items-center gap-1 border-t border-[var(--ds-hairline)] bg-[var(--ds-sidebar)] px-1 coarse:min-h-11">
        <span className={cn('min-w-0 flex-1 truncate px-2 tabular-nums', WIDGET_CAPTION)}>{tape.lines ? sizeWords(tape, 0) : `${n(tape.count)} ${tape.count === 1 ? 'value' : 'values'}`}</span>
        {holds(tape, 0) && tape.count > tape.size[0] + 1 ? <Button size="sm" variant="ghost" className="shrink-0" onClick={folded ? openAll : closeAll}>{folded ? 'Open all' : 'Close all'}</Button> : null}
        {table === null ? null : <Ways onChange={() => showTable(table)} />}
      </div>
    </div>
  );
};

/** Not quite JSON: the words of the file, the fault marked in them, and one line that says what it is. */
const FaultView: React.FC<ViewProps & { faulty: Faulty }> = ({ faulty, onReady, start, doc: _doc, ...props }) => {
  const { file, fault } = faulty;
  const mark = useMemo((): ReaderMark | null => {
    const { doc } = file;
    const from = Math.min(doc.lineFrom(fault.line) + fault.column - 1, Math.max(0, doc.text.length - 1));
    // Its line from there on, so it is seen even when the fault is one sign.
    const passage = doc.passage(from, Math.max(from + 1, Math.min(from + 60, doc.lineTo(fault.line))));
    return passage && { id: 'fault', as: 'shown', passage };
  }, [file, fault]);
  const handle = useRef<ReaderHandle | null>(null);
  const show = (): void => {
    if (mark) handle.current?.goTo(mark.passage.from, { smooth: true });
  };
  return (
    <div className="json" data-json="">
      <div className="relative min-h-0 flex-1" style={{ '--sa-bottom': '0px' } as React.CSSProperties}>
        <LinesView
          {...props}
          doc={file}
          start={start ?? mark?.passage.from}
          onReady={(next) => {
            handle.current = next;
            const setMarks = (marks: readonly ReaderMark[]): void => next.setMarks(mark ? [...marks, mark] : marks);
            setMarks([]);
            onReady({ ...next, setMarks });
          }}
        />
      </div>
      <SheetNote strong say={`This is not quite JSON, so it is shown as text. Line ${n(fault.line)}: ${fault.say}`} {...(mark ? { action: { label: 'Go to it', run: show } } : {})} />
    </div>
  );
};
