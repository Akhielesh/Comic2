// Quote suggestions for a release (PUB-1): the lines of THIS book that make a good card or Director pitch. Spoken by a
// lead character (any named speaker when the cast has no lead), 3–14 words, from the first 60% of the pages (never the
// ending). Pure and deterministic: the same picks on the client (the card's "line" suggestions) and the server
// (propose_release_copy).

import type { ComicDoc, LineKind } from '../doc.js';

export interface QuotePick {
  lineId: string;
  pageId: string;
  /** Page number (1-based). */
  n: number;
  text: string;
  speakerId?: string;
  speaker?: string;
}

const SPOKEN: ReadonlySet<LineKind> = new Set<LineKind>(['speech', 'shout', 'whisper', 'thought']);
const wordCount = (s: string) => (s.match(/[\p{L}\p{N}']+/gu) ?? []).length;

/** The page numbers a release may quote from: the first 60%, at least page 1. */
export const quotablePages = (pageCount: number): number => Math.max(1, Math.floor(pageCount * 0.6));

/** Up to `limit` quotable lines, strongest first. */
export function quotePick(doc: Pick<ComicDoc, 'pages' | 'cast'>, limit = 6): QuotePick[] {
  const pages = [...doc.pages].sort((a, b) => a.n - b.n);
  const last = quotablePages(pages.length);
  const leads = new Set(doc.cast.filter((c) => c.tier === 'lead').map((c) => c.id));
  const named = new Map(doc.cast.map((c) => [c.id, c.name] as const));
  const speakers = leads.size ? leads : new Set(named.keys());
  const seen = new Set<string>();
  const scored: Array<QuotePick & { score: number; order: number }> = [];
  let order = 0;
  for (const page of pages.slice(0, last)) {
    for (const panel of page.panels) {
      for (const line of panel.lines) {
        order += 1;
        if (!SPOKEN.has(line.kind) || !line.speakerId || !speakers.has(line.speakerId)) continue;
        const text = String(line.text || '').replace(/\s+/g, ' ').trim();
        const n = wordCount(text);
        if (n < 3 || n > 14) continue;
        const key = text.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        // Lines that carry a feeling or a question read best on a card; 5–10 words is the sweet spot.
        let score = 0;
        if (/[!?]/.test(text)) score += 2;
        if (n >= 5 && n <= 10) score += 2;
        if (line.kind === 'shout') score += 1;
        if (leads.has(line.speakerId)) score += 1;
        score -= page.n / (pages.length + 1);
        scored.push({ lineId: line.id, pageId: page.id, n: page.n, text, speakerId: line.speakerId, speaker: named.get(line.speakerId), score, order });
      }
    }
  }
  return scored
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, Math.max(0, limit))
    .map(({ score: _s, order: _o, ...pick }) => pick);
}
