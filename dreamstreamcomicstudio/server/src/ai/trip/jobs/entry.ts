// What to know before crossing the border: entry rules, what governments advise, health, safety, plugs, water, tips,
// phones and emergency numbers.
//
// Official pages come first, and every note is the page's own words. Entry rules depend on the passport. They are looked
// up for the passports they named; when nobody said, for the country the trip starts from, and then every note says
// "if" and a gap asks. A warning level is only ever one a government gave.

import { callNumbers, callWords, LOCAL_NUMBER } from '../../../../../shared/medicines/callNumbers.js';
import { NUMBERS_CHECKED } from '../../../../../shared/medicines/emergency.js';
import { dayWords } from '../../../../../shared/recalls/words.js';
import type { TripBrief, TripGap, TripNote, TripPlace } from '../../../../../shared/trip/types.js';
import {
  countryName, runningText, sentencesOf, UK_CREDIT, ukAdvice, ukPassage, ukWarnings, US_CREDIT, US_PAGE, usAdvisory, type UkAdvice, type UsAdvisory
} from '../../../lib/travel/advisories.js';
import { countryPractical, type CountryPractical } from '../../../lib/travel/practical.js';
import { orStop } from '../../../lib/travel/wikimedia.js';
import { fetchGuide, WIKIVOYAGE_CREDIT, type Guide } from '../../../lib/travel/wikivoyage.js';
import { nothing, type TripEnv, type TripJob, type TripJobResult } from '../contract.js';
import { ruleIn } from '../leads.js';
import type { PullDoc } from '../pull.js';
import { countriesOf, inTime, joined, mainStop, onlyStop, searchLink, slug, withThe, type TripCountry } from './countries.js';

const JOB_MS = 26_000;
const SPARE_MS = 1_500;
/** Countries that are looked at closely; a longer trip says which were left out. */
const MAX_COUNTRIES = 3;
/** Passports that are looked up for each country. */
const MAX_PASSPORTS = 2;
/** Where altitude sickness begins to matter, as the health pages put it. */
const HIGH_M = 2_500;

type Topic = TripNote['topic'];
const note = (topic: Topic, id: string, text: string, src: string[], extra: Partial<TripNote> = {}): TripNote[] =>
  src.length && text ? [{ key: `${topic}-${id}`, topic, text, ...ruleIn(topic, text), src, ...extra }] : [];

const cut = (sentences: string[], max: number): string => {
  let out = '';
  for (const s of sentences) {
    if (out && out.length + s.length + 1 > max) break;
    out = out ? `${out} ${s}` : s.slice(0, max);
  }
  return out;
};

// ---------------------------------------------------------------- advice ------

const TONE = { 1: 'ok', 2: 'care', 3: 'care', 4: 'stop' } as const;

const usNote = (env: TripEnv, c: TripCountry, us: UsAdvisory | null): TripNote[] => {
  if (!us) return [];
  const words = cut(sentencesOf(us.summary), 320);
  return note(
    'advice', `us-${slug(c.name)}`, words || `The advice of the US State Department for ${withThe(c.name)}.`,
    env.book.src({ url: us.url, title: us.title, snippet: `${us.level}. ${words}`, publishedAt: us.publishedAt, credit: US_CREDIT }),
    { level: `US State Department, ${us.level}`, tone: TONE[us.number] }
  );
};

const ukNote = (env: TripEnv, c: TripCountry, uk: UkAdvice | null): TripNote[] => {
  const warnings = uk && ukWarnings(uk);
  if (!uk || !warnings) return [];
  const source = (snippet?: string) => env.book.src({ url: uk.url, title: uk.title, snippet, publishedAt: uk.updatedAt, credit: UK_CREDIT });
  const [top] = warnings;
  if (!top) {
    // Not "safe": the page was read, and this is what is not on it. So there is no level and no tone.
    return note('advice', `uk-${slug(c.name)}`, `The UK Foreign Office page for ${withThe(c.name)} has no warning against travel there. Read the whole page before you book.`, source());
  }
  const words = cut(warnings.flatMap((w) => w.words), 420);
  return note('advice', `uk-${slug(c.name)}`, words, source(words), { level: top.level, tone: top.whole && !/all but essential/.test(top.level) ? 'stop' : 'care' });
};

// ------------------------------------------------------------ entry rules ------

/** How people from a country are called, where its name with a common ending does not say it. */
const PEOPLE: Record<string, string> = {
  AF: 'Afghans?', AT: 'Austrians?', BE: 'Belgians?', CH: 'Swiss', CZ: 'Czechs?', DK: 'Danish|Danes', DM: 'Dominica(?! Republic)', DO: 'Dominican Republic', ES: 'Spanish', FI: 'Finnish|Finns?',
  FR: 'French', GB: 'British|UK|U\\.K\\.|Britons?', GR: 'Greeks?', IE: 'Irish', IS: 'Icelandic', KR: 'South Koreans?|Republic of Korea', LB: 'Lebanese', NE: 'Nigeriens?', NL: 'Dutch',
  NO: 'Norwegians?', NZ: 'New Zealanders?', PE: 'Peruvians?', PH: 'Filipinos?|Philippine', PL: 'Polish', PT: 'Portuguese', SE: 'Swedish', SK: 'Slovaks?', TH: 'Thais?', TR: 'Turkish|Turkey',
  US: 'US|U\\.S\\.|USA|(?<!(?:North|Central|South|Latin) )Americans?', AE: 'Emiratis?|UAE', SA: 'Saudis?'
};
/** India, Indian, Indians; Germany, German, Germans; Brazil, Brazilian. */
const ENDING = '(?:a|e|i|o|y|s|n|ns|an|ans|ean|eans|ian|ians|ese|is)?';
const UNION = new Set('AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO CH'.split(' '));

/** Everybody else ("non-US", "from outside the EU"), and papers of a country ("a visa for the United States"), are not its people. */
const NOT_THEM = '(?<!\\b(?:[Nn]on[-\\s]|[Oo]utside\\s+(?:of\\s+)?(?:the\\s+)?|(?:visas?|permits?|residen\\p{L}+|embass\\p{L}+|consulates?)\\s+(?:for|of|from|in|by|to)\\s+(?:the\\s+)?))';
const peopleOf = new Map<string, RegExp | null>();
const wordsFor = (code: string): RegExp | null => {
  const known = peopleOf.get(code);
  if (known !== undefined) return known;
  const name = countryName(code);
  const stem = name?.replace(/[aeiouy]$/i, '') ?? '';
  const own = PEOPLE[code] ? `${PEOPLE[code]}|${name}` : /^\p{L}+$/u.test(name ?? '') && stem.length >= 3 ? `${stem}${ENDING}` : `${name}(?:ns?)?`;
  // "US$" is money, not people.
  const re = name ? new RegExp(`${NOT_THEM}(?<![\\p{L}\\d])(?:${own})(?![\\p{L}\\d$]|\\s?\\$|\\s+(?:dollars?|visas?|green cards?|embass|consulate))`, 'u') : null;
  peopleOf.set(code, re);
  return re;
};
const UNION_WORDS = new RegExp(`${NOT_THEM}\\b(?:EU|EEA|European Union|Schengen)\\b(?!\\s+visas?)`, 'u');

/** Do these words speak of people with a passport from this country? */
export const namesPassport = (words: string, code: string, destination?: string): boolean =>
  !!wordsFor(code)?.test(words) || (UNION.has(code) && !!destination && UNION.has(destination) && UNION_WORDS.test(words));

const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
/** Do they speak of people from some other country? Where they are going does not count. */
const namesOthers = (words: string, passport: string, destination?: string): boolean => {
  // By name: some countries have an old code beside the one in use.
  const own = [passport, destination ?? ''].map((c) => countryName(c));
  return UNION_WORDS.test(words) || LETTERS.some((a) => LETTERS.some((b) => !!wordsFor(a + b)?.test(words) && !own.includes(countryName(a + b))));
};

const EVERYONE = /\b(?:all|every|any)\s+(?:\w+\s+)?(?:visitors?|travel+ers?|foreign\w*|nationalit\w+|tourists?|passengers?|arrivals?|persons?|passports?)\b/i;

/** Sites that write for the passport of their own country. */
const WRITTEN_FOR: [RegExp, string][] = [
  [/(^|\.)state\.gov$/, 'US'], [/(^|\.)gov\.uk$/, 'GB'], [/(^|\.)smartraveller\.gov\.au$/, 'AU'], [/(^|\.)travel\.gc\.ca$/, 'CA'], [/(^|\.)safetravel\.govt\.nz$/, 'NZ'], [/(^|\.)(?:dfa|ireland)\.ie$/, 'IE']
];
/**
 * Addresses only a government or the European Union can have. Names with "embassy" or "evisa" in them are not here on
 * purpose: many belong to agencies that sell forms which are free.
 */
const OFFICIAL =
  /^https:\/\/(?:[^/]+\.)?(?:gov|europa\.eu|(?:gov|gob|gouv|govt|gub)\.[a-z]{2}|go\.(?:jp|kr|th|id|ke|tz|ug|cr)|gc\.ca|canada\.ca|admin\.ch|um\.(?:dk|fi)|mzv\.(?:cz|sk)|mfa\.gr|esteri\.it|auswaertiges-amt\.de|dfa\.ie|ireland\.ie)(?:[/:]|$)/i;

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
};

interface Rule {
  topic: 'visa' | 'passport';
  text: string;
  official: boolean;
}

const VISA = /\b(?:visas?|e-?visa|visa-free|entry permit|travel authori[sz]ation|ETA|ESTA|arrival card|on arrival|stay (?:up to|of|for)|tourist card)\b/i;
const PASSPORT = /\bpassports?\b/i;

/** Lines of a guide that speak of the border. */
const borderLines = (guide: Guide): string =>
  (guide.sections['Get in'] ?? '').split('\n').filter((l) => VISA.test(l) || PASSPORT.test(l)).join('\n').slice(0, 5_000);

const guideDoc = (guide: Guide, text: string): PullDoc => ({ url: guide.url, title: `${guide.title}, travel guide`, text, credit: WIKIVOYAGE_CREDIT, ...(guide.revisedAt ? { publishedAt: guide.revisedAt } : {}) });

const TOURIST_STAY = 'as a tourist for a short stay';

interface EntryRules {
  notes: TripNote[];
  /** Official words on the visa itself were found. */
  sure: boolean;
  failed: boolean;
}

const entryRules = async (env: TripEnv, c: TripCountry, passport: string, passports: Passports, uk: Promise<UkAdvice | null>, guide: Promise<Guide | null>, left: () => number): Promise<EntryRules> => {
  const from = withThe(countryName(passport)!);
  const lead = passports.said ? `For a passport from ${from}: ` : `If your passport is from ${from}: `;
  const ask = ` Confirm with the embassy of ${withThe(c.name)} before you book.`;
  const id = ruleKey(c, passport, passports);
  if (passport === 'GB') {
    // GOV.UK writes for British passports, so its own headings answer without a model.
    const page = await uk;
    const parts: [Rule['topic'], RegExp][] = [['visa', /visa/i], ['passport', /passport (?:validity|requirements?)/i]];
    const notes = page
      ? parts.flatMap(([topic, heading]) => {
          const p = ukPassage(page, /entry/i, heading);
          return p ? note(topic, id, `${lead}${p.text}${ask}`, env.book.src({ url: p.url, title: p.title, snippet: p.text, publishedAt: page.updatedAt, credit: UK_CREDIT })) : [];
        })
      : [];
    if (notes.some((n) => n.topic === 'visa')) return { notes, sure: true, failed: false };
  }
  const [web, book] = await Promise.all([
    env.research(`${c.name} tourist visa requirements for ${from} passport holders official`, {
      pages: 3, maxChars: 9_000, prefer: OFFICIAL, skip: /wikivoyage\.org|pinterest|facebook|instagram|tiktok|youtube|reddit|quora/i
    }),
    guide
  ]);
  const docs: PullDoc[] = [...web.docs, ...(book && borderLines(book) ? [guideDoc(book, borderLines(book))] : [])];
  const rules = await inTime(
    env.pull<Rule>(
      {
        what: `What a person with a passport from ${from} needs to enter ${c.name} ${TOURIST_STAY}: whether a visa is needed and how long the stay may be, any online form or arrival card, and how long the passport must be valid.`,
        example: { topic: 'visa', text: 'Citizens of ... do not need a visa for stays of up to 90 days.' },
        rules: [
          '"topic" is visa or passport (validity, blank pages).',
          '"text" is the full sentence from the page, copied word for word, 6 to 45 words.',
          `Only rules that hold for a passport from ${from}. Leave out rules for other passports, for work or study, and what an agency sells.`
        ],
        copied: ['text'],
        max: 6,
        keep: (item, doc) => {
          const topic = item.topic === 'visa' || item.topic === 'passport' ? item.topic : null;
          const text = item.text.trim();
          if (!topic || text.length < 25 || text.length > 340 || !(topic === 'visa' ? VISA : PASSPORT).test(text)) return null;
          const host = hostOf(doc.url);
          const readers = WRITTEN_FOR.find(([site]) => site.test(host))?.[1];
          // Only the sentence that is shown counts: the lines around it may speak of somebody else.
          const named = namesPassport(text, passport, c.code);
          // A rule for another nationality, a page for another passport, or a visa rule that does not say whose it is,
          // answers a different question.
          if (!named && (namesOthers(text, passport, c.code) || (readers ? readers !== passport : topic === 'visa' && !EVERYONE.test(text)))) return null;
          return { topic, text, official: OFFICIAL.test(doc.url) };
        }
      },
      docs
    ),
    left(),
    []
  );
  const best = [...rules].sort((a, b) => Number(b.official) - Number(a.official));
  const seen = new Set<string>();
  const notes = [...best.filter((r) => r.topic === 'visa').slice(0, 2), ...best.filter((r) => r.topic === 'passport').slice(0, 1)].flatMap((r, i) => {
    if (seen.has(r.text)) return [];
    seen.add(r.text);
    return note(r.topic, `${id}-${i + 1}`, `${lead}${/[.!?]$/.test(r.text) ? r.text : `${r.text}.`}${r.official ? '' : ' This is not an official page.'}${ask}`, r.src);
  });
  return { notes, sure: best.some((r) => r.topic === 'visa' && r.official), failed: web.status === 'error' && !docs.length };
};

// ----------------------------------------------------------- the practical ------

const PRACTICAL: [Topic, RegExp, number][] = [
  ['health', /vaccin|immuni[sz]|malaria|dengue|zika|yellow fever|rabies|typhoid|hepatitis|mosquito|insect|water|hospital|clinic|pharmac|medic|altitude|sunburn/i, 3],
  ['safety', /theft|thie[fv]|pickpocket|robb|scam|steal|stolen|crime|\bsafe|danger|assault|mugg|protest|strikes?\b|avoid|careful|earthquake|landslide|counterfeit|fake/i, 2],
  ['phone', /\bsims?\b|e-?sims?\b|mobile|cell ?phone|\bphones?\b|wi-?fi|roaming|coverage/i, 1],
  ['custom', /\btips?\b|tipping|gratuit|service charge|polite|greet|dress|shoes|bargain|haggl|respect/i, 2],
  ['law', /\blaws?\b|legal|\bfines?\b|\bfined\b|\bban(?:s|ned)?\b|prohibit|forbidden|not allowed|drugs?\b|drones?\b/i, 1],
  ['power', /volt|\bplugs?\b|sockets?\b|adapt[eo]r|outlets?\b/i, 1],
  ['transport', /taxi|\buber\b|\bbus(?:es)?\b|driv(?:e|ing)|metro|trains?\b|roads?\b|traffic/i, 1]
];
const TOLD_AT_HOME = new Set<Topic>(['health', 'safety', 'transport']);

/** The lines of a guide a traveller needs to live there for a while. */
const guideLines = (guide: Guide, max: number): string => {
  const wanted = ['Stay safe', 'Stay healthy', 'Cope', 'Connect', 'Respect', 'Drink', 'Buy', 'Tipping', 'Electricity', 'Water'];
  const lines = [...new Set(wanted.flatMap((name) => (guide.sections[name] ?? '').split('\n')))];
  let size = 0;
  return lines.filter((l) => PRACTICAL.some(([, re]) => re.test(l)) && (size += l.length + 1) <= max).join('\n');
};

/** A part of the GOV.UK page as a document for the reader. */
const ukDoc = (uk: UkAdvice, part: RegExp): PullDoc[] =>
  uk.parts
    .filter((p) => part.test(`${p.slug} ${p.title}`))
    .slice(0, 1)
    .map((p) => ({ url: p.url, title: `${uk.title}: ${p.title}`, text: p.blocks.flatMap((b) => [b.heading, runningText(b.lines, 4_000)]).filter(Boolean).join('\n').slice(0, 6_000), credit: UK_CREDIT, ...(uk.updatedAt ? { publishedAt: uk.updatedAt } : {}) }));

const practicalNotes = async (env: TripEnv, c: TripCountry, atHome: boolean, uk: Promise<UkAdvice | null>, guide: Promise<Guide | null>, left: () => number): Promise<TripNote[]> => {
  const town = mainStop(c)!;
  const cdcUrl = `https://wwwnc.cdc.gov/travel/destinations/traveler/none/${slug(c.name)}`;
  const [advice, whole, local, cdc] = await Promise.all([
    uk,
    guide,
    town.name === c.name ? Promise.resolve(null) : fetchGuide(town, env.signal),
    atHome || c.code === 'US' ? Promise.resolve(null) : inTime(env.read(cdcUrl, 9_000), Math.min(8_000, left() - 6_000), null)
  ]);
  const docs: PullDoc[] = [
    ...(advice ? [...ukDoc(advice, /safety/i), ...ukDoc(advice, /health/i)] : []),
    ...(cdc ? [{ url: cdcUrl, title: `${c.name}, health information for travellers`, text: cdc, credit: 'U.S. Centers for Disease Control and Prevention' }] : []),
    ...(whole ? [guideDoc(whole, guideLines(whole, 5_000))] : []),
    ...(local ? [guideDoc(local, guideLines(local, 3_500))] : [])
  ];
  const found = await inTime(
    env.pull<{ topic: Topic; text: string }>(
      {
        what: `What a first-time visitor to ${town.name === c.name ? c.name : `${town.name} and the rest of ${c.name}`} should know: recommended or required vaccines, tap water, common theft and scams, tipping, SIM cards and mobile coverage, laws that surprise visitors, plugs and voltage, taxis.`,
        example: { topic: 'health', text: 'Tap water is not safe to drink; buy bottled water.' },
        rules: [
          `"topic" is one of ${PRACTICAL.map(([t]) => t).join(', ')}. Tap water and vaccines are health; tipping is custom.`,
          '"text" is one full sentence from the page, copied word for word, 5 to 40 words. It must make sense alone.',
          'Take different things, the most useful first. Prefer government pages for health and safety.'
        ],
        copied: ['text'],
        max: 12,
        keep: (item) => {
          const text = item.text.trim();
          const topic = PRACTICAL.find(([t, words]) => t === item.topic && words.test(text))?.[0];
          return topic && text.length >= 20 && text.length <= 300 && !tellsWhomToCall(text) && (!atHome || TOLD_AT_HOME.has(topic)) ? { topic, text: /[.!?]$/.test(text) ? text : `${text}.` } : null;
        }
      },
      docs
    ),
    left(),
    []
  );
  return PRACTICAL.flatMap(([topic, , most]) =>
    found.filter((f) => f.topic === topic).filter((f, i, all) => all.findIndex((o) => o.text === f.text) === i).slice(0, most).flatMap((f, i) => note(topic, `${slug(c.name)}-${i + 1}`, f.text, f.src))
  );
};

/** Plugs and voltage. */
const powerNotes = (env: TripEnv, c: TripCountry, facts: CountryPractical | null): TripNote[] => {
  const power = facts ? [facts.plugs.length ? `Plugs: ${facts.plugs.join(', ')}` : '', facts.volts.length ? `${facts.volts.join(' or ')} mains` : ''].filter(Boolean).join('. ') : '';
  return power ? note('power', slug(c.name), `${power}. Compare with your chargers.`, wikiSource(env, c, facts!, power)) : [];
};
const wikiSource = (env: TripEnv, c: TripCountry, facts: CountryPractical, snippet: string): string[] =>
  env.book.src({ url: facts.url, title: `${facts.country || c.name}, facts on Wikidata`, snippet, credit: 'Wikidata, CC0' });

/** "In an emergency, call 105": a line with a number to call. Those have a note of their own (helpNotes). */
const tellsWhomToCall = (text: string): boolean =>
  /\b(?:emergenc(?:y|ies)|ambulances?|police|fire (?:brigade|service|department))\b/i.test(text) && /\b(?:call|dial|ring|phone|telephone|numbers?)\b.{0,60}?(?<!\d)\d{2,5}(?!\d)/i.test(text);

/**
 * Whom to call. The checked list comes first (shared/medicines/callNumbers.ts), then Wikidata. A note needs a page that
 * says the same, so the list is shown with every page read here that does; a government page that gives another number
 * today is quoted in its own words instead. With no page to stand on, the number of the list, or the words for the local
 * number, stand under what is still to be looked up, beside the official page.
 */
const helpNotes = (env: TripEnv, c: TripCountry, facts: CountryPractical | null, uk: UkAdvice | null): { notes: TripNote[]; gaps: TripGap[] } => {
  const id = `${slug(c.name)}-emergency`;
  // The numbers stand under "Getting help"; some pages give the ambulance under "Health".
  const official = [/help/i, /health/i].map((part) => uk && ukPassage(uk, part, /emergenc(?:y|ies)/i, 300)).find((p) => p && /\d{2,}/.test(p.text)) ?? null;
  const officialSource = () => (official ? env.book.src({ url: official.url, title: official.title, snippet: official.text, publishedAt: uk!.updatedAt, credit: UK_CREDIT }) : []);
  const wiki = () => (facts?.emergency.length ? wikiSource(env, c, facts, `Emergency phone number: ${callWords(facts.emergency)}`) : []);
  const calls = callNumbers(c.code, facts?.emergency);
  const label = `Emergency ${calls && calls.list.length > 1 ? 'numbers' : 'number'}`;
  const more = calls?.note ? ` ${calls.note}` : '';
  if (calls) {
    const main = calls.list[0].number;
    const says = [
      ...(official && new RegExp(`(?<!\\d)${main}(?!\\d)`).test(official.text) ? officialSource() : []),
      ...(facts?.emergency.some((e) => e.number === main) ? wiki() : [])
    ];
    if (says.length && !(calls.from === 'source' && official)) return { notes: note('phone', id, `${label}: ${callWords(calls.list)}.${more}`, says), gaps: [] };
  }
  if (official) return { notes: note('phone', id, `In an emergency: ${official.text}${/[.!?]$/.test(official.text) ? '' : '.'}`, officialSource()), gaps: [] };
  const page = uk?.parts.find((p) => /help/i.test(`${p.slug} ${p.title}`))?.url ?? uk?.url;
  return {
    notes: [],
    gaps: [{
      key: `emergency-${slug(c.name)}`, section: 'entry', ...onlyStop(c.stops),
      text: calls
        ? `${label} in ${withThe(c.name)}: ${callWords(calls.list)}, checked against official pages on ${dayWords(NUMBERS_CHECKED)}.${more} No page was read just now to show beside it.`
        : `No checked emergency number was found for ${withThe(c.name)}. Call ${LOCAL_NUMBER} there, and look it up before you go.`,
      links: [{ label: 'Foreign travel advice', provider: 'GOV.UK', template: page ?? 'https://www.gov.uk/foreign-travel-advice' }]
    }]
  };
};

// --------------------------------------------------------------- altitude ------

const NHS = 'https://www.nhs.uk/conditions/altitude-sickness/';

const altitudeNote = async (env: TripEnv, uks: Map<string, UkAdvice | null>): Promise<{ notes: TripNote[]; gaps: TripGap[] }> => {
  const high = env.brief.stops.filter((s) => (s.elevationM ?? 0) >= HIGH_M);
  if (!high.length) return { notes: [], gaps: [] };
  const heights = `${joined(high.map((s) => `${s.name} is about ${s.elevationM!.toLocaleString('en-US')} m`))} above the sea.`;
  for (const stop of high) {
    const uk = uks.get(stop.countryCode ?? '');
    const part = uk?.parts.find((p) => /health/i.test(`${p.slug} ${p.title}`));
    const line = part?.blocks.flatMap((b) => (/altitude/i.test(b.heading) ? [runningText(b.lines, 320)] : b.lines.filter((l) => !l.startsWith('•')))).find((l) => /altitude/i.test(l));
    if (uk && part && line) {
      const words = cut(sentencesOf(line), 320);
      return { notes: note('altitude', 'high', `${heights} ${words}`, env.book.src({ url: part.url, title: `${uk.title}: ${part.title}`, snippet: words, publishedAt: uk.updatedAt, credit: UK_CREDIT })), gaps: [] };
    }
  }
  const page = await inTime(env.read(NHS, 8_000), 8_000, null);
  const words = page && page.split('\n').flatMap(sentencesOf).find((s) => /2[,.]?500 ?m/i.test(s) && s.length < 320);
  if (words) return { notes: note('altitude', 'high', `${heights} ${words}`, env.book.src({ url: NHS, title: 'Altitude sickness, NHS', snippet: words, credit: 'NHS website, Open Government Licence v3.0' })), gaps: [] };
  return {
    notes: [],
    gaps: [{ key: 'altitude', section: 'entry', ...onlyStop(high), text: `${heights} The health advice for that height could not be read just now.`, links: [{ label: 'Altitude sickness', provider: 'NHS', template: NHS }] }]
  };
};

// ----------------------------------------------------------------- the job ------

interface Passports {
  codes: string[];
  /** They named them. Otherwise it is the country the trip starts from, a guess. */
  said: boolean;
}
const codeOf = (code: string | undefined): string | null => (code && countryName(code) ? code.toUpperCase() : null);
const passportsOf = (brief: TripBrief): Passports => {
  const said = [...new Set((brief.passports ?? []).flatMap((p) => codeOf(p) ?? []))].slice(0, MAX_PASSPORTS);
  const start = codeOf(brief.origin?.countryCode);
  return said.length ? { codes: said, said: true } : { codes: start ? [start] : [], said: false };
};
/** The country they live in, as far as anybody knows: nobody needs its plugs explained. */
const livesIn = (brief: TripBrief): string | null => codeOf(brief.origin?.countryCode) ?? (brief.passports?.length === 1 ? codeOf(brief.passports[0]) : null);
const ruleKey = (c: TripCountry, passport: string, { codes }: Passports): string => `${slug(c.name)}${codes.length > 1 ? `-${passport.toLowerCase()}` : ''}`;

const run = async (env: TripEnv): Promise<TripJobResult> => {
  const began = Date.now();
  const left = () => JOB_MS - SPARE_MS - (Date.now() - began);
  const all = countriesOf(env.brief);
  // The country with the longest stay first, so a long trip is cut at its edges.
  const main = mainStop(env.brief);
  const countries = [...all].sort((a, b) => Number(b.stops.includes(main!)) - Number(a.stops.includes(main!))).slice(0, MAX_COUNTRIES);
  if (!countries.length) return nothing('The country of this trip is not known');
  const passports = passportsOf(env.brief);
  const home = livesIn(env.brief);
  const gaps: TripGap[] = [];
  const uks = new Map<string, UkAdvice | null>();

  const each = await Promise.all(
    countries.map(async (c) => {
      const atHome = !!home && c.code === home;
      const foreign = atHome ? [] : passports.codes.filter((p) => p !== c.code);
      const known = c.code ? { code: c.code, name: c.name } : null;
      const uk = known ? orStop(ukAdvice(known), env.signal, null) : Promise.resolve(null);
      const guide = fetchGuide({ name: c.name }, env.signal);
      const [ukPage, us, facts, rules, practical] = await Promise.all([
        inTime(uk, left(), null),
        known && !atHome ? inTime(orStop(usAdvisory(known), env.signal, null), left(), null) : null,
        known && !atHome ? inTime(orStop(countryPractical(known.code), env.signal, null), left(), null) : null,
        Promise.all(foreign.map((p) => inTime(entryRules(env, c, p, passports, uk, guide, left), left(), { notes: [], sure: false, failed: true } as EntryRules))),
        inTime(practicalNotes(env, c, atHome, uk, guide, left), left(), [])
      ]);
      if (c.code) uks.set(c.code, ukPage);
      const notes: TripNote[] = [];
      if (!atHome) {
        const advice = [...usNote(env, c, us), ...ukNote(env, c, ukPage)];
        // Their own government's words first, when it is one of these two.
        if (passports.codes.includes('GB')) advice.reverse();
        notes.push(...advice);
        if (!advice.length) {
          gaps.push({
            key: `advice-${slug(c.name)}`, section: 'entry', ...onlyStop(c.stops), text: `Government travel advice for ${withThe(c.name)} could not be read just now.`,
            links: [{ label: 'Travel advisories', provider: 'US State Department', template: US_PAGE }, { label: 'Foreign travel advice', provider: 'GOV.UK', template: 'https://www.gov.uk/foreign-travel-advice' }]
          });
        }
        const help = helpNotes(env, c, facts, ukPage);
        notes.push(...powerNotes(env, c, facts), ...help.notes);
        gaps.push(...help.gaps);
      }
      notes.unshift(...rules.flatMap((r) => r.notes));
      rules.forEach((r, i) => {
        const from = withThe(countryName(foreign[i])!);
        if (!r.sure) {
          gaps.push({
            key: `visa-${ruleKey(c, foreign[i], passports)}`, section: 'entry', ...onlyStop(c.stops),
            text: r.failed
              ? `The entry rules of ${withThe(c.name)} for a passport from ${from} could not be checked just now.`
              : `No official page we read gives the visa rule of ${withThe(c.name)} for a passport from ${from}.`,
            links: [searchLink('Official visa page', `${c.name} embassy or immigration visa requirements ${from} passport`)]
          });
        }
      });
      // One note about plugs is enough, and the structured one names the shape.
      const hasPower = notes.some((n) => n.topic === 'power');
      const mine = [...notes, ...practical.filter((n) => !(hasPower && n.topic === 'power'))];
      // On a trip through several countries every note says which one it is about.
      return all.length > 1 ? mine.map((n) => ({ ...n, text: `${c.name}: ${n.text}` })) : mine;
    })
  );
  const high = await inTime(altitudeNote(env, uks), left(), { notes: [], gaps: [] });
  gaps.push(...high.gaps);

  const abroad = countries.filter((c) => !home || c.code !== home);
  if (abroad.length && !passports.said) {
    const [passport] = passports.codes;
    gaps.push({
      key: 'passport', section: 'entry', links: [],
      text: passport
        ? `Entry rules depend on your passport. These are for one from ${withThe(countryName(passport)!)}, where the trip starts: say so if yours is another.`
        : `Entry rules for ${joined(abroad.map((c) => withThe(c.name)))} depend on your passport. Say which one you travel with and they can be looked up.`
    });
  }
  const rest = all.filter((c) => !countries.includes(c));
  if (rest.length) {
    gaps.push({
      key: 'more-countries', section: 'entry', text: `Entry rules and advice for ${joined(rest.map((c) => withThe(c.name)))} were not looked up: a trip covers ${MAX_COUNTRIES} countries closely.`,
      links: [{ label: 'Foreign travel advice', provider: 'GOV.UK', template: 'https://www.gov.uk/foreign-travel-advice' }]
    });
  }

  const notes = [...high.notes, ...each.flat()];
  if (!notes.length) return nothing('No official page answered', gaps);
  const pages = new Set(notes.flatMap((n) => n.src).map((k) => env.book.get(k)?.url)).size;
  const missing = gaps.some((g) => g.key !== 'passport' || !passports.codes.length);
  return { patch: { notes, gaps }, state: missing ? 'partial' : 'ready', note: `Kept ${notes.length} ${notes.length === 1 ? 'note' : 'notes'} from ${pages} ${pages === 1 ? 'page' : 'pages'}` };
};

export const entryJob: TripJob = {
  section: 'entry',
  step: 'trip_entry',
  ms: JOB_MS,
  // How long they stay changes nothing here, only where they stay longest: that town is read closely.
  key: (brief) =>
    [
      'entry', passportsOf(brief).said ? passportsOf(brief).codes.join('+') : '', livesIn(brief) ?? '', ...brief.stops.map((s) => `${s.key}:${s.countryCode ?? s.country ?? ''}:${(s.elevationM ?? 0) >= HIGH_M ? s.elevationM : ''}`), mainStop(brief)?.key ?? '',
      ...countriesOf(brief).map((c) => mainStop(c)!.key)
    ].join('|'),
  run
};
