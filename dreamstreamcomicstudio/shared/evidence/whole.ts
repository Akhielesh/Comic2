import type { EvidenceBoardArtifact, EvidenceFinding } from '../../apiTypes.js';
import { KIND_NAMES } from './strength.js';

const hostOf = (url: string): string => /^https?:\/\/(?:www\.)?([^/:?#]+)/i.exec(url)?.[1] ?? url;

/**
 * A board as it can be drawn, whatever an older version or a broken copy left out. A quote without its words or its page
 * is dropped: nobody could check it. What is not known stays not known (gapsOf in ./strength.ts says so).
 */
export const wholeBoard = (d: EvidenceBoardArtifact): EvidenceBoardArtifact => ({
  ...d,
  about: d.about ?? 'other',
  findings: (Array.isArray(d.findings) ? d.findings : []).flatMap((f: Partial<EvidenceFinding> | null, i): EvidenceFinding[] =>
    f && typeof f.quote === 'string' && f.quote && typeof f.url === 'string' && f.url
      ? [{ ...f, id: f.id ?? `q${i}`, quote: f.quote, url: f.url, site: f.site || hostOf(f.url), title: f.title || hostOf(f.url), kind: f.kind && KIND_NAMES[f.kind] ? f.kind : 'page', readAt: f.readAt ?? d.checkedAt ?? '' }]
      : []
  ),
  pages: (Array.isArray(d.pages) ? d.pages : []).filter((p) => p && typeof p.url === 'string'),
  checks: d.checks ?? ({} as EvidenceBoardArtifact['checks'])
});
