// A Markdown file as the reader of documents draws it. What it adds: pictures that are on the web, and places counted in
// the letters of the file as it was written.
import { withPictures, type LoadedPictures, type MarkdownPages } from '../../../services/reader/markdownFile';
import type { ReaderPlace } from '../../../services/reader/types';
import { FlowDoc, type Drawing, type Spot } from '../flow/flowDoc';

/** Words long enough to be looked up again in what is shown. */
const PLAIN = /[\p{L}\p{N}][\p{L}\p{M}\p{N} ,;'’-]{9,60}/gu;

export class MarkdownDoc extends FlowDoc {
  constructor(
    readonly file: MarkdownPages,
    readonly loaded?: LoadedPictures
  ) {
    super(withPictures(file, loaded), 'doc');
  }

  override drawing(key: string): Drawing | null {
    const picture = this.file.web.get(key);
    if (!picture) return super.drawing(key);
    const size = this.loaded?.get(key);
    return size ? { url: picture.url, clear: true, ...size } : null;
  }

  /** A place counted in the file's own letters: the words that stand there are looked for near where they should be. */
  override spot(place: ReaderPlace): Spot | null {
    if (place.in !== 'words') return super.spot(place);
    const { source } = this.file;
    const near = (place.offset / Math.max(1, source.length)) * this.letters;
    for (const [words] of source.slice(place.offset, place.offset + 600).matchAll(PLAIN)) {
      let best: { leaf: (typeof this.leaves)[number]; at: number; off: number } | null = null;
      for (const leaf of this.leaves) {
        const at = leaf.text.indexOf(words.trim());
        const off = Math.abs(leaf.at + at - near);
        if (at >= 0 && (!best || off < best.off)) best = { leaf, at, off };
      }
      if (best) return this.spotOf(best.leaf, best.at);
    }
    return super.spot({ in: 'words', offset: Math.round(near) });
  }
}
