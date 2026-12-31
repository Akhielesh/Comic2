import type { EvidenceBoardArtifact, EvidenceFinding, EvidenceNotice } from '../../../../apiTypes';
import { KIND_NAMES, plural, SIDE_NAMES, TIER_NAMES, tierOf, type About, type Filter, type Moves, type Summary, unchecked, verdictLine } from '../../../../shared/evidence/strength';
import type { LinkSource } from '../../sourceText';
import { siteOf } from '../../sourceText';

// The small wordings of the evidence board. The sentences that weigh the evidence are in shared/evidence/strength.ts.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** "3 Nov 2025", "Nov 2025" or "2025": as much of the date as the page gives, and nothing made up. */
export const dateText = (date: string | undefined): string => {
  const [, y, m, d] = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?/.exec(date ?? '') ?? [];
  if (!y) return '';
  const month = MONTHS[Number(m) - 1];
  return [d && month ? String(Number(d)) : '', month ?? '', y].filter(Boolean).join(' ');
};

/** A paper is known by its journal, a page by its site. */
export const placeOf = (f: Pick<EvidenceFinding, 'journal' | 'url' | 'site'>): string => f.journal ?? siteOf({ url: f.url, site: f.site });

/** The panel prints a whole day, so it only gets one that is known: a paper dated "2025" is not from 1 January. */
export const wholeDay = (date: string | undefined): { publishedAt?: string } => (/^\d{4}-\d{2}-\d{2}/.test(date ?? '') ? { publishedAt: date } : {});

export const sourceOf = (f: EvidenceFinding): LinkSource => ({
  url: f.url,
  title: f.title,
  site: placeOf(f),
  snippet: f.quote,
  readAt: f.readAt,
  ...wholeDay(f.date),
  ...(f.abstract ? { credit: 'From the paper\u2019s own summary' } : {})
});

const kindWords = (f: EvidenceFinding): string => KIND_NAMES[f.kind].one;

/** One quote in one line, for the sentence at the top while its mark is pointed at. */
export const peekWords = (f: EvidenceFinding, about: About): string => {
  const tier = tierOf(f, about);
  return `${f.side ? `${SIDE_NAMES[f.side]}, ${tier ? TIER_NAMES[tier].toLowerCase() : 'withdrawn'}` : kindWords(f)}: ${placeOf(f)}, \u201c${f.quote}\u201d`;
};

export const NOTICE_WORDS: Record<EvidenceNotice['kind'], string> = {
  retracted: 'Withdrawn by its publisher',
  concern: 'Its publisher warned about it',
  corrected: 'Corrected by its publisher'
};

/** Who wrote or said it, and when. A date stays on one line. */
export const bylineOf = (f: EvidenceFinding): string => [f.who, (dateText(f.date) || 'date not given').replace(/ /g, '\u00a0')].filter(Boolean).join(', ');

const lower = (words: string): string => words.charAt(0).toLowerCase() + words.slice(1);
const andList = (words: readonly string[]): string => (words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);

export const isFiltered = (filter: Filter): boolean => filter.kinds.length > 0 || filter.least > 1;

/** The answer, and what it counts when someone narrowed it down. */
export const answerLine = (sum: Summary, filter: Filter): string => {
  const line = verdictLine(sum);
  if (!isFiltered(filter)) return line;
  const kinds = filter.kinds.length ? andList(filter.kinds.map((k) => KIND_NAMES[k].many.toLowerCase())) : 'sources';
  const strength = filter.least === 3 ? 'strong ' : filter.least === 2 ? 'strong or fair ' : '';
  return `Counting only ${strength}${kinds}: ${lower(line)}`;
};

/** "Read 14 pages" and what became of the ones that are not on the board. */
export const readWords = (d: Pick<EvidenceBoardArtifact, 'findings' | 'pages'>): { read: number; line: string } => {
  const nothing = d.pages.filter((p) => p.state === 'nothing').length;
  const unread = d.pages.length - nothing;
  const read = new Set([...d.findings.flatMap((f) => [f.url, ...(f.copies ?? []).map((c) => c.url)]), ...d.pages.filter((p) => p.state === 'nothing').map((p) => p.url)]).size;
  if (!d.findings.length && read) return { read, line: `Read ${plural(read, 'page')}, and ${read === 1 ? 'it says' : 'they say'} nothing on this.${unread ? ` ${unread} more could not be read.` : ''}` };
  const rest = [nothing ? `${nothing} ${nothing === 1 ? 'says' : 'say'} nothing on this` : '', unread ? `${unread} more could not be read` : ''].filter(Boolean);
  return { read, line: `Read ${plural(read, 'page')}${rest.length ? `. ${rest.join(', ')}` : ''}.` };
};

/** What to say about published fact checks when there are none to show. */
export const factCheckLine = (d: Pick<EvidenceBoardArtifact, 'checks'>): string =>
  ({
    read: 'No published fact check on this was found.',
    none: 'No published fact check on this was found.',
    missed: 'The list of published fact checks did not answer just now.',
    off: 'Published fact checks were not looked up here.',
    unkept: 'Published fact checks are not kept with a saved chat. Ask again to see them.'
  })[d.checks.factChecks] ?? 'This saved copy does not say whether published fact checks were looked up.';

/** Which papers were looked up for a withdrawal. Only what the register answered for is called checked. */
export const papersChecked = (d: Pick<EvidenceBoardArtifact, 'checks' | 'findings'>): 'all' | 'some' | 'none' => {
  const papers = d.findings.filter((f) => f.kind === 'study');
  const open = papers.filter(unchecked).length;
  return d.checks.notices !== 'ok' || !papers.length || open === papers.length ? 'none' : open ? 'some' : 'all';
};

export const personNote = (person: string): string => `This is what named sources say, not a finding about ${person}.`;

/** The other side when nothing stands on it. "We looked for it" is only said when both searches ran. */
export const emptySide = (side: 'for' | 'against', d: Pick<EvidenceBoardArtifact, 'checks'>, narrowed: boolean): string => {
  const what = side === 'for' ? 'that supports it' : 'that speaks against it';
  if (narrowed) return `Nothing ${what} in what you are counting.`;
  if (d.checks.web === 'ok') return `Nothing was found ${what}. We searched for it.`;
  return `Nothing was found ${what}${d.checks.web === 'part' ? ', but one search did not answer' : d.checks.web === 'missed' ? ', but the web search did not answer' : ''}.`;
};

/** How many quotes this person put somewhere, and whether they sorted them or changed what was sorted. */
export const changedWords = (d: Pick<EvidenceBoardArtifact, 'findings'>, moves: Moves): string => {
  const moved = d.findings.filter((f) => Object.hasOwn(moves, f.id));
  if (!moved.length) return '';
  return `You ${moved.every((f) => !f.side) ? 'sorted' : 'changed'} ${moved.length === 1 ? 'one quote' : `${moved.length} quotes`}`;
};
