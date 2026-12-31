// Markdown, set like a document: headings, lists, tables, code, notes. Nothing in it is run or put on the page as markup.
import { readMarkdown } from '../../../services/reader/markdownFile';
import type { ReaderAdapter } from '../../../services/reader/types';
import { MarkdownDoc } from '../marked/markdownDoc';
import { MarkdownView, type MarkdownFile } from '../marked/MarkdownView';

const adapter: ReaderAdapter<MarkdownFile> = {
  kind: 'markdown',
  async load(file, io) {
    const pages = await readMarkdown(file.blob, io);
    io.signal.throwIfAborted();
    const plain = new MarkdownDoc(pages);
    return { plain, now: plain };
  },
  View: MarkdownView,
  dispose: (file) => {
    file.plain.end();
    file.now.end();
  }
};
export default adapter;
