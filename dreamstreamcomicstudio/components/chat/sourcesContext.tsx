// The sources of the answer being shown, by page: a link in its words finds what its page says without anything being
// passed down through the Markdown. One address per page, the same rule the server uses (shared/citations.ts).
import React, { createContext, useContext, useMemo } from 'react';
import type { ChatCitation } from '../../apiTypes';
import { canonicalUrl, numberedPages } from '../../shared/citations';
import type { LinkSource } from './sourceText';

/** `auto`: a panel without words may ask the page for its description. `ask`: only when the reader says so. */
export type PreviewRule = 'auto' | 'ask';

export interface AnswerSources {
  /** The source for this address, however it is written. */
  find(url: string): LinkSource | undefined;
  /** The source an answer calls by this number, when that is certain. */
  at(n: number): LinkSource | undefined;
  /** For a link to a page that is not one of the sources. */
  preview: PreviewRule;
}

/**
 * Outside an answer there are no sources, and a link is only what somebody wrote. Asking its page for a description
 * would send its address out, and an address can carry private words, so there it happens on a press.
 */
const NONE: AnswerSources = { find: () => undefined, at: () => undefined, preview: 'ask' };
const Sources = createContext<AnswerSources>(NONE);

export const useAnswerSources = (): AnswerSources => useContext(Sources);

export const SourcesProvider: React.FC<{
  citations?: readonly ChatCitation[];
  /** The finished answer, for the numbers in its own list of sources. Left out while it is being written. */
  answer?: string;
  preview?: PreviewRule;
  children: React.ReactNode;
}> = ({ citations, answer, preview = 'ask', children }) => {
  const value = useMemo((): AnswerSources => {
    if (!citations?.length && !answer) return preview === 'ask' ? NONE : { ...NONE, preview };
    let pages: Map<string, ChatCitation> | null = null;
    let listed: Map<number, string> | null = null;
    const find = (url: string): LinkSource | undefined => {
      pages ??= new Map((citations ?? []).map((c) => [canonicalUrl(c.url), c]));
      return pages.get(canonicalUrl(url));
    };
    return {
      find,
      at: (n) => {
        const known = citations?.find((c) => c.n === n);
        if (known) return known;
        listed ??= numberedPages(answer ?? '');
        const url = listed.get(n);
        return url ? find(url) ?? { url } : undefined;
      },
      preview
    };
  }, [citations, answer, preview]);
  return <Sources.Provider value={value}>{children}</Sources.Provider>;
};
