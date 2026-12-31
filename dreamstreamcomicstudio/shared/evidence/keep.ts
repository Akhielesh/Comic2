// What a saved copy of an evidence board holds. The service that lists published fact checks bars lasting copies, and
// the fact checkers own their words: a chat or a tile is saved for good, so its copy leaves them out and says so.

import type { EvidenceBoardArtifact } from '../../apiTypes.js';

export const holdsFactChecks = (d: Partial<EvidenceBoardArtifact> | null | undefined): boolean => !d?.example && (d?.checks?.factChecks === 'read' || Boolean(d?.factChecks?.length));

export const savedBoard = (d: EvidenceBoardArtifact): EvidenceBoardArtifact => {
  const { factChecks: _left, ...rest } = d;
  return { ...rest, checks: { ...d.checks, factChecks: 'unkept' } };
};
