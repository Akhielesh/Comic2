// Sentences about the library that both the server and the browser say, so a person reads the same words wherever a
// save was decided.
import type { LibraryDoc, NotKeptReason } from './types.js';

const KB = 1024;
const MB = KB * KB;

/** "820 KB", "12.4 MB", "500 MB". */
export const sizeWords = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < MB) return `${Math.max(1, Math.round(bytes / KB))} KB`;
  const mb = bytes / MB;
  if (mb >= 1024) return `${(mb / 1024).toFixed(1).replace(/\.0$/, '')} GB`;
  return `${mb >= 100 ? Math.round(mb) : mb.toFixed(1).replace(/\.0$/, '')} MB`;
};

/** Both sizes, when the file was made smaller: "1.4 MB, stored as 520 KB". */
export const storedSizeWords = (doc: Pick<LibraryDoc, 'originalBytes' | 'storedBytes' | 'compression' | 'kept'>): string | null => {
  if (!doc.originalBytes) return null;
  if (doc.kept === 'link' || doc.compression === 'none' || !doc.storedBytes || doc.storedBytes >= doc.originalBytes) return sizeWords(doc.originalBytes);
  return `${sizeWords(doc.originalBytes)}, stored as ${sizeWords(doc.storedBytes)}`;
};

/** Why only the link was kept, and what to do about it. */
export const notKeptWords = (why: NotKeptReason, facts: { sizeBytes?: number; maxFileBytes?: number } = {}): string => {
  switch (why) {
    case 'no-licence':
      return 'The app cannot tell whether a copy may be kept, so only the link is saved. If you may keep it, download it and add the file.';
    case 'too-big':
      return `This file is ${facts.sizeBytes ? sizeWords(facts.sizeBytes) : 'too large to keep'}${facts.maxFileBytes ? `, and one file can be up to ${sizeWords(facts.maxFileBytes)}` : ''}, so only the link is saved.`;
    case 'full':
      return 'Your library is full, so only the link is saved. Remove something to make room.';
    case 'too-many':
      return 'Your library holds as many items as it can. Remove something to make room.';
    case 'refused':
      return 'The site does not let the app download this file, so only the link is saved.';
    case 'not-a-file':
      return 'This address opens a web page, not the file, so only the link is saved.';
    case 'unsupported':
      return 'This kind of file cannot be kept in the library, so only the link is saved.';
    case 'unreachable':
      return 'The file could not be reached, so only the link is saved. You can try again.';
    case 'busy':
      return 'Too many files are being saved right now, so only the link is saved. You can try again.';
  }
};
