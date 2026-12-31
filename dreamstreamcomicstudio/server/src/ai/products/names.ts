// Which product a line of text is about. Shops write one product in many ways ("Bosch 300 Series 24" Dishwasher -
// Stainless, SHE53C85N"), a guide writes it in another ("Best overall: Bosch SHE53C85N"), and two names can differ by a
// single word that makes them two products ("Pro", "Mini"). Everything here is plain matching on words.

const COMBINING = /[\u0300-\u036f]/g;
export const tidy = (s: unknown): string => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');

/** A name or a title. What is longer than this is a page's own text, and its end names nothing. */
const MOST_READ = 1_000;
export const wordsOf = (s: string): string[] =>
  s
    .slice(0, MOST_READ)
    .normalize('NFKD')
    .replace(COMBINING, '')
    .toLowerCase()
    .replace(/[’']s\b/g, '')
    // "S24+" is the S24 Plus, another phone than the S24.
    .replace(/([a-z0-9])\+(?![a-z0-9])/g, '$1 plus')
    .split(/[^a-z0-9.+-]+/)
    .map((w) => w.replace(/^[.+-]+|[.-]+$/g, ''))
    .filter(Boolean);

/** Sizes, amounts and years look like model numbers and are not: "256gb", "18v", "24in", "12-cup", "1080p", "2026". */
const MEASURE = /^\d+(?:[.x-]\d+)*-?(?:gb|tb|mb|mah|wh|kwh|w|kw|v|hz|khz|ghz|mhz|in|inch|cm|mm|m|ft|l|ml|oz|lb|lbs|kg|g|qt|cup|cups|pack|piece|pc|pcs|person|k|p|d|mp|nits|db|dba|btu|psi|bar|hp|rpm|yr|year|years|hour|hours|hr|min|days?|speed|in-1|st|nd|rd|th|pro|x)$/;
export const isModelNumber = (word: string): boolean => {
  const flat = word.replace(/[-.]/g, '');
  return flat.length >= 3 && /\d/.test(flat) && /[a-z]/.test(flat) && !MEASURE.test(word) && !MEASURE.test(flat);
};
const flat = (w: string): string => w.replace(/[^a-z0-9]/g, '');

/** Words that make another product of the same name. */
const VARIANTS = new Set(['pro', 'max', 'mini', 'plus', 'ultra', 'lite', 'se', 'air', 'junior', 'jr', 'kids', 'xl', 'slim', 'nano', 'fe', 'edge', 'neo', 'studio', 'elite', 'premium', 'classic', 'go', 'mark', 'mk', 'ii', 'iii', 'iv', '2nd', '3rd', 'refurbished', 'renewed']);
/** Of these, the ones a shop also writes as praise. A maker's full number already tells such a product apart. */
const PRAISE = new Set(['air', 'elite', 'premium', 'classic', 'go', 'studio', 'edge', 'neo', 'kids', 'junior', 'jr']);
/** "Air purifier" and "mini fridge" are kinds of thing, not the Air or the Mini of another one. */
const OF_A_KIND = /^(?:purifiers?|fryers?|conditioners?|compressors?|mattress(?:es)?|beds?|pumps?|coolers?|fridges?|refrigerators?|freezers?|splits?|pc|projectors?|ovens?|speakers?|mixers?|walkers?)$/;
const variantAt = (words: readonly string[], i: number): boolean => VARIANTS.has(words[i]) && !((words[i] === 'air' || words[i] === 'mini') && OF_A_KIND.test(words[i + 1] ?? ''));
/** Words that end a name: what follows them is about something else. */
const LINKS = new Set('the a an and or with for of in by to from on at vs'.split(' '));
/** Words that say nothing about which product it is. */
const FILLER = new Set([
  ...LINKS,
  ...'new best our official series model gen generation black white silver grey gray blue red green pink stainless steel matte size color colour edition version review reviews test tested hands-on specs specifications price buy shop online store women womens men mens unisex unlocked genuine original brand'.split(' ')
]);

const telling = (name: string): string[] => wordsOf(name).filter((w) => !FILLER.has(w));
const numbersIn = (words: readonly string[]): string[] => words.filter(isModelNumber).map(flat);
/** "SHE53C85N" is one product of one maker. "S24" and "PS5" are families, and other makers use them too. */
const isWhole = (n: string): boolean => n.length >= 6;
/** What shops hang on a maker's number for a colour or a country. "VI" after "X100" is not one of them. */
const SHOP_ENDING = /^(?:b|bk|blk|w|wh|wht|gr|gy|sl|slv|sv|ss|us|uc|uk|eu|ca|na|sa)$/;

/** The words hold this one, also when it is written in pieces: "WH 1000XM5" for "WH-1000XM5". Never inside a longer one. */
const holds = (words: readonly string[], one: string): boolean =>
  words.some((_, i) => {
    let joined = '';
    for (let j = i; j < Math.min(words.length, i + 4) && joined.length < one.length; j += 1) joined += words[j];
    return joined === one;
  });
const holdsNumber = (words: readonly string[], n: string): boolean => holds(words, n) || (isWhole(n) && words.some((w) => w.startsWith(n) && SHOP_ENDING.test(w.slice(n.length))));

/** A "Pro" or a "2" right after the name's own words belongs to the name; one further on ("great for pro cooks") does not. */
const nearName = (have: readonly string[], at: number, want: ReadonlySet<string>): boolean => {
  let i = at - 1;
  while (i >= 0 && FILLER.has(have[i]) && !LINKS.has(have[i])) i -= 1;
  return i >= 0 && want.has(flat(have[i]));
};
const COUNTED = /^(?:pack|packs|piece|pieces|pcs|set|in|inch|inches|cup|cups|quart|qt|year|years|month|months|week|weeks|day|days|hour|hours|things|reasons|x|person|burner|slice|door|speed)$/;

/**
 * The text names this product. A maker's full number decides which one it is; a short one ("S24") needs the brand or
 * another word of the name beside it, and a name without a number needs every telling word. A "Pro" or "Mini" in one and
 * not in the other always makes them two products.
 */
export const namesProduct = (text: string, name: string): boolean => {
  const have = wordsOf(text);
  const words = have.map(flat);
  const want = telling(name);
  if (!want.length) return false;
  const numbers = numbersIn(want);
  const others = want.filter((w) => !isModelNumber(w) && !VARIANTS.has(w));
  const known = new Set(want.map(flat));
  const whole = numbers.some(isWhole);
  if (!want.every((w) => !VARIANTS.has(w) || (whole && PRAISE.has(w)) || words.includes(w))) return false;
  if (have.some((w, i) => variantAt(have, i) && !(whole && PRAISE.has(w)) && !known.has(w) && nearName(have, i, known))) return false;
  if (numbers.length) return numbers.every((n) => holdsNumber(words, n)) && (whole || !others.length || others.some((w) => holds(words, flat(w))));
  if (!want.every((w) => holds(words, flat(w)))) return false;
  // "Switch 2" is not the Switch, "Pocket 2-pack" is the Pocket.
  return !have.some((w, i) => /^[2-9]$/.test(w) && !known.has(w) && !COUNTED.test(have[i + 1] ?? '') && nearName(have, i, known) && want.every((x) => holds(words.slice(0, i), flat(x))));
};

/** A shop's title up to where the name ends: before a break, "with", "for" or "and". */
const headOf = (title: string): string => tidy(title.split(/\s+[-–—|•:]\s+|[,(|[]|\s+(?:with|for|featuring|including|includes|w\/|and|&)\s+/i)[0]) || tidy(title);

/** Brand and model out of a shop's title, short enough for a row: cut at the first break, with the model number kept. */
export const shortName = (title: string, max = 48): string => {
  const whole = tidy(title);
  const first = tidy(whole.split(/\s+[-–—|•:]\s+|[,(|[]|\s+(?:with|for|featuring)\s+/i)[0]) || whole;
  const number = whole.split(' ').map((w) => w.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '')).find((w) => isModelNumber(w.toLowerCase()));
  const words = first.split(' ');
  let out = '';
  for (const w of words) {
    if (`${out} ${w}`.trim().length > max) break;
    out = `${out} ${w}`.trim();
  }
  if (!out) out = first.slice(0, max).trim();
  return number && !out.toLowerCase().includes(number.toLowerCase()) && out.length + number.length < max + 14 ? `${out} ${number}` : out;
};

/** The brand is the first telling word: shops and guides both start a product with it. */
export const brandOf = (name: string): string | undefined => telling(name)[0];

/** Two names say the same thing word for word, whatever the order, the spelling and the colour. */
export const sameName = (a: string, b: string): boolean => {
  const [x, y] = [telling(a), telling(b)].map((w) => [...new Set(w.map(flat))].sort().join(' '));
  return x === y;
};

/** Two names for one product, for joining what a guide calls it with what a shop does. */
export const sameProduct = (a: string, b: string): boolean => {
  const [x, y] = [telling(a), telling(b)];
  const [nx, ny] = [numbersIn(x), numbersIn(y)];
  if (otherKind(a, b)) return false;
  if (!nx.length || !ny.length) return namesProduct(a, b) || namesProduct(b, a);
  const shared = nx.filter((n) => ny.includes(n) || holdsNumber(ny, n) || ny.some((m) => holdsNumber([n], m)));
  const whole = shared.some(isWhole);
  const variants = (s: string) => [...new Set(wordsOf(headOf(s)).filter((w, i, all) => variantAt(all, i) && !(whole && PRAISE.has(w))))].sort().join(' ');
  if (!shared.length || variants(a) !== variants(b)) return false;
  if (whole) return true;
  // A short number is not enough on its own: a Galaxy and a Moto can share one.
  const rest = (w: readonly string[]) => w.filter((v) => !isModelNumber(v) && !VARIANTS.has(v) && !/^\d/.test(v)).map(flat);
  const [ox, oy] = [rest(x), rest(y)];
  return !ox.length || !oy.length || ox.some((w) => oy.includes(w));
};

/** Kinds that makers sell under one family name: the QuietComfort Ultra headphones and the QuietComfort Ultra earbuds. */
const KINDS: readonly RegExp[] = [/\b(?:ear ?buds?|ear ?phones?|in-ear)\b/i, /\b(?:head ?phones?|over-ear|on-ear|headset)\b/i, /\b(?:sound ?bar)\b/i, /\b(?:smart ?watch|watch)\b/i, /\btablet\b/i, /\b(?:laptop|notebook)\b/i, /\b(?:tv|television)\b/i, /\bmonitor\b/i];
const otherKind = (a: string, b: string): boolean => {
  const [x, y] = [a, b].map((s) => KINDS.filter((k) => k.test(s)));
  return x.length > 0 && y.length > 0 && !x.some((k) => y.includes(k));
};

/** Parts, covers and refills that a search for the thing itself brings up. Dropped unless they were asked for. */
const ADD_ONS = /\b(?:replacement|compatible with|spare parts?|refill|sticker|decal|protector|(?:case|cover|filter|strap|charger|cable|battery|stand|mount|holder|lid|brush head|bag|rack|kit) for)\b/i;
/** Never the thing itself: whatever stands before it, "Galaxy S24 Ultra Clear Case" is a case. */
const EXTRAS = /\b(?:case|cases|cover|covers|sleeve|skin|skins|strap|straps|charger|cable|adapter|adaptor|bracket|(?:wall|tv|desk|car) mount|ear ?(?:pads?|cushions?|tips?|hooks?)|earpads|screen protector|tempered glass|controller|gamepad|faceplate|insoles?|laces)\b/gi;
/** A part of the thing, or one of its features: "Purifier H13 HEPA Filter" is still a purifier. */
const PARTS = /\b(?:filters?|battery|batteries|stand|mount|holder|lid|bag|bags|rack|dock|hose|brush|brushes|roller|attachment|band|remote|blades?)\b/gi;
/** The body of a watch is called a case too. */
const WATCH_BODY = /\b(?:alumini?um|titanium|steel|ceramic|gold|mm)\s+$/i;

/**
 * The title is for something that goes with the thing. `asked` is what the person said (a case is right when they want
 * one), `kind` the kind of thing they want ("dishwasher").
 */
export const isAddOn = (title: string, asked: string, kind = ''): boolean => {
  const said = new Set(wordsOf(`${asked} ${kind}`).map((w) => w.replace(/s$/, '')));
  const wanted = (words: string) => wordsOf(words).some((w) => said.has(w.replace(/s$/, '')));
  const m = ADD_ONS.exec(title);
  if (m && !wanted(m[0].replace(/ (?:for|with)$/i, ''))) return true;
  const head = headOf(title);
  const nouns = wordsOf(kind).filter((w) => w.length > 2 && !FILLER.has(w)).map((w) => w.replace(/s$/, ''));
  const last = nouns[nouns.length - 1];
  const thing = last ? new RegExp(`\\b[a-z]*${last.replace(/[^a-z0-9]/g, '.')}s?\\b`, 'gi') : null;
  const at = thing ? [...head.matchAll(thing)].map((x) => [x.index, x.index + x[0].length]) : [];
  for (const [words, part] of [[EXTRAS, false], [PARTS, true]] as const) {
    for (const x of head.matchAll(words)) {
      if (wanted(x[0]) || WATCH_BODY.test(head.slice(0, x.index))) continue;
      // "Stand mixer": what comes after it is the thing.
      if (at.some(([from]) => from > x.index)) continue;
      // "Air purifier H13 HEPA filter": the thing was named, and this is something it has. "Vacuum filter" is a filter.
      if (part && (!thing || at.some(([, to]) => head.slice(to, x.index).trim() !== ''))) continue;
      return true;
    }
  }
  return false;
};

/**
 * A shop's title that sells this very product. More than naming it: "Spider-Man 2 - PS5" names the PS5 and is a game,
 * "Galaxy S24 Ultra Clear Case" names the phone and is a case.
 */
export const sellsProduct = (title: string, name: string, asked = '', kind = ''): boolean => {
  if (!namesProduct(title, name) || isAddOn(title, `${asked} ${name}`, kind)) return false;
  const want = telling(name);
  const numbers = numbersIn(want);
  if (numbers.some(isWhole)) return true;
  if (otherKind(title, `${kind} ${name}`)) return false;
  if (!numbers.length) return true;
  // The number after a break, behind something else: the thing it is made for.
  const head = wordsOf(headOf(title));
  const flats = head.map(flat);
  const nouns = wordsOf(kind).map((w) => w.replace(/s$/, ''));
  const thing = flats.some((w) => nouns.some((n) => w.replace(/s$/, '') === n));
  if (!numbers.every((n) => holdsNumber(flats, n))) return thing && want.some((w) => holds(flats, flat(w)));
  // A bare number has no brand to go by, so at most the brand may stand before it: "Elden Ring PS5" is a game.
  const bare = !want.some((w) => !isModelNumber(w) && !VARIANTS.has(w));
  const before = head.slice(0, head.findIndex((w) => numbers.includes(flat(w)))).filter((w) => !FILLER.has(w));
  return !bare || thing || before.length <= 1;
};

const NOT_A_NAME = /^(?:how|what|why|when|where|which|who|should|is|are|do|does|can|the best\b.*\bfor\b|best\b(?!.*:)|our\b|other\b|more\b|frequently|faq|about|conclusion|verdict|pros|cons|specs|specifications|key|final|summary|overview|contents|related|read|also|competition|introduction|methodology|testing|buying|things|features|honou?rable|comparison|price|compare|at a glance|quick)\b/i;
/** The product a guide's heading names: "Best overall: Bosch SHE53C85N" gives "Bosch SHE53C85N". Null when it names none. */
export const nameInHeading = (heading: string): string | null => {
  const line = tidy(heading).replace(/^\d{1,2}[.)]\s*/, '');
  if (!line || line.length > 110 || line.endsWith('?')) return null;
  const parts = line.split(/\s*[:–—|]\s+|\s+-\s+/).map(tidy).filter(Boolean);
  // "Best overall: Bosch …" and "Bosch …: best overall" both happen.
  const name = parts.find((p) => !NOT_A_NAME.test(p) && !/^(?:best|top|most|runner|budget|upgrade|great|good|also)\b/i.test(p) && looksLikeName(p));
  return name ? shortName(name.replace(/\s+review$/i, ''), 60) : null;
};
/** A brand and something of its own: two words or more, a capital first, and a number or another capital after it. */
const looksLikeName = (s: string): boolean => {
  const w = s.split(' ').filter(Boolean);
  return w.length >= 2 && w.length <= 9 && /^[A-Z0-9]/.test(w[0]) && w.slice(1).some((x) => /\d/.test(x) || /^[A-Z][A-Za-z]/.test(x)) && w.filter((x) => /^[A-Z0-9]/.test(x)).length >= Math.ceil(w.length / 2);
};
