// Who stands behind an address: which body, which government, and whether it is speaking about itself. Pure lookups on
// the name of the site and the words of the claim, used by the server when it sorts pages into kinds and by
// shared/evidence/strength.ts when it counts separate voices.

/** Bodies whose job is to weigh the science or keep the numbers. */
export const WEIGHS =
  /(?:^|\.)(?:who\.int|paho\.org|unaids\.org|cdc\.gov|nih\.gov|fda\.gov|nasa\.gov|noaa\.gov|weather\.gov|usgs\.gov|epa\.gov|nist\.gov|census\.gov|bls\.gov|cancer\.gov|medlineplus\.gov|usda\.gov|energy\.gov|europa\.eu|ipcc\.ch|iaea\.org|wmo\.int|fao\.org|ilo\.org|unesco\.org|unep\.org|unhcr\.org|ohchr\.org|nhs\.uk|nice\.org\.uk|ons\.gov\.uk|metoffice\.gov\.uk|ukhsa\.gov\.uk|rki\.de|canada\.ca|healthdirect\.gov\.au|nationalacademies\.org|royalsociety\.org|worldbank\.org|imf\.org|oecd\.org|un\.org|unicef\.org|cochrane\.org)$/i;

/** A politician's, a party's or a government office's own voice, whatever the address ends in. */
const POLITICS =
  /^(?!(?:clerk|docs|history|disclosures?)\.)[a-z0-9-]+\.house\.gov$|^(?!(?:lda|disclosure|efdsearch|history)\.)[a-z0-9-]+\.senate\.gov$|(?:^|\.)(?:whitehouse\.gov|pm\.gov\.au|number10\.gov\.uk|kremlin\.ru|gop\.com|democrats\.org|dnc\.org|rnc\.org|dccc\.org|nrsc\.org|dscc\.org|labour\.org\.uk|conservatives\.com|libdems\.org\.uk|reformparty\.uk|greenparty\.org\.uk|snp\.org|liberal\.ca|conservative\.ca|ndp\.ca|alp\.org\.au|liberal\.org\.au|greens\.org\.au|bjp\.org|inc\.in|spd\.de|cdu\.de|afd\.de)$|[a-z-]for(?:president|congress|senate|governor|mayor)\.[a-z.]{2,6}$/i;
export const isPolitics = (host: string): boolean => POLITICS.test(host.toLowerCase().replace(/^www\./, ''));

/** Universities, hospitals that teach, and medical bodies: they sum up what is known on their subject. */
const LEARNED =
  /\.(?:edu|ac\.[a-z]{2}|edu\.[a-z]{2})$|(?:^|\.)(?:cancer\.org|heart\.org|stroke\.org|lung\.org|diabetes\.org|kidney\.org|alz\.org|aap\.org|healthychildren\.org|acog\.org|acc\.org|ama-assn\.org|apa\.org|psychiatry\.org|aad\.org|aao\.org|ada\.org|mouthhealthy\.org|cancerresearchuk\.org|bhf\.org\.uk|diabetes\.org\.uk|alzheimers\.org\.uk|mayoclinic\.org|clevelandclinic\.org|hopkinsmedicine\.org|mskcc\.org|mdanderson\.org|chop\.edu|poison\.org)$/i;
export const isLearned = (host: string): boolean => LEARNED.test(host);

const STATES =
  'al|ak|az|ar|ca|co|ct|de|fl|ga|hi|id|il|in|ia|ks|ky|la|me|md|ma|mi|mn|ms|mo|mt|ne|nv|nh|nj|nm|ny|nc|nd|oh|ok|or|pa|ri|sc|sd|tn|tx|ut|vt|va|wa|wv|wi|wy|dc|' +
  'alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|mass|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|newjersey|newmexico|ohio|oklahoma|oregon|pennsylvania|rhodeisland|tennessee|texas|utah|vermont|virginia|washington|westvirginia|wisconsin|wyoming';
const STATE_LABEL = new RegExp(`^(?:${STATES})$`);
/** "azsos", "georgiavotes": the state and then its office. */
const STATE_OFFICE = new RegExp(`^(${STATES})(?:sos|votes?|elections?|courts?|dph|health|ag)$`);
const LOCAL = /(?:county|city|town|village|borough|township)/;
/** Other branches than the government of the day: courts, parliament's own auditors. */
const OTHER_BRANCH = /(?:^|\.)(?:uscourts|supremecourt|gao|cbo|govinfo|congress)\.gov$|(?:^|\.)(?:parliament|judiciary)\.uk$|(?:^|\.)(?:nao\.org\.uk|supremecourt\.uk)$/;
const AUSTRALIAN = /\.(nsw|vic|qld|wa|sa|tas|act|nt)\.gov\.au$/;

/** The site itself, without "news.", "m." or "en." in front. */
const tail = (host: string): string => {
  const parts = host.split('.');
  const short = parts.length > 2 && parts[parts.length - 1].length === 2 && /^(?:co|com|org|net|ac|edu|gov|go|or|ne|gob|gouv|nom)$/.test(parts[parts.length - 2]);
  return parts.slice(short ? -3 : -2).join('.');
};
/** Sites where every name in front is a different writer. */
const SHARED = /(?:^|\.)(?:substack|blogspot|wordpress|tumblr|blogger|github|medium|wixsite|weebly|typepad|livejournal)\.[a-z]{2,4}$|\.ghost\.io$/;
const SAME: Record<string, string> = { 'bbc.co.uk': 'bbc.com', 'gc.ca': 'canada.ca' };

/**
 * The voice behind a site. One government is one voice, however many of its offices answer: they answer to the same
 * people. A state, a town, a court and another country are voices of their own.
 */
export const voiceOf = (site: string): string => {
  const host = site.toLowerCase().replace(/^www\./, '');
  if (OTHER_BRANCH.test(host)) return tail(host);
  if (/\.(?:gov|mil)$/.test(host)) {
    const label = host.split('.').slice(-2)[0];
    const state = STATE_LABEL.exec(label)?.[0] ?? STATE_OFFICE.exec(label)?.[1];
    return state ? `gov:us-${state}` : LOCAL.test(label) ? tail(host) : 'gov:us';
  }
  if (/(?:^|\.)(?:gov\.uk|nhs\.uk|mod\.uk)$/.test(host)) return 'gov:uk';
  const state = AUSTRALIAN.exec(host)?.[1];
  if (state) return `gov:au-${state}`;
  const land = /\.(?:gov|gouv|gob|govt|go|gc|admin|mil|gub|guv)\.([a-z]{2})$/.exec(`.${host}`)?.[1];
  if (land) return `gov:${land}`;
  if (SHARED.test(host)) return host;
  const own = tail(host);
  return SAME[own] ?? own;
};

const GOVERNS =
  /\b(?:governments?|ministr(?:y|ies)|ministers?|president(?:s|ial)?|prime minister|administration|regime|white house|kremlin|pentagon|congress|senate|parliament|police|sheriffs?|army|navy|air force|marines|military|troops|soldiers|(?:security|armed|special) forces|secret service|intelligence (?:agency|agencies|services?)|border (?:guards?|patrol|force)|embassy|embassies|mayors?|governors?|councils?|officials?|authorit(?:y|ies)|state media|federal|(?:the|a) (?:agency|department|bureau|commission)|cover(?:ed|ing|s)?[- ]?up)\b/i;
const NAMED_BY: Record<string, RegExp> = {
  us: /\b(?:U\.?S\.?A?\b|United States|America(?:n|ns)?\b|Washington\b)/,
  uk: /\b(?:U\.?K\.?\b|United Kingdom|Brit(?:ain|ish)\b|England\b|English\b)/i,
  fr: /\bfrench\b/i, es: /\bspanish\b/i, nl: /\b(?:dutch|holland)\b/i, ch: /\bswiss\b/i, pl: /\bpolish\b/i, dk: /\bdanish\b/i, ie: /\birish\b/i, cn: /\bchinese\b/i, tr: /\bturk(?:ey|ish)\b/i, ph: /\bfilipinos?\b/i, gr: /\bgreek\b/i, se: /\bswedish\b/i, fi: /\bfinnish\b/i, eu: /\b(?:EU|European Union|European Commission)\b/
};
const LANDS = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;
const landNamed = (land: string, claim: string): boolean => {
  if (NAMED_BY[land]?.test(claim)) return true;
  if (!/^[a-z]{2}$/.test(land)) return false;
  let name: string | undefined;
  try {
    name = LANDS?.of(land.toUpperCase());
  } catch {
    return false;
  }
  // "Israel" and "Israeli", "Iran" and "Iranian": the name itself with a letter or two after it.
  return Boolean(name && name.length > 3 && new RegExp(`\\b${name.replace(/[^\p{L} ]/gu, '.')}`, 'iu').test(claim));
};

/**
 * Whether an official page answers for the body or the government behind it: then it is a party to the question and not
 * a judge of it. On a question of science only a body that is itself named is one.
 */
export const speaksOfItself = (site: string, claim: string, about: 'science' | 'event' | 'other'): boolean => {
  const host = site.toLowerCase().replace(/^www\./, '');
  // Named by its letters, as people write them: "the CDC", "NASA". "health.gov" is not named by the word health.
  if (host.split('.').slice(0, -1).some((l) => l.length > 2 && l.length < 9 && new RegExp(`\\b${l.replace(/[^a-z0-9]/g, '').toUpperCase()}\\b`).test(claim))) return true;
  if (/(?:^|\.)who\.int$/.test(host) && /\bWorld Health Organi[sz]ation\b/i.test(claim)) return true;
  if (about === 'science') return false;
  const voice = voiceOf(host);
  // A court, a body of many countries and a learned society do not answer for a government.
  if (!voice.startsWith('gov:') && !/(?:^|\.)europa\.eu$/.test(host)) return false;
  if (GOVERNS.test(claim)) return true;
  // The offices that keep the numbers are asked for exactly those.
  return !WEIGHS.test(host) && landNamed(voice.startsWith('gov:') ? voice.slice(4, 6) : 'eu', claim);
};
