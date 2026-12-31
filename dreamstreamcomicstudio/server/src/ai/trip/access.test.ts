import { describe, expect, it } from 'vitest';
import { sampleTripBoard } from '../../../../shared/trip/sample.js';
import type { OsmPlace } from '../../lib/travel/overpass.js';
import { accessGap, accessGaps, accessOf, needsAccess, shutToThem } from './access.js';
import { SourceBook } from './book.js';

const wants = (...interests: string[]) => ({ interests, mustDo: [], avoid: [] });
const door = (wheelchair?: string): OsmPlace => ({ type: 'node', id: 5, name: 'Sample Inn', names: ['Sample Inn'], lat: 1, lng: 2, tags: { tourism: 'hotel', ...(wheelchair ? { wheelchair } : {}) } });

describe('a wheelchair, or no stairs', () => {
  it('is heard in the words of the brief, and nowhere else', () => {
    expect(['wheelchair access', 'step-free', 'no stairs', 'reduced mobility', 'accessible rooms'].map((w) => needsAccess(wants(w)))).toEqual([true, true, true, true, true]);
    expect(needsAccess({ interests: ['castles'], mustDo: [], avoid: ['lots of stairs'] })).toBe(true);
    expect(['castles', 'food markets', 'art'].some((w) => needsAccess(wants(w)))).toBe(false);
  });
  it('is heard in other languages too, and a pushchair is none', () => {
    expect(['व्हीलचेयर', 'Rollstuhl', 'fauteuil roulant', 'silla de ruedas', '車椅子', '轮椅', '휠체어', 'كرسي متحرك', 'инвалидная коляска', 'tekerlekli sandalye'].filter((w) => !needsAccess(wants(w)))).toEqual([]);
    expect(['รถเข็นเด็ก', 'Kinderwagen', 'poussette'].some((w) => needsAccess(wants(w)))).toBe(false);
  });
  it('knows a door that is shut to them, and only for them', () => {
    const { con } = accessOf(door('no'), new SourceBook('a'));
    expect(shutToThem(wants('wheelchair access'), { cons: [con!] })).toBe(true);
    expect(shutToThem(wants('art'), { cons: [con!] })).toBe(false);
    expect(shutToThem(wants('wheelchair access'), { cons: [accessOf(door('limited'), new SourceBook('a')).con!] })).toBe(false);
  });
  it('says that the ways there were not looked at either', () => {
    const board = sampleTripBoard();
    expect(accessGaps(board)).toEqual([]);
    const gaps = accessGaps({ ...board, brief: { ...board.brief, interests: ['wheelchair access'] } });
    expect(gaps.map((g) => g.text).join(' ')).toMatch(/take a wheelchair/);
    expect(gaps.every((g) => g.links.length)).toBe(true);
  });
  it('says what the map says, with the map as its source, and nothing when it is silent', () => {
    const book = new SourceBook('a');
    const yes = accessOf(door('yes'), book);
    expect(yes.pro?.text).toBe('The map marks it as open to wheelchairs');
    expect(book.get(yes.pro!.src[0])?.snippet).toContain('wheelchair=yes');
    expect(accessOf(door('no'), book).con?.text).toBe('The map marks it as not open to wheelchairs');
    expect(accessOf(door('limited'), book).con?.text).toContain('partly');
    expect([accessOf(door(), book), accessOf(null, book), accessOf(door('maybe'), book)]).toEqual([{}, {}, {}]);
  });
  it('tells the board how many places are known to be open, or that none is', () => {
    const board = sampleTripBoard();
    expect(accessGap(board)).toBeNull();
    const brief = { ...board.brief, interests: ['wheelchair access'] };
    const bare = { ...board, brief, stays: board.stays.map((s) => ({ ...s, pros: [], fits: [] })), food: [], sights: [] };
    expect(accessGap(bare)?.text).toMatch(/^You asked for wheelchair or step-free access, and nothing read says/);
    const one = { ...bare, stays: bare.stays.map((s, i) => (i ? s : { ...s, pros: [{ text: 'The map marks it as open to wheelchairs', src: s.src }] })) };
    if (one.stays.length > 1) expect(accessGap(one)?.text).toBe(`1 of the ${one.stays.length} places here is marked as open to wheelchairs. Ask the others before you book.`);
    // "Not open to wheelchairs" is no answer they can use.
    const shut = { ...bare, stays: bare.stays.map((s) => ({ ...s, cons: [{ text: 'The map marks it as not open to wheelchairs', src: s.src }] })) };
    expect(accessGap(shut)?.text).toContain('nothing read says');
  });
});
