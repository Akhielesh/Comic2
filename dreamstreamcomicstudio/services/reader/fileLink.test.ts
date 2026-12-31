// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { canReadHere } from '../../components/chat/sourceText';
import { fileLink } from './fileLink';
import { madeDocument } from './madeDocument';

describe('fileLink', () => {
  it.each([
    ['https://tides.example/a/Report%202027.PDF?dl=1#page=4', 'Report 2027.PDF', 'pdf', 'https://tides.example/a/Report%202027.PDF?dl=1#page=4'],
    ['http://tides.example/data.csv', 'data.csv', 'csv', 'http://tides.example/data.csv'],
    ['https://github.com/someone/thing/blob/main/src/tide.ts', 'tide.ts', 'ts', 'https://raw.githubusercontent.com/someone/thing/main/src/tide.ts'],
    ['https://arxiv.org/abs/2401.01234', '2401.01234.pdf', 'pdf', 'https://arxiv.org/pdf/2401.01234'],
    ['https://www.gutenberg.org/ebooks/84', '84.epub', 'epub', 'https://www.gutenberg.org/ebooks/84.epub3.images']
  ])('%s is a file', (address, name, ending, url) => {
    expect(fileLink(address)).toMatchObject({ name, ending, url });
    expect(canReadHere(address)).toBe(true);
  });

  it.each([
    'https://tides.example/',
    'https://tides.example/story.html',
    'https://en.wikipedia.org/wiki/File:Moon.jpg',
    'https://gitlab.example/a/b/-/blob/main/notes.md',
    'https://github.com/someone/thing',
    'https://github.com/someone/thing/blob/main/logo',
    'https://arxiv.org/list/cs/recent',
    'https://www.gutenberg.org/files/84/84-h/84-h.htm',
    'ftp://tides.example/a.pdf',
    'mailto:someone@example.org',
    'not an address',
    'https://tides.example/%E0%A4%A.html'
  ])('%s is not', (address) => expect(fileLink(address)).toBeNull());

  it('keeps an ending that says the page is something else out of the page reader', () => {
    expect(canReadHere('https://tides.example/pack.gz')).toBe(false);
    expect(canReadHere('https://tides.example/old.xls')).toBe(false);
  });
});

describe('madeDocument', () => {
  it('is Markdown under its title, said once', () => {
    expect(madeDocument({ title: 'Plan', content: 'Words.' })).toEqual({ name: 'Plan.md', words: '# Plan\n\nWords.' });
    expect(madeDocument({ title: 'Plan', content: '# *Plan*\n\nWords.' })).toEqual({ name: 'Plan.md', words: '# *Plan*\n\nWords.' });
    expect(madeDocument({ title: ' a/b:c? ', content: '' }).name).toBe('a b c.md');
    expect(madeDocument({ title: '', content: '' }).name).toBe('Document.md');
  });
});
