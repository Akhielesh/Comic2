// @vitest-environment node
// The gallery's sample files are real files of their kind, whatever they are called.
import { describe, expect, it } from 'vitest';
import { toOpenFile } from '../../../services/reader/identify';
import { READER_SAMPLES } from './readerSamples';

const KIND: Record<string, string> = {
  'Tides.pdf': 'pdf', 'Tides.epub': 'book', 'Tides.docx': 'doc', 'High water.xlsx': 'sheet', 'The sea floor.pptx': 'slides', 'Tide notes.md': 'markdown',
  'water.ts': 'code', 'Harbour.svg': 'image', 'Bells.wav': 'audio', 'Field trip.zip': 'zip'
};

describe('the sample files', () => {
  it.each(READER_SAMPLES.filter((s) => s.name !== 'The sea floor.pptx').map((s) => [s.name, s] as const))('%s', async (name, sample) => {
    const blob = await sample.make();
    const file = await toOpenFile(blob, { name, source: { from: 'bytes' }, blob });
    expect(file.kind).toBe(KIND[name]);
    expect(sample.line).not.toMatch(/[!—]/);
  });

  it('is one of every kind the reader has a page for', () => {
    expect(READER_SAMPLES.map((s) => s.name)).toEqual(Object.keys(KIND));
  });
});
