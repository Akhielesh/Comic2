// May this file be kept? One answer for the browser and the server. A file from the web is kept only with evidence that
// it may be: it is in the public domain, its licence lets anyone copy it, or its publisher gives it away from its own
// site. Without that the library keeps the link. A person's own file never comes here: they had it already.
import type { LibraryResource, LicenceBasis, LicenceEvidence, LibraryShelf } from './types.js';
import { LIBRARY_TEXT_LIMITS } from './limits.js';
import { storable } from './plain.js';

const BASES: readonly LicenceBasis[] = ['public-domain', 'open-licence', 'publisher-free'];

/** The licences that let anyone copy a work, as they are written on a page or in a catalogue. */
const OPEN_WORDS =
  /\bcc[\s-]?(?:0|zero|by)(?:[\s-](?:nc|sa|nd))*\b|\bcreative commons\b|\bgnu (?:free documentation|general public) licen[cs]e\b|\bgfdl\b|\bopen government licen[cs]e\b|\bopen access\b|\bpublic domain\b|\bmit licen[cs]e\b|\bapache licen[cs]e\b|\bbsd\b/i;
const OPEN_ADDRESS = /^https:\/\/(?:www\.)?(?:creativecommons\.org\/(?:licenses|publicdomain)\/|gnu\.org\/licenses\/|opensource\.org\/licen[cs]es?\/|nationalarchives\.gov\.uk\/doc\/open-government-licence)/i;

/** The longest address the library keeps, counted as it is written out (a letter outside English takes six or nine places). */
const ADDRESS_MAX = 2048;
/** An https address with a real host, or null. */
export const httpsAddress = (v: unknown): URL | null => {
  if (typeof v !== 'string' || v.length > ADDRESS_MAX) return null;
  try {
    const url = new URL(v);
    if (url.protocol !== 'https:' || !url.hostname.includes('.') || url.username || url.password || url.href.length > ADDRESS_MAX) return null;
    return url;
  } catch {
    return null;
  }
};

const under = (host: string, domain: string): boolean => host === domain || host.endsWith(`.${domain}`);
/** The last two labels, or three where the second level is a shared one ("example.ac.uk"). */
const site = (host: string): string => {
  const parts = host.toLowerCase().split('.');
  const shared = parts.length > 2 && /^(?:ac|co|com|edu|gov|net|org)$/.test(parts[parts.length - 2]) && parts[parts.length - 1].length === 2;
  return parts.slice(shared ? -3 : -2).join('.');
};

export interface FreeSource {
  name: string;
  licence: LicenceEvidence;
  shelf: LibraryShelf;
}

/** Libraries and publishers that give their files away, by the site the file comes from. */
const FREE_SOURCES: readonly { domain: string; source: FreeSource }[] = [
  {
    domain: 'gutenberg.org',
    source: { name: 'Project Gutenberg', shelf: 'book', licence: { basis: 'public-domain', words: 'Public domain in the USA', url: 'https://www.gutenberg.org/policy/license.html', source: 'Project Gutenberg' } }
  },
  {
    domain: 'standardebooks.org',
    source: { name: 'Standard Ebooks', shelf: 'book', licence: { basis: 'public-domain', words: 'Public domain (CC0)', url: 'https://standardebooks.org/about', source: 'Standard Ebooks' } }
  },
  {
    domain: 'openstax.org',
    source: { name: 'OpenStax', shelf: 'book', licence: { basis: 'open-licence', words: 'Free textbook, Creative Commons', url: 'https://openstax.org/license', source: 'OpenStax' } }
  },
  {
    domain: 'arxiv.org',
    source: { name: 'arXiv', shelf: 'document', licence: { basis: 'publisher-free', words: 'Free to download from arXiv', url: 'https://info.arxiv.org/help/license/index.html', source: 'arXiv' } }
  },
  {
    domain: 'library.oapen.org',
    source: { name: 'OAPEN', shelf: 'book', licence: { basis: 'open-licence', words: 'Open access book', url: 'https://www.oapen.org/', source: 'OAPEN' } }
  }
];

/** Their names, as a list in a sentence: "A, B and C". */
export const FREE_SOURCE_NAMES = new Intl.ListFormat('en-GB', { type: 'conjunction' }).format(FREE_SOURCES.map((s) => s.source.name));

/** The free source an address belongs to, or null. */
export const freeSourceOf = (address: string): FreeSource | null => {
  const url = httpsAddress(address);
  return url ? (FREE_SOURCES.find((s) => under(url.hostname.toLowerCase(), s.domain))?.source ?? null) : null;
};

const ARXIV = /^\/(?:abs|pdf|html)\/((?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})(?:v\d+)?)(?:\.pdf)?\/?$/;

/**
 * The file and its page for an address on a free source: a paper's page on arXiv gives its PDF, a book's page on
 * Project Gutenberg its EPUB. Null when the address is neither a file nor a page known to have one.
 */
export const freeFileFor = (address: string): { url: string; pageUrl: string; source: FreeSource } | null => {
  const url = httpsAddress(address);
  const source = url && freeSourceOf(address);
  if (!url || !source) return null;
  const host = url.hostname.toLowerCase();
  if (under(host, 'arxiv.org')) {
    const id = ARXIV.exec(url.pathname)?.[1];
    return id ? { url: `https://arxiv.org/pdf/${id}`, pageUrl: `https://arxiv.org/abs/${id}`, source } : null;
  }
  if (under(host, 'gutenberg.org')) {
    const id = /^\/(?:ebooks|files|cache\/epub)\/(\d{1,7})(?:[./]|$)/.exec(url.pathname)?.[1];
    if (!id) return null;
    const isFile = /\.(?:epub|txt|html?)(?:[.\w-]*)$/i.test(url.pathname) && !/^\/ebooks\/\d+$/.test(url.pathname);
    return { url: isFile ? url.toString() : `https://www.gutenberg.org/ebooks/${id}.epub3.images`, pageUrl: `https://www.gutenberg.org/ebooks/${id}`, source };
  }
  return /\.(?:pdf|epub)$/i.test(url.pathname) ? { url: url.toString(), pageUrl: url.toString(), source } : null;
};

const clip = (v: unknown, max: number): string => (typeof v === 'string' ? storable(v.replace(/\s+/g, ' ').trim(), max).trim() : '');

/**
 * The evidence that the file at `fileUrl` may be kept, checked and tidied, or null when there is none worth the name.
 * A known free source speaks for itself. Otherwise the evidence must hold up: an open licence names one, and a
 * publisher's own free download comes from the publisher's own site (`url`, where the publisher says so).
 */
export const checkedLicence = (fileUrl: string, given: unknown): LicenceEvidence | null => {
  const file = httpsAddress(fileUrl);
  if (!file) return null;
  const known = freeSourceOf(fileUrl);
  if (known) return known.licence;
  if (!given || typeof given !== 'object') return null;
  const e = given as Partial<Record<keyof LicenceEvidence, unknown>>;
  const basis = BASES.find((b) => b === e.basis);
  const words = clip(e.words, LIBRARY_TEXT_LIMITS.licence);
  if (!basis || !words) return null;
  const url = httpsAddress(e.url);
  const source = clip(e.source, LIBRARY_TEXT_LIMITS.source);
  const out: LicenceEvidence = { basis, words, ...(url ? { url: url.toString() } : {}), ...(source ? { source } : {}) };
  if (basis === 'open-licence') return OPEN_WORDS.test(words) || (url && OPEN_ADDRESS.test(url.toString())) ? out : null;
  // Somebody has to be the one saying so, at an address a person can open.
  if (basis === 'public-domain') return url ? out : null;
  return url && site(url.hostname) === site(file.hostname) ? out : null;
};

/** A resource with its address resolved to the file and its licence checked; `licence` is absent when nothing supports keeping it. */
export const settleResource = (r: LibraryResource): LibraryResource | null => {
  const title = clip(r.title, LIBRARY_TEXT_LIMITS.title);
  if (!httpsAddress(r.url) || !title) return null;
  const free = freeFileFor(r.url);
  const url = free?.url ?? r.url;
  // A page on a free source that is not itself a file (a search, a home page) is a link like any other.
  const licence = free || !freeSourceOf(url) ? checkedLicence(url, r.licence) : null;
  const pageUrl = httpsAddress(r.pageUrl) ? r.pageUrl : free?.pageUrl;
  const shelf = r.shelf ?? free?.source.shelf;
  const { licence: _licence, pageUrl: _page, shelf: _shelf, ...rest } = r;
  return { ...rest, title, url, ...(pageUrl ? { pageUrl } : {}), ...(shelf ? { shelf } : {}), ...(licence ? { licence } : {}) };
};
