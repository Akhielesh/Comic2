// Languages as library catalogues write them (three letters) and as the web does (two).

const TAGS: Record<string, string> = {
  eng: 'en', fre: 'fr', fra: 'fr', ger: 'de', deu: 'de', spa: 'es', ita: 'it', por: 'pt', rus: 'ru', jpn: 'ja', chi: 'zh', zho: 'zh',
  dut: 'nl', nld: 'nl', swe: 'sv', dan: 'da', nor: 'no', nob: 'nb', nno: 'nn', fin: 'fi', ice: 'is', isl: 'is', pol: 'pl', cze: 'cs', ces: 'cs',
  slo: 'sk', slk: 'sk', slv: 'sl', hun: 'hu', rum: 'ro', ron: 'ro', bul: 'bg', gre: 'el', ell: 'el', tur: 'tr', ara: 'ar', heb: 'he', per: 'fa', fas: 'fa',
  hin: 'hi', ben: 'bn', tam: 'ta', tel: 'te', mar: 'mr', urd: 'ur', guj: 'gu', mal: 'ml', kan: 'kn', pan: 'pa', kor: 'ko', vie: 'vi', tha: 'th',
  ind: 'id', may: 'ms', msa: 'ms', ukr: 'uk', srp: 'sr', scr: 'hr', hrv: 'hr', bos: 'bs', mac: 'mk', mkd: 'mk', alb: 'sq', sqi: 'sq', lit: 'lt', lav: 'lv', est: 'et',
  cat: 'ca', glg: 'gl', baq: 'eu', eus: 'eu', wel: 'cy', cym: 'cy', gle: 'ga', lat: 'la', epo: 'eo', afr: 'af', swa: 'sw', arm: 'hy', hye: 'hy', geo: 'ka', kat: 'ka',
  yid: 'yi', san: 'sa', nep: 'ne', sin: 'si', tgl: 'tl', mon: 'mn', bel: 'be'
};
const CODES: Record<string, string> = Object.fromEntries(Object.entries(TAGS).reverse().map(([code, tag]) => [tag, code]));

/** "/languages/eng" or "eng" to "en"; undefined for one that is not in the list. */
export const languageTag = (code: unknown): string | undefined => (typeof code === 'string' ? TAGS[code.trim().toLowerCase().replace(/^\/languages\//, '')] : undefined);

/** "French", in the reader's own language where the browser knows it. */
export const languageName = (tag: string, locale?: string): string => {
  try {
    const name = new Intl.DisplayNames(locale ? [locale] : ['en'], { type: 'language' }).of(tag);
    return name ? name.charAt(0).toUpperCase() + name.slice(1) : tag;
  } catch {
    return tag;
  }
};

const NAMES = new Map(Object.keys(CODES).map((tag) => [languageName(tag, 'en').toLowerCase(), tag]));
/** What somebody wrote ("French", "fr", "fr-CA", "fre") as a tag, or undefined. */
export const readLanguage = (said: unknown): string | undefined => {
  if (typeof said !== 'string') return undefined;
  const s = said.trim().toLowerCase();
  const short = s.split(/[-_]/)[0];
  return NAMES.get(s) ?? (CODES[short] ? short : TAGS[short]);
};
/** The code a library catalogue is asked with. */
export const catalogueCode = (tag: string): string | undefined => CODES[tag];
