// The library's calls to the server (server/src/routes/library.ts). Every one names the account it is for, so a call
// that outlives a change of account is refused instead of landing on somebody else's shelf.
import type { LibraryAddedBy, LibraryDoc, LibraryDocPatch, LibraryFileLink, LibraryHighlight, LibraryResource, LibraryShelf, LibraryUsage, ReadingPlace, SaveOutcome } from '../../shared/library/types';
import { del, get, patch, post, put, sendFile } from '../apiClient';

/** The account's storage for books is not set up on the server: keep things on the device. */
export class LibraryOffError extends Error {
  constructor() {
    super('Your account cannot keep files yet, so they stay on this device.');
  }
}

type Answer<T> = ({ ok: true } & T) | { ok: false; reason: string };
const settled = async <T>(call: Promise<Answer<T>>): Promise<T> => {
  const answer = await call;
  if (!answer?.ok) throw new LibraryOffError();
  return answer;
};

export interface SaveWords {
  addedBy: LibraryAddedBy;
  chatId?: string;
  turnId?: string;
  connected?: boolean;
}
export interface FileWords extends SaveWords {
  name: string;
  title?: string;
  author?: string;
  shelf?: LibraryShelf;
  pageCount?: number;
}

/** JSON as base64url: a title in any script fits in a header. */
const headerJson = (value: unknown): string => {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const item = (id: string, rest = '') => `/api/library/items/${encodeURIComponent(id)}${rest}`;

export const libraryApi = {
  list: (account: string, signal?: AbortSignal) =>
    settled(get<Answer<{ items: LibraryDoc[]; usage: LibraryUsage }>>('/api/library', { authOnly: true, expectedAccountId: account, signal })),
  save: (account: string, resource: LibraryResource, words: SaveWords & { linkOnly?: boolean }, signal?: AbortSignal) =>
    settled(post<unknown, Answer<SaveOutcome>>('/api/library/save', { ...resource, ...words }, { expectedAccountId: account, signal })),
  addFile: (account: string, file: Blob, words: FileWords, signal?: AbortSignal) =>
    settled(sendFile<Answer<SaveOutcome>>('POST', '/api/library/files', file, { expectedAccountId: account, signal, headers: { 'X-Library-File': headerJson(words) } })),
  link: (account: string, id: string, signal?: AbortSignal) =>
    settled(post<unknown, Answer<{ link: LibraryFileLink }>>(item(id, '/link'), {}, { expectedAccountId: account, signal })).then((r) => r.link),
  update: (account: string, id: string, change: LibraryDocPatch) => settled(patch<unknown, Answer<object>>(item(id), change, { expectedAccountId: account })),
  remove: (account: string, id: string) => settled(del<Answer<{ usage?: LibraryUsage }>>(item(id), { expectedAccountId: account })),
  toLink: (account: string, id: string) =>
    settled(post<unknown, Answer<{ item: LibraryDoc; usage: LibraryUsage }>>(item(id, '/to-link'), {}, { expectedAccountId: account })),
  place: (account: string, id: string, place: ReadingPlace) => settled(put<unknown, Answer<{ kept: boolean }>>(item(id, '/place'), place, { expectedAccountId: account })),
  cover: (account: string, id: string, picture: Blob) =>
    settled(sendFile<Answer<{ item: LibraryDoc }>>('PUT', item(id, '/cover'), picture, { expectedAccountId: account, headers: { 'Content-Type': picture.type || 'image/png' } })).then((r) => r.item),
  highlight: (account: string, id: string, h: LibraryHighlight) =>
    settled(put<unknown, Answer<object>>(item(id, `/highlights/${encodeURIComponent(h.id)}`), h, { expectedAccountId: account })),
  unhighlight: (account: string, id: string, h: string) =>
    settled(del<Answer<object>>(item(id, `/highlights/${encodeURIComponent(h)}`), { expectedAccountId: account }))
};
