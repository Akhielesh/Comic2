// The number or letter of a list's item, written the way the file asks for it, and the counting itself as Word does it.

const roman = (n: number): string => {
  if (n < 1 || n > 32767) return String(n);
  let out = '';
  let left = n;
  for (const [value, letters] of [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']] as const)
    while (left >= value) {
      out += letters;
      left -= value;
    }
  return out;
};
/** Word's letters after z: aa, bb, cc. */
const repeated = (n: number, letters: string): string => {
  if (n < 1) return '';
  const all = [...letters];
  return all[(n - 1) % all.length].repeat(Math.min(20, Math.floor((n - 1) / all.length) + 1));
};
/** A spreadsheet's letters after z: aa, ab, ac. */
export const letters = (n: number, first = 'a'): string => {
  let out = '';
  for (let i = n; i > 0; i = Math.floor((i - 1) / 26)) out = String.fromCharCode(first.charCodeAt(0) + ((i - 1) % 26)) + out;
  return out;
};
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = '. . twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const cardinal = (n: number): string => {
  if (n < 0 || n > 999_999) return String(n);
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '');
  if (n < 1000) return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` ${cardinal(n % 100)}` : ''}`;
  return `${cardinal(Math.floor(n / 1000))} thousand${n % 1000 ? ` ${cardinal(n % 1000)}` : ''}`;
};
const ORDINALS: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
const ordinalWords = (n: number): string => cardinal(n).replace(/[a-z]+$/, (last) => ORDINALS[last] ?? (last.endsWith('y') ? `${last.slice(0, -1)}ieth` : `${last}th`));
const ordinal = (n: number): string => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;
const big = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

const CN = '〇一二三四五六七八九';
const chinese = (n: number, digits = CN, ten = '十', hundred = '百', thousand = '千'): string => {
  if (n <= 0 || n > 9999) return [...String(n)].map((d) => digits[Number(d)] ?? d).join('');
  let out = '';
  let gap = false;
  for (const [unit, sign] of [[1000, thousand], [100, hundred], [10, ten], [1, '']] as const) {
    const d = Math.floor(n / unit) % 10;
    if (!d) {
      gap ||= out !== '';
      continue;
    }
    if (gap) out += digits === CN ? '零' : '';
    gap = false;
    out += (unit === 10 && d === 1 && !out ? '' : digits[d]) + sign;
  }
  return out;
};
const HEBREW: readonly [number, string][] = [[400, 'ת'], [300, 'ש'], [200, 'ר'], [100, 'ק'], [90, 'צ'], [80, 'פ'], [70, 'ע'], [60, 'ס'], [50, 'נ'], [40, 'מ'], [30, 'ל'], [20, 'כ'], [10, 'י'], [9, 'ט'], [8, 'ח'], [7, 'ז'], [6, 'ו'], [5, 'ה'], [4, 'ד'], [3, 'ג'], [2, 'ב'], [1, 'א']];
const hebrew = (n: number): string => {
  let out = '';
  for (let left = n; left > 0; ) {
    if (left === 15 || left === 16) return `${out}ט${left === 15 ? 'ו' : 'ז'}`;
    const [value, letter] = HEBREW.find(([v]) => v <= left) as [number, string];
    out += letter;
    left -= value;
  }
  return out;
};
const inScript = (n: number, zero: number): string => [...String(n)].map((d) => (/\d/.test(d) ? String.fromCodePoint(zero + Number(d)) : d)).join('');
const KATAKANA = 'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲン';
const IROHA = 'イロハニホヘトチリヌルヲワカヨタレソツネナラムウヰノオクヤマケフコエテアサキユメミシヱヒモセスン';
const GANADA = '가나다라마바사아자차카타파하';
const CHOSUNG = 'ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ';

/** `format` as Word names it (`lowerRoman`). An unknown one counts in figures. */
export const numberIn = (n: number, format: string | undefined): string => {
  switch (format) {
    case 'none':
      return '';
    case 'decimalZero':
      return String(n).padStart(2, '0');
    case 'upperRoman':
      return roman(n);
    case 'lowerRoman':
      return roman(n).toLowerCase();
    case 'upperLetter':
      return repeated(n, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ');
    case 'lowerLetter':
      return repeated(n, 'abcdefghijklmnopqrstuvwxyz');
    case 'lowerGreek':
      return repeated(n, 'αβγδεζηθικλμνξοπρστυφχψω');
    case 'ordinal':
      return ordinal(n);
    case 'cardinalText':
      return big(cardinal(n));
    case 'ordinalText':
      return big(ordinalWords(n));
    case 'numberInDash':
      return `- ${n} -`;
    case 'chicago':
      return repeated(n, '*†‡§');
    case 'hex':
      return n.toString(16).toUpperCase();
    case 'decimalEnclosedCircle':
    case 'decimalEnclosedCircleChinese':
      return n >= 1 && n <= 20 ? String.fromCodePoint(0x245f + n) : n >= 21 && n <= 35 ? String.fromCodePoint(0x323c + n) : String(n);
    case 'decimalEnclosedParen':
      return n >= 1 && n <= 20 ? String.fromCodePoint(0x2473 + n) : `(${n})`;
    case 'decimalEnclosedFullstop':
      return `${n}.`;
    case 'chineseCounting':
    case 'chineseCountingThousand':
    case 'taiwaneseCounting':
    case 'taiwaneseCountingThousand':
    case 'japaneseCounting':
    case 'koreanCounting':
      return chinese(n);
    case 'chineseLegalSimplified':
      return chinese(n, '零壹贰叁肆伍陆柒捌玖', '拾', '佰', '仟');
    case 'ideographLegalTraditional':
    case 'japaneseLegal':
      return chinese(n, '零壹貳參肆伍陸柒捌玖', '拾', '佰', '仟');
    case 'ideographDigital':
    case 'japaneseDigitalTenThousand':
    case 'taiwaneseDigital':
    case 'koreanDigital2':
      return [...String(n)].map((d) => CN[Number(d)] ?? d).join('');
    case 'ideographTraditional':
      return repeated(n, '甲乙丙丁戊己庚辛壬癸');
    case 'ideographZodiac':
      return repeated(n, '子丑寅卯辰巳午未申酉戌亥');
    case 'aiueo':
    case 'aiueoFullWidth':
      return repeated(n, KATAKANA);
    case 'iroha':
    case 'irohaFullWidth':
      return repeated(n, IROHA);
    case 'ganada':
      return repeated(n, GANADA);
    case 'chosung':
      return repeated(n, CHOSUNG);
    case 'hebrew1':
      return hebrew(n);
    case 'hebrew2':
      return repeated(n, 'אבגדהוזחטיכלמנסעפצקרשת');
    case 'arabicAlpha':
      return repeated(n, 'أبتثجحخدذرزسشصضطظعغفقكلمنهوي');
    case 'arabicAbjad':
      return repeated(n, 'أبجدهوزحطيكلمنسعفصقرشتثخذضظغ');
    case 'hindiNumbers':
      return inScript(n, 0x966);
    case 'hindiVowels':
      return repeated(n, 'कखगघङचछजझञटठडढणतथदधनपफबभमयरलवशषसह');
    case 'thaiNumbers':
      return inScript(n, 0xe50);
    case 'thaiLetters':
      return repeated(n, 'กขคงจฉชซฌญฎฏฐฑฒณดตถทธนบปผฝพฟภมยรลวศษสหฬอฮ');
    case 'russianLower':
      return repeated(n, 'абвгдежзиклмнопрстуфхцчшщэюя');
    case 'russianUpper':
      return repeated(n, 'АБВГДЕЖЗИКЛМНОПРСТУФХЦЧШЩЭЮЯ');
    case 'bengaliNumbers':
      return inScript(n, 0x9e6);
    default:
      return String(n);
  }
};

export interface ListLevel {
  start: number;
  format: string;
  /** "%1.%2)" */
  text: string;
  /** The level that starts this one over: a level above by default, never with 0. */
  restart?: number;
  /** Every number of it in figures, whatever the levels above say. */
  legal?: boolean;
  /** The font a bullet is set in. */
  font?: string;
}

/** Signs of a list that mean something of their own (a ticked box) and are shown; every other bullet is a bullet. */
export const meaningfulBullet = (sign: string): string | undefined => (/^[☐☑☒✓✔✗✘❑❒➔→⇨]$/u.test(sign) ? sign : undefined);

/** A label stands beside a line: what a file writes there is no longer than this, however its levels are put together. */
const LABEL = 200;

/** Counts the lists of one file. `list` is what shares a count; `use` one use of it, which may start it over once. */
export class ListCounter {
  private readonly at = new Map<string, (number | undefined)[]>();
  private readonly started = new Set<string>();

  next(list: string, use: string, level: number, levels: readonly (ListLevel | undefined)[], startOver?: number): string {
    let now = this.at.get(list);
    if (!now) this.at.set(list, (now = []));
    const own = levels[level];
    const first = `${use}/${level}`;
    if (startOver !== undefined && !this.started.has(first)) now[level] = startOver;
    else now[level] = now[level] === undefined ? (own?.start ?? 1) : (now[level] as number) + 1;
    this.started.add(first);
    for (let deeper = level + 1; deeper < 9; deeper += 1) {
      const restart = levels[deeper]?.restart;
      if (restart === undefined || (restart !== 0 && level < restart)) now[deeper] = undefined;
    }
    const label = (own?.text ?? '%1.').slice(0, LABEL).replace(/%([1-9])/g, (_, digit: string) => {
      const l = Number(digit) - 1;
      const n = now[l] ?? (levels[l]?.start ?? 1) - 1;
      return numberIn(n, own?.legal && levels[l]?.format !== 'none' ? 'decimal' : levels[l]?.format);
    });
    return label.length > LABEL ? label.slice(0, LABEL) : label;
  }
}
