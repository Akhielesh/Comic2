// A book's own title, author, language and cover, read from an EPUB on disk.
import path from 'node:path';
import { readZipEntry, type ZipEntry } from './zipFile.js';

export interface BookFacts {
  title?: string;
  author?: string;
  language?: string;
  cover?: Buffer;
}

const MAX_TEXT = 2 * 1024 * 1024;
/** How much of a book's own description is looked at: its title, authors and cover stand near the start. */
const LOOKED_AT = 512 * 1024;
/** More people than this never stand on a cover. */
const MAX_NAMES = 50;
const MAX_COVER = 12 * 1024 * 1024;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const unescapeXml = (s: string): string =>
  s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? whole;
    const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
const attribute = (tag: string, name: string): string | null => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag);
  return m ? unescapeXml(m[1] ?? m[2] ?? '') : null;
};
// A tag is read up to the next "<", never past it, so a file that never closes one cannot make this slow.
const TAG = (name: string): RegExp => new RegExp(`<(?:opf:|dc:)?${name}\\b[^<>]*>`, 'gi');
/** What stands in each `tag`, as plain words. */
const words = (xml: string, tag: string): string[] =>
  [...xml.matchAll(TAG(tag))].slice(0, MAX_NAMES).flatMap(({ 0: opening, index }) => {
    const from = index + opening.length;
    const inside = xml.slice(from, from + 4000);
    const end = inside.search(new RegExp(`</(?:opf:|dc:)?${tag}\\s*>`, 'i'));
    if (end < 0) return [];
    const said = unescapeXml(inside.slice(0, end).replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^<>]+>/g, '')).replace(/\s+/g, ' ').trim();
    return said ? [said] : [];
  });

export const epubFacts = async (file: string, entries: ReadonlyMap<string, ZipEntry>): Promise<BookFacts> => {
  const container = (await readZipEntry(file, entries.get('META-INF/container.xml'), MAX_TEXT))?.toString('utf8');
  const root = container && TAG('rootfile').exec(container.slice(0, LOOKED_AT))?.[0];
  const opfPath = root && attribute(root, 'full-path');
  const opf = opfPath && (await readZipEntry(file, entries.get(opfPath), MAX_TEXT))?.toString('utf8').slice(0, LOOKED_AT);
  if (!opf || !opfPath) return {};

  const items = (opf.match(TAG('item')) ?? []).map((tag) => ({
    id: attribute(tag, 'id'),
    href: attribute(tag, 'href'),
    type: attribute(tag, 'media-type') ?? '',
    properties: attribute(tag, 'properties') ?? ''
  }));
  const named = (opf.match(TAG('meta')) ?? []).find((tag) => attribute(tag, 'name') === 'cover');
  const coverId = named && attribute(named, 'content');
  const picture =
    items.find((i) => /\bcover-image\b/.test(i.properties)) ??
    items.find((i) => i.type.startsWith('image/') && coverId && (i.id === coverId || i.href === coverId)) ??
    items.find((i) => i.type.startsWith('image/') && /cover/i.test(`${i.id} ${i.href}`));
  let cover: Buffer | null = null;
  if (picture?.href && picture.type !== 'image/svg+xml') {
    const href = picture.href.split('#')[0];
    let decoded = href;
    try {
      decoded = decodeURIComponent(href);
    } catch {
      /* a stray percent sign: the name as it is written */
    }
    const folder = path.posix.dirname(opfPath);
    cover = await readZipEntry(file, entries.get(path.posix.join(folder, decoded)) ?? entries.get(path.posix.join(folder, href)), MAX_COVER);
  }
  const authors = words(opf, 'creator');
  return {
    title: words(opf, 'title')[0],
    author: authors.length ? authors.slice(0, 3).join(', ') + (authors.length > 3 ? ' and others' : '') : undefined,
    language: words(opf, 'language')[0],
    ...(cover ? { cover } : {})
  };
};
