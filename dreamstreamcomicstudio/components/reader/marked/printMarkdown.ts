// A document written in Markdown, straight to the printer (or to a PDF, which is one of its choices there), without
// opening it first: set the way the reader sets it.
import { readMarkdown } from '../../../services/reader/markdownFile';
import { printFlow } from '../flow/print';
import { MarkdownDoc } from './markdownDoc';
import { loadWebPictures } from './webPictures';

export const printMarkdown = async (words: string, name: string): Promise<void> => {
  const { signal } = new AbortController();
  const pages = await readMarkdown(new Blob([words]), { signal, progress: () => undefined });
  // The chat shows its pictures already, so the paper has them too.
  const doc = new MarkdownDoc(pages, pages.web.size ? await loadWebPictures(pages.web, signal, () => undefined) : undefined);
  await printFlow(doc, name.replace(/\.md$/i, ''));
};
