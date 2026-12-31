// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { READ_CAPS } from './caps.js';
import { ReadRefusal } from './contract.js';
import { openZip, safeEntryName } from './zip.js';
import { makeZip } from './zip.testkit.js';

const MB = 1024 * 1024;
const refusal = (work: () => unknown): string => {
  try {
    work();
  } catch (error) {
    if (error instanceof ReadRefusal) return error.code;
    throw error;
  }
  return 'opened';
};

describe('a package', () => {
  const zip = openZip(makeZip([{ name: 'word/document.xml', data: '<w:document/>' }, { name: 'word/' }, { name: 'media/a.png', data: new Uint8Array([1, 2, 3]), method: 0 }, { name: 'empty.txt' }, { name: 'días/日本語.txt', data: 'ñ' }]));

  it('gives its files, their sizes and their bytes, and no folders', () => {
    expect(zip.names).toEqual(['word/document.xml', 'media/a.png', 'empty.txt', 'días/日本語.txt']);
    expect(zip.text('word/document.xml')).toBe('<w:document/>');
    expect([...zip.bytes('media/a.png')]).toEqual([1, 2, 3]);
    expect(zip.bytes('empty.txt')).toHaveLength(0);
    expect(zip.text('días/日本語.txt')).toBe('ñ');
    expect(zip.size('media/a.png')).toBe(3);
    expect(zip.size('nothing')).toBe(0);
    expect(zip.changed('media/a.png')).toEqual(new Date(2026, 11, 30, 13, 45, 30));
  });

  it('finds a part whatever its capitals and with a slash before it, as Office does', () => {
    expect(zip.has('/Word/Document.XML')).toBe(true);
    expect(zip.text('/word/Document.xml')).toBe('<w:document/>');
    expect(refusal(() => zip.bytes('word/missing.xml'))).toBe('damaged');
  });

  it('does not hand out the file itself, so a picture may be given away', () => {
    const bytes = makeZip([{ name: 'a', data: 'abc', method: 0 }]);
    expect(openZip(bytes).bytes('a').buffer).not.toBe(bytes.buffer);
  });

  it('opens with bytes before it and a comment after it', () => {
    const odd = openZip(makeZip([{ name: 'a.txt', data: 'hello' }], { before: new Uint8Array(517).fill(0x20), comment: 'made by hand PK\u0005\u0006 not the end' }));
    expect(odd.text('a.txt')).toBe('hello');
  });

  it('reads a large part in pieces, the same words as in one', () => {
    const words = Array.from({ length: 200_000 }, (_, i) => `<c r="A${i}"><v>é${i}</v></c>`).join('');
    const large = openZip(makeZip([{ name: 'sheet.xml', data: words }]));
    let got = '';
    let calls = 0;
    let ended = 0;
    large.pieces('sheet.xml', (piece, last) => {
      got += piece;
      calls += 1;
      if (last) ended += 1;
    });
    expect(calls).toBeGreaterThan(3);
    expect(ended).toBe(1);
    expect(got === words).toBe(true);
  });

  it('lets an error of whoever takes the pieces through as it is', () => {
    const large = openZip(makeZip([{ name: 'a', data: 'x'.repeat(2 * MB) }]));
    expect(() => large.pieces('a', () => { throw new TypeError('mine'); })).toThrow('mine');
    expect(refusal(() => large.pieces('a', () => { throw new ReadRefusal('unsafe'); }))).toBe('unsafe');
  });
});

describe('a file that is broken', () => {
  const good = makeZip([{ name: 'a.txt', data: 'hello '.repeat(500) }, { name: 'b.txt', data: 'world' }]);
  it('cut short, empty or not a zip at all is damaged', () => {
    for (const n of [0, 4, 21, 100, good.length - 30]) expect(refusal(() => openZip(good.slice(0, n)))).toBe('damaged');
    expect(refusal(() => openZip(new Uint8Array(5000)))).toBe('damaged');
  });
  it('with garbage where its packed bytes were is damaged, not a crash', () => {
    const bad = good.slice();
    bad.fill(0xff, 36, 50);
    expect(refusal(() => openZip(bad).bytes('a.txt'))).toBe('damaged');
  });
  it('that says there are more files than there are is damaged', () => {
    expect(refusal(() => openZip(makeZip([{ name: 'a' }], { saysCount: 9 })))).toBe('damaged');
  });
  it('packed in a way nobody reads is unsupported, once it is asked for', () => {
    const zip = openZip(makeZip([{ name: 'a', data: 'x', method: 14 }]));
    expect(refusal(() => zip.bytes('a'))).toBe('unsupported');
  });
  it('locked with a password says so, once it is asked for', () => {
    const zip = openZip(makeZip([{ name: 'a', data: 'x', locked: true }]));
    expect(zip.locked('a')).toBe(true);
    expect(refusal(() => zip.bytes('a'))).toBe('password');
  });
  it('any single wrong byte is refused in words, or read: never another kind of error', () => {
    for (let i = 0; i < good.length; i += 1) {
      const bad = good.slice();
      bad[i] ^= 0xff;
      expect(['opened', 'damaged', 'unsafe', 'unsupported', 'too-large', 'password']).toContain(refusal(() => {
        const zip = openZip(bad);
        zip.names.forEach((n) => zip.bytes(n));
      }));
    }
  });
});

describe('a file that is a trap', () => {
  it('that unpacks to far more than it is, is refused before anything is unpacked', () => {
    const bomb = makeZip([{ name: 'a', data: new Uint8Array(16 * MB) }]);
    expect(bomb.length).toBeLessThan(40_000);
    expect(refusal(() => openZip(bomb))).toBe('unsafe');
  });
  it('that says it is small and is not, stops where it said it would', () => {
    const liar = openZip(makeZip([{ name: 'a', data: new Uint8Array(4 * MB), saysSize: 1000 }]));
    expect(refusal(() => liar.bytes('a'))).toBe('unsafe');
    const large = openZip(makeZip([{ name: 'a', data: 'word '.repeat(MB), saysSize: 2 * MB }]));
    let got = 0;
    expect(refusal(() => large.pieces('a', (piece) => { got += piece.length; }))).toBe('unsafe');
    expect(got).toBeLessThanOrEqual(2 * MB);
  });
  it('that claims more than its packing can hold is refused', () => {
    expect(refusal(() => openZip(makeZip([{ name: 'a', data: 'tiny', saysSize: 50 * MB }])))).toBe('unsafe');
  });
  it('whose files share their bytes is refused', () => {
    const data = new Uint8Array(3 * MB).map((_, i) => (i * 7919) & 255);
    const shared = makeZip([{ name: 'a', data }, ...Array.from({ length: 30 }, (_, i) => ({ name: `b${i}`, data, sameBytesAs: 'a' }))]);
    expect(refusal(() => openZip(shared))).toBe('unsafe');
  });
  it('with too many files, or too much in all, is too large', () => {
    expect(refusal(() => openZip(makeZip(Array.from({ length: 30 }, (_, i) => ({ name: `f${i}` }))), { ...READ_CAPS, entries: 20 }))).toBe('too-large');
    const two = makeZip([{ name: 'a', data: 'x'.repeat(900) }, { name: 'b', data: 'y'.repeat(900) }]);
    expect(refusal(() => openZip(two, { ...READ_CAPS, unpackedBytes: 1000 }))).toBe('too-large');
    expect(refusal(() => openZip(two, { ...READ_CAPS, entryBytes: 500 }).bytes('a'))).toBe('too-large');
    expect(refusal(() => openZip(two, { ...READ_CAPS, fileBytes: 50 }))).toBe('too-large');
  });
  it('only shown as a list may hold more in all, but gives out no more than the limit', () => {
    const zip = openZip(makeZip([{ name: 'a', data: 'x'.repeat(900) }, { name: 'b', data: 'y'.repeat(900) }]), { ...READ_CAPS, unpackedBytes: 1000 }, { listing: true });
    expect(zip.names).toEqual(['a', 'b']);
    expect(zip.bytes('a')).toHaveLength(900);
    expect(refusal(() => zip.bytes('b'))).toBe('too-large');
  });
  it('only shown as a list keeps the good files open when one of them is a trap', () => {
    const file = makeZip([{ name: 'notes.txt', data: 'words' }, { name: 'zeros.bin', data: new Uint8Array(16 * MB) }]);
    const zip = openZip(file, READ_CAPS, { listing: true });
    expect(zip.names).toEqual(['notes.txt', 'zeros.bin']);
    expect(zip.text('notes.txt')).toBe('words');
    expect(refusal(() => zip.bytes('zeros.bin'))).toBe('unsafe');
    expect(refusal(() => zip.pieces('zeros.bin', () => undefined))).toBe('unsafe');
  });
  it('only shown as a list may hold many more files, and says how many when it is over', () => {
    const file = makeZip(Array.from({ length: 30 }, (_, i) => ({ name: `f${i}` })));
    expect(openZip(file, { ...READ_CAPS, entries: 20 }, { listing: true }).names).toHaveLength(30);
    expect(() => openZip(file, { ...READ_CAPS, listedEntries: 25 }, { listing: true })).toThrow('There are 30 files in it. Up to 25 can be shown here.');
  });
  it('leaves out names that lead out of it', () => {
    const zip = openZip(makeZip(['../../etc/passwd', '/etc/passwd', 'C:\\Windows\\x.dll', 'a/../../b', '..\\up.txt', 'ok/./fine.txt', 'nul\u0000l.txt', 'win\\path\\ok.txt'].map((name) => ({ name, data: 'x' }))));
    expect(zip.names).toEqual(['ok/fine.txt', 'win/path/ok.txt']);
    expect(zip.leftOut).toBe(6);
    expect(zip.has('../../etc/passwd')).toBe(false);
  });
  it('with two files of one name gives the first', () => {
    expect(openZip(makeZip([{ name: 'word/document.xml', data: 'first' }, { name: 'word/document.xml', data: 'second' }])).text('word/document.xml')).toBe('first');
  });
  it('named like something of the language is only a name', () => {
    const zip = openZip(makeZip([{ name: '__proto__', data: 'x' }, { name: 'constructor', data: 'y' }]));
    expect(zip.names).toEqual(['__proto__', 'constructor']);
    expect(zip.has('toString')).toBe(false);
    expect(safeEntryName('')).toBeNull();
  });
});
