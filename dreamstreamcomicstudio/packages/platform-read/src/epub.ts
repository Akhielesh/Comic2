// A book (EPUB 2 and 3) as chapters in reading order. A book is a package of web pages: each is walked the way a kept
// page is (html.ts), its links are settled once all are read, and its contents come from the book's own list.
import { Budget, cleanLanguage, directionOf, joinCode, orEmpty, outlineOf, ownText, pagesText, PictureShelf, pictureLook, plainHeading } from './blocks.js';
import { READ_CAPS, type ReadCaps } from './caps.js';
import { ReadRefusal, type Block, type Chapter, type OutlineNode, type Pages, type ReadText } from './contract.js';
import { CssSheet } from './cssLook.js';
import { HTML_ENTITIES } from './entities.js';
import { htmlBlocks, leftWords, settleLinks, type HtmlHost } from './html.js';
import { htmlTree } from './htmlTree.js';
import { cleanAuthor, cleanTitle, partFrom } from './officePackage.js';
import { rebuildSvg } from './svgPicture.js';
import { childOf, childrenOf, findNode, textOf, xmlTree, type XmlNode } from './xml.js';
import { openZip, type Zip } from './zip.js';

const PROTECTED = 'This book is copy protected by the shop it came from, so it opens only in that shop\u2019s own app.';
/** Ways of making fonts unusable outside the book. They hide no words. */
const FONT_LOCKS = new Set(['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC']);

const NONE: XmlNode = { name: '', full: '', attrs: {}, children: [] };
const squeeze = (s: string): string => s.replace(/\s+/g, ' ').trim();
const everyNode = (node: XmlNode | undefined, name: string, out: XmlNode[] = []): XmlNode[] => {
  for (const child of childrenOf(node)) {
    if (child.name === name) out.push(child);
    everyNode(child, name, out);
  }
  return out;
};

interface Item {
  id: string;
  path: string;
  type: string;
  properties: string;
}
interface TocNode {
  title: string;
  depth: number;
  /** "chapter3.xhtml#s2", inside the package. */
  to: string;
}

class Book {
  private readonly zip: Zip;
  private readonly lower = new Map<string, string>();
  private readonly anchors = new Map<string, string>();
  private readonly shelf: PictureShelf;
  private readonly budget: Budget;
  private readonly pending: HtmlHost['pending'] = new Map();
  private readonly noted: HtmlHost['noted'] = [];
  private readonly notes: Pages['notes'] = {};
  private readonly left = new Map<string, number>();
  private readonly languages = new Map<string, number>();
  private readonly sheets = new Map<string, CssSheet>();
  private readonly pages = new Set<string>();
  private readonly moved = new Map<string, string>();

  constructor(
    bytes: Uint8Array,
    private readonly caps: ReadCaps,
    private readonly progress?: (done: number) => void
  ) {
    this.zip = openZip(bytes, caps);
    for (const name of this.zip.names) this.lower.set(name.toLowerCase(), name);
    this.shelf = new PictureShelf(caps);
    this.budget = new Budget(caps);
  }

  /** The file a book's own address means; many books get the capitals wrong. */
  private find(path: string): string | undefined {
    return this.zip.has(path) ? path : this.lower.get(path.toLowerCase());
  }
  private resolve(base: string, href: string): { path: string; name: string } | null {
    if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(href)) return null;
    const hash = href.indexOf('#');
    const plain = (s: string): string => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    };
    const file = plain((hash === -1 ? href : href.slice(0, hash)).split('?')[0]);
    const path = file ? this.find(partFrom(base, file)) : base;
    return path === undefined ? null : { path, name: hash === -1 ? '' : plain(href.slice(hash + 1)) };
  }

  private tree(path: string): XmlNode {
    return xmlTree(this.zip.text(path), { caps: this.caps, entities: HTML_ENTITIES, forgive: true });
  }
  /** A page: as strict as it says it is, or read as carelessly as it was written. */
  private page(path: string): XmlNode {
    const text = this.zip.text(path);
    try {
      return xmlTree(text, { caps: this.caps, entities: HTML_ENTITIES });
    } catch (error) {
      if (error instanceof ReadRefusal && error.code !== 'damaged') throw error;
      return htmlTree(text, this.caps);
    }
  }

  private checkLocks(): void {
    if (this.zip.names.some((n) => /^META-INF\/(?:license\.lcpl|sinf\.xml)$/i.test(n))) throw new ReadRefusal('unsupported', PROTECTED);
    const list = this.find('META-INF/encryption.xml');
    if (!list) return;
    for (const data of everyNode(this.tree(list), 'EncryptedData')) {
      const how = childOf(data, 'EncryptionMethod')?.attrs.Algorithm ?? '';
      if (!FONT_LOCKS.has(how)) throw new ReadRefusal('unsupported', PROTECTED);
    }
  }

  private opfPath(): string {
    const container = this.find('META-INF/container.xml');
    const said = container && everyNode(this.tree(container), 'rootfile').map((r) => this.find(partFrom('', r.attrs['full-path'] ?? ''))).find(Boolean);
    const found = said || this.zip.names.find((n) => /\.opf$/i.test(n));
    if (!found) throw new ReadRefusal('damaged');
    return found;
  }

  private sheetFor(root: XmlNode, path: string): CssSheet {
    const linked: string[] = [];
    let own = '';
    const look = (node: XmlNode): void => {
      for (const child of childrenOf(node)) {
        if (child.name === 'link' && /\bstylesheet\b/i.test(child.attrs.rel ?? '') && !/\balternate\b/i.test(child.attrs.rel ?? '') && child.attrs.href) {
          const file = this.resolve(path, child.attrs.href)?.path;
          if (file) linked.push(file);
        } else if (child.name === 'style') own += `\n${textOf(child)}`;
        else if (child.name !== 'body') look(child);
      }
    };
    look(root);
    const key = linked.join('\n');
    const known = own ? undefined : this.sheets.get(key);
    if (known) return known;
    const sheet = new CssSheet();
    for (const file of linked) if (this.zip.has(file) && this.zip.size(file) < 2 * 1024 * 1024) sheet.add(this.zip.text(file));
    if (own) sheet.add(own);
    else this.sheets.set(key, sheet);
    return sheet;
  }

  /** A picture's key once it is on the shelf; drawings are built again from their shapes. */
  private picture(path: string): { key: string; bytes(): Uint8Array } {
    if (/\.svgz?$/i.test(path) && !this.shelf.has(path)) {
      try {
        const drawn = rebuildSvg(this.tree(path));
        if (drawn) this.shelf.put(path, new TextEncoder().encode(drawn.svg), { mime: 'image/svg+xml', width: drawn.width, height: drawn.height });
      } catch (error) {
        if (error instanceof ReadRefusal && error.code !== 'damaged') throw error;
      }
    }
    return { key: path, bytes: () => this.zip.bytes(path) };
  }

  read(): Pages {
    this.checkLocks();
    const opf = this.opfPath();
    const root = this.tree(opf);
    const meta = childOf(root, 'metadata');
    // Older books put the facts one level deeper.
    const facts = (name: string): XmlNode[] => everyNode(meta, name);
    const items = new Map<string, Item>();
    for (const item of childrenOf(childOf(root, 'manifest'), 'item')) {
      const at = item.attrs.href ? this.resolve(opf, item.attrs.href) : null;
      if (item.attrs.id && at) items.set(item.attrs.id, { id: item.attrs.id, path: at.path, type: (item.attrs['media-type'] ?? '').toLowerCase(), properties: item.attrs.properties ?? '' });
    }
    const spine = childOf(root, 'spine');
    const refs = childrenOf(spine, 'itemref').flatMap((ref) => {
      const item = items.get(ref.attrs.idref ?? '');
      return item ? [{ item, linear: (ref.attrs.linear ?? 'yes') !== 'no' }] : [];
    });
    const listed = refs.length ? refs : [...items.values()].filter((i) => /html/.test(i.type)).map((item) => ({ item, linear: true }));
    const order: Item[] = [];
    for (const wanted of [true, false]) for (const { item, linear } of listed) if (linear === wanted && !order.some((o) => o.path === item.path)) order.push(item);
    if (!order.length) throw new ReadRefusal('damaged');
    for (const item of order) this.pages.add(item.path);

    const byPath = new Map<string, number>();
    const chapters: Chapter[] = [];
    const headings: { title: string; level: number; block: string }[] = [];
    const empty: string[] = [];
    let missing = 0;
    order.forEach((item, i) => {
      this.progress?.(i / order.length);
      const prefix = `${i + 1}.`;
      let blocks: Block[] = [];
      if (/^image\//.test(item.type) && !/svg/.test(item.type)) {
        const look = this.zip.has(item.path) ? pictureLook(this.zip.bytes(item.path)) : null;
        if (look && this.shelf.add(item.path, () => this.zip.bytes(item.path))) blocks = [{ id: `${prefix}1`, as: 'picture', picture: item.path, ...(look.width && look.height ? { width: look.width, height: look.height } : {}) }];
      } else {
        let page: XmlNode;
        try {
          page = this.page(item.path);
        } catch (error) {
          // One chapter that cannot be taken out does not close the book, and it is said that it is missing.
          if (!(error instanceof ReadRefusal) || error.code !== 'damaged') throw error;
          missing += 1;
          blocks = [{ id: `${prefix}1`, as: 'missing', what: 'A part of this book is damaged and could not be read' }];
          chapters.push({ id: String(i + 1), title: '', blocks });
          this.anchors.set(`${item.path}#`, blocks[0].id);
          return;
        }
        const read = htmlBlocks(page, this.host(item.path, prefix, this.sheetFor(page, item.path)));
        blocks = joinCode(read.blocks, this.moved);
        headings.push(...read.headings);
      }
      while (blocks.length && /^(?:page|rule)$/.test(blocks[blocks.length - 1].as)) blocks.pop();
      while (blocks.length && blocks[0].as === 'page') blocks.shift();
      if (!blocks.length) {
        // An empty page: what leads to it leads to the next one.
        empty.push(item.path);
        return;
      }
      for (const path of [...empty.splice(0), item.path]) this.anchors.set(`${path}#`, blocks[0].id);
      byPath.set(item.path, chapters.length);
      chapters.push({ id: String(i + 1), title: '', blocks });
    });

    for (const [name, id] of this.anchors) if (this.moved.has(id)) this.anchors.set(name, this.moved.get(id) as string);
    if (missing && missing === chapters.length) throw new ReadRefusal('damaged');
    settleLinks(this.host('', '', new CssSheet()), chapters.flatMap((c) => c.blocks));

    const outline = this.contents(root, opf, items, headings, spine);
    const firstOf = new Map<string, OutlineNode>();
    for (const node of outline) {
      const chapter = node.block.split('.')[0];
      if (!firstOf.has(chapter)) firstOf.set(chapter, node);
    }
    const headingOf = new Map<string, string>();
    for (const h of headings) {
      const chapter = h.block.split('.')[0];
      if (!headingOf.has(chapter)) headingOf.set(chapter, squeeze(h.title));
    }
    for (const chapter of chapters) {
      const node = firstOf.get(chapter.id);
      const index = chapter.blocks.findIndex((b) => b.id === node?.block);
      // A name from further down the page is that place's name, not the chapter's.
      chapter.title = (node && index >= 0 && index < 4 ? node.title : undefined) ?? headingOf.get(chapter.id) ?? node?.title ?? '';
    }

    this.nameHeadings(chapters, outline);

    const title = cleanTitle(facts('title').map((n) => squeeze(textOf(n))).find(Boolean));
    const people = facts('creator').filter((n) => !n.attrs.role || n.attrs.role === 'aut').map((n) => squeeze(textOf(n))).filter(Boolean);
    const author = cleanAuthor([...new Set(people)].slice(0, 4).join(', '));
    const spoken = [...this.languages].sort((a, b) => b[1] - a[1])[0]?.[0];
    const language = facts('language').map((n) => cleanLanguage(textOf(n))).find(Boolean) ?? spoken;
    const sample = chapters.flatMap((c) => c.blocks.slice(0, 40)).slice(0, 400).map(ownText).join(' ');
    const direction = directionOf(sample);
    const cover = this.cover(root, opf, items, chapters);
    if (everyNode(meta, 'meta').some((m) => m.attrs.property === 'rendition:layout' && squeeze(textOf(m)) === 'pre-paginated') || everyNode(meta, 'meta').some((m) => m.attrs.name === 'fixed-layout' && m.attrs.content === 'true')) this.left.set('the fixed layout of its pages', 1);
    const left = leftWords(new Map([...this.left].filter(([k]) => k !== 'the fixed layout of its pages')));
    if (this.left.has('the fixed layout of its pages')) left.unshift('the fixed layout of its pages');
    this.progress?.(1);
    return orEmpty({
      ...(title ? { title } : {}),
      ...(author ? { author } : {}),
      ...(language ? { language } : {}),
      ...(direction ? { direction } : {}),
      chapters,
      outline,
      notes: this.notes,
      pictures: this.shelf.pictures,
      ...(cover ? { cover } : {}),
      left
    });
  }

  /** Many books set a chapter's name as an ordinary paragraph in large letters: the contents say which ones these are. */
  private nameHeadings(chapters: readonly Chapter[], outline: readonly OutlineNode[]): void {
    const names = new Map(outline.map((o) => [o.block, o]));
    const plain = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    for (const chapter of chapters) {
      chapter.blocks.forEach((block, i) => {
        const node = names.get(block.id);
        if (!node) return;
        // "CHAPTER ONE" and the name under it are often two paragraphs, and the contents say both.
        for (let j = i, rest = plain(node.title); j < i + 3 && rest; j += 1) {
          const b = chapter.blocks[j];
          const words = b && 'runs' in b ? plain(ownText(b)) : '';
          if (!words || b.as !== 'text' || !rest.startsWith(words)) break;
          rest = rest.slice(words.length);
          plainHeading(b.runs);
          chapter.blocks[j] = { id: b.id, as: 'heading', level: Math.min(6, node.depth + 1 + (j - i)) as 1 | 2 | 3 | 4 | 5 | 6, runs: b.runs, ...(b.align ? { align: b.align } : {}), ...(b.direction ? { direction: b.direction } : {}) };
        }
      });
    }
  }

  private host(path: string, prefix: string, sheet: CssSheet): HtmlHost {
    return {
      budget: this.budget,
      shelf: this.shelf,
      prefix,
      page: path,
      anchors: this.anchors,
      pending: this.pending,
      noted: this.noted,
      notes: this.notes,
      picture: (src) => {
        if (/^(?:https?:)?\/\//i.test(src)) return 'web';
        const at = this.resolve(path, src);
        return at && this.zip.has(at.path) ? this.picture(at.path) : null;
      },
      inside: (href) => {
        const at = this.resolve(path, href);
        return at && this.pages.has(at.path) ? `${at.path}#${at.name}` : null;
      },
      sheet,
      book: true,
      left: this.left,
      languages: this.languages
    };
  }

  // ── Contents ────────────────────────────────────────────────────────────────────────────────────────────────────────

  private contents(opf: XmlNode, opfPath: string, items: ReadonlyMap<string, Item>, headings: readonly { title: string; level: number; block: string }[], spine: XmlNode | undefined): OutlineNode[] {
    const from = (nodes: TocNode[]): OutlineNode[] => {
      const out: OutlineNode[] = [];
      for (const { title, depth, to } of nodes) {
        const block = this.anchors.get(to) ?? this.anchors.get(`${to.slice(0, to.indexOf('#'))}#`);
        if (!title || !block) continue;
        const before = out[out.length - 1];
        out.push({ title: title.length > 300 ? `${title.slice(0, 299)}\u2026` : title, depth: Math.min(depth, before ? before.depth + 1 : 0), block });
      }
      return out;
    };
    let found: OutlineNode[] = [];
    try {
      const nav = [...items.values()].find((i) => /\bnav\b/.test(i.properties));
      if (nav && this.zip.has(nav.path)) found = from(this.navList(this.page(nav.path), nav.path));
      if (found.length < 2) {
        const ncx = items.get(spine?.attrs.toc ?? '') ?? [...items.values()].find((i) => i.type === 'application/x-dtbncx+xml' || /\.ncx$/i.test(i.path));
        const other = ncx && this.zip.has(ncx.path) ? from(this.ncxList(this.tree(ncx.path), ncx.path)) : [];
        if (other.length > found.length) found = other;
      }
    } catch (error) {
      if (error instanceof ReadRefusal && error.code !== 'damaged') throw error;
    }
    if (found.length < 2) {
      const guide = childrenOf(childOf(opf, 'guide'), 'reference').flatMap((r): TocNode[] => {
        const at = r.attrs.href ? this.resolve(opfPath, r.attrs.href) : null;
        return at && r.attrs.title ? [{ title: squeeze(r.attrs.title), depth: 0, to: `${at.path}#${at.name}` }] : [];
      });
      const own = outlineOf(headings);
      const other = own.length >= guide.length ? own : from(guide);
      if (other.length > found.length) found = other;
    }
    return found;
  }

  private navList(root: XmlNode, path: string): TocNode[] {
    const navs = everyNode({ ...NONE, children: [root] }, 'nav');
    const toc = navs.find((n) => /\btoc\b/.test(n.attrs['epub:type'] ?? n.attrs.type ?? '') || n.attrs.role === 'doc-toc') ?? navs[0];
    const out: TocNode[] = [];
    const list = (node: XmlNode | undefined, depth: number): void => {
      for (const li of childrenOf(node, 'li')) {
        const link = childrenOf(li).find((c) => c.name !== 'ol' && c.name !== 'ul');
        const a = link?.name === 'a' ? link : findNode(link, 'a');
        const at = a?.attrs.href ? this.resolve(path, a.attrs.href) : null;
        const title = squeeze(link ? textOf(link) || (link.attrs.title ?? '') : '');
        const inner = childrenOf(li).filter((c) => c.name === 'ol' || c.name === 'ul');
        if (at && title) out.push({ title, depth, to: `${at.path}#${at.name}` });
        else if (title && inner.length) {
          // A part that is only a name leads to the first thing in it.
          const first = findNode({ ...NONE, children: inner }, 'a')?.attrs.href;
          const place = first ? this.resolve(path, first) : null;
          if (place) out.push({ title, depth, to: `${place.path}#${place.name}` });
        }
        for (const ol of inner) list(ol, depth + 1);
      }
    };
    for (const ol of [...everyNode(toc, 'ol'), ...everyNode(toc, 'ul')].slice(0, 1)) list(ol, 0);
    return out;
  }

  private ncxList(root: XmlNode, path: string): TocNode[] {
    const out: TocNode[] = [];
    const walk = (node: XmlNode | undefined, depth: number): void => {
      for (const point of childrenOf(node, 'navPoint')) {
        const src = childOf(point, 'content')?.attrs.src;
        const at = src ? this.resolve(path, src) : null;
        const title = squeeze(textOf(childOf(point, 'navLabel')));
        if (at && title) out.push({ title, depth, to: `${at.path}#${at.name}` });
        walk(point, depth + (title ? 1 : 0));
      }
    };
    walk(childOf(root, 'navMap'), 0);
    return out;
  }

  private cover(opf: XmlNode, opfPath: string, items: ReadonlyMap<string, Item>, chapters: readonly Chapter[]): string | undefined {
    const all = [...items.values()];
    const named = everyNode(childOf(opf, 'metadata'), 'meta').find((m) => m.attrs.name === 'cover')?.attrs.content ?? '';
    const guide = childrenOf(childOf(opf, 'guide'), 'reference').find((r) => r.attrs.type === 'cover')?.attrs.href;
    const page = guide ? this.resolve(opfPath, guide)?.path : undefined;
    const candidates = [all.find((i) => /\bcover-image\b/.test(i.properties)), items.get(named), all.find((i) => i.path.endsWith(`/${named}`) && named), page ? all.find((i) => i.path === page) : undefined, all.find((i) => /^image\//.test(i.type) && /cover/i.test(i.path))];
    for (const item of candidates) {
      if (!item || !this.zip.has(item.path)) continue;
      if (/^image\//.test(item.type)) {
        const { key, bytes } = this.picture(item.path);
        if (this.shelf.add(key, bytes)) return key;
      } else {
        const chapter = chapters.find((c) => c.blocks[0]?.id === this.anchors.get(`${item.path}#`));
        const picture = chapter?.blocks.find((b) => b.as === 'picture');
        if (picture?.as === 'picture') return picture.picture;
      }
    }
    // A book that opens with one picture and nothing else opens with its cover.
    const first = chapters[0]?.blocks;
    return first?.length === 1 && first[0].as === 'picture' ? first[0].picture : undefined;
  }
}

/** A book (.epub) as blocks, a chapter for each part of it. */
export const readEpub = (bytes: Uint8Array, caps: ReadCaps = READ_CAPS, progress?: (done: number) => void): Pages => new Book(bytes, caps, progress).read();

export const epubText = (bytes: Uint8Array, caps: ReadCaps = READ_CAPS): ReadText => pagesText(readEpub(bytes, caps), caps);
