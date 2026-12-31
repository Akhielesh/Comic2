// When no data source may be used for a question, the owner's own page is found and read. The answer says which page it
// was, or that none could be read; nothing is filled in from memory. Search and reading keep their own limits.

import { currentAccountId } from '../../lib/accountContext.js';
import { copyWords } from '../../../../shared/citations.js';
import { hostOf } from './http.js';
import { isFetchableUrl, readArticle } from './readArticle.js';
import { blocksAsText } from './readNotes.js';
import { webSearch } from './search.js';
import { notAnswered, type NoAnswer } from './sourceAnswers.js';
import type { ToolExecResult } from './types.js';

export interface OfficialAsk {
  /** What to search for: "Caltrain departures San Jose timetable". */
  query: string;
  /** Hosts whose pages are the owner's own. With none, the first result that can be read is used and named. */
  hosts?: readonly string[];
  /** Why the data is not read directly, one sentence for the model. */
  why: string;
  ask: NoAnswer;
}

const READ_MS = 7_000;
const ownPage = (url: string, hosts: readonly string[]): boolean => hosts.some((h) => hostOf(url) === h || hostOf(url).endsWith(`.${h}`));

/** Find the owner's page, read it and hand its words over with the address. */
export const readOfficial = async ({ query, hosts = [], why, ask }: OfficialAsk, signal?: AbortSignal): Promise<ToolExecResult> => {
  let found: Awaited<ReturnType<typeof webSearch>>;
  try {
    found = await webSearch(query, signal, 8);
    if (found.status === 'error' && !found.results.length) throw new Error('no search service answered');
  } catch (err) {
    return notAnswered({ ...ask, source: 'The web search' }, err, signal);
  }
  const pages = found.results.filter((r) => isFetchableUrl(r.url));
  const own = pages.filter((r) => ownPage(r.url, hosts));
  const order = [...own, ...(hosts.length ? pages.filter((r) => !own.includes(r)) : pages)].slice(0, 3);
  const until = Date.now() + READ_MS;
  for (const page of order.slice(0, 2)) {
    const left = until - Date.now();
    if (left < 1_500) break;
    try {
      const stop = AbortSignal.timeout(left);
      const read = await readArticle(page.url, signal ? AbortSignal.any([signal, stop]) : stop, { allowJina: Boolean(currentAccountId()) });
      if (!read.ok || !read.blocks.length) continue;
      const text = blocksAsText(read.blocks).slice(0, 5000);
      const url = read.resolvedUrl || page.url;
      const official = ownPage(url, hosts);
      return {
        content:
          `${why} So ${official ? `the official page on ${hostOf(url)}` : `this page on ${hostOf(url)} (not the official one)`} was read just now. Answer only from it, name it, and say what it does not state. A timetable or score on a page can be older than now.\n\n# ${read.title || page.title}\nSource: ${url}\n\n${text}`,
        citations: [
          { url, title: read.title || page.title || hostOf(url), text, readAt: new Date().toISOString() },
          ...order.filter((p) => p !== page).map((p) => ({ url: p.url, title: p.title }))
        ],
        summary: `Read ${hostOf(url)}`
      };
    } catch (err) {
      if (signal?.aborted) throw err;
      // The next result may open.
    }
  }
  if (!order.length) {
    return {
      content: `${why} A web search found no page for it either. Say so in one line and ask for the exact name.`,
      failure: 'empty',
      nextStep: { title: ask.title, reason: 'No page was found for it.', routes: [{ kind: 'compose', label: 'Say it another way', text: `${ask.title}: ` }] }
    };
  }
  const readAt = new Date().toISOString();
  return {
    content:
      `${why} These pages were found, but none could be opened to read. Give the most useful link, say what the short text of a result states and that you did not open the page, and do not add facts from memory.\n\n` +
      order.map((r) => `${r.title}\nURL: ${r.url}\n${r.snippet}`).join('\n\n'),
    citations: order.map((r) => {
      const snippet = copyWords(r.snippet);
      return { url: r.url, title: r.title, ...(snippet ? { snippet, readAt } : {}) };
    }),
    summary: `Found ${order.length} page${order.length === 1 ? '' : 's'}, none could be opened`
  };
};
