// "Readers hear the cast" (TR-1 item 7) in shared links and the public reader: the recordings a publication snapshot
// carries (doc.castAudio, copied at publish only when the owner turned it on), as a ClipSource for Read to me. Read only:
// nothing here writes, flags or spends. Each recording is fetched once into a blob (services/speech preloadClip): the
// share page's media policy plays same-origin, data: and blob: audio only, and the narrator asks for the line in hand
// and the next few, so recordings arrive just ahead of the voice. A recording that cannot be fetched is no recording:
// that line is read by the reader's device, as every line is when the author never turned it on.

import { useMemo, useReducer, useRef } from 'react';
import type { AssetRef, ComicDoc } from '../../../shared/comic/doc';
import type { PublishedClip } from '../../../shared/comic/tableReadState';
import { sameLanguage } from '../../../shared/comic/languages';
import { preloadClip, preloadedClip } from '../../../services/speech';
import { tableReadLineKey, type ClipSource, type NarrationLine } from '../immersive/narration';

type UrlFor = (asset?: AssetRef | string | null) => string | undefined;

/** The published recordings of the edition being read (the comic's own language however it is written). */
export const publishedEdition = (doc: Pick<ComicDoc, 'castAudio' | 'format'>, lang: string): Record<string, PublishedClip> | undefined => {
  const editions = doc.castAudio?.editions;
  if (!editions) return undefined;
  if (editions[lang]) return editions[lang];
  const match = Object.keys(editions).find((l) => sameLanguage(l, lang));
  return match ? editions[match] : undefined;
};

/**
 * The ClipSource of a published comic's recordings. `state` is the caller's own (what was asked for and what failed),
 * `onReady` re-renders it when a recording arrives (the narrator then plays the line it waited on).
 */
export const publishedClipSource = (
  doc: Pick<ComicDoc, 'castAudio' | 'format'>,
  lang: string,
  urlFor: UrlFor,
  state: { asked: Set<string>; failed: Set<string> },
  onReady: () => void
): ClipSource | undefined => {
  const clips = publishedEdition(doc, lang);
  if (!clips || !Object.keys(clips).length) return undefined;
  const recording = (line: NarrationLine): PublishedClip | undefined => {
    const key = tableReadLineKey(line);
    const clip = key ? clips[key] : undefined;
    return clip && !state.failed.has(clip.path) ? clip : undefined;
  };
  return {
    has: (line) => !!recording(line),
    clipFor: (line) => {
      const clip = recording(line);
      if (!clip) return undefined;
      const ready = preloadedClip(clip.path);
      if (ready) return { key: clip.path, url: ready };
      const url = urlFor(clip.path);
      if (!url) return undefined;
      if (!state.asked.has(clip.path)) {
        state.asked.add(clip.path);
        void preloadClip(clip.path, url).then((href) => {
          state.asked.delete(clip.path);
          if (!href) state.failed.add(clip.path);
          onReady();
        });
      }
      return { key: clip.path, pending: true };
    }
  };
};

/** The reader's hook: the published recordings of `lang`, or undefined when the comic has none for it. */
export function usePublishedCastAudio(doc: ComicDoc | null | undefined, lang: string, urlFor: UrlFor): ClipSource | undefined {
  const [arrived, bump] = useReducer((n: number) => n + 1, 0);
  const state = useRef<{ doc: unknown; asked: Set<string>; failed: Set<string> }>({ doc: null, asked: new Set(), failed: new Set() });
  if (state.current.doc !== doc) state.current = { doc, asked: new Set(), failed: new Set() };
  const s = state.current;
  return useMemo(
    () => (doc ? publishedClipSource(doc, lang, urlFor, s, bump) : undefined),
    // `arrived`: a recording came in (or failed), so the lookup answers differently now.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc, lang, urlFor, s, arrived]
  );
}
