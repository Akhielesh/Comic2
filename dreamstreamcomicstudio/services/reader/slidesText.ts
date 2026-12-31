// The words of slides for the assistant and the library (services/library/text.ts): one section for each slide with words,
// its place `s:<slide>`. Read in the worker by packages/platform-read/src/pptxText.ts.
import type { DocText, TextExtractor } from '../library/text';
import { readOnce } from './readerClient';

export const extractSlidesText: TextExtractor = async (file, _doc, range, signal, progress): Promise<DocText> => {
  const { sections, ...rest } = await readOnce(file, 'slides-text', {}, { signal, progress });
  // Slides without words are no sections, so a range goes by the number of the slide.
  const [from, to] = [range?.from ?? 0, range?.to ?? Infinity];
  return { ...rest, sections: sections.filter((s) => s.index >= from && s.index <= to) };
};
