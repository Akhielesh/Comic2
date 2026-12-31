// The files of a zip as folders and files, in the order a person looks for them. Pure: the rows on the screen are worked
// out here (ZipView.tsx draws them).
import type { ZipListing } from '../../../services/reader/parsers';

const NOT_KNOWN = new Date(1980, 0, 2).getTime();

export type ZipSort = 'name' | 'size' | 'changed';

export interface ZipNode {
  /** Its whole path; '' for the zip itself. */
  path: string;
  name: string;
  folder: boolean;
  /** Of a folder: of everything in it. */
  size: number;
  changed?: number;
  locked?: boolean;
  /** Files in it, at any depth. */
  files: number;
  children: ZipNode[];
}

export interface ZipRow {
  node: ZipNode;
  depth: number;
  open: boolean;
  /** Its place among its brothers, for a voice. */
  index: number;
  of: number;
}

/** What a computer adds for itself and nobody packed on purpose. */
const HELPERS = /^__MACOSX\/|(?:^|\/)(?:\.DS_Store|Thumbs\.db|desktop\.ini|\._[^/]*)$/i;
/** Signs that turn the order of letters around: a name could use them to look like another kind of file. */
const TURNING = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
/** A zip with no more files than this is shown with every folder open. */
const ALL_OPEN = 60;

const node = (path: string, folder: boolean): ZipNode => ({ path, name: (path.slice(path.lastIndexOf('/') + 1) || path).replace(TURNING, ''), folder, size: 0, files: 0, children: [] });

export const zipTree = (listing: ZipListing): { root: ZipNode; hidden: number } => {
  const root = node('', true);
  const folders = new Map<string, ZipNode>([['', root]]);
  let hidden = 0;
  const folderOf = (path: string): ZipNode => {
    const known = folders.get(path);
    if (known) return known;
    const made = node(path, true);
    folders.set(path, made);
    folderOf(path.slice(0, Math.max(0, path.lastIndexOf('/')))).children.push(made);
    return made;
  };
  for (const file of listing.files) {
    if (HELPERS.test(file.path)) {
      hidden += 1;
      continue;
    }
    const at = folderOf(file.path.slice(0, Math.max(0, file.path.lastIndexOf('/'))));
    // The first day a zip can write down stands in many of them for "not known".
    const { changed } = file;
    at.children.push({ ...node(file.path, false), size: file.size, files: 1, ...(changed === undefined || changed < NOT_KNOWN ? {} : { changed }), ...(file.locked ? { locked: true } : {}) });
  }
  // No deeper than names are long (1,000 letters), so this cannot run out of room.
  const count = (n: ZipNode): void => {
    if (!n.folder) return;
    for (const child of n.children) {
      count(child);
      n.size += child.size;
      n.files += child.files;
      if (child.changed !== undefined && child.changed > (n.changed ?? -Infinity)) n.changed = child.changed;
    }
  };
  count(root);
  return { root, hidden };
};

/** The folders that stand open at first: all of a small zip, else the way down to where there is a choice. */
export const openAtFirst = (root: ZipNode): Set<string> => {
  const open = new Set<string>();
  const all = root.files <= ALL_OPEN;
  const go = (n: ZipNode): void => {
    const folders = n.children.filter((c) => c.folder);
    for (const f of folders) {
      if (!all && n.children.length > 1) continue;
      open.add(f.path);
      go(f);
    }
  };
  go(root);
  return open;
};

const names = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const inOrder = (nodes: readonly ZipNode[], sort: ZipSort): ZipNode[] =>
  [...nodes].sort((a, b) => {
    if (sort === 'name' && a.folder !== b.folder) return a.folder ? -1 : 1;
    const by = sort === 'size' ? b.size - a.size : sort === 'changed' ? (b.changed ?? 0) - (a.changed ?? 0) : 0;
    return by || names.compare(a.name, b.name);
  });

export const fold = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** What is on the screen. While something is looked for: only what fits, with the folders it is in. */
export const zipRows = (root: ZipNode, open: ReadonlySet<string>, sort: ZipSort, query = ''): { rows: ZipRow[]; found: number } => {
  const wanted = fold(query.trim());
  const rows: ZipRow[] = [];
  let found = 0;
  const go = (n: ZipNode, depth: number, inside: boolean): void => {
    const shown = inOrder(n.children, sort).filter((c) => !wanted || inside || fits(c, wanted));
    shown.forEach((child, i) => {
      const self = Boolean(wanted) && fold(child.name).includes(wanted);
      if (self) found += 1;
      // A folder that was looked for shows what is in it when it is opened by hand.
      const isOpen = child.folder && (wanted && !self ? !inside || open.has(child.path) : open.has(child.path));
      rows.push({ node: child, depth, open: isOpen, index: i + 1, of: shown.length });
      if (isOpen) go(child, depth + 1, inside || self);
    });
  };
  go(root, 0, false);
  return { rows, found };
};
const fits = (n: ZipNode, wanted: string): boolean => fold(n.name).includes(wanted) || n.children.some((c) => fits(c, wanted));
