// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { FILE_KINDS, sniffKind } from '../../../shared/library/fileKinds.js';
import type { LibraryFileKind } from '../../../shared/library/types.js';
import { detectFile, endingOf, isKnownEnding, READER_ACCEPT, type Detected } from './detect.js';
import { openZip } from './zip.js';
import { makeZip, type Part } from './zip.testkit.js';

const words = (s: string): Uint8Array => new TextEncoder().encode(s);
const bytes = (...b: (number | string)[]): Uint8Array => new Uint8Array(b.flatMap((v) => (typeof v === 'string' ? [...v].map((c) => c.charCodeAt(0)) : [v])));
const zipped = (name: string, parts: Part[]): Detected => {
  const file = makeZip(parts);
  return detectFile(file, name, '', openZip(file));
};

/** An old Office container: a header and one folder sector with these names in it. */
const ole = (...names: string[]): Uint8Array => {
  const file = new Uint8Array(512 * 12);
  file.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  const view = new DataView(file.buffer);
  view.setUint16(30, 9, true);
  // Past the first 4 KB, as it is in most real files.
  view.setUint32(48, 9, true);
  names.forEach((name, i) => {
    const at = 512 * 10 + i * 128;
    [...name].forEach((c, j) => view.setUint16(at + j * 2, c.charCodeAt(0), true));
    view.setUint16(at + 64, name.length * 2 + 2, true);
  });
  return file;
};

const OPEN_ODF = (kind: string): Part[] => [{ name: 'mimetype', data: `application/vnd.oasis.opendocument.${kind}`, method: 0 }, { name: 'content.xml', data: '<x/>' }];

describe('detectFile', () => {
  it('knows a file by its bytes, whatever its name says', () => {
    expect(detectFile(bytes('%PDF-1.7\n'), 'report.docx')).toMatchObject({ kind: 'pdf', format: 'pdf', exact: 'pdf', odd: 'Its name ends in .docx, but it is a PDF. It is shown as what it is.' });
    expect(detectFile(bytes(0x89, 'PNG\r\n', 0x1a, '\n'), 'photo.jpg')).toMatchObject({ kind: 'image', exact: 'png', mime: 'image/png', odd: 'Its name ends in .jpg, but it is a PNG picture. It is shown as what it is.' });
    expect(detectFile(bytes('{\\rtf1 hi}'), 'letter.doc')).toMatchObject({ kind: 'doc', format: 'rtf' });
    expect(detectFile(words('a,b\n1,2'), 'table.xlsx')).toMatchObject({ kind: 'text' });
  });

  it.each<[string, Uint8Array, string, string]>([
    ['a.jpg', bytes(0xff, 0xd8, 0xff, 0xe0), 'image', 'jpg'],
    ['a.gif', bytes('GIF89a'), 'image', 'gif'],
    ['a.webp', bytes('RIFF', 0, 0, 0, 0, 'WEBPVP8 '), 'image', 'webp'],
    ['a.avif', bytes(0, 0, 0, 0x1c, 'ftypavif', 0, 0, 0, 0), 'image', 'avif'],
    ['a.heic', bytes(0, 0, 0, 0x1c, 'ftypheic', 0, 0, 0, 0, 'mif1heic'), 'image', 'heic'],
    ['a.ico', bytes(0, 0, 1, 0, 1, 0, 16, 16), 'image', 'ico'],
    ['a.tif', bytes('II', 0x2a, 0, 8, 0, 0, 0), 'image', 'tiff'],
    ['a.svg', words('<?xml version="1.0"?>\n<!-- x -->\n<svg xmlns="http://www.w3.org/2000/svg"/>'), 'image', 'svg'],
    ['a.mp3', bytes('ID3', 4, 0, 0), 'audio', 'mp3'],
    ['b.mp3', bytes(0xff, 0xfb, 0x90, 0x64, 0, 0), 'audio', 'mp3'],
    ['a.wav', bytes('RIFF', 0, 0, 0, 0, 'WAVEfmt '), 'audio', 'wav'],
    ['a.m4a', bytes(0, 0, 0, 0x20, 'ftypM4A ', 0, 0, 0, 0), 'audio', 'm4a'],
    ['a.ogg', bytes('OggS', 0, 2, 0, 0, 0, 0, 0, 0, 'OpusHead'), 'audio', 'ogg'],
    ['a.flac', bytes('fLaC', 0, 0, 0, 0x22), 'audio', 'flac'],
    ['a.mp4', bytes(0, 0, 0, 0x20, 'ftypisom', 0, 0, 2, 0), 'video', 'mp4'],
    ['a.mov', bytes(0, 0, 0, 0x14, 'ftypqt  ', 0, 0, 2, 0), 'video', 'mov'],
    ['a.webm', bytes(0x1a, 0x45, 0xdf, 0xa3, 0x9f, 'B', 0x82, 0x84, 'webm'), 'video', 'webm'],
    ['a.py', words('import os\n'), 'code', 'py'],
    ['a.tsx', words('export const A = () => <div/>;\n'), 'code', 'tsx'],
    ['Dockerfile', words('FROM node\n'), 'code', 'dockerfile'],
    ['run', words('#!/usr/bin/env python3\nprint(1)\n'), 'code', 'py'],
    ['feed.xml', words('<?xml version="1.0"?><rss/>'), 'code', 'xml'],
    ['a.php', words('<html><?php echo 1 ?></html>'), 'code', 'php'],
    ['a.csv', words('a,b\n1,2\n'), 'sheet', 'csv'],
    ['a.tsv', words('a\tb\n1\t2\n'), 'sheet', 'tsv'],
    ['a.json', words('{"a":1}'), 'json', 'json'],
    ['a.md', words('# Hi'), 'markdown', 'md'],
    ['a.txt', words('hello'), 'text', 'txt'],
    ['log', words('hello'), 'text', 'txt'],
    ['a.html', words('<!doctype html><html></html>'), 'doc', 'html'],
    ['a.rar', bytes('Rar!', 0x1a, 7, 0), 'other', 'rar'],
    ['a.7z', bytes('7z', 0xbc, 0xaf, 0x27, 0x1c), 'other', '7z'],
    ['setup.exe', bytes('MZ', 0x90, 0, 3, 0, 0, 0), 'other', 'exe'],
    ['a.parquet', bytes('PAR1', 0, 1, 2), 'other', 'parquet']
  ])('%s', (name, head, kind, exact) => {
    const got = detectFile(head, name);
    expect(got).toMatchObject({ kind, exact });
    expect(got.odd).toBeUndefined();
    expect(got.kind === 'other').toBe(Boolean(got.say));
  });

  it('looks inside a package', () => {
    const main = (name: string): Part[] => [{ name: '[Content_Types].xml', data: '<Types/>' }, { name, data: '<x/>' }];
    expect(zipped('a.docx', main('word/document.xml'))).toMatchObject({ kind: 'doc', format: 'docx' });
    expect(zipped('a.docm', main('word/document.xml')).odd).toBeUndefined();
    expect(zipped('a.xlsx', main('xl/workbook.xml'))).toMatchObject({ kind: 'sheet', format: 'xlsx' });
    expect(zipped('a.pptx', main('ppt/presentation.xml'))).toMatchObject({ kind: 'slides', format: 'pptx' });
    expect(zipped('a.epub', [{ name: 'mimetype', data: 'application/epub+zip', method: 0 }, { name: 'META-INF/container.xml', data: '<x/>' }])).toMatchObject({ kind: 'book', format: 'epub' });
    expect(zipped('a.odt', OPEN_ODF('text'))).toMatchObject({ kind: 'doc', format: 'odt' });
    const ods = zipped('a.ods', OPEN_ODF('spreadsheet'));
    expect(ods).toMatchObject({ kind: 'sheet', exact: 'ods' });
    expect(ods.format).toBeUndefined();
    expect(zipped('a.odp', OPEN_ODF('presentation'))).toMatchObject({ kind: 'other', exact: 'odp' });
    expect(zipped('a.xlsb', main('xl/workbook.bin'))).toMatchObject({ kind: 'other', exact: 'xlsb' });
    expect(zipped('photos.zip', [{ name: 'a.jpg' }])).toMatchObject({ kind: 'zip', exact: 'zip' });
    expect(zipped('photos.docx', [{ name: 'a.jpg' }])).toMatchObject({ kind: 'zip', odd: expect.stringContaining('a zip file') });
    expect(zipped('a.docx', [{ name: '[Content_Types].xml', data: '<Types><Override ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml" PartName="/word/document2.xml"/></Types>' }, { name: 'word/document2.xml' }])).toMatchObject({ format: 'docx' });
  });

  it('a package that nobody opened is known by its name', () => {
    expect(detectFile(makeZip([{ name: 'a' }]), 'a.docx')).toMatchObject({ kind: 'doc', format: 'docx' });
    expect(detectFile(makeZip([{ name: 'a' }]), 'a.bin')).toMatchObject({ kind: 'zip' });
  });

  it('tells old Office files apart, says what to do, and knows a locked new one', () => {
    expect(detectFile(ole('Root Entry', '1Table', 'WordDocument'), 'letter.doc')).toMatchObject({ kind: 'other', exact: 'doc', say: expect.stringContaining('.docx') });
    expect(detectFile(ole('Root Entry', 'Workbook'), 'x.xls').say).toContain('.xlsx');
    expect(detectFile(ole('Root Entry', 'PowerPoint Document'), 'x.ppt').say).toContain('.pptx');
    expect(detectFile(ole('Root Entry', '__properties_version1.0'), 'x.msg').exact).toBe('msg');
    expect(detectFile(ole('Root Entry', 'EncryptionInfo', 'EncryptedPackage'), 'budget.xlsx')).toMatchObject({ kind: 'other', exact: 'locked', say: expect.stringContaining('This Excel file is locked with a password') });
    // Only its first bytes, or a folder that points nowhere: the name decides.
    expect(detectFile(ole().slice(0, 600), 'x.doc').exact).toBe('doc');
    expect(detectFile(ole('Root Entry'), 'x.bin')).toMatchObject({ kind: 'other', say: expect.any(String) });
  });

  it('agrees with the library about every kind the library keeps', () => {
    const samples: [string, Uint8Array][] = [['a.pdf', bytes('%PDF-1.4')], ['a.rtf', bytes('{\\rtf1}')], ['a.md', words('# a')], ['a.html', words('<html>')], ['a.txt', words('a')], ['a.csv', words('a,b')], ['a.json', words('[1]')]];
    for (const [name, head] of samples) {
      const kind = sniffKind(head, name) as LibraryFileKind;
      expect(detectFile(head, name)).toMatchObject({ format: kind, mime: FILE_KINDS[kind].mime });
    }
  });

  it('is calm about names that only look wrong', () => {
    for (const name of ['notes.txt', 'notes.md', 'v1.2', 'Vol.2', 'README', 'a.log', '.env']) expect(detectFile(words('plain words'), name).odd).toBeUndefined();
    expect(detectFile(new Uint8Array(0), 'a.docx').kind).toBe('doc');
    expect(detectFile(bytes(1, 2, 0, 4, 5), 'thing.xyz')).toMatchObject({ kind: 'other', exact: 'xyz' });
    expect(endingOf('a/b.tar.GZ')).toBe('gz');
    expect(isKnownEnding('jpeg')).toBe(true);
    expect(isKnownEnding('2')).toBe(false);
    expect(isKnownEnding('constructor')).toBe(false);
    expect(detectFile(words('x'), 'a.constructor')).toMatchObject({ kind: 'text' });
    expect(READER_ACCEPT.split(',')).toEqual(expect.arrayContaining(['.pdf', '.docx', '.ods', '.py', '.heic']));
  });
});
