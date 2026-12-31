import { describe, expect, it } from 'vitest';
import type { Board } from '../../shared/board/types';
import { resolveTiles } from './resolveTiles';

const board = {
  tiles: [
    { id: 'quote', tool: 'get_stock', args: { symbol: 'ACME' }, label: 'Acme', density: 'compact' },
    { id: 'reports', tool: 'get_company_filings', args: { company: 'ACME' }, label: 'Acme reports', density: 'compact' }
  ]
} as unknown as Pick<Board, 'tiles' | 'sections'>;

describe('naming a tile in the board bar', () => {
  it('knows the company filings card by its name', () => {
    expect(resolveTiles('the filings', board)).toMatchObject({ tileIds: ['reports'], noun: 'company filings' });
    expect(resolveTiles('SEC filings', board).tileIds).toEqual(['reports']);
  });
});
