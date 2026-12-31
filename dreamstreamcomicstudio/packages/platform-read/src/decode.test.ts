// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { decodeWords } from './decode.js';

/** Words in an old encoding: every character looked up in the decoder's own table. */
const encode = (words: string, encoding: string): Uint8Array => {
  const decoder = new TextDecoder(encoding);
  const table = new Map<string, number[]>();
  for (let b = 0; b < 256; b += 1) table.set(decoder.decode(new Uint8Array([b])), [b]);
  if (/jis|jp|gb|big5|kr/.test(encoding)) {
    for (let a = 0x81; a < 0xff; a += 1) {
      for (let b = 0x40; b < 0xff; b += 1) {
        const c = decoder.decode(new Uint8Array([a, b]));
        if ([...c].length === 1 && c !== '\ufffd' && !table.has(c)) table.set(c, [a, b]);
      }
    }
  }
  return new Uint8Array([...words].flatMap((c) => table.get(c) ?? [0x3f]));
};
const SAID: Record<string, string> = {
  'windows-1251': 'Все счастливые семьи похожи друг на друга, каждая несчастливая семья несчастлива по-своему.\nВсё смешалось в доме Облонских.',
  'koi8-r': 'Все счастливые семьи похожи друг на друга, каждая несчастливая семья несчастлива по-своему. Все смешалось в доме Облонских.',
  'windows-1253': 'Όλες οι ευτυχισμένες οικογένειες μοιάζουν μεταξύ τους, κάθε δυστυχισμένη οικογένεια είναι δυστυχισμένη με τον δικό της τρόπο.',
  'windows-1255': 'כל המשפחות המאושרות דומות זו לזו, כל משפחה אומללה אומללה בדרכה שלה. הכול נעשה אנדרלמוסיה בבית אובלונסקי.',
  'windows-1256': 'كل العائلات السعيدة تتشابه، ولكل عائلة تعيسة طريقتها الخاصة في التعاسة. اختلط كل شيء في منزل أوبلونسكي.',
  shift_jis: '幸福な家庭はすべて互いに似かよったものであり、不幸な家庭はどこもその不幸のおもむきが異なっているものである。',
  'euc-jp': '幸福な家庭はすべて互いに似かよったものであり、不幸な家庭はどこもその不幸のおもむきが異なっているものである。',
  'euc-kr': '행복한 가정은 모두 고만고만하지만 무릇 불행한 가정은 나름나름으로 불행하다. 오블론스키의 집안은 온통 뒤죽박죽이었다.',
  gb18030: '幸福的家庭都是相似的，不幸的家庭各有各的不幸。他们家里的一切都乱了，妻子知道了丈夫和家里的一个人有关系。',
  big5: '幸福的家庭都是相似的，不幸的家庭各有各的不幸。他們家裡的一切都亂了，妻子知道了丈夫和家裡的一個人有關係。',
  'windows-1252': 'Toutes les familles heureuses se ressemblent, chaque famille malheureuse est malheureuse à sa façon. Größe, señor, déjà vu.',
  'windows-1250': 'Wszystkie szczęśliwe rodziny są do siebie podobne, każda nieszczęśliwa rodzina jest nieszczęśliwa na swój sposób. Żółta łódź.'
};

describe('decodeWords', () => {
  it.each(Object.entries(SAID))('reads %s without being told', (encoding, words) => {
    const got = decodeWords(encode(words, encoding));
    expect(got).toMatchObject({ encoding, guessed: true });
    expect(got.text).toBe(words);
  });
  it('reads Czech', () => {
    const words = 'Všechny šťastné rodiny jsou si podobné, každá nešťastná rodina je nešťastná po svém. Příliš žluťoučký kůň úpěl ďábelské ódy.';
    expect(decodeWords(encode(words, 'windows-1250')).text).toBe(words);
  });
  it('reads Unicode with a mark, without one, and with a broken end', () => {
    const words = 'naïve 日本語 😀';
    const utf8 = new TextEncoder().encode(words);
    expect(decodeWords(utf8)).toEqual({ text: words, encoding: 'utf-8', guessed: false });
    expect(decodeWords(new Uint8Array([0xef, 0xbb, 0xbf, ...utf8])).text).toBe(words);
    expect(decodeWords(new TextEncoder().encode(`${'日本語 '.repeat(50)}`).slice(0, -2)).encoding).toBe('utf-8');
    const wide = (words16: string, big: boolean): Uint8Array => new Uint8Array([...words16].flatMap((c) => { const n = c.charCodeAt(0); return big ? [n >> 8, n & 255] : [n & 255, n >> 8]; }));
    expect(decodeWords(new Uint8Array([0xff, 0xfe, ...wide('héllo', false)])).text).toBe('héllo');
    expect(decodeWords(wide('plain words, wide', false))).toMatchObject({ text: 'plain words, wide', encoding: 'utf-16le' });
    expect(decodeWords(wide('plain words, wide', true)).text).toBe('plain words, wide');
  });
  it('believes what a page or an XML file says of itself, but Unicode first', () => {
    const page = '<html><head><meta charset="iso-8859-2"><title>żółw</title>';
    expect(decodeWords(encode(page, 'iso-8859-2'))).toMatchObject({ text: page, encoding: 'iso-8859-2', guessed: false });
    expect(decodeWords(new TextEncoder().encode('<?xml version="1.0" encoding="windows-1251"?><a>é</a>')).text).toContain('é');
  });
  it('does as the person says, and does not fall over a name nobody knows', () => {
    expect(decodeWords(new Uint8Array([0xe9]), 'windows-1251').text).toBe('й');
    expect(decodeWords(new TextEncoder().encode('ok'), 'klingon').text).toBe('ok');
    expect(decodeWords(new Uint8Array(0))).toEqual({ text: '', encoding: 'utf-8', guessed: false });
  });
});
