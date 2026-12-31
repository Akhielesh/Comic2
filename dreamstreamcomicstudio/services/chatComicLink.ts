// Chat and Comic Studio as one (dr-chatlink): Chat's comic cards ask the app to open Comic Studio, the same pattern as
// components/comicstudio/newComic.ts (a cancelable window event the mounted App answers). Nothing here spends, creates
// or sends: an idea only fills in New comic (comicIdeaDraft's sessionStorage, never the URL), and Open only opens the
// person's own comic.

import { useEffect, useRef } from 'react';
import type { ComicIdeaArtifact } from '../apiTypes';

export const CHAT_COMIC_EVENT = 'ds:chat-comic';

export type ChatComicRequest = { kind: 'idea'; name: string; idea: string } | { kind: 'open'; id: string };

/** Ask the mounted App to open Comic Studio; true when something handled it (outside the app, e.g. the Gallery, false). */
export const requestComicFromChat = (request: ChatComicRequest): boolean => {
  if (typeof window === 'undefined' || typeof CustomEvent !== 'function') return false;
  return !window.dispatchEvent(new CustomEvent<ChatComicRequest>(CHAT_COMIC_EVENT, { detail: request, cancelable: true }));
};

/** The App's side: handle a request when it can (return true), else leave it unhandled. */
export const useChatComicRequests = (handle: (request: ChatComicRequest) => boolean): void => {
  const ref = useRef(handle);
  ref.current = handle;
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onRequest = (e: Event) => {
      const detail = (e as CustomEvent<ChatComicRequest>).detail;
      if (detail && ref.current(detail)) e.preventDefault();
    };
    window.addEventListener(CHAT_COMIC_EVENT, onRequest);
    return () => window.removeEventListener(CHAT_COMIC_EVENT, onRequest);
  }, []);
};

/** The first line of a seeded idea: the Director reads it as the person's idea brought from Chat (save_source). */
export const CHAT_IDEA_LEAD = 'Idea from a chat:';

/**
 * The New comic text an idea card fills in: the logline after the lead (with what happens under it, in the same
 * paragraph, so that a later chat idea replaces all of it), then labelled lines (the Library brief's
 * convention, originalLooks.ts withLookBrief), so the person reads and edits plain words before sending.
 */
export function comicIdeaSeedText(idea: ComicIdeaArtifact): string {
  const beats = (idea.beats ?? []).map((b) => b.trim()).filter(Boolean);
  const lines = [`${CHAT_IDEA_LEAD} ${idea.logline.trim()}${beats.length ? `\nWhat happens:\n${beats.map((b, i) => `${i + 1}. ${b}`).join('\n')}` : ''}`];
  const format = [idea.format?.trim(), idea.pages ? `${idea.pages} page${idea.pages === 1 ? '' : 's'}` : ''].filter(Boolean).join(', ');
  const labelled = [
    format ? `Format: ${format}` : '',
    idea.feel?.trim() ? `Feel: ${idea.feel.trim()}` : '',
    idea.look?.trim() ? `Look: ${idea.look.trim()}` : '',
    idea.cast?.length ? `Cast: ${idea.cast.map((c) => (c.role ? `${c.name} (${c.role})` : c.name)).join('; ')}` : ''
  ].filter(Boolean);
  return labelled.length ? `${lines[0]}\n\n${labelled.join('\n')}` : lines[0];
}
