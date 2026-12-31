// The money an amount was said in. "Under €700" and "£450" name their own money, which need not be the money of the
// country the shops are asked for; a number that is only compared with other money is a wrong answer.

const SIGN: Record<string, string> = { '€': 'EUR', '£': 'GBP', '₹': 'INR', '₩': 'KRW', '₺': 'TRY', '₪': 'ILS', '₱': 'PHP', '₫': 'VND', '฿': 'THB', '₦': 'NGN' };
const CODE = /\b(usd|eur|gbp|cad|aud|nzd|inr|jpy|cny|krw|chf|sek|nok|dkk|pln|czk|huf|mxn|brl|sgd|hkd|zar|aed|ils|php|thb|idr|myr)\b/i;
const WORD: [RegExp, string][] = [[/\beuros?\b/i, 'EUR'], [/\b(?:quid|sterling)\b/i, 'GBP'], [/\brupees?\b/i, 'INR'], [/\byen\b/i, 'JPY'], [/\bfrancs?\b/i, 'CHF']];
/** Money whose own sign is a plain "$", so the sign alone says nothing against it. */
const DOLLARS = new Set(['USD', 'CAD', 'AUD', 'NZD', 'SGD', 'HKD', 'MXN', 'CLP', 'COP', 'ARS', 'TWD']);

/** The code of the money that stands right beside this amount in some words, or undefined when none does. `here`: the money of the country. */
export const moneyBeside = (text: string, amount: number, here: string): string | undefined => {
  for (const m of text.slice(0, 1_000).matchAll(/(?<![\d.,])\d{1,3}(?:[,. ]\d{3}){1,3}(?!\d)(?:[.,]\d{1,2}(?!\d))?|(?<![\d.,])\d{1,9}(?:[.,]\d{1,2}(?!\d))?/g)) {
    const [before, after] = [text.slice(Math.max(0, m.index - 6), m.index), text.slice(m.index + m[0].length, m.index + m[0].length + 12)];
    const thousand = /^\s?k\b/i.test(after) ? 1_000 : 1;
    const digits = m[0].replace(/[,. ](?=\d{3}(?!\d))/g, '').replace(',', '.');
    if (Math.abs(Number(digits) * thousand - amount) > 0.01) continue;
    const near = after.replace(/^\s?k\b/i, '');
    const sign = /([€£₹₩₺₪₱₫฿₦$¥])\s?$/.exec(before)?.[1] ?? /^\s?([€£₹₩₺₪₱₫฿₦$¥])/.exec(near)?.[1];
    const code = /\b([a-z]{3})\s?\$?$/i.exec(before)?.[1] ?? /^\s?([a-z]{3})\b/i.exec(near)?.[1];
    if (code && CODE.test(code)) return code.toUpperCase();
    if (sign === '$') return DOLLARS.has(here) ? here : 'USD';
    if (sign === '¥') return here === 'CNY' ? 'CNY' : 'JPY';
    if (sign) return SIGN[sign];
    if (/^\s?(?:us )?dollars?\b/i.test(near)) return DOLLARS.has(here) ? here : 'USD';
    if (/^\s?pounds?\b/i.test(near)) return 'GBP';
    const word = WORD.find(([re]) => re.test(/^\s?[a-z]+/i.exec(near)?.[0] ?? ''));
    if (word) return word[1];
  }
  return undefined;
};

/** Where money of one country only is used, that is where the person buys when nothing else says it. */
export const HOME_OF: Readonly<Record<string, string>> = { GBP: 'GB', INR: 'IN', JPY: 'JP', CAD: 'CA', AUD: 'AU', NZD: 'NZ', KRW: 'KR', SEK: 'SE', NOK: 'NO', DKK: 'DK', PLN: 'PL', MXN: 'MX', BRL: 'BR' };
