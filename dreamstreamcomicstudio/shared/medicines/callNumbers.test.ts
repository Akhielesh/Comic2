// Which number is trusted first, and what is said when nobody we trust has one.
import { describe, expect, it } from 'vitest';
import { callNumbers, callWords } from './callNumbers';
import { EMERGENCY_COUNTRIES, emergencyFor } from './emergency';

describe('the numbers to call in a country', () => {
  it('come from the checked list first, whatever a source says', () => {
    expect(callNumbers('PT', [{ number: '115' }])).toEqual({ list: [{ number: '112' }], from: 'checked' });
    expect(callNumbers('jp', [{ number: '911' }])).toEqual({ list: [{ number: '119', for: 'ambulance, fire' }, { number: '110', for: 'police' }], from: 'checked' });
  });
  it('name every number of the list once, and what holds only in a part of the country', () => {
    for (const code of EMERGENCY_COUNTRIES) {
      const at = emergencyFor(code);
      const said = callNumbers(code)!;
      expect(said.list.map((l) => l.number).sort(), code).toEqual([...new Set([at.number, at.police, at.fire].filter(Boolean))].sort());
      expect(said.note, code).toBe(at.note);
    }
  });
  it('come from the source for a country that is not on the list, once each', () => {
    expect(callNumbers('MA', [{ number: '19', for: 'police' }, { number: '15', for: 'ambulance' }, { number: '15', for: 'fire' }])).toEqual({ list: [{ number: '19', for: 'police' }, { number: '15', for: 'ambulance, fire' }], from: 'source' });
    expect(callNumbers(undefined, [{ number: '112', for: 'police' }, { number: '112' }])!.list).toEqual([{ number: '112' }]);
  });
  it('are none when neither has one', () => {
    expect([callNumbers('MA'), callNumbers(undefined), callNumbers('MA', [{ number: ' ' }])]).toEqual([null, null, null]);
  });
  it('read as one line', () => expect(callWords(callNumbers('CN')!.list)).toBe('120 (ambulance), 119 (fire), 110 (police)'));
});
