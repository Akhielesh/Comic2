// A Markdown file as blocks, and the pictures it only points at. Those stay where they are: the file is shown without
// them, and they are asked for when the person presses for them.
import type { Block, Pages, TableRow } from '../../packages/platform-read/src/contract';
import { readOnce } from './readerClient';
import type { ReaderLoad } from './types';

export interface WebPicture {
  url: string;
  width?: number;
}
export interface MarkdownPages {
  /** As the file has it, with a place for each picture that is on the web. */
  pages: Pages;
  /** By the key a picture block has. */
  web: ReadonlyMap<string, WebPicture>;
  /** The file's letters, as places from the assistant count them. */
  source: string;
}
export type LoadedPictures = ReadonlyMap<string, { width: number; height: number } | null>;

/** The file read, in the reader's worker (markdownBlocks.ts). */
export const readMarkdown = (file: Blob, io: ReaderLoad): Promise<MarkdownPages> => readOnce(file, 'markdown', {}, io);

/** The file as it is shown: words in the place of a picture on the web until it is there. */
export const withPictures = ({ pages, web }: MarkdownPages, loaded?: LoadedPictures): Pages => {
  if (!web.size) return pages;
  const of = (block: Block): Block => {
    if (block.as === 'table') return { ...block, rows: block.rows.map((row): TableRow => ({ ...row, cells: row.cells.map((cell) => ({ ...cell, blocks: cell.blocks.map(of) })) })) };
    const picture = block.as === 'picture' ? web.get(block.picture) : undefined;
    if (block.as !== 'picture' || !picture) return block;
    const size = loaded?.get(block.picture);
    if (size) return { ...block, width: picture.width ?? size.width, height: Math.round(((picture.width ?? size.width) * size.height) / Math.max(1, size.width)) };
    const what = loaded ? 'A picture that did not load' : 'A picture on the web';
    return { id: block.id, as: 'missing', what: block.alt ? `${what}: ${block.alt.replace(/(?<![.\s])[.\s]+$/, '')}` : what };
  };
  const pictures = Object.fromEntries(Object.entries(pages.pictures).filter(([key]) => !web.has(key) || loaded?.get(key)));
  return { ...pages, pictures, chapters: pages.chapters.map((c) => ({ ...c, blocks: c.blocks.map(of) })) };
};
