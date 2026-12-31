// "creaeta tictac toe gaem": people type fast, and a request must not be missed for a letter. The words that decide
// what is being asked for are put right before they are matched; every other word stays as it was typed.

const VERBS = 'build make create design generate write develop craft prototype draft prepare redesign convert transform draw turn need want give show';
const THINGS =
  'website websites webpage webpages landing page pages portfolio game games application calculator interface dashboard mockup mockups prototype simulator ' +
  'stopwatch countdown animation code html slides slideshow presentation presentations powerpoint deck decks image images picture pictures photo photos ' +
  'illustration illustrations drawing poster logo';
const WORDS = [...new Set(`${VERBS} ${THINGS}`.split(' '))];
const KNOWN = new Set(WORDS);

/** Real words one slip away from one of the above. */
const OTHER_WORDS = new Set(['crate', 'crates', 'crated', 'sides', 'side', 'mage', 'mages', 'rite', 'rites', 'shoe', 'shoes', 'sow', 'weed', 'wand', 'went', 'gave', 'dice', 'nerd', 'tern', 'mark', 'lading', 'wart', 'desk', 'desks', 'duck', 'dock', 'photon', 'photons', 'coda', 'coed', 'geode', 'wane', 'ward', 'warn', 'paged', 'gauge', 'pager', 'pagers', 'drawl', 'drawn', 'burn', 'learn', 'turnip', 'raft', 'writ', 'cremate', 'sliders', 'interfere', 'interlace', 'preservation', 'stimulator', 'stimulators']);

/** Letters added, dropped or swapped with their neighbour, and changed letters where the word is long enough to be sure. */
const slips = (typed: string, word: string, changed: boolean): number => {
  const rows = [Array.from({ length: word.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= typed.length; i++) {
    rows.push([i]);
    for (let j = 1; j <= word.length; j++) {
      const same = typed[i - 1] === word[j - 1];
      let cost = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, same ? rows[i - 1][j - 1] : changed ? rows[i - 1][j - 1] + 1 : Infinity);
      if (i > 1 && j > 1 && typed[i - 1] === word[j - 2] && typed[i - 2] === word[j - 1]) cost = Math.min(cost, rows[i - 2][j - 2] + 1);
      rows[i][j] = cost;
    }
  }
  return rows[typed.length][word.length];
};

const meant = (typed: string): string | null => {
  if (KNOWN.has(typed)) return typed;
  if (typed.length < 4 || OTHER_WORDS.has(typed)) return null;
  for (const word of WORDS) {
    if (Math.abs(word.length - typed.length) > 2) continue;
    // "gamer", "designs", "created": another form of the word, not a slip.
    if (typed.startsWith(word) || word === `${typed}s` || (typed.length > 4 && word.startsWith(typed.slice(0, -1)) && /(?:ed|er|or|ing|s)$/.test(typed))) continue;
    // Two slips only inside a long word: "calculation", "transfer" and "replication" end or start unlike the word they resemble.
    const inside = word.length >= 9 && typed[0] === word[0] && typed.at(-1) === word.at(-1);
    if (slips(typed, word, word.length >= 8) <= (inside ? 2 : 1)) return word;
  }
  return null;
};

/** As much of a long message as is read for what it asks: that stands at its start or at its end, around what was pasted. */
const READ = 4_000;
const ends = (text: string): string => (text.length > READ ? `${text.slice(0, READ / 2)}\n${text.slice(-READ / 2)}` : text);

const fix = (raw: string): string => {
  const typed = raw.toLowerCase();
  if (KNOWN.has(typed) || OTHER_WORDS.has(typed)) return raw;
  if (typed.endsWith('a') && KNOWN.has(typed.slice(0, -1))) return `${typed.slice(0, -1)} a`;
  if (typed.startsWith('a') && KNOWN.has(typed.slice(1))) return `a ${typed.slice(1)}`;
  return meant(typed) ?? (typed.endsWith('a') && typed.length > 5 ? meant(typed.slice(0, -1)) : null) ?? raw;
};

/** The text with slips in the deciding words put right. An article stuck to one ("acode", "createa") is parted from it.
 *  Only for reading what is asked: of a very long text it gives back the start and the end. */
export const fixTypos = (text: string): string => ends(text || '').replace(/(?<!\p{L})[a-z]{4,14}(?!\p{L})/giu, fix);
