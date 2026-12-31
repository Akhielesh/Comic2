// The books, papers and files an answer really found: what its tools returned, never an address a model wrote. A tool
// that finds a free download puts it on its card as `data.resources: LibraryResource[]` with the licence it was found
// under; a citation of a known free source (shared/library/licence.ts) counts by itself.
import { freeFileFor, settleResource } from '../../shared/library/licence';
import type { LibraryResource } from '../../shared/library/types';

export interface AnswerFinds {
  citations?: readonly { title?: string; url?: string }[];
  artifacts?: readonly { type?: string; data?: unknown }[];
}

const MAX_FINDS = 24;

const resourcesOn = (data: unknown): LibraryResource[] => {
  const list = data && typeof data === 'object' ? (data as { resources?: unknown }).resources : null;
  return Array.isArray(list) ? list.filter((r): r is LibraryResource => Boolean(r) && typeof r === 'object' && typeof r.url === 'string' && typeof r.title === 'string') : [];
};

/** Each file once, cards first (they know more), with its address resolved and its licence checked. */
export const findsOf = (answer: AnswerFinds): LibraryResource[] => {
  const out = new Map<string, LibraryResource>();
  const add = (r: LibraryResource) => {
    const settled = settleResource(r);
    if (settled && !out.has(settled.url) && out.size < MAX_FINDS) out.set(settled.url, settled);
  };
  for (const artifact of answer.artifacts ?? []) resourcesOn(artifact?.data).forEach(add);
  for (const c of answer.citations ?? []) {
    const free = c.url ? freeFileFor(c.url) : null;
    if (free && c.url) add({ url: c.url, title: c.title?.replace(/\s*[|·]\s*(?:arXiv|Project Gutenberg).*$/i, '').replace(/^\[\d{4}\.\d+\]\s*/, '').trim() || free.source.name });
  }
  return [...out.values()];
};
