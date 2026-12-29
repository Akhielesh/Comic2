// The dates people type to the board bar: "14 March", "April 3 to 9", "tomorrow", "Christmas".
// Only a date that can be read one way is used; "03/04" is not.
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DAY = '(\\d{1,2})(?:st|nd|rd|th)?';
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const FEASTS: Record<string, [number, number]> = {
  "new year's eve": [12, 31], 'new years eve': [12, 31], "new year's day": [1, 1], "new year's": [1, 1], 'new year': [1, 1],
  "valentine's day": [2, 14], valentines: [2, 14], halloween: [10, 31], 'christmas eve': [12, 24], 'christmas day': [12, 25], christmas: [12, 25]
};

export interface FoundDate {
  start: string;
  end?: string;
  /** The words that named it, so they can be taken out of a title. */
  text: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
const isoOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const monthIndex = (m: string) => MONTHS.findIndex((x) => x.startsWith(m.toLowerCase().slice(0, 3)));

/** The next time this day comes round, or the year given; null for a day that does not exist. */
const dated = (day: number, month: number, year: string | undefined, now: Date): string | null => {
  const make = (y: number) => {
    const d = new Date(y, month, day);
    return d.getMonth() === month && d.getDate() === day ? d : null;
  };
  if (year) {
    const d = make(Number(year));
    return d && isoOf(d);
  }
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  for (const y of [now.getFullYear(), now.getFullYear() + 1, now.getFullYear() + 2, now.getFullYear() + 3, now.getFullYear() + 4]) {
    const d = make(y);
    if (d && d >= today) return isoOf(d);
  }
  return null;
};

export const findDate = (raw: string, now: Date): FoundDate | null => {
  const text = raw.toLowerCase();
  const iso = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (iso) return { start: iso[1], text: iso[0] };
  const range = (a: string | null, b: string | null, words: string): FoundDate | null => {
    if (!a) return null;
    return b && b >= a ? { start: a, end: b, text: words } : { start: a, text: words };
  };
  const re = (src: string) => text.match(new RegExp(src, 'i'));
  const to = '\\s*(?:-|–|to|until|till)\\s*';
  let m = re(`\\b${DAY}\\s+${MONTH}${to}${DAY}\\s+${MONTH}(?:,?\\s+(\\d{4}))?`);
  if (m) {
    const a = dated(+m[1], monthIndex(m[2]), m[5], now);
    return range(a, dated(+m[3], monthIndex(m[4]), m[5], a ? new Date(`${a}T00:00:00`) : now), m[0]);
  }
  m = re(`\\b${DAY}${to}${DAY}\\s+(?:of\\s+)?${MONTH}(?:,?\\s+(\\d{4}))?`);
  if (m) return range(dated(+m[1], monthIndex(m[3]), m[4], now), dated(+m[2], monthIndex(m[3]), m[4], now), m[0]);
  m = re(`\\b${MONTH}\\s+${DAY}${to}(?:${MONTH}\\s+)?${DAY}(?:,?\\s+(\\d{4}))?\\b`);
  if (m) return range(dated(+m[2], monthIndex(m[1]), m[5], now), dated(+m[4], monthIndex(m[3] ?? m[1]), m[5], now), m[0]);
  m = re(`\\b${DAY}\\s+(?:of\\s+)?${MONTH}(?:,?\\s+(\\d{4}))?\\b`);
  if (m) return range(dated(+m[1], monthIndex(m[2]), m[3], now), null, m[0]);
  m = re(`\\b${MONTH}\\s+${DAY}(?:,?\\s+(\\d{4}))?\\b`);
  if (m) return range(dated(+m[2], monthIndex(m[1]), m[3], now), null, m[0]);
  for (const [name, [month, day]] of Object.entries(FEASTS)) {
    if (new RegExp(`\\b${name}\\b`).test(text)) return range(dated(day, month - 1, undefined, now), null, name);
  }
  if (/\btomorrow\b/.test(text)) return { start: isoOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)), text: 'tomorrow' };
  m = re(`\\b(?:(?:on|this|next)\\s+)?(${DAYS.join('|')})\\b`);
  if (m) {
    const ahead = (DAYS.indexOf(m[1]) - now.getDay() + 7) % 7 || 7;
    return { start: isoOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + ahead)), text: m[0] };
  }
  return null;
};

/** Time words that are not part of a place or a topic: "Lisbon next weekend" is about Lisbon. */
export const withoutTimeWords = (raw: string): string =>
  raw
    .replace(/\b(?:for\s+)?(?:the\s+|this\s+|next\s+|coming\s+)(?:week(?:end)?|month|year|spring|summer|autumn|fall|winter|easter|christmas)\b/gi, ' ')
    .replace(new RegExp(`\\b(?:in|this|next)\\s+${MONTH}\\b`, 'gi'), ' ')
    .replace(/\bfor\s+(?:a|an|\d+|two|three|four|five|six|seven|ten)\s+(?:days?|nights?|weeks?|weekend|months?)\b/gi, ' ')
    .replace(/\b(?:in\s+(?:a|\d+)\s+(?:days?|weeks?|months?)|soon|tomorrow|today|tonight)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
