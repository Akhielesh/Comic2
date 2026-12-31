// "Build me a website", "make a snake game", in chat. The model writes one complete page into its answer and the app
// runs it there: it can be opened, played, changed by asking and downloaded (shared/websitePage.ts,
// components/chat/WebsiteCard). Why it is written into the answer and not made with a tool: docs/decisions/0011.
//
// This file reads the conversation: is a page asked for (buildIntent.ts), which page is meant, what of the history goes
// back to the model. What the model is told is in websiteGuidance.ts.

import type { ChatMessage } from '../providers/types.js';
import { lastSlidesIn } from '../../../../shared/slideDeck.js';
import { type Fence, fencesIn, isPageFence, isWholePage, lastPageIn, replaceFences, webPageTitle } from '../../../../shared/websitePage.js';
import { asksForAnother, asksToGoBack, isAppIntent, isWebsiteIntent, piecesOf } from './buildIntent.js';

export { isAppIntent, isWebsiteIntent, wantsOutsideScript } from './buildIntent.js';

/** A turn about a web page: a new one is asked for, or the chat already has one. */
export interface WebsiteTurn {
  mode: 'new' | 'edit';
  /** Something to play or use (a game, a calculator) instead of something to read. For a new one only. */
  app?: true;
  /** The page of the chat that the message is about, when the chat has one. */
  page?: string;
}

/** The longest message carrying a page that is read back from a chat's history: more than the parts of one page can hold
 *  (MAX_PAGE_PARTS). A page cut here would read as one that was never finished, and no change could go into it. */
export const MAX_PAGE_MESSAGE_CHARS = 200_000;

export const textOf = (m: ChatMessage | undefined): string =>
  typeof m?.content === 'string' ? m.content : Array.isArray(m?.content) ? m!.content.map((p) => ('text' in p ? p.text : '')).join(' ') : '';

// ── Which page is meant ──────────────────────────────────────────────────────

interface Made {
  /** The message that holds it. */
  at: number;
  html: string;
  title: string;
  /** What it was asked as ("a snake game"), and which page of the chat it is. Every version of a page keeps both. */
  asked: string;
  id: number;
}

/** Words that name no page: small words, and the parts and looks every page has. */
const NAMES_NOTHING = new Set(
  ('the and for with that this from into about like make made build create want need please can you your have has get give show put add more less very just now ' +
    'page pages website websites site web app apps game games html landing home homepage one two new another first last old version thing something ' +
    'header footer title text font button buttons menu nav background image images picture photo color colour colors colours section sections form link links ' +
    'red blue green yellow black white orange purple pink grey gray brown dark light big bigger small smaller start stop score level levels speed fast faster slow slower sound music play player ' +
    'add change fix update remove move look looks work works working simple cool nice good better best free online full complete complet interactive animated').split(' ')
);
const namesIn = (text: string): Set<string> =>
  new Set((text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).map((w) => w.replace(/(?<=\p{L}{3})s$/u, '')).filter((w) => !NAMES_NOTHING.has(w)));

/** The thing itself in a request, without what it should have: "add powerups" does not name "a snake game with powerups". */
const thingAsked = (said: string): string => piecesOf(said).find((p) => isAppIntent(p) || isWebsiteIntent(p)) ?? said;

/** The page a message is about: the one it names, the one before for "undo", otherwise the newest. */
const pageMeant = (said: string, made: Made[]): Made => {
  const newest = made[made.length - 1];
  const words = namesIn(said);
  const called = (p: Made): number => {
    const title = [...namesIn(p.title)];
    return title.length && title.every((w) => words.has(w)) ? 100 : [...new Set([...title, ...namesIn(p.asked)])].filter((w) => words.has(w)).length;
  };
  const named = made.reduce((best, p) => (called(p) >= called(best) ? p : best), made[0]);
  // A name says which page, never which version: "the snake" is still that game after it was called something else.
  const about = called(named) ? made.filter((p) => p.id === named.id).at(-1)! : newest;
  const back = asksToGoBack(said);
  if (!back || about.id !== newest.id) return about;
  const versions = made.filter((p) => p.id === newest.id);
  if (back === 'first') return versions.length > 1 ? versions[0] : made.filter((p) => !p.id).at(-1)!;
  return versions.at(-2) ?? made.at(-2) ?? newest;
};

/** A request long ago, as much of it as is read: it stands at the start of a message or, after something pasted, at its end. */
const brief = (text: string): string => (text.length > 600 ? `${text.slice(0, 300)}\n${text.slice(-300)}` : text);

/** The lines that make a page this one, not the frame every page has. */
const ownLines = (html: string): Set<string> =>
  new Set(html.split('\n').map((l) => l.trim()).filter((l) => l.length > 12 && !/^<(?:!doctype|html|head|meta|link|body)\b/i.test(l)));

/** The page a new one grew from: it still has most of its lines. "Make a stopwatch for the game" sounds like a page of its
 *  own, and the answer to it is the game with a stopwatch. */
const grewFrom = (html: string, made: Made[]): Made | undefined => {
  const now = ownLines(html);
  return [...made].reverse().find((p) => {
    const before = [...ownLines(p.html)];
    return before.filter((l) => now.has(l)).length > before.length / 2;
  });
};

/** Every page the chat made, oldest first. */
const pagesOf = (messages: ChatMessage[]): Made[] => {
  const made: Made[] = [];
  let said = '';
  messages.forEach((m, at) => {
    if (m.role === 'user') said = brief(textOf(m));
    if (m.role !== 'assistant') return;
    const pages = fencesIn(textOf(m)).filter(isPageFence);
    if (!pages.length) return;
    const changed = asksForAnother(said) ? grewFrom(pages[pages.length - 1].code, made) : made.length ? pageMeant(said, made) : undefined;
    const { asked, id } = changed ?? { asked: thingAsked(said), id: made.length };
    for (const { code } of pages) made.push({ at, html: code, title: webPageTitle(code), asked, id });
  });
  return made;
};

/** What this turn is, read from the conversation; null when no page is involved. */
export const websiteTurnOf = (messages: ChatMessage[]): WebsiteTurn | null => {
  const said = textOf(messages.at(-1));
  const app = isAppIntent(said);
  const fresh: WebsiteTurn = { mode: 'new', ...(app ? { app } : {}) };
  const made = pagesOf(messages);
  if (!made.length) return app || isWebsiteIntent(said) ? fresh : null;
  const page = pageMeant(said, made).html;
  return asksForAnother(said) ? { ...fresh, page } : { mode: 'edit', page };
};

// ── What of the history goes back to the model ───────────────────────────────

const holdsBuild = (text: string): boolean => Boolean(lastPageIn(text) || lastSlidesIn(text));

/** How long a history message may be: one that carries a page or a deck has to keep its end, or neither can be changed. */
export const messageCharLimit = (role: string, text: string, usual: number): number =>
  role === 'assistant' && text.length > usual && holdsBuild(text) ? MAX_PAGE_MESSAGE_CHARS : usual;

/** The last `max` messages. The newest page and the newest deck come along when they are older: "make it faster" is about them. */
export const withinHistory = (messages: ChatMessage[], max: number): ChatMessage[] => {
  const from = Math.max(0, messages.length - max);
  const newest = (has: (text: string) => unknown): number => {
    let i = messages.length - 1;
    while (i >= 0 && !(messages[i].role === 'assistant' && has(textOf(messages[i])))) i--;
    return i;
  };
  const older = from ? [...new Set([newest(lastPageIn), newest(lastSlidesIn)])].filter((i) => i >= 0 && i < from).sort((a, b) => a - b) : [];
  return [...older.map((i) => messages[i]), ...messages.slice(from)];
};

/** An answer with some of its blocks named instead of spelled out; each is thousands of tokens. */
const withBlocksNamed = (m: ChatMessage, isOne: (f: Fence) => boolean, nameOf: (f: Fence) => string): ChatMessage => {
  if (m.role !== 'assistant' || typeof m.content !== 'string') return m;
  const content = replaceFences(m.content, (f) => (isOne(f) ? nameOf(f) : null));
  return content === m.content ? m : { ...m, content };
};

/** Only the newest answer with a block of a kind goes back in full; the ones before it are named. */
export const withNewestOnly = (messages: ChatMessage[], isOne: (f: Fence) => boolean, nameOf: (f: Fence) => string): ChatMessage[] => {
  const newest = messages.map((m) => m.role === 'assistant' && fencesIn(textOf(m)).some(isOne)).lastIndexOf(true);
  return messages.map((m, i) => (i < newest ? withBlocksNamed(m, isOne, nameOf) : m));
};

/** Only the page the last message is about goes back in full, with its newest whole version when that one was cut off. */
export const withNewestPageOnly = (messages: ChatMessage[]): ChatMessage[] => {
  const made = pagesOf(messages);
  if (!made.length) return messages;
  const page = pageMeant(textOf(messages.at(-1)), made);
  const whole = isWholePage(page.html) ? page : made.filter((p) => p.id === page.id && isWholePage(p.html)).at(-1);
  const note = (at: number, f: Fence): string => {
    const title = webPageTitle(f.code);
    const name = title ? ` "${title}"` : '';
    if (made.find((p) => p.at === at)?.id !== page.id) return `[Another page of this chat${name}. Its code is left out here; it comes back when the user names it]`;
    return at < page.at ? `[An earlier version of the page${name}, replaced by a newer one]` : `[A later version of the page${name}, which the user turned back from]`;
  };
  return messages.map((m, i) => (i === page.at || i === whole?.at ? m : withBlocksNamed(m, isPageFence, (f) => note(i, f))));
};

/** The arguments of a tool call hold the code of a web page. */
export const holdsPage = (args: string): boolean => /<!doctype html|<html[\s>]|<\/script>|<canvas[\s>]/i.test(args || '');
