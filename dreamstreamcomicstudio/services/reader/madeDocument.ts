// A document the assistant wrote, as the file it is: Markdown under its title. The card on the answer opens it from what
// it shows; a question about it, or a mark in it, finds it again through the answer (source.ts).
import type { DocumentArtifact } from '../../apiTypes';

export const madeDocument = (data: Pick<DocumentArtifact, 'title' | 'content' | 'filename'>): { name: string; words: string } => {
  const title = (data.title || 'Document').trim();
  const content = data.content || '';
  // Many of them begin with their own title.
  const said = /^\s*#\s+(.+)/.exec(content)?.[1].trim().replace(/(?<!#)#+$/, '').trim();
  return {
    // eslint-disable-next-line no-control-regex
    name: `${title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Document'}.md`,
    words: said && said.replace(/[*_`]/g, '').toLowerCase() === title.toLowerCase() ? content : `# ${title}\n\n${content}`
  };
};
