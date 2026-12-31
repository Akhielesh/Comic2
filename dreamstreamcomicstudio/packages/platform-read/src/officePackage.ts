// What the Office formats have in common: parts that point at each other through relations, and large parts read one
// piece at a time instead of as one tree.
import type { ReadCaps } from './caps.js';
import { childrenOf, xmlReader, xmlTree, type XmlNode } from './xml.js';
import type { Zip } from './zip.js';

export interface Relation {
  type: string;
  /** A part's name inside the package, or the address as written when it is outside. */
  target: string;
  outside: boolean;
}

/** "word/document.xml" and "media/image1.png" make "word/media/image1.png". */
export const partFrom = (base: string, target: string): string => {
  const path = target.startsWith('/') ? [] : base.split('/').slice(0, -1);
  for (const step of target.split('/')) {
    if (step === '..') path.pop();
    else if (step && step !== '.') path.push(step);
  }
  return path.join('/');
};

export const relationsOf = (zip: Zip, part: string, caps: ReadCaps): Map<string, Relation> => {
  const at = part.lastIndexOf('/') + 1;
  const name = `${part.slice(0, at)}_rels/${part.slice(at)}.rels`;
  const out = new Map<string, Relation>();
  if (!zip.has(name)) return out;
  for (const r of childrenOf(xmlTree(zip.text(name), { caps }), 'Relationship')) {
    const { Id, Type = '', Target = '', TargetMode } = r.attrs;
    if (!Id) continue;
    const outside = TargetMode === 'External';
    out.set(Id, { type: Type.slice(Type.lastIndexOf('/') + 1), target: outside ? Target : partFrom(part, Target), outside });
  }
  return out;
};

/**
 * The elements of a large part one after another, each as a small tree that is let go of when `on` returns. `through`:
 * elements that only hold others (the document, its body).
 */
export const eachPart = (zip: Zip, name: string, caps: ReadCaps, through: ReadonlySet<string>, on: (node: XmlNode) => void): void => {
  const open: XmlNode[] = [];
  const reader = xmlReader(
    {
      open(local, attrs, full) {
        if (!open.length && through.has(local)) return;
        const node: XmlNode = { name: local, full, attrs, children: [] };
        if (open.length) open[open.length - 1].children.push(node);
        open.push(node);
      },
      close() {
        const node = open.pop();
        if (node && !open.length) on(node);
      },
      text(words) {
        if (open.length) open[open.length - 1].children.push(words);
      }
    },
    { caps }
  );
  zip.pieces(name, (words, last) => {
    reader.write(words);
    if (last) reader.end();
  });
};

/** A title or an author worth showing: not the name of the program or of its first template. */
export const cleanTitle = (raw: string | undefined): string | undefined => {
  const title = raw?.replace(/\s+/g, ' ').trim();
  return title && title.length <= 400 && !/^(?:microsoft word\b.*|word document|document\d*|untitled(?: document)?|title|normal\.dotm?)$/i.test(title) ? title : undefined;
};
export const cleanAuthor = (raw: string | undefined): string | undefined => {
  const name = raw?.replace(/\s+/g, ' ').trim();
  return name && name.length <= 300 && !/^(?:python-docx|docx|user|admin|administrator|author|owner|unknown|microsoft office user|un-named|apache poi)$/i.test(name) ? name : undefined;
};
