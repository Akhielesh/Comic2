// A web page inside a chat answer. The model writes the page as one ```html block, and changes a page it wrote
// earlier with one ```html-edit block of SEARCH / REPLACE pairs. The server turns an edit into the whole new page
// before the answer is saved, so a saved answer always holds a page that can be opened, changed again and downloaded.
//
// Text in, text out: no DOM and no imports, so the server and the browser read an answer the same way.

/** The fence language of a change to a page. */
export const PAGE_EDIT_LANG = 'html-edit';

const PAGE_START = /^\s*(?:<!--(?:(?!-->)[\s\S])*-->\s*)*(?:<!doctype\s+html|<html[\s>])/i;

/** The code is a page of its own (not a snippet of HTML). */
export const isWebPage = (code: string): boolean => PAGE_START.test(code || '');

/** The page was written to its end; only comments may follow it. */
export const isWholePage = (html: string): boolean => {
  let page = (html || '').trimEnd();
  while (page.endsWith('-->')) {
    const comment = page.lastIndexOf('<!--');
    if (comment < 0) return false;
    page = page.slice(0, comment).trimEnd();
  }
  return page.slice(-7).toLowerCase() === '</html>';
};

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };

/** The page's own title, or ''. */
export const webPageTitle = (html: string): string => {
  const page = html || '';
  const tag = page.search(/<title[\s>]/i);
  const from = tag < 0 ? 0 : page.indexOf('>', tag) + 1;
  if (!from) return '';
  const rest = page.slice(from, from + 2_000);
  const end = rest.search(/<\/title/i);
  return rest.slice(0, Math.max(0, end)).replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (e) => ENTITIES[e]).replace(/\s+/g, ' ').trim().slice(0, 120);
};

export interface PageScript {
  module: boolean;
  /** The address it is loaded from; '' when its code stands in the page. */
  src: string;
  code: string;
  /** False when no </script> follows: a browser then runs none of it. */
  closed: boolean;
}

const attribute = (tag: string, name: string): string =>
  new RegExp(`(?:^|[\\s"'/])${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>"']+))`, 'i').exec(tag)?.slice(1).find((v) => v !== undefined)?.trim() ?? '';

/** The scripts a browser would run, in order: not those in a comment or a text field, and no data or templates. */
export const pageScripts = (html: string): PageScript[] => {
  const page = html || '';
  const out: PageScript[] = [];
  const next = /<!--|<(script|style|textarea|title)(?=[\s/>])/gi;
  const tagEnd = /[^>"']*(?:(?:"[^"]*"|'[^']*')[^>"']*)*>/y;
  for (let m = next.exec(page); m; m = next.exec(page)) {
    if (!m[1]) {
      const end = page.indexOf('-->', m.index + 2);
      if (end < 0) break;
      next.lastIndex = end + 3;
      continue;
    }
    tagEnd.lastIndex = next.lastIndex;
    const tag = tagEnd.exec(page)?.[0];
    if (!tag) break;
    const close = new RegExp(`</${m[1]}(?=[\\s/>])`, 'gi');
    close.lastIndex = tagEnd.lastIndex;
    const end = close.exec(page)?.index ?? -1;
    const type = attribute(tag, 'type').toLowerCase();
    if (m[1].toLowerCase() === 'script' && /^(?:|module|(?:text|application)\/javascript)$/.test(type)) {
      out.push({ module: type === 'module', src: attribute(tag, 'src'), code: page.slice(tagEnd.lastIndex, end < 0 ? undefined : end), closed: end >= 0 });
    }
    if (end < 0) break;
    next.lastIndex = close.lastIndex;
  }
  return out;
};

export interface Fence {
  lang: string;
  code: string;
  /** Where the block starts and ends in the text, its fence lines included. */
  start: number;
  end: number;
  /** False when the text stops before the closing fence. */
  closed: boolean;
}

/** Every fenced block of a Markdown text, in order. A block the text never closes runs to its end. */
export const fencesIn = (text: string): Fence[] => {
  const out: Fence[] = [];
  let open: { mark: string; lang: string; start: number; codeStart: number } | null = null;
  let at = 0;
  const add = (f: Fence): void => void out.push({ ...f, code: f.code.replace(/\r\n/g, '\n') });
  for (const line of (text || '').split('\n')) {
    const next = at + line.length + 1;
    const mark = /^ {0,3}(`{3,}|~{3,})([^]*)$/.exec(line.replace(/\r$/, ''));
    // "```js```" is code inside a line, not the start of a block.
    if (!open && mark && !(mark[1][0] === '`' && mark[2].includes('`'))) {
      open = { mark: mark[1], lang: mark[2].trim().split(/\s+/)[0].toLowerCase(), start: at, codeStart: next };
    } else if (open && mark && mark[1][0] === open.mark[0] && mark[1].length >= open.mark.length && !mark[2].trim()) {
      add({ lang: open.lang, code: text.slice(open.codeStart, at).replace(/\r?\n$/, ''), start: open.start, end: at + line.length, closed: true });
      open = null;
    }
    at = next;
  }
  if (open) add({ lang: open.lang, code: text.slice(open.codeStart), start: open.start, end: text.length, closed: false });
  return out;
};

/** The block is a page. */
export const isPageFence = (f: Fence): boolean => f.lang !== PAGE_EDIT_LANG && isWebPage(f.code);

/** The block is a change to a page, also when the model wrote only "html" on its fence. */
const isEditFence = (f: Fence): boolean => f.lang === PAGE_EDIT_LANG || (f.lang === 'html' && /^\s*<{5,9}\s*SEARCH\b/.test(f.code));

/** The last page in the text, or null. */
export const lastPageIn = (text: string): Fence | null => fencesIn(text).filter(isPageFence).at(-1) ?? null;

/** The text with one block replaced. */
export const replaceFence = (text: string, fence: Pick<Fence, 'start' | 'end'>, by: string): string =>
  `${text.slice(0, fence.start)}${by}${text.slice(fence.end)}`;

/** The text with what `by` gives in the place of each block; null leaves a block as it is. */
export const replaceFences = (text: string, by: (fence: Fence) => string | null): string => {
  let out = '';
  let at = 0;
  for (const f of fencesIn(text)) {
    const put = by(f);
    if (put === null) continue;
    out += text.slice(at, f.start) + put;
    at = f.end;
  }
  return out + (text || '').slice(at);
};

/** The page as a block of an answer. A page may hold lines of ``` itself (a notes app): the fence is longer than those. */
export const asPageBlock = (html: string): string => {
  const inside = [...html.matchAll(/^ {0,3}(`{3,})/gm)].reduce((n, run) => Math.max(n, run[1].length), 2);
  const fence = '`'.repeat(inside + 1);
  return `${fence}html\n${html.trim()}\n${fence}`;
};

/** The text with every page and page change named instead of spelled out: for summaries, titles and older history. */
export const withoutPages = (text: string): string =>
  replaceFences(text, (f) => {
    if (isEditFence(f)) return '[A change to the web page]';
    if (!isWebPage(f.code)) return null;
    const title = webPageTitle(f.code);
    return title ? `[Web page: ${title}]` : '[Web page]';
  });

// ── Changes ──────────────────────────────────────────────────────────────────

/** The text holds a change to a page. */
export const hasPageEdit = (text: string): boolean => fencesIn(text).some(isEditFence);

/** The text with the first change replaced by `by` and the others taken out. */
export const replaceEdits = (text: string, by: string): string => {
  const edits = fencesIn(text).filter(isEditFence);
  if (!edits.length) return text;
  const words = [...edits.map((f, i) => text.slice(i ? edits[i - 1].end : 0, f.start)), text.slice(edits[edits.length - 1].end)];
  return [words[0], by, ...words.slice(1)].map((part) => part.trim()).filter(Boolean).join('\n\n');
};

interface Pair {
  find: string;
  by: string;
}

/** The SEARCH / REPLACE pairs of a block; null when a marker line is left over, as in a block that was cut. */
const readPairs = (code: string): Pair[] | null => {
  const pairs: Pair[] = [];
  let find: string[] | null = null;
  let by: string[] | null = null;
  let last = '';
  for (const line of code.split('\n')) {
    if (/^\s*<{5,9}(?!<)/.test(line)) {
      if (find) return null;
      find = [];
    } else if (/^\s*={5,9}\s*$/.test(line)) {
      if (!find || by) return null;
      by = [];
    } else if (/^\s*>{5,9}(?!>)/.test(line)) {
      if (!find || !by) return null;
      pairs.push({ find: find.join('\n'), by: by.join('\n') });
      find = by = null;
    } else (by ?? find)?.push(line);
    if (line.trim()) last = line;
  }
  return find || /^\s*<+\s*$/.test(last) ? null : pairs;
};

/** The first two places where `part` stands in `whole`. It reads both once, whatever they hold (Knuth, Morris, Pratt). */
const placesOf = (whole: ArrayLike<number>, part: ArrayLike<number>): number[] => {
  const back = new Int32Array(part.length);
  for (let i = 1, k = 0; i < part.length; i++) {
    while (k && part[i] !== part[k]) k = back[k - 1];
    if (part[i] === part[k]) k++;
    back[i] = k;
  }
  const places: number[] = [];
  for (let i = 0, k = 0; i < whole.length && places.length < 2; i++) {
    while (k && whole[i] !== part[k]) k = back[k - 1];
    if (whole[i] === part[k]) k++;
    if (k < part.length) continue;
    places.push(i - k + 1);
    k = back[k - 1];
  }
  return places;
};

const letters = (text: string): Uint16Array => {
  const out = new Uint16Array(text.length);
  for (let i = 0; i < out.length; i++) out[i] = text.charCodeAt(i);
  return out;
};

/** One pair applied where its text stands exactly once; null when it is missing or stands in several places. */
const replaceOnce = (html: string, { find, by }: Pair): string | null => {
  if (!find.trim()) return null;
  const [at, again] = placesOf(letters(html), letters(find));
  if (at !== undefined) return again === undefined ? html.slice(0, at) + by + html.slice(at + find.length) : null;
  // The same lines with other indentation: models often lose it when they copy.
  const lines = html.split('\n');
  const wanted = find.trim().split('\n').map((l) => l.trim());
  const numbers = new Map(wanted.map((l, i) => [l, i]));
  const spots = placesOf(lines.map((l) => numbers.get(l.trim()) ?? -1), wanted.map((l) => numbers.get(l)!));
  return spots.length === 1 ? [...lines.slice(0, spots[0]), by, ...lines.slice(spots[0] + wanted.length)].join('\n') : null;
};

/** More places than this is a new page, not a change. It also bounds the work. */
const MAX_PAIRS = 60;

/**
 * The page with the pairs of every change in the text applied, or null when one of them cannot be read or does not
 * fit: a page is never half changed.
 */
export const editPage = (html: string, text: string): string | null => {
  const blocks = fencesIn(text).filter(isEditFence);
  // Some models send the whole page as the change.
  const whole = blocks.find((f) => isWebPage(f.code));
  if (whole) return isWholePage(whole.code) ? whole.code : null;
  const read = blocks.map((f) => readPairs(f.code));
  const pairs = read.flatMap((p) => p ?? []);
  if (!pairs.length || pairs.length > MAX_PAIRS || read.includes(null)) return null;
  let page: string | null = (html || '').replace(/\r\n/g, '\n');
  for (const pair of pairs) {
    page = replaceOnce(page, pair);
    if (page === null) return null;
  }
  return isWebPage(page) ? page : null;
};

// ── A page that was cut off ──────────────────────────────────────────────────

/** An answer that stopped inside its page, joined with the rest the model sent when it was asked to go on. */
export const joinPageRest = (partial: string, rest: string): string => {
  const cut = lastPageIn(partial);
  let more = (rest || '').replace(/\r\n/g, '\n');
  // The model started over: its new page takes the place of the cut one, with the fence that closes it.
  const again = cut && lastPageIn(more);
  if (again) return replaceFence(partial, cut, more.slice(again.start));
  if (cut && isWebPage(more)) return replaceFence(partial, cut, partial.slice(cut.start).split('\n', 1)[0] + '\n' + more);
  // The rest may come with a sentence and a new fence around it: only what is inside counts. A bare fence with no more
  // of the page after it is the one that closes the block.
  const opener = /^(?:[^<]{0,300}?\n)? {0,3}`{3,}(?!`)([^\n]*)\n/.exec(more);
  if (opener && (opener[1].trim() || /<\/html/i.test(more.slice(opener[0].length)))) more = more.slice(opener[0].length);
  // Words it repeated to find its place again.
  for (let k = Math.min(400, more.length, partial.length); k >= 12; k--) {
    if (partial.endsWith(more.slice(0, k))) return partial + more.slice(k);
  }
  return partial + more;
};
