import { describe, expect, it } from 'vitest';
import { PERSONAL_SPACES } from './personalSpaces';

describe('the starting spaces', () => {
  it('have a picture for an icon, not a word, since a board prints it as it is', () => {
    expect(PERSONAL_SPACES.filter((s) => !/^\p{Extended_Pictographic}\ufe0f?$/u.test(s.icon)).map((s) => s.icon)).toEqual([]);
  });
});
