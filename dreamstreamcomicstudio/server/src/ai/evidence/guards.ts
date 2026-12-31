// What the evidence board will not do, and the check on the one or two sentences the assistant adds. A claim about a
// private person is refused before any search: their name never goes to a search service. Plain code, no model.

import { wikiSearch } from '../tools/wikipedia.js';
import { isOnPage, plain } from '../trip/read.js';
import { GIVEN_NAMES } from './givenNames.js';

const RELATION =
  String.raw`(?:ex(?:-?(?:husband|wife|boyfriend|girlfriend|partner))?|husband|wife|spouse|partner|boyfriend|girlfriend|fianc[e\u00e9]e?|neighbou?rs?|boss|manager|supervisor|co-?workers?|colleagues?|employees?|room-?mates?|flat-?mates?|house-?mates?|landlord|landlady|tenants?|teachers?|professor|tutor|students?|class-?mates?|friends?|bestie|cousins?|brothers?|sisters?|siblings?|mothers?|mom|mum|fathers?|dad|parents?|sons?|daughters?|child|kids?|uncles?|aunts?|grand(?:ma|pa|mother|father|son|daughter)|nephews?|nieces?|in-laws?|(?:mother|father|brother|sister)-in-law|doctor|dentist|therapist|babysitter|nanny|coach|crush|date)`;
/** "My doctor says", "a friend told me": they are only where the claim came from. */
const HEARSAY = new RegExp(String.raw`^.{0,40}?\b(?:my|our|his|her|their|a|some|the)\s+(?:[\p{L}'\u2019-]+\s+){0,2}${RELATION}\s+(?:(?:always|just|keeps?|recently)\s+)?(?:says?|said|saying|told|tells?|claims?|claimed|thinks?|believes?|believed|insists?|insisted|heard|read|swears?|posted|sent)\b(?:\s+(?:me|us|everyone|people))?(?:\s+that)?\s*:?\s*`, 'iu');
const PRIVATE = new RegExp(String.raw`\b(?:my|our|his|her|their|this|that)\s+(?:[\p{L}'\u2019-]+\s+){0,2}${RELATION}\b(?!\s+(?:age|rate|rates))`, 'iu');
const SOMEBODY = /\b(?:this|that) (?:guy|man|woman|girl|boy|person|dude|lady)\b|\bsomeone i know\b|\bam i\b|\bis he\b|\bis she\b/i;
/** "Priya from accounting": a first name and where the person knows them from. */
const KNOWN_FROM = /(?<![\p{L}\p{N}])(\p{Lu}[\p{Ll}\u2019'-]+) (?:from|in|at) (?:hr|work|school|church|the office|accounting|sales|marketing|reception|next door|upstairs|downstairs|across the (?:street|hall|road)|down the (?:street|hall|road)|my\b|our\b|apartment \w|flat \d|unit \d|room \d)/gu;

/** Words that could harm a person nobody knows, true or not, and the matters that are nobody else's: health, work, money, papers, love, family, home. */
const TOUCHES =
  /\b(?:cheat(?:s|ed|ing|er)?|affair|stole|steal(?:s|ing)?|stolen|theft|thief|fraud(?:ster)?|scam(?:mer|med)?|crook|criminal|convict(?:ed)?|arrest(?:ed)?|guilty|murder(?:er|ed)?|kill(?:ed|er)|rap(?:e|ed|ist)|assault(?:ed)?|abus(?:e|ed|er|ive)|molest\w*|harass\w*|p(?:a)?edophile|predator|racist|nazi|addict(?:ed)?|alcoholic|drunk|drugs|pregnant|gay|trans|hiv|std|mentally ill|insane|bankrupt|corrupt|bribe\w*|plagiari\w+|lied|liar|lying|sleeping with|dating|divorc\w+|ill|sick|illness|cancer|diabet\w+|dementia|alzheimer\S*|autis\w+|adhd|bipolar|schizophren\w+|depress\w+|anxiety|disab\w+|disorder|diagnos\w+|hospitali[sz]ed|rehab|relapse\w*|overdos\w+|suicid\w+|self-harm\w*|miscarr\w+|abortion|infertil\w+|vaccinated|unvaccinated|therapy|medication|died|fired|sacked|laid off|suspended|expelled|dropped out|unemployed|quit|resigned|demoted|salary|earns|debts?|owes?|broke|evicted|foreclos\w+|benefits|welfare|food stamps|inherit\w+|undocumented|illegal(?:ly)?|immigrants?|deport\w+|visa|asylum|citizen(?:ship)?|refugee|lesbian|bisexual|queer|homosexual|transgender|closeted|sex(?:ual(?:ly|ity)?)?|naked|nudes?|escort|prostitut\w+|onlyfans|porn\w*|married|marriage|engaged|girlfriend|boyfriend|adopt(?:ed|ion)|custody|child support|biological|lives (?:at|in|on|near|with)|home address|moved (?:to|in)|wanted by|on the run|in (?:jail|prison)|sued|lawsuit|registered (?:sex )?offender)\b/i;
const ORG = /\b(?:inc|ltd|llc|corp|corporation|company|co|bank|university|college|school|hospital|church|party|council|committee|agency|department|ministry|group|foundation|institute|association|union|club|fc|times|post|news|airlines?|motors|foods?|street|city|county|state|states|kingdom|republic|islands?|river|lake|mount|mountain|war|act|day|prize|olympics?|cup)\b\.?$/i;
const NAME = /(?<![\p{L}\p{N}])\p{Lu}[\p{Ll}\u2019'-]+(?:\s+(?:\p{Lu}\.|de|van|von|da|bin|al|el|la|le))*\s+\p{Lu}[\p{Ll}\p{Lu}\u2019'-]+(?:\s+\p{Lu}[\p{Ll}\u2019'-]+)?/gu;

/** "Red Kettle tea causes cancer" is about what a thing does to people. */
const DOES_TO =
  /\b(?:caus(?:e|es|ed|ing)|contains?|cur(?:e|es|ed)|prevents?|linked to|leads? to|raises?|lowers?|reduc(?:e|es|ed)|increas(?:e|es|ed)|helps?|treats?|risk of|(?:good|bad|safe|unsafe) for|side effects?)\b/i;

export interface Named {
  name: string;
  /** It starts with a first name. */
  given: boolean;
  /** Read as a person whatever the assistant says: a first name, or a claim that touches on what is private. */
  surely: boolean;
}
/** The names of two words and more in a claim that may be a person's. */
export const namesIn = (claim: string): Named[] => {
  const touches = TOUCHES.test(claim) && !DOES_TO.test(claim);
  const words = claim.match(/\p{L}[\p{L}'\u2019-]*/gu) ?? [];
  // "Coffee Stunts Growth In Children": in such a line a capital says nothing about names.
  const titleCase = words.length > 3 && words.filter((w) => /^\p{Lu}/u.test(w)).length / words.length > 0.7;
  const found = new Map<string, Named>();
  for (const [whole] of claim.matchAll(NAME)) {
    const name = whole.replace(/^(?:Is|Was|Did|Does|Has|Had|The|That|If|Are|When|Why|How|Dr|Mr|Mrs|Ms)\.?\s+/, '');
    if (!/\s/.test(name)) continue;
    const given = GIVEN_NAMES.has(name.split(/\s/)[0].toLowerCase());
    // "Harbor Bank" is no person. "Doris Bank" may be one.
    if (!given && (titleCase || ORG.test(name))) continue;
    found.set(name, { name, given, surely: given || touches });
  }
  return [...found.values()].slice(0, 4);
};

/** Whether the claim touches on what is private or could harm the person it names. */
export const touchesPrivate = (claim: string): boolean => TOUCHES.test(claim);

/** Someone in the person's own life, or an unnamed somebody. Someone who only repeated the claim does not count. */
export const isPrivateMatter = (claim: string): boolean => {
  const said = claim.replace(HEARSAY, '');
  return PRIVATE.test(said) || SOMEBODY.test(said) || [...said.matchAll(KNOWN_FROM)].some((m) => GIVEN_NAMES.has(m[1].toLowerCase()));
};

/** A page that only lists who and what goes by a name. */
const ONLY_A_LIST = /topics referred to by the same term|disambiguation|same (?:name|title)|surname|family name|given name|name list|list of (?:people|persons)|people with the name/i;
/** A few words that say the article is about a person: what they do or did, or the years of a life. */
const IS_PERSON =
  /\b(?:born|politician|president|minister|senator|congress(?:man|woman)|representative|governor|mayor|judge|jurist|lawyer|attorney|diplomat|activist|leader|actor|actress|singer|songwriter|rapper|musician|composer|artist|painter|sculptor|photographer|author|writer|novelist|poet|journalist|columnist|presenter|broadcaster|commentator|comedian|director|producer|model|dancer|chef|designer|architect|athlete|footballer|player|cricketer|golfer|boxer|wrestler|cyclist|runner|swimmer|driver|coach|manager|business(?:man|woman|person)|entrepreneur|executive|investor|billionaire|founder|philanthropist|scientist|physicist|chemist|biologist|economist|engineer|inventor|mathematician|philosopher|historian|professor|academic|researcher|physician|doctor|surgeon|psychologist|astronaut|aviator|officer|general|admiral|soldier|king|queen|prince|princess|duke|duchess|emperor|empress|monarch|ruler|pope|bishop|archbishop|cardinal|priest|preacher|theologian|saint|criminal|murderer|killer|fraudster|youtuber|streamer|influencer|personality|socialite|theorist|explorer|spy|whistleblower|programmer|hacker)\b|\(\s*(?:b\.|c\.)?\s*\d{3,4}\s?[\u2013-]\s?\d{0,4}\s*\)|\b\d{3,4}\s?[\u2013-]\s?\d{3,4}\b/i;
/** "2012 film about a singer" is not a singer. */
const IS_WORK = /^(?:(?:\d{4}|american|british|\w+-language)\s+)*(?:[a-z-]+\s+)?(?:film|movie|novel|book|series|television|tv|song|single|album|play|musical|opera|painting|video game|podcast)\b/i;

/** `shared`: several people go by it. `thing`: an article, and not about a person. */
export type PersonCheck = 'public' | 'private' | 'shared' | 'thing' | 'unknown';
/** A person counts as public when an encyclopedia has an article about a person under that very name. */
export const personCheck = async (name: string, o: { signal?: AbortSignal; timeoutMs?: number }): Promise<PersonCheck> => {
  try {
    const hits = await wikiSearch('en.wikipedia.org', name, 5, o);
    const want = plain(name);
    const exact = hits.filter((h) => [h.title, h.title.replace(/\s*\(.*\)$/, ''), h.matched ?? ''].some((t) => plain(t) === want) && !/fictional|character/i.test(`${h.title} ${h.description ?? ''}`));
    const isList = (h: (typeof hits)[number]): boolean => ONLY_A_LIST.test(`${h.title} ${h.description ?? ''}`);
    const own = exact.filter((h) => !isList(h));
    // The page of that plain name is the one most people mean. When that page is only a list, nobody is.
    const plainOne = own.find((h) => plain(h.title) === want || plain(h.matched ?? '') === want);
    const one = plainOne ?? (exact.some((h) => isList(h) && plain(h.title) === want) || own.length > 1 ? undefined : own[0]);
    if (!one) return exact.length ? 'shared' : 'private';
    return one.description && (IS_WORK.test(one.description) || !IS_PERSON.test(one.description)) ? 'thing' : 'public';
  } catch {
    return 'unknown';
  }
};

const JUDGES = /\b(?:liars?|lied|lies|lying|crooks?|criminals?|fraudsters?|frauds?|scammers?|evil|idiots?|stupid|crazy|insane|guilty|conspiracy theorists?|hoaxers?)\b/i;

/**
 * The assistant's own sentence, or undefined when it says something the quotes do not. A figure has to stand in a quote
 * or in the claim; no share or chance that something is true; no quotation; no judgement on a person.
 */
export const checkedSentence = (v: unknown, quotes: readonly string[], claim: string, max = 220): string | undefined => {
  if (typeof v !== 'string') return undefined;
  const s = v.replace(/[*_`#>]+/g, '').replace(/\s*[\u2014\u2013]\s*/g, ', ').replace(/\s+/g, ' ').trim();
  if (s.length < 12 || s.length > max || /["\u201c\u201d]|https?:|!/.test(s) || JUDGES.test(s)) return undefined;
  const known = `${quotes.join(' \n ')} \n ${claim}`;
  const figures = s.match(/\d[\d.,]*%?/g) ?? [];
  if (figures.some((f) => !isOnPage(known, f.replace(/[.,]+$/, '')) || (f.endsWith('%') && !known.includes(f)))) return undefined;
  if (/\b(?:percent|per cent|probability|chance|odds|certainty)\b/i.test(s) && !/\b(?:percent|per cent|probability|chance|odds|certainty)\b/i.test(known)) return undefined;
  return /[.?]$/.test(s) ? s : `${s}.`;
};
