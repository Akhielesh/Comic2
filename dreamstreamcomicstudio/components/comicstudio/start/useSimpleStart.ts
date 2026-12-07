// Which start New comic opens on (KID-4, docs/features/simple-creation.md § Make my comic). The Simple start exists
// where the simple voices are on for this account (caps.simple). It is the one shown when the account chose it
// ("Simple | Full" on New comic, or "Start new comics the simple way" in Settings: one stored choice,
// comicVoicePrefs.startSimple, that follows the account to every device), and, before any choice, for a young creator
// (owner decision: simple by default under 13). The caps come from GET /api/comic/caps once per account per page
// session, only while New comic shows; nothing polls. Caps this page session already read are known in the first frame
// (peekCaps), so a second New comic never flashes the other start; before the first read, a stored choice of Simple
// opens Simple at once, a stored Full opens Full, and with no choice New comic holds a quiet placeholder (pending)
// until the caps say which start is this person's.

import { useCallback, useEffect, useState } from 'react';
import type { StudioCaps } from '../../../shared/comic/capabilities';
import { useComicVoicePrefs, type ComicVoicePrefs } from '../../../services/comicVoicePrefs';
import { fetchCaps, peekCaps } from '../studioApi';

export interface SimpleStartChoice {
  /** The Simple start exists for this account (and the Simple | Full switch shows). */
  available: boolean;
  /** It is the start New comic shows. */
  on: boolean;
  /** The caps are still on their way and no stored choice decides: show neither start yet. */
  pending: boolean;
  young: boolean;
  /**
   * The account's caps once read (null: none; undefined: not yet). The Full form reads caps.styleSamples from them: with
   * it, its idea box holds up to 8 drawings that lead the look (STY-2, style-from-drawings.md § New comic).
   */
  caps: StudioCaps | null | undefined;
  setOn(on: boolean): void;
}

/** Pure: the account's choice wins; with none, a young creator starts simple. */
export const simpleStartOn = (caps: Pick<StudioCaps, 'simple' | 'youngCreator'> | null | undefined, prefs: ComicVoicePrefs): boolean =>
  caps?.simple === true && (prefs.startSimple ?? caps.youngCreator === true);

export function useSimpleStart(accountId: string | undefined, enabled: boolean): SimpleStartChoice {
  const [read, setRead] = useState<{ id: string; caps: StudioCaps | null } | null>(null);
  const [prefs, setPrefs] = useComicVoicePrefs(accountId);
  useEffect(() => {
    if (!accountId || !enabled) return;
    let live = true;
    void fetchCaps(accountId).then((caps) => {
      if (live) setRead({ id: accountId, caps });
    });
    return () => {
      live = false;
    };
  }, [accountId, enabled]);
  const setOn = useCallback((on: boolean) => setPrefs({ startSimple: on }), [setPrefs]);
  // undefined: not known yet. null: known to have no caps (signed out, an older server, a failed read): the Full start.
  const caps = !accountId ? null : read?.id === accountId ? read.caps : peekCaps(accountId);
  if (caps === undefined) {
    const chose = prefs.startSimple;
    return { available: chose === true, on: chose === true, pending: enabled && chose === undefined, young: false, caps, setOn };
  }
  return { available: caps?.simple === true, on: simpleStartOn(caps, prefs), pending: false, young: caps?.youngCreator === true, caps, setOn };
}
