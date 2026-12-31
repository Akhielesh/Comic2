// How strong a set of findings is, and the plain sentences that say so. Pure sums, used by the server for the first
// answer and by the card when someone filters, moves or removes a finding, so both always say the same thing.
//
// Two rules matter more than the points: a paper that was withdrawn never counts, and pages that carry one story count
// once. The points only order things. No score and no percentage is ever shown: this is what was found, not all there is.

import type { EvidenceBoardArtifact, EvidenceFinding, EvidenceKind, EvidenceSide } from '../../apiTypes.js';
import { isLearned, isPolitics, voiceOf, WEIGHS } from './bodies.js';

export type About = EvidenceBoardArtifact['about'];
/** 3 strong, 2 fair, 1 weak. */
export type Tier = 1 | 2 | 3;
export type Lean = 'for' | 'against' | 'split' | 'unclear' | 'none';
export type Level = 'strong' | 'fair' | 'thin';

export const EVIDENCE_KINDS: readonly EvidenceKind[] = ['study', 'official', 'factcheck', 'news', 'reference', 'company', 'opinion', 'page'];
export const KIND_NAMES: Record<EvidenceKind, { one: string; many: string }> = {
  study: { one: 'Study', many: 'Studies' },
  official: { one: 'Official body', many: 'Official bodies' },
  factcheck: { one: 'Fact checker', many: 'Fact checkers' },
  news: { one: 'News report', many: 'News reports' },
  reference: { one: 'Reference work', many: 'Reference works' },
  company: { one: 'Company', many: 'Companies' },
  opinion: { one: 'Opinion', many: 'Opinions' },
  page: { one: 'Web page', many: 'Web pages' }
};
export const TIER_NAMES: Record<Tier, string> = { 3: 'Strong', 2: 'Fair', 1: 'Weak' };
export const SIDE_NAMES: Record<EvidenceSide, string> = { for: 'For', against: 'Against', unclear: 'Unclear' };

const SMALL = 100;
const LARGE = 1_000;

const siteOf = (f: Pick<EvidenceFinding, 'site' | 'url'>): string => (f.site || /^https?:\/\/([^/:?#]+)/i.exec(f.url ?? '')?.[1] || f.url || '').toLowerCase();
/** A university or a medical body explaining its subject. Its news pages announce its own work, and count as little as any other. */
const teaches = (f: EvidenceFinding): boolean => f.kind === 'reference' && isLearned(siteOf(f)) && !/^(?:https?:\/\/)?(?:news|today|blogs?|magazine)\.|\/(?:news(?:room|-releases)?|press(?:-releases)?|blogs?|stories|magazine)(?:\/|$)/i.test(f.url ?? '');

/** How much one finding can carry, by what kind it is. Null for a withdrawn paper, which carries nothing. */
export const tierOf = (f: EvidenceFinding, about: About): Tier | null => {
  if (f.notice?.kind === 'retracted') return null;
  const most: Tier = f.notice?.kind === 'concern' || f.preprint ? 1 : 3;
  const cap = (t: Tier): Tier => (t > most ? most : t);
  switch (f.kind) {
    case 'study': {
      const n = f.people?.count;
      if (f.design?.type === 'review') return cap(3);
      if (f.design?.type === 'trial') return cap(n !== undefined && n >= LARGE ? 3 : n !== undefined && n < SMALL ? 1 : 2);
      if (f.design?.type === 'cohort') return cap(n !== undefined && n < SMALL ? 1 : 2);
      if (f.design) return cap(1);
      return cap(f.doi ? 2 : 1);
    }
    case 'official':
      if (f.own) return 2;
      return about !== 'event' && !WEIGHS.test(siteOf(f)) ? 2 : 3;
    case 'reference':
      return about === 'science' && teaches(f) ? 2 : 1;
    case 'factcheck':
      return 2;
    case 'news':
      // A report of what happened is close to the event. A report of a study is not the study.
      return about === 'science' ? 1 : 2;
    default:
      return 1;
  }
};

const points = (f: EvidenceFinding, tier: Tier): number => (tier === 3 ? 4 : tier === 2 ? 2 : f.kind === 'opinion' || f.kind === 'company' || f.kind === 'page' ? 0.5 : 1);

const number = (n: number): string => n.toLocaleString('en-US');

/** Why it carries that much, in one line. Only what the page states about itself. */
export const tierWhy = (f: EvidenceFinding, about: About): string => {
  if (f.notice?.kind === 'retracted') return 'Withdrawn by its publisher, so it does not count.';
  if (f.notice?.kind === 'concern') return 'Its publisher has warned about it.';
  if (f.preprint) return 'Put online before other scientists reviewed it.';
  const people = f.people ? ` with ${number(f.people.count)} people` : '';
  switch (f.kind) {
    case 'study':
      switch (f.design?.type) {
        case 'review': return 'Weighs many studies together.';
        case 'trial': return f.people && f.people.count < SMALL ? `A small trial${people}.` : `A trial${people}.`;
        case 'cohort': return `Follows a group over time${f.people ? `, ${number(f.people.count)} people` : ''}.`;
        case 'survey': return `Asks people at one moment${f.people ? `, ${number(f.people.count)} of them` : ''}.`;
        case 'case': return 'Describes a few cases.';
        case 'animal': return 'Tested on animals, not on people.';
        case 'lab': return 'Tested in a lab, not on people.';
        case 'model': return 'Worked out with a computer model.';
        default: return f.people ? `A study${people}. It does not say which type.` : 'The page does not say what type of study.';
      }
    case 'official': return f.own ? 'An official body speaking about itself or its own government.' : tierOf(f, about) === 3 ? 'An official body on its own subject.' : 'An official page.';
    case 'factcheck': return 'A newsroom that checks claims, and shows its sources.';
    case 'news': return about === 'science' ? 'A report about the science, not the study itself.' : 'A newsroom reporting it.';
    case 'reference': return teaches(f) ? 'A university or a medical body explaining its subject.' : 'A summary of other sources.';
    case 'company': return 'A company with something to sell or defend.';
    case 'opinion': return isPolitics(siteOf(f)) ? 'A politician or a party, speaking for themselves.' : 'One writer\u2019s view.';
    default: return 'It is not clear who runs this page.';
  }
};

/** Who counts as one voice: a paper by itself, a government with all its offices, anything else by its site. */
export const originOf = (f: EvidenceFinding): string => (f.kind === 'study' ? (f.doi ?? f.url).toLowerCase() : voiceOf(siteOf(f)));

/** Studies nobody could look up: the page gives no number for them, or the register cannot be asked for it. */
export const unchecked = (f: EvidenceFinding): boolean => f.kind === 'study' && !f.notice && (!f.doi || f.doi.includes(','));

export interface SideSum {
  /** Separate origins, not pages. */
  origins: number;
  strong: number;
  fair: number;
  points: number;
  /** The best finding of each origin, strongest first. */
  lead: EvidenceFinding[];
}

export interface Summary {
  sides: Record<EvidenceSide, SideSum>;
  lean: Lean;
  level: Level;
  /** Strong, from separate sources, and nothing of weight on the other side. */
  settled: boolean;
  /** Nobody has sorted these yet. */
  unsorted: number;
  withdrawn: number;
}

const sumSide = (list: readonly EvidenceFinding[], about: About): SideSum => {
  const best = new Map<string, { f: EvidenceFinding; tier: Tier; pts: number }>();
  for (const f of list) {
    const tier = tierOf(f, about);
    if (!tier) continue;
    const pts = points(f, tier);
    const had = best.get(originOf(f));
    if (!had || pts > had.pts) best.set(originOf(f), { f, tier, pts });
  }
  const all = [...best.values()].sort((a, b) => b.pts - a.pts || (b.f.people?.count ?? 0) - (a.f.people?.count ?? 0) || (b.f.date ?? '').localeCompare(a.f.date ?? ''));
  return {
    origins: all.length,
    strong: all.filter((x) => x.tier === 3).length,
    fair: all.filter((x) => x.tier === 2).length,
    points: all.reduce((n, x) => n + x.pts, 0),
    lead: all.map((x) => x.f)
  };
};

export const summarize = (findings: readonly EvidenceFinding[], about: About): Summary => {
  const of = (side: EvidenceSide) => sumSide(findings.filter((f) => f.side === side), about);
  const sides = { for: of('for'), against: of('against'), unclear: of('unclear') };
  const [ahead, other]: ['for' | 'against', 'for' | 'against'] = sides.for.points >= sides.against.points ? ['for', 'against'] : ['against', 'for'];
  const a = sides[ahead];
  const b = sides[other];
  const lean: Lean =
    !a.origins ? (sides.unclear.origins ? 'unclear' : 'none')
    : a.points < 2 && sides.unclear.points > a.points ? 'unclear'
    : a.points >= 3 * b.points ? ahead
    : 'split';
  // Official pages alone do not settle a matter that somebody independent reports otherwise.
  const officialOnly = a.lead.every((f) => f.kind === 'official' || tierOf(f, about) === 1);
  const contested = b.lead.some((f) => f.kind !== 'opinion' && f.kind !== 'company' && f.kind !== 'page');
  const settled = lean === ahead && a.strong >= 2 && a.strong + a.fair >= 3 && b.strong + b.fair === 0 && !(officialOnly && contested);
  const level: Level = a.strong >= 2 ? 'strong' : a.strong + a.fair >= 2 ? 'fair' : 'thin';
  return {
    sides, lean, settled, level,
    unsorted: findings.filter((f) => !f.side).length,
    withdrawn: findings.filter((f) => f.notice?.kind === 'retracted').length
  };
};

// ------------------------------------------------------------------------------ words ---

/** The answer in one sentence. */
export const verdictLine = (s: Summary): string => {
  const { lean, level, settled, sides } = s;
  if (lean === 'none') return s.unsorted ? 'Not sorted yet. Read the quotes and put each on a side.' : 'Nothing usable was found on this.';
  if (lean === 'unclear') return 'Nothing found settles this.';
  if (lean === 'split') return 'The evidence found points both ways.';
  const backs = lean === 'for';
  if (settled) return backs ? 'The evidence found supports this, and nothing of weight stands against it.' : 'The evidence found is against this, and nothing of weight supports it.';
  const alone = sides[backs ? 'against' : 'for'].origins === 0;
  if (level === 'thin') return alone ? `What little was found ${backs ? 'supports' : 'is against'} this.` : `What was found leans ${backs ? 'towards' : 'against'} this, but it is thin.`;
  if (alone) return `Everything found ${backs ? 'supports' : 'is against'} this.`;
  return `Most of the evidence found ${backs ? 'supports' : 'is against'} this.`;
};

export const LEVEL_NAMES: Record<Level, string> = { strong: 'Strong', fair: 'Fair', thin: 'Thin' };

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const andList = (words: readonly string[]): string => (words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);

/** The kinds on one side by separate origin, the weightiest first. */
const kindsIn = (side: SideSum): { one: string; many: string; n: number }[] => {
  const reviews = side.lead.filter((f) => f.kind === 'study' && f.design?.type === 'review').length;
  return [
    { one: 'review of studies', many: 'reviews of studies', n: reviews },
    ...EVIDENCE_KINDS.map((k) => {
      const n = side.lead.filter((f) => f.kind === k).length;
      if (k === 'study') return { one: reviews ? 'other study' : 'study', many: reviews ? 'other studies' : 'studies', n: n - reviews };
      return { one: KIND_NAMES[k].one.toLowerCase(), many: KIND_NAMES[k].many.toLowerCase(), n };
    })
  ].filter((g) => g.n > 0);
};
/** "2 reviews of studies and 1 official body". */
const kindWords = (side: SideSum, most: number): string => andList(kindsIn(side).slice(0, most).map((g) => plural(g.n, g.one, g.many)));

/** How strong it is and what that rests on. */
export const strengthLine = (s: Summary): string => {
  if (s.lean === 'none') return s.withdrawn ? 'Only a withdrawn paper was found, and that does not count.' : '';
  if (s.lean === 'split') return `${kindWords(s.sides.for, 2)} for, ${kindWords(s.sides.against, 2)} against.`;
  const side = s.sides[s.lean];
  if (side.origins === 1) {
    const [{ one }] = kindsIn(side);
    return `It rests on one source, ${/^[aeio]/.test(one) ? 'an' : 'a'} ${one}.`;
  }
  const weighty = side.lead.some((f) => f.kind === 'study' || f.kind === 'official');
  if (!weighty) return `${side.origins} separate sources, none of them a study or an official body.`;
  // Not every one is named: then it says "among them", so that the numbers never seem to add up wrong.
  const named = kindsIn(side).slice(0, 3).reduce((n, g) => n + g.n, 0);
  return `${side.origins} separate sources${named < side.origins ? ', among them' : ':'} ${kindWords(side, 3)}.`;
};

/** What would change the answer, when the assistant gave no line of its own or the board was changed by hand. */
export const wouldChange = (s: Summary, about: About): string => {
  if (s.lean === 'none' || s.lean === 'unclear') return about === 'science' ? 'A study that asks exactly this.' : 'An official record, or a report by someone who was there.';
  if (s.lean === 'split') return about === 'science' ? 'A review that weighs both sides together, or a study larger than any here.' : 'The original record of what happened.';
  if (about === 'science') return s.level === 'strong' ? 'Several large, separate studies that find the opposite.' : s.level === 'fair' ? 'A review of many studies that finds otherwise.' : 'A review of many studies or a large trial. None was found here.';
  return s.level === 'strong' ? 'An official record that says otherwise.' : 'An official record, or reports from separate newsrooms that say otherwise.';
};

// ------------------------------------------------------------------------ what a person changes ---

export type Move = EvidenceSide | 'out';
export type Moves = Readonly<Record<string, Move>>;

/** The findings as this person sorted them. One they took out is gone from every count. */
export const applyMoves = (findings: readonly EvidenceFinding[], moves: Moves): EvidenceFinding[] =>
  findings.flatMap((f) => {
    const to = Object.hasOwn(moves, f.id) ? moves[f.id] : undefined;
    return to === 'out' ? [] : to && to !== f.side ? [{ ...f, side: to }] : [f];
  });

export interface Filter {
  /** Empty: every kind. */
  kinds: readonly EvidenceKind[];
  least: Tier;
}
/** A withdrawn paper is shown whatever the strength asked for: hiding it would hide why it does not count. */
export const passes = (f: EvidenceFinding, filter: Filter, about: About): boolean => (!filter.kinds.length || filter.kinds.includes(f.kind)) && (tierOf(f, about) ?? 3) >= filter.least;

/** Strongest first, then newest. A withdrawn paper goes last. */
export const inOrder = (list: readonly EvidenceFinding[], about: About): EvidenceFinding[] =>
  [...list].sort((a, b) => (tierOf(b, about) ?? 0) - (tierOf(a, about) ?? 0) || (b.people?.count ?? 0) - (a.people?.count ?? 0) || (b.date ?? '').localeCompare(a.date ?? ''));

/** What was not looked at, or did not answer. Each is a sentence for the card. */
export const gapsOf = (d: Pick<EvidenceBoardArtifact, 'about'> & Partial<Pick<EvidenceBoardArtifact, 'checks' | 'findings'>>): string[] => {
  // A card saved by an older version, or cut short on its way.
  if (!d.checks?.web) return ['This saved copy does not say which searches ran. Ask again for a full check.'];
  const { web, papers, notices } = d.checks;
  const alone = (d.findings ?? []).filter(unchecked).length;
  return [
    web === 'missed' ? 'The web search did not answer, so this rests on papers alone.' : web === 'part' ? 'One of the two web searches did not answer, so a side may be missing.' : '',
    papers === 'missed' ? 'The register of papers did not answer, so studies may be missing.' : '',
    notices === 'missed' ? 'Could not check just now whether any of these papers was withdrawn.' : alone ? `${plural(alone, 'paper')} here could not be checked for withdrawal.` : ''
  ].filter(Boolean);
};
