import { describe, expect, it } from 'vitest';
import { composeToolset } from './toolset.js';

const menu = (text: string): string[] => composeToolset({ text, max: 12, linked: [], linkedTools: [] });

describe('the recall check is on the menu when someone asks about a recall', () => {
  it.each([
    'is my crib recalled',
    'any recalls on peanut butter this month',
    'check my 2021 Honda CR-V for recalls',
    'is there a recall on the Emberline space heater',
    'was this baby lotion recalled? lot 24A',
    'Is this recalled: Graco car seat',
    'Open my recall list',
    'check my things for recalls'
  ])('%s', (text) => expect(menu(text)).toContain('check_recalls'));

  it.each(['write a poem about the sea', 'convert 20 dollars to euros'])('not for “%s”', (text) => expect(menu(text)).not.toContain('check_recalls'));
});
