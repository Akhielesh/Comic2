// Which start New comic opens on (KID-4, docs/features/simple-creation.md § Make my comic). The Simple start exists
// where the simple voices are on for this account (caps.simple). It is the one shown when the account chose it
// ("Simple | Full" on New comic, or "Start new comics the simple way" in Settings: one stored choice,
// comicVoicePrefs.startSimple, that follows the account to every device), and, before any choice, for a young creator
// (owner decision: simple by default under 13). The caps come from GET /api/comic/caps once per account per page
// session, only while New comic shows; nothing polls.

import { useCallback, useEffect, useState } from 'react';
import type { StudioCaps } from '../../../shared/comic/capabilities';
import { useComicVoicePrefs, type ComicVoicePrefs } from '../../../services/comicVoicePrefs';
import { fetchCaps } from '../studioApi';

export interface SimpleStartChoice {
  /** The Simple start exists for this account (and the Simple | Full switch shows). */
  available: boolean;
  /** It is the start New comic shows. */
  on: boolean;
  young: boolean;
  setOn(on: boolean): void;
}

/** Pure: the account's choice wins; with none, a young creator starts simple. */
export const simpleStartOn = (caps: Pick<StudioCaps, 'simple' | 'youngCreator'> | null | undefined, prefs: ComicVoicePrefs): boolean =>
  caps?.simple === true && (prefs.startSimple ?? caps.youngCreator === true);

export function useSimpleStart(accountId: string | undefined, enabled: boolean): SimpleStartChoice {
  const [caps, setCaps] = useState<StudioCaps | null>(null);
  const [prefs, setPrefs] = useComicVoicePrefs(accountId);
  useEffect(() => {
    if (!accountId || !enabled) return;
    let live = true;
    void fetchCaps(accountId).then((c) => {
      if (live) setCaps(c);
    });
    return () => {
      live = false;
    };
  }, [accountId, enabled]);
  const setOn = useCallback((on: boolean) => setPrefs({ startSimple: on }), [setPrefs]);
  const ready = Boolean(accountId) && caps !== null;
  return { available: ready && caps?.simple === true, on: ready && simpleStartOn(caps, prefs), young: caps?.youngCreator === true, setOn };
}
