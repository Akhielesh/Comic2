import { describe, expect, it } from 'vitest';
import type { EvidenceBoardArtifact } from '../../apiTypes';
import { savedCard, savedTurns } from '../products/keep';
import { holdsFactChecks } from './keep';

const board = (over: Partial<EvidenceBoardArtifact> = {}): EvidenceBoardArtifact => ({
  id: 'b1', claim: 'Tea is a drink', about: 'other', findings: [], pages: [],
  checks: { web: 'ok', papers: 'off', notices: 'none', factChecks: 'read' },
  factChecks: [{ claim: 'Tea is a drink', publisher: 'Checker', url: 'https://checker.example/tea', rating: 'True' }],
  checkedAt: '2026-01-02T00:00:00.000Z', ...over
});
const card = (data: unknown) => ({ type: 'evidence_board', data });

describe('a saved evidence board', () => {
  it('holds no published fact check, says so, and keeps all the rest', () => {
    const saved = savedCard(card(board())).data as EvidenceBoardArtifact;
    expect(saved).toEqual({ ...board(), factChecks: undefined, checks: { ...board().checks, factChecks: 'unkept' } });
    expect(JSON.stringify(saved)).not.toContain('checker.example');
    expect(holdsFactChecks(saved)).toBe(false);
  });

  it('is handed back as it is when it holds none, when it is an example, and when it is broken', () => {
    for (const data of [board({ checks: { ...board().checks, factChecks: 'none' }, factChecks: undefined }), board({ example: true }), null, {}]) {
      const c = card(data);
      expect(savedCard(c)).toBe(c);
    }
  });

  it('is cleaned in every answer of a chat, also in the ones that were asked again', () => {
    const turns = [{ artifacts: [card(board())], variants: [{ artifacts: [card(board())] }] }];
    expect(JSON.stringify(savedTurns(turns))).not.toContain('checker.example');
  });
});
