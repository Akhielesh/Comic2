// What is in a zip: its folders and files with their sizes. A file opens in this same reader, with a way back to here; one
// file or the whole zip can be downloaded. Only the rows in sight are on the page, so a zip of thousands stays quick.
import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../../../lib/utils';
import { downloadBlob } from '../../../services/download';
import { ReaderError, type ReaderHandle, type ReaderViewProps } from '../../../services/reader/types';
import { sizeWords } from '../../../shared/library/words';
import { CLIP_TEXT, FIELD_EMBEDDED, FIELD_GROUP, FOCUS_RING, INK, MUTED, RADIUS_CONTROL, WIDGET_CAPTION, WIDGET_LABEL } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { IconButton } from '../../ds/IconButton';
import { toast } from '../../ds/Toast';
import { Icon, iconForFile } from '../../icons';
import { useBox } from '../foot';
import { fold, openAtFirst, zipRows, type ZipNode, type ZipSort } from './zipTree';
import type { ZipFile } from './zipFile';

/** How it was left, for coming back to it from a file inside. */
interface Left {
  open: ReadonlySet<string>;
  sort: ZipSort;
  query: string;
  top: number;
  at: string;
}
const left = new Map<string, Left>();
const MOST_LEFT = 12;
/** Fewer files than this need no looking for. */
const FIND_FROM = 8;

const day = (at: number): string => new Date(at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
const many = (n: number, one: string): string => `${n.toLocaleString()} ${one}${n === 1 ? '' : 's'}`;

const Name: React.FC<{ name: string; query: string }> = ({ name, query }) => {
  const wanted = fold(query.trim());
  const folded = fold(name);
  const at = wanted && folded.length === name.length ? folded.indexOf(wanted) : -1;
  if (at < 0) return <>{name}</>;
  return <>{name.slice(0, at)}<mark className="rounded-[2px] bg-[color-mix(in_srgb,var(--ds-hue-4)_30%,transparent)] text-inherit">{name.slice(at, at + wanted.length)}</mark>{name.slice(at + wanted.length)}</>;
};

/** The name of a column, which puts the list in its order. */
const Head: React.FC<{ by: ZipSort; sort: ZipSort; onSort: (by: ZipSort) => void; className?: string; children: string }> = ({ by, sort, onSort, className, children }) => (
  <button type="button" aria-pressed={sort === by} onClick={() => onSort(by)} className={cn('flex h-8 items-center gap-1 px-1 hover:text-[var(--ds-ink)] coarse:h-11', RADIUS_CONTROL, FOCUS_RING, sort === by ? cn(INK, 'font-medium') : MUTED, className)}>
    {children}
    {sort === by ? <Icon name="chevron-down" className={cn('size-3', by === 'name' && 'rotate-180')} /> : null}
  </button>
);

export const ZipView: React.FC<ReaderViewProps<ZipFile>> = (props) => {
  const { doc, file } = props;
  const calls = useRef(props);
  calls.current = props;
  const id = useId();
  const before = useRef(left.get(file.key));
  const scroller = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const box = useBox(scroller);
  const small = box.width > 0 && box.width < 560;
  const coarse = useMemo(() => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches, []);
  const tall = coarse ? 48 : 36;

  const [open, setOpen] = useState<ReadonlySet<string>>(() => before.current?.open ?? openAtFirst(doc.root));
  const [sort, setSort] = useState<ZipSort>(before.current?.sort ?? 'name');
  const [query, setQuery] = useState(before.current?.query ?? '');
  const [at, setAt] = useState(before.current?.at ?? '');
  const [busy, setBusy] = useState('');
  const { rows, found } = useMemo(() => zipRows(doc.root, open, sort, query), [doc, open, sort, query]);
  const index = Math.max(0, rows.findIndex((r) => r.node.path === at));

  // ── Only what is in sight ──────────────────────────────────────────────────────────────────────────────────────────
  const [top, setTop] = useState(0);
  const first = Math.max(0, Math.floor(top / tall) - 8);
  const last = Math.min(rows.length, Math.ceil((top + (box.height || 800)) / tall) + 8);
  useLayoutEffect(() => {
    if (scroller.current && before.current) scroller.current.scrollTop = before.current.top;
  }, []);
  const now = useRef<Left>(null!);
  now.current = { open, sort, query, top, at };
  useEffect(
    () => () => {
      left.delete(file.key);
      left.set(file.key, now.current);
      for (const key of left.keys()) if (left.size > MOST_LEFT) left.delete(key);
    },
    [file.key]
  );
  const see = useCallback(
    (i: number) => {
      const el = scroller.current;
      if (!el) return;
      const head = el.querySelector<HTMLElement>('[data-zip-head]')?.offsetHeight ?? 0;
      const y = i * tall;
      if (y < el.scrollTop) el.scrollTop = y;
      else if (y + tall + head > el.scrollTop + el.clientHeight) el.scrollTop = y + tall + head - el.clientHeight;
    },
    [tall]
  );

  // ── What can be done with a row ────────────────────────────────────────────────────────────────────────────────────
  const toggle = useCallback((path: string, to?: boolean) => {
    setOpen((was) => {
      const next = new Set(was);
      if (to ?? !next.has(path)) next.add(path);
      else next.delete(path);
      return next;
    });
  }, []);
  const openFile = useCallback(
    (node: ZipNode) => {
      if (node.locked) return void toast({ title: 'This file is locked with a password', message: 'Unpack the zip on your device, then open the file here.', tone: 'attention' });
      if (doc.tooDeep) return void toast({ title: 'This zip is inside two others', message: 'Unpack it on your device to open its files.', tone: 'attention' });
      const { request } = file;
      calls.current.onOpen({
        name: node.name,
        source: { from: 'zip', parent: file.key, path: node.path },
        ...(request.chatId ? { chatId: request.chatId } : {}),
        ...(request.connected ? { connected: true as const } : {})
      });
    },
    [doc, file]
  );
  const press = useCallback((node: ZipNode) => {
    setAt(node.path);
    if (node.folder) toggle(node.path);
    else openFile(node);
  }, [openFile, toggle]);
  const download = async (node: ZipNode): Promise<void> => {
    if (node.locked) return void toast({ title: 'This file is locked with a password', message: 'Download the whole zip and unpack it on your device.', tone: 'attention' });
    setBusy(node.path);
    try {
      downloadBlob(await doc.take(node.path), node.name);
    } catch (error) {
      toast({ title: `${node.name} was not taken out`, message: error instanceof ReaderError && error.trouble === 'too-large' ? 'It is too large to unpack here. Download the whole zip instead.' : 'It may be damaged. Download the whole zip and unpack it on your device.', tone: 'attention' });
    } finally {
      setBusy('');
    }
  };

  // ── Keys ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  const onKey = (key: string): boolean => {
    const row = rows[index];
    const to = (i: number): boolean => {
      const next = rows[Math.min(rows.length - 1, Math.max(0, i))];
      if (!next) return false;
      setAt(next.node.path);
      see(rows.indexOf(next));
      return true;
    };
    const page = Math.max(1, Math.floor(box.height / tall) - 2);
    switch (key) {
      case 'ArrowDown':
        return to(at ? index + 1 : 0);
      case 'ArrowUp':
        return to(index - 1);
      case 'PageDown':
        return to(index + page);
      case 'PageUp':
        return to(index - page);
      case 'Home':
        return to(0);
      case 'End':
        return to(rows.length - 1);
      case 'ArrowRight':
        if (!row?.node.folder) return false;
        if (row.open) return to(index + 1);
        toggle(row.node.path, true);
        return true;
      case 'ArrowLeft': {
        if (!row) return false;
        if (row.node.folder && row.open) {
          toggle(row.node.path, false);
          return true;
        }
        const up = row.node.path.slice(0, Math.max(0, row.node.path.lastIndexOf('/')));
        return up ? to(rows.findIndex((r) => r.node.path === up)) : false;
      }
      case 'Enter':
      case ' ':
        if (!row || !at) return false;
        press(row.node);
        return true;
      case '/':
        field.current?.focus();
        return Boolean(field.current);
      default:
        return false;
    }
  };
  const keys = useRef(onKey);
  keys.current = onKey;
  const handle = useMemo<ReaderHandle>(
    () => ({
      capabilities: { find: false, outline: false, thumbs: false, zoom: false, type: false, select: false, highlight: false, print: false, night: false, listen: false },
      goTo: () => undefined,
      // eslint-disable-next-line require-yield
      find: async function* () {
        return;
      },
      outline: async () => [],
      selection: () => null,
      selectionBox: () => null,
      setMarks: () => undefined,
      wordsAt: async () => '',
      key: (key) => keys.current(key)
    }),
    []
  );
  useEffect(() => void calls.current.onReady(handle), [handle]);
  const finds = doc.root.files >= FIND_FROM;
  useEffect(() => {
    if (!finds) return;
    // The reader's own find is for words in a file; here the same keys look for a name.
    const hear = (e: KeyboardEvent): void => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'f') return;
      const reader = root.current?.closest('[data-reader-root]');
      if (!reader?.contains(document.activeElement) && document.activeElement !== document.body) return;
      e.preventDefault();
      field.current?.select();
    };
    document.addEventListener('keydown', hear, true);
    return () => document.removeEventListener('keydown', hear, true);
  }, [finds]);

  const folders = useMemo(() => {
    const count = (n: ZipNode): number => n.children.reduce((sum, c) => sum + (c.folder ? 1 + count(c) : 0), 0);
    return count(doc.root);
  }, [doc]);
  // Not every zip says when its files were changed.
  const dated = !small && doc.root.changed !== undefined;
  const columns = small ? 'grid-cols-[minmax(0,1fr)_auto_auto]' : dated ? 'grid-cols-[minmax(0,1fr)_5.5rem_7.5rem_2.25rem]' : 'grid-cols-[minmax(0,1fr)_5.5rem_2.25rem]';

  return (
    <div ref={root} className="absolute inset-0 flex flex-col bg-[var(--ds-canvas)] text-[var(--ds-ink)]">
      <div ref={scroller} data-reader-scroll="" onScroll={(e) => setTop(e.currentTarget.scrollTop)} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
        <div className="mx-auto w-full max-w-[60rem] px-2 pb-6 sm:px-4">
          <div data-zip-head="">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-2 pb-2 pt-4">
              <p className={cn('m-0 min-w-0 flex-1 basis-48', WIDGET_LABEL)}>
                <span className={cn('font-medium', INK)}>{many(doc.root.files, 'file')}</span>
                {folders ? `, ${many(folders, 'folder')}` : ''} · {sizeWords(doc.root.size)} unpacked
              </p>
              {finds ? (
                <label className={cn(FIELD_GROUP, 'h-9 min-w-0 px-2.5 coarse:h-11', small ? 'order-last basis-full' : 'max-w-72 flex-1 basis-56')}>
                  <Icon name="search" className={cn('size-4 shrink-0', MUTED)} />
                  <input
                    ref={field}
                    type="text"
                    inputMode="search"
                    autoComplete="off"
                    spellCheck={false}
                    aria-label="Find a file by name"
                    placeholder="Find a file by name"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      if (scroller.current) scroller.current.scrollTop = 0;
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape' && query) {
                        e.preventDefault();
                        e.stopPropagation();
                        setQuery('');
                      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter') {
                        e.preventDefault();
                        if (e.key === 'Enter') {
                          const hit = rows.find((r) => !r.node.folder && fold(r.node.name).includes(fold(query.trim())));
                          if (query.trim() && hit) press(at && rows.some((r) => r.node.path === at) ? rows[index].node : hit.node);
                        } else keys.current(e.key);
                      }
                    }}
                    className={cn(FIELD_EMBEDDED, 'text-base sm:text-[length:var(--ds-text-base)]')}
                  />
                  {query ? <button type="button" aria-label="Clear" onClick={() => { setQuery(''); field.current?.focus(); }} className={cn('grid size-6 shrink-0 place-items-center coarse:size-11', RADIUS_CONTROL, MUTED, FOCUS_RING)}><Icon name="close" className="size-3.5" /></button> : null}
                </label>
              ) : null}
              <Button variant="outline" size="sm" className="h-9 coarse:h-11" onClick={() => downloadBlob(file.blob, file.name)}><Icon name="download" className="size-4" />Download all</Button>
            </div>
            {doc.tooDeep ? <p className={cn('m-0 px-2 pb-2', WIDGET_LABEL)}>This zip is inside two others. Unpack it on your device to open its files.</p> : null}
            <p role="status" className="sr-only">{query.trim() ? `${many(found, 'name')} found` : ''}</p>
            <div className={cn('grid items-center gap-x-2 border-b border-[var(--ds-hairline)] px-2', columns, WIDGET_CAPTION)}>
              <Head sort={sort} onSort={setSort} by="name" className="justify-self-start">Name</Head>
              <Head sort={sort} onSort={setSort} by="size" className="justify-self-end">Size</Head>
              {!dated ? null : <Head sort={sort} onSort={setSort} by="changed" className="justify-self-end">Changed</Head>}
              <span className={cn(small && 'w-11')} />
            </div>
          </div>
          {rows.length ? (
            <div
              role="tree"
              tabIndex={0}
              aria-label={`Files in ${file.name}`}
              aria-activedescendant={at && index >= first && index < last ? `${id}-${index}` : undefined}
              className={cn('group/tree relative mt-1 outline-none', RADIUS_CONTROL)}
              style={{ height: rows.length * tall }}
            >
              {rows.slice(first, last).map(({ node, depth, open: isOpen, index: n, of }, k) => {
                const i = first + k;
                const on = Boolean(at) && node.path === at;
                return (
                  <div
                    key={node.path}
                    id={`${id}-${i}`}
                    role="treeitem"
                    aria-level={depth + 1}
                    aria-posinset={n}
                    aria-setsize={of}
                    aria-selected={on}
                    aria-expanded={node.folder ? isOpen : undefined}
                    aria-label={`${node.name}, ${node.folder ? many(node.files, 'file') : sizeWords(node.size)}${node.locked ? ', locked' : ''}`}
                    onClick={() => press(node)}
                    className={cn('absolute inset-x-0 grid cursor-pointer select-none items-center gap-x-2 px-2 hover:bg-[var(--ds-hover)]', columns, RADIUS_CONTROL, on && 'bg-[var(--ds-well-strong)] group-focus-visible/tree:outline group-focus-visible/tree:outline-2 group-focus-visible/tree:-outline-offset-2 group-focus-visible/tree:outline-[var(--ds-focus)]')}
                    style={{ top: i * tall, height: tall }}
                  >
                    <span className="flex min-w-0 items-center gap-2" style={{ paddingInlineStart: `${Math.min(depth, small ? 5 : 12) * (small ? 0.875 : 1.25)}rem` }}>
                      <Icon name="chevron-right" className={cn('size-3.5 shrink-0 transition-transform duration-[var(--ds-motion-fast)] motion-reduce:transition-none', MUTED, isOpen ? 'rotate-90' : 'rtl:rotate-180', !node.folder && 'invisible')} />
                      <Icon name={node.folder ? (isOpen ? 'folder-open' : 'folder') : iconForFile(node.name)} className={cn('size-4 shrink-0', MUTED)} />
                      <span dir="auto" title={node.name} className={cn('text-[length:var(--ds-text-base)] leading-5', CLIP_TEXT)}><Name name={node.name} query={query} /></span>
                      {node.locked ? <Icon name="lock" className={cn('size-3.5 shrink-0', MUTED)} /> : null}
                    </span>
                    <span className={cn('justify-self-end', CLIP_TEXT, WIDGET_CAPTION)}>{node.folder && small ? '' : sizeWords(node.size)}</span>
                    {!dated ? null : <span className={cn('justify-self-end', CLIP_TEXT, WIDGET_CAPTION)}>{node.changed === undefined ? '' : day(node.changed)}</span>}
                    {node.folder ? <span className={cn(small && 'w-11')} /> : (
                      <IconButton label={`Download ${node.name}`} size="sm" tabIndex={-1} disabled={busy === node.path} onClick={(e) => { e.stopPropagation(); void download(node); }} className="justify-self-end text-[var(--ds-muted)] hover:text-[var(--ds-ink)]"><Icon name="download" className="size-4" /></IconButton>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className={cn('m-0 px-2 py-10 text-center', WIDGET_LABEL)}>No file here has “{query.trim()}” in its name. Try a shorter part of it.</p>
          )}
          {doc.leftOut || doc.hidden ? (
            <p className={cn('m-0 px-2 pt-4', WIDGET_CAPTION)}>
              {[
                doc.leftOut ? `${many(doc.leftOut, 'file')} ${doc.leftOut === 1 ? 'is' : 'are'} not listed because ${doc.leftOut === 1 ? 'its name points' : 'their names point'} outside of the zip.` : '',
                doc.hidden ? `${many(doc.hidden, 'file')} a computer keeps for itself ${doc.hidden === 1 ? 'is' : 'are'} not listed.` : ''
              ].filter(Boolean).join(' ')}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
};
