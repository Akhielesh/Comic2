// The most a label allows, with the people it says that for. "Do not take more than 10 tablets" is the adults' line of a
// label that allows a child of eight 5, so a limit is never shown without its group. Where a label names groups and it is
// not plain which one a limit belongs to, there is no limit here at all and the whole directions are shown. Pure, and
// every word is copied.

import { quoteOf, spansOf } from './sentences.js';

export interface LabelLimit {
  /** The label's own words for who it is about: "children 6-11 years". Absent when the label names no groups at all. */
  who?: string;
  text: string;
}

const NUMBER = String.raw`(?:\d|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|twelve)\b)`;
const LIMIT = new RegExp(String.raw`(?:do not (?:take|use|exceed|give)|not to exceed|(?:should|must|does|do|is|are) not (?:be )?exceed|not exceed|no more than|not more than|maximum (?:recommended )?(?:total )?(?:daily |single )?(?:dose|dosage|amount)|maximum of)[^.]{0,120}${NUMBER}`, 'i');
const A_DAY = /\b(?:24[- ]hours?|per day|a day|daily|each day|in any 24|mg\/day)\b/i;
/** For how long, not how much: "do not use for more than 10 days". */
const HOW_LONG = /\bfor (?:more|longer) than \S+ days?\b/i;
/** A group that the label sends to a doctor has no amount of its own, and that is worth a row. */
const ASK = /\b(?:ask|consult|talk to|see) (?:a|your) (?:doctor|physician|health)|\bdo not (?:use|give|take)\b(?! more)/i;

const CONDITION = String.raw`(?:impairment|insufficiency|failure|disease|clearance|problems?|cirrhosis)`;
const PEOPLE = new RegExp(
  String.raw`\b(?:(?:patients|people|adults|children) with (?:[\w-]+ ){0,4}?${CONDITION}|(?:(?:severe|moderate|mild) )?(?:renal|hepatic|kidney|liver) ${CONDITION}|patients with|people with|adults?|children|child|infants?|teenagers?|adolescents?|pediatric(?: patients)?|elderly(?: patients)?|geriatric(?: patients)?|pregnant (?:women|patients)|weighing|body weight)\b`,
  'gi'
);
const GOES_ON = new Set('and or of to over under up older younger above below less than through from between age ages aged years year yrs yr months month old the weighing weight lbs lb pounds kg more at least children adults adolescents teenagers infants'.split(' '));
const ENDS = /(?:^|\s)(?:and|or|of|to|the|from|between|with|than|at|more|less|least)$/i;
/** Before a group inside a sentence: "in children", "for patients with...". Not the start of a new line of the directions. */
const INTRODUCED = /\b(?:in|for|to|of|by|with|and|or|than|giving|other|some|most|certain|all)\s$/i;
/** "2.1 Adult Dosage", "2.3 Dosage in Pediatric Patients": the words of a numbered heading. */
const IN_HEADING = /\b\d{1,2}\.\d{1,2} (?:[A-Z][\w-]* |(?:in|for|of|and|with|the) ){0,6}$/;

interface Group { from: number; to: number; /** Empty when it is not clear who is meant. */ text: string; heading: boolean }
/** Where a text names a group of people, in full: "adults and children 12 years and over". */
const groupsIn = (text: string): Group[] => {
  const out: Group[] = [];
  for (const m of text.matchAll(PEOPLE)) {
    const last = out[out.length - 1];
    if (last && m.index < last.to) continue;
    let to = m.index + m[0].length;
    for (;;) {
      const next = /^[\s,]{1,2}(\(?[\w\u2013-]+\)?)/.exec(text.slice(to, to + 24));
      if (!next || !(GOES_ON.has(next[1].toLowerCase()) || /^\(?\d{1,3}(?:[-\u2013]\d{1,3})?\)?$/.test(next[1])) || to - m.index > 110) break;
      to += next[0].length;
    }
    let said = text.slice(m.index, to);
    while (ENDS.test(said)) said = said.replace(ENDS, '');
    to = m.index + said.length;
    const before = text.slice(Math.max(0, m.index - 80), m.index);
    const named = !/\bwith$/i.test(m[0]);
    const heading = IN_HEADING.test(before) || (!INTRODUCED.test(before) && (/\d/.test(said) || /^\s?:/.test(text.slice(to, to + 2)) || !before.trim() || /[.\u2022\u25a0\u25aa\u25cf]\s*$/.test(before)));
    out.push({ from: m.index, to, text: named ? said.trim() : '', heading });
  }
  return out;
};

/**
 * Every limit a label's directions give, each with its group, the label's order kept. Empty when there is none, and also
 * when the text names groups and one limit cannot be put to a group for certain.
 */
export const limitsIn = (text: string): LabelLimit[] => {
  const groups = groupsIn(text);
  const headings = groups.filter((g) => g.heading);
  // The directions for one age often run into the next without a full stop: "...by a doctor children 6-11 years".
  const pieces = spansOf(text).flatMap((span) => {
    const cuts = headings.filter((g) => g.from > span.from && g.from < span.to && /\d/.test(g.text)).map((g) => g.from);
    const edges = [span.from, ...cuts, span.to];
    return edges.slice(1).map((to, i) => {
      let end = to;
      while (end > edges[i] && /[\s;,]/.test(text[end - 1])) end -= 1;
      return { from: edges[i], to: end, ...(span.lead ? { lead: span.lead } : {}) };
    });
  });
  const found = pieces.flatMap((piece) => {
    const said = text.slice(piece.from, piece.to);
    const m = LIMIT.exec(said);
    if (!m || (HOW_LONG.test(said) && !A_DAY.test(said))) return [];
    const at = piece.from + m.index;
    return [{ at, piece, quote: quoteOf(text, piece, { from: at, to: at + m[0].length }), daily: A_DAY.test(said) }];
  });
  if (!found.length) return [];
  // The day's limit says the most. One for a single dose stands only where there is none for a day.
  const wanted = found.some((f) => f.daily) ? found.filter((f) => f.daily) : found;
  if (!groups.length) return dedupe(wanted.map((f) => ({ text: f.quote })));
  /** A limit does not belong to a group that was named under an earlier numbered heading. */
  const section = (at: number): number => [...text.slice(0, at).matchAll(/(?:^|\s)\d{1,2}\.\d{1,2} [A-Z]/g)].pop()?.index ?? 0;
  const out: (LabelLimit & { at: number })[] = [];
  for (const f of wanted) {
    const inside = groups.filter((g) => g.from >= f.piece.from && g.to <= f.piece.to);
    const after = inside.filter((g) => g.from > f.at);
    const ahead = inside.filter((g) => g.from <= f.at);
    const own = after.length ? after : ahead;
    const under = headings.filter((g) => g.to <= f.at && g.from >= section(f.at));
    const who = own.length === 1 ? own[0] : own.length ? undefined : under[under.length - 1];
    if (!who?.text) return [];
    out.push({ who: who.text, text: f.quote, at: f.at });
  }
  // A group the label gives no amount for, only a doctor to ask.
  headings.forEach((g, i) => {
    if (out.some((l) => l.who === g.text) || !/\d/.test(g.text)) return;
    const until = headings[i + 1]?.from ?? text.length;
    const rest = text.slice(g.to, until).replace(/^[\s:,;\u2022\u25a0\u25aa\u25cf-]+/, '');
    const first = spansOf(rest)[0];
    const said = first ? rest.slice(first.from, first.to) : '';
    if (said && said.length < 160 && ASK.test(said)) out.push({ who: g.text, text: said, at: until - rest.length });
  });
  return dedupe(out.sort((a, b) => a.at - b.at).map(({ at: _at, ...l }) => l));
};
const dedupe = (all: LabelLimit[]): LabelLimit[] => all.filter((l, i) => all.findIndex((o) => o.who === l.who && o.text === l.text) === i).slice(0, 8);
