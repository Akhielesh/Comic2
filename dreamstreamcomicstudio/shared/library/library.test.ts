// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { downloadName, FILE_KINDS, sniffKind, zipKind } from './fileKinds';
import { checkedLicence, FREE_SOURCE_NAMES, freeFileFor, freeSourceOf, httpsAddress, settleResource } from './licence';
import { storable } from './plain';
import { notKeptWords, sizeWords, storedSizeWords } from './words';
import type { NotKeptReason } from './types';

const bytes = (s: string) => new TextEncoder().encode(s);

describe('what a file is', () => {
  it('goes by its bytes', () => {
    expect(sniffKind(bytes('%PDF-1.7 ...'), 'notes.txt')).toBe('pdf');
    expect(sniffKind(bytes('\r\n\r\n%PDF-1.4'), '')).toBe('pdf');
    expect(sniffKind(bytes('{\\rtf1 hello}'), 'a.pdf')).toBe('rtf');
    expect(sniffKind(Uint8Array.of(0x50, 0x4b, 3, 4), 'a.pdf')).toBe('zip');
    expect(sniffKind(Uint8Array.of(0x4d, 0x5a, 0x90, 0, 3), 'book.pdf', 'application/pdf')).toBeNull();
    expect(sniffKind(bytes(''), 'a.txt')).toBeNull();
    expect(sniffKind(bytes('<!-- x --><!DOCTYPE html><p>hi'), 'a.txt')).toBe('html');
    expect(sniffKind(Uint8Array.of(0xef, 0xbb, 0xbf, ...bytes('<html>')), 'a')).toBe('html');
  });
  it('looks past any number of comments before a page, without delay', () => {
    const started = performance.now();
    expect(sniffKind(bytes('<!-- a -->'.repeat(200)), 'a.txt')).toBe('txt');
    expect(sniffKind(bytes(`<?xml version="1.0"?> ${'<!-- a --> '.repeat(200)}<html>`), 'a.txt')).toBe('html');
    expect(sniffKind(bytes(' '.repeat(4000)), 'a.txt')).toBe('txt');
    expect(performance.now() - started).toBeLessThan(500);
  });
  it('a name only chooses between kinds of plain words', () => {
    expect(sniffKind(bytes('# Hi'), 'a.md')).toBe('md');
    expect(sniffKind(bytes('a,b\n1,2'), 'a.csv')).toBe('csv');
    expect(sniffKind(bytes('{"a":1}'), 'x', 'application/json; charset=utf-8')).toBe('json');
    expect(sniffKind(bytes('plain'), 'a.exe')).toBe('txt');
    expect(sniffKind(Uint8Array.of(0xff, 0xfe, 0x68, 0, 0x69, 0), 'a.txt')).toBe('txt');
  });
  it('a zip is what is inside it', () => {
    expect(zipKind(new Set(['mimetype']), 'application/epub+zip\n')).toBe('epub');
    expect(zipKind(new Set(['word/document.xml']), null)).toBe('docx');
    expect(zipKind(new Set(['ppt/presentation.xml']), null)).toBe('pptx');
    expect(zipKind(new Set(['xl/workbook.xml']), null)).toBe('xlsx');
    expect(zipKind(new Set(['mimetype']), FILE_KINDS.odt.mime)).toBe('odt');
    expect(zipKind(new Set(['a.txt']), null)).toBeNull();
  });
  it('has a safe name on a disk', () => {
    expect(downloadName('Who: what/where?', 'pdf')).toBe('Who what where.pdf');
    expect(downloadName('notes.md', 'md')).toBe('notes.md');
    expect(downloadName('...', 'epub')).toBe('Document.epub');
  });
});

describe('whether a copy may be kept', () => {
  const FILE = 'https://files.example.org/a.pdf';
  it('needs evidence that holds up', () => {
    expect(checkedLicence(FILE, undefined)).toBeNull();
    expect(checkedLicence(FILE, { basis: 'open-licence', words: 'free download' })).toBeNull();
    expect(checkedLicence(FILE, { basis: 'trust me', words: 'CC BY' })).toBeNull();
    expect(checkedLicence(FILE, { basis: 'public-domain', words: 'Old enough' }), 'somebody has to say so').toBeNull();
    expect(checkedLicence(FILE, { basis: 'publisher-free', words: 'Free here', url: 'https://other.example.com/' }), 'only the publisher gives its files away').toBeNull();
    expect(checkedLicence('http://files.example.org/a.pdf', { basis: 'open-licence', words: 'CC BY' })).toBeNull();
  });
  it('takes a named open licence, a stated public domain, and a publisher on its own site', () => {
    expect(checkedLicence(FILE, { basis: 'open-licence', words: ' CC BY-SA  4.0 ', source: 'Example' })).toEqual({ basis: 'open-licence', words: 'CC BY-SA 4.0', source: 'Example' });
    expect(checkedLicence(FILE, { basis: 'open-licence', words: 'Attribution', url: 'https://creativecommons.org/licenses/by/4.0/' })).not.toBeNull();
    expect(checkedLicence(FILE, { basis: 'public-domain', words: 'Public domain', url: 'https://archive.example.org/item' })).not.toBeNull();
    expect(checkedLicence(FILE, { basis: 'publisher-free', words: 'Free from the publisher', url: 'https://www.example.org/book' })).not.toBeNull();
    expect(checkedLicence('https://a.press.ac.uk/x.pdf', { basis: 'publisher-free', words: 'Free', url: 'https://www.other.ac.uk/x' }), 'a shared ending is not the same site').toBeNull();
  });
  it('knows the free sources, and what file a page there has', () => {
    expect(freeFileFor('https://arxiv.org/abs/2101.00001v2')).toMatchObject({ url: 'https://arxiv.org/pdf/2101.00001v2', pageUrl: 'https://arxiv.org/abs/2101.00001v2' });
    expect(freeFileFor('https://arxiv.org/pdf/hep-th/9901001.pdf')?.url).toBe('https://arxiv.org/pdf/hep-th/9901001');
    expect(freeFileFor('https://arxiv.org/list/cs.AI/recent')).toBeNull();
    expect(freeFileFor('https://www.gutenberg.org/ebooks/1342')).toMatchObject({ url: 'https://www.gutenberg.org/ebooks/1342.epub3.images', source: { shelf: 'book' } });
    expect(freeFileFor('https://www.gutenberg.org/files/1342/1342-0.txt')?.url).toBe('https://www.gutenberg.org/files/1342/1342-0.txt');
    expect(freeFileFor('https://www.gutenberg.org/ebooks/search/?query=x')).toBeNull();
    expect(freeFileFor('https://assets.openstax.org/oscms/physics.pdf')?.source.name).toBe('OpenStax');
    expect(freeFileFor('https://notarxiv.org/abs/2101.00001')).toBeNull();
    expect(freeFileFor('https://arxiv.org.evil.example/abs/2101.00001')).toBeNull();
  });
  it('settles a find: its file, its page, its licence, or none', () => {
    expect(settleResource({ url: 'https://arxiv.org/abs/2101.00001', title: ' A  paper ' })).toEqual({
      url: 'https://arxiv.org/pdf/2101.00001',
      pageUrl: 'https://arxiv.org/abs/2101.00001',
      title: 'A paper',
      shelf: 'document',
      licence: expect.objectContaining({ basis: 'publisher-free', source: 'arXiv' })
    });
    const plain = settleResource({ url: FILE, title: 'X', licence: { basis: 'open-licence', words: 'ask us' } });
    expect(plain).toEqual({ url: FILE, title: 'X' });
    expect(settleResource({ url: 'https://arxiv.org/list/cs.AI/recent', title: 'A list' }), 'a page on a free site is not a file').not.toHaveProperty('licence');
    expect(settleResource({ url: 'javascript:alert(1)', title: 'X' })).toBeNull();
    expect(settleResource({ url: FILE, title: '  ' })).toBeNull();
  });
});

describe('what a database can hold', () => {
  it('has no half characters and no NUL, and is cut on a whole one', () => {
    expect(storable('a\u0000b \ud83d c \udf0a \ud83c\udf0a', 50)).toBe('ab  c  \ud83c\udf0a');
    expect(storable('ab\ud83c\udf0a', 3)).toBe('ab');
    expect(storable('ab\ud83c\udf0a', 4)).toBe('ab\ud83c\udf0a');
    expect(settleResource({ url: 'https://a.example.org/x', title: 'Sea \ud83c' })?.title).toBe('Sea');
  });
  it('takes an address by its length as it is written out, not as it was typed', () => {
    expect(httpsAddress(`https://a.example.org/${'x'.repeat(2000)}`)).not.toBeNull();
    // Each of these becomes six characters in the address.
    expect(httpsAddress(`https://a.example.org/${'é'.repeat(1000)}`)).toBeNull();
  });
});

describe('the words', () => {
  it('names the free sources it keeps files from', () => {
    expect(FREE_SOURCE_NAMES).toBe('Project Gutenberg, Standard Ebooks, OpenStax, arXiv and OAPEN');
    expect(freeSourceOf('https://arxiv.org/abs/2101.00001')?.name).toBe('arXiv');
  });
  it('says sizes', () => {
    expect([0, 300, 820 * 1024, 12.4 * 1024 * 1024, 500 * 1024 * 1024, 2 * 1024 ** 3].map(sizeWords)).toEqual(['0 KB', '1 KB', '820 KB', '12.4 MB', '500 MB', '2 GB']);
    expect(storedSizeWords({ originalBytes: 1.4 * 1024 * 1024, storedBytes: 520 * 1024, compression: 'gzip', kept: 'account' })).toBe('1.4 MB, stored as 520 KB');
    expect(storedSizeWords({ originalBytes: 2048, storedBytes: 2048, compression: 'none', kept: 'account' })).toBe('2 KB');
    expect(storedSizeWords({ compression: 'none', kept: 'link' })).toBeNull();
  });
  it('gives every reason a plain sentence', () => {
    const all: NotKeptReason[] = ['no-licence', 'too-big', 'full', 'too-many', 'refused', 'not-a-file', 'unsupported', 'unreachable', 'busy'];
    for (const why of all) expect(notKeptWords(why)).toMatch(/^[A-Z][^!\u2014]+\.$/);
    expect(notKeptWords('too-big', { sizeBytes: 80 * 1024 * 1024, maxFileBytes: 50 * 1024 * 1024 })).toBe('This file is 80 MB, and one file can be up to 50 MB, so only the link is saved.');
  });
});
