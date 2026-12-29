// Every idea the bar offers must be something the device can do by itself, and must not repeat the board.
import { describe, expect, it } from 'vitest';
import { PURPOSE_KINDS, type Board, type BoardTile } from '../../../../shared/board/types';
import { parseLocal } from '../../../../services/board/commandGrammar';
import { boardIdeas } from './ideas';
import { commandPreview } from './preview';

const tile = (tool: string, args: Record<string, unknown>, label: string, more: Partial<BoardTile> = {}): BoardTile => ({ id: label, tool, args, label, density: 'compact', ...more });
const board = (more: Partial<Board>): Board => ({ id: 'b', name: 'Board', createdAt: '', tiles: [], ...more });
const desk = board({ tiles: [tile('get_stock', { symbol: 'AAPL' }, 'Apple'), tile('get_stock', { symbol: 'gold' }, 'Gold'), tile('get_weather', { location: 'Paris' }, 'Weather · Paris')] });

describe('board ideas', () => {
  const boards = [null, desk, ...PURPOSE_KINDS.map((kind) => board({ purpose: { kind, subject: kind === 'trip' ? 'Lisbon' : undefined, source: 'you' } }))];
  it('all work without the AI', () => {
    for (const b of boards) {
      const ideas = boardIdeas(b, 10);
      expect(ideas.length, b?.purpose?.kind ?? 'none').toBeGreaterThan(1);
      for (const i of ideas) {
        const out = parseLocal(i.command.endsWith(' ') ? `${i.command}Porto` : i.command, b ?? null);
        expect(out.kind === 'miss' && i.command !== 'Add ', `${b?.purpose?.kind}: ${i.command}`).toBe(false);
        if (out.kind === 'create' && !i.command.endsWith(' ') && i.label !== 'My day' && i.label !== 'The markets') expect(out.plan, i.command).toBeTruthy();
      }
    }
  });
  it('leave out what is already there', () => {
    const money = board({ purpose: { kind: 'money', source: 'you' } });
    expect(boardIdeas(money).map((i) => i.label)).toContain('Upcoming bills');
    expect(boardIdeas({ ...money, tiles: [tile('my_money', {}, 'Upcoming', { view: 'upcoming' })] }).map((i) => i.label)).not.toContain('Upcoming bills');
  });
  it('offer what is due only on a board that knows a date', () => {
    const soon = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    const summaries = { Gold: { headline: 'x', state: 'ok' as const, urgency: 0 as const, dates: [{ at: soon, label: 'Rent', kind: 'bill' as const }] } };
    expect(boardIdeas(desk, 4, summaries)[0].command).toBe('What is due this week');
    expect(boardIdeas(desk, 10).map((i) => i.label)).not.toContain('What is due this week');
  });
});

describe('what Enter will do', () => {
  it.each([
    ['remove gold', 'Remove Gold'],
    ['swap apple for nvidia', 'Swap Apple for NVIDIA'],
    ['make the weather bigger', 'Resize Weather · Paris'],
    ['remove the stock', 'Ask which one'],
    ['a board for my spending', 'Make a new board, Money'],
    ['make it all look a bit calmer', 'Work it out with the AI'],
    ['why is gold here', 'Answer from this board'],
    ['undo', 'Undo the last change'],
    ['add 10 AAPL at 150 to my holdings', 'Add 10 AAPL at 150 to My holdings'],
    ['add eggs and milk to my shopping list and remove gold', 'Remove Gold. Add Eggs and Milk to Shopping list'],
    ['add NVDA to my holdings', 'Give the shares and the symbol, like 10 AAPL at 150'],
    ['my rent is 1450 now so make room for that', 'Ask before it goes to the AI'],
    ['re', null],
    ['remove the', null]
  ])('%s', (draft, want) => expect(commandPreview(draft, desk, { summaries: {} })).toBe(want));
  it('changes nothing', () => {
    const before = JSON.stringify(desk);
    commandPreview('remove gold', desk, { summaries: {} });
    expect(JSON.stringify(desk)).toBe(before);
  });
});
