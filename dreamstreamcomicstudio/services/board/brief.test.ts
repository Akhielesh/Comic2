import { describe, expect, it } from 'vitest';
import type { Board, TileSummaries } from '../../shared/board/types';
import { composeBrief } from './brief';
import type { BoardSignals } from './signals';
import { board, says, stock, tile } from './testBoards';

const NOW = new Date('2026-12-28T12:00:00');
const at = (day: string) => new Date(`${day}T09:00:00`).toISOString();
const signals = (more: Partial<BoardSignals> = {}): BoardSignals => ({ visits: [at('2026-12-28')], tiles: {}, removed: [], dismissed: {}, accepted: {}, shown: {}, ...more });
const lastTime = (values: Record<string, number>, day = '2026-12-22'): BoardSignals =>
  signals({
    visits: [at(day), at('2026-12-28')],
    tiles: Object.fromEntries(Object.entries(values).map(([id, v]) => [id, { identity: '', firstSeenAt: at(day), opens: [], refreshes: [], resizes: 0, failures: [], values: [{ at: at(day), v }] }]))
  });
const brief = (b: Board, s: TileSummaries = {}, sig = signals()) => composeBrief(b, s, sig, NOW, { fahrenheit: false, homeCurrency: 'USD' });

describe('the line at the top of a board', () => {
  it('reads a trip across its tiles', () => {
    const b = board(
      [tile('get_weather', { location: 'Tokyo' }, { id: 'w' }), tile('convert_currency', { from: 'USD', to: 'JPY' }, { id: 'fx' }), tile('my_trip', {}, { id: 't' })],
      { name: 'Tokyo', purpose: { kind: 'trip', subject: 'Tokyo', start: '2027-01-02', end: '2027-01-09', source: 'you' } }
    );
    const s = {
      w: says('9°, clear', { subject: 'Tokyo', forecast: [{ day: '2027-01-02', label: 'Rain likely', highC: 14, rain: 80 }] }),
      fx: says('1 USD is 149 JPY', { value: 149, subject: 'USD/JPY' }),
      t: says('6 stops', { dates: [{ at: '2027-01-02', label: 'Tokyo', kind: 'start' }] })
    };
    const out = brief(b, s, lastTime({ fx: 147.3 }));
    expect(out.lead).toBe('Tokyo in 5 days. Rain likely on arrival day, high of 14°. The yen is 1.2% weaker than on Tuesday.');
    expect(out.parts.map((p) => p.tileId)).toEqual([undefined, 'w', 'fx']);
  });

  it('puts rain together with the day something is planned outside', () => {
    const b = board([tile('get_weather', { location: 'Lisbon' }, { id: 'w' }), tile('my_trip', {}, { id: 't' })], { name: 'Lisbon', purpose: { kind: 'trip', subject: 'Lisbon', start: '2026-12-27', end: '2026-12-31', source: 'you' } });
    const out = brief(b, {
      w: says('', { subject: 'Lisbon', forecast: [{ day: '2026-12-28', label: 'Clear', highC: 17, rain: 5 }, { day: '2026-12-29', label: 'Rain likely', rain: 85 }] }),
      t: says('', { dates: [{ at: '2026-12-28T15:00', label: 'Belém Tower', kind: 'stop' }, { at: '2026-12-29', label: 'Sintra', kind: 'stop', outdoors: true }] })
    });
    expect(out.lead).toMatch(/^Day 2 of 5 in Lisbon\. Rain is likely tomorrow, the day of Sintra\. Next is Belém Tower at 3:00/);
  });

  it('says how the money stands and what is due', () => {
    const b = board([tile('my_money', {}, { id: 'm', view: 'month' }), tile('my_money', {}, { id: 'u', view: 'upcoming' })], { name: 'Money', purpose: { kind: 'money', source: 'you' } });
    const out = brief(b, { m: says('$1,240 of $2,000 spent', { value: 1240, limit: 2000, unit: 'USD', private: true }), u: says('2 bills', { dates: [{ at: '2027-01-01', label: 'Rent', kind: 'bill' }], private: true }) });
    expect(out.lead).toBe('Rent is due Friday. You have spent $1,240 of $2,000 this month.');
  });

  it('names the biggest move, and the rest as facts that jump to their tile', () => {
    const b = board([tile('get_stock', { symbol: 'NVDA' }, { id: 'n' }), tile('get_ticker_tape', {}, { id: 'tape' }), tile('get_news', {}, { id: 'news' })]);
    const out = brief(b, {
      n: stock('NVDA', 'NVIDIA', -4.14),
      tape: says('', { movers: [{ name: 'NVIDIA', symbol: 'NVDA', changePct: -4.1 }, { name: 'Apple', symbol: 'AAPL', changePct: 3.2 }, { name: 'Gold', symbol: 'GC=F', changePct: 0.4 }] }),
      news: says('A story', { subject: 'chips', published: [at('2026-12-27'), at('2026-12-26'), at('2026-12-01')] })
    }, lastTime({}));
    expect(out.lead).toBe('NVIDIA is down 4.1%, the biggest move here. Apple is up 3.2%.');
    expect(out.parts[0].tileId).toBe('n');
    expect(out.facts).toEqual([{ text: '2 new stories about chips', tileId: 'news' }, { text: '2 of 3 up', tileId: 'tape' }]);
  });

  it('keeps a place for what changed since last time, however much is due', () => {
    const b = board([tile('my_money', {}, { id: 'u', view: 'upcoming' }), tile('my_study', {}, { id: 's' }), tile('my_pad', {}, { id: 'p', view: 'checklist' }), tile('my_habits', {}, { id: 'h' }), tile('my_kitchen', {}, { id: 'k' }), tile('get_stock', { symbol: 'NVDA' }, { id: 'n' })]);
    const due = (label: string, kind: 'bill' | 'deadline' | 'exam' | 'meal') => says('', { dates: [{ at: '2026-12-29', label, kind }] });
    const s = { u: due('Rent', 'bill'), s: due('Lab report', 'deadline'), p: due('Book the dentist', 'deadline'), h: due('Final', 'exam'), k: due('Red lentil dal', 'meal'), n: { ...stock('NVDA', 'NVIDIA', 1), value: 212.4 } };
    expect(brief(b, s, lastTime({ n: 200 })).facts[0]).toEqual({ text: 'NVIDIA 6.2% higher than on Tuesday', tileId: 'n' });
    expect(brief(b, s).facts.map((f) => f.tileId)).not.toContain('n');
  });

  it('says a quiet board is quiet', () => {
    const b = board([tile('get_ticker_tape', {}, { id: 'tape' })]);
    expect(brief(b, { tape: says('', { movers: [{ name: 'Gold', changePct: 0.7 }, { name: 'Oil', changePct: -0.3 }, { name: 'Silver', changePct: 0.1 }] }) }).lead).toBe('Quiet here: Gold moved most, up 0.7%.');
  });

  it('gives only the purpose before anything has loaded, and nothing it cannot know', () => {
    const b = board([tile('get_stock', { symbol: 'NVDA' })], { name: 'Tokyo', purpose: { kind: 'trip', subject: 'Tokyo', start: '2027-01-09', source: 'you' } });
    expect(brief(b)).toEqual({ lead: 'Tokyo in 12 days.', parts: [{ text: 'Tokyo in 12 days.' }], facts: [], hasNews: false });
    expect(brief(board([])).lead).toBe('');
    expect(brief(board([tile('get_stock'), tile('get_ticker_tape')])).lead).toBe('The markets you follow.');
    // First visit: no "since last time".
    expect(brief(board([tile('convert_currency', {}, { id: 'fx' })]), { fx: says('1 USD is 149 JPY', { value: 149, subject: 'USD/JPY' }) }).lead).not.toMatch(/weaker|stronger|since/);
  });

  it('says so when tiles did not load', () => {
    const b = board([tile('get_stock', {}, { id: 'a', label: 'Acme' }), tile('get_news', {}, { id: 'b' })]);
    const down = says('Busy', { state: 'error', urgency: 1 });
    expect(brief(b, { a: down, b: down }).lead).toBe('2 tiles did not load.');
    expect(brief(b, { a: down, b: says('Something happened', { published: [] }) }).facts.concat(brief(b, { a: down }).parts as never)).toEqual(expect.arrayContaining([expect.objectContaining({ tileId: 'a' })]));
  });

  it('stays short', () => {
    const tiles = Array.from({ length: 12 }, (_, i) => tile('get_stock', { symbol: `S${i}` }, { id: `s${i}` }));
    const out = brief(board(tiles), Object.fromEntries(tiles.map((t, i) => [t.id, stock(`S${i}`, `A company with a long name ${i}`, 5 + i)])));
    expect(out.lead.length).toBeLessThanOrEqual(170);
    expect(out.facts).toHaveLength(3);
    for (const f of out.facts) expect(out.lead).not.toContain(f.text.split(' up')[0]);
  });
});
