// Files a person gives the library: picked in the "Add" window or dropped on the page. One way in, so both have the
// store's limits and say the same thing about each file.
import type { LibraryShelf, SaveOutcome } from '../../../shared/library/types';
import { notKeptWords, sizeWords } from '../../../shared/library/words';
import { library, saidWhy, type LibraryState } from '../../../services/library/store';

/** What can be added, how large, and where it is kept. */
export const keptWords = ({ usage, where }: Pick<LibraryState, 'usage' | 'where'>): string =>
  `PDF, EPUB, Word, slides, sheets, web pages and text, up to ${sizeWords(usage.maxFileBytes)} each.${where === 'device' ? ' They are kept on this device only.' : ''}`;

/** What became of something that was saved. */
export const savedWords = (out: SaveOutcome): string =>
  out.outcome === 'already' ? `"${out.doc.title}" is in your library already.`
    : out.outcome === 'kept' ? `"${out.doc.title}" is in your library.`
      : out.why ? notKeptWords(out.why, { sizeBytes: out.doc.originalBytes }) : `The link to "${out.doc.title}" is saved.`;

/**
 * Add them one after another; the answer has a line for each. One that cannot be kept does not stop the others. They are
 * for the library of `whose`, who gave them: what still waits when the account changes is not put in the next person's.
 */
export const addFilesToLibrary = async (files: readonly File[], shelf?: LibraryShelf, whose = library.state().owner): Promise<string> => {
  const lines: string[] = [];
  for (const file of files) {
    if (library.state().owner !== whose) break;
    try {
      lines.push(savedWords(await library.addFile(file, shelf ? { shelf } : {})));
    } catch (err) {
      lines.push(`${files.length > 1 ? `${file.name}: ` : ''}${saidWhy(err, 'This file could not be saved.')}`);
    }
  }
  return lines.join('\n');
};
