// Whether an address leads to a file the reader opens, told from the address alone, before anything is asked of the site.
// Kept small: the links in an answer and its list of sources ask this for every address (components/chat/sourceText.ts).
import { freeFileFor } from '../../shared/library/licence';
import type { LicenceEvidence } from '../../shared/library/types';

/** Endings that are files on the web too. Not "html", "php" or "py": there they are pages. */
const FILES = /\.(pdf|epub|docx|docm|odt|rtf|pptx|ppsx|xlsx|xlsm|ods|csv|tsv|txt|md|markdown|json|jsonl|ndjson|zip|jpe?g|png|gif|webp|avif|svg|mp3|m4a|m4b|wav|ogg|oga|flac|mp4|m4v|mov|webm)$/i;
/** Where source files are kept with a page around each. */
const HUB = /^\/([^/]+\/[^/]+)\/blob\/(.+)$/;
const CODE = /\.(?:py|js|jsx|ts|tsx|c|h|cpp|cs|go|rs|java|kt|swift|rb|sh|sql|css|yaml|yml|toml|ipynb|r|jl|lua)$/i;

export interface FileLink {
  url: string;
  /** "tides.pdf" */
  name: string;
  /** "pdf" */
  ending: string;
  /** Where a site that gives it away says so. */
  page?: string;
  from?: string;
  licence?: LicenceEvidence;
}

const last = (path: string): string => {
  const part = path.split('/').filter(Boolean).at(-1) ?? '';
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
};

export const fileLink = (address: string): FileLink | null => {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol)) return null;
  const host = url.hostname.replace(/^www\./i, '').toLowerCase();
  if (host === 'github.com') {
    const at = HUB.exec(url.pathname);
    if (!at || !(FILES.test(at[2]) || CODE.test(at[2]))) return null;
    const name = last(at[2]);
    return { url: `https://raw.githubusercontent.com/${at[1]}/${at[2]}`, name, ending: name.split('.').at(-1)!.toLowerCase() };
  }
  // The page of a paper or a book on a site that gives its files away: the paper or the book itself.
  const free = freeFileFor(address);
  if (free) {
    const kind = /\.epub/i.test(free.url) ? 'epub' : /\.txt/i.test(free.url) ? 'txt' : /\/pdf\/|\.pdf$/i.test(free.url) ? 'pdf' : null;
    if (!kind) return null;
    const own = last(new URL(free.pageUrl).pathname).replace(/\.(?:pdf|epub)$/i, '');
    return { url: free.url, name: `${own || free.source.name}.${kind}`, ending: kind, page: free.pageUrl, from: free.source.name, licence: free.source.licence };
  }
  const ending = FILES.exec(url.pathname)?.[1];
  // "/wiki/File:Moon.jpg" and "/-/blob/main/notes.md" are pages about a file.
  if (!ending || /\/File(?::|%3a)|\/(?:blob|src)\//i.test(url.pathname)) return null;
  return { url: url.href, name: last(url.pathname), ending: ending.toLowerCase() };
};
