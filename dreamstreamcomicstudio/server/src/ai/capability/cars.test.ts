import { describe, expect, it } from 'vitest';
import { composeToolset } from './toolset.js';

const menu = (text: string): string[] => composeToolset({ text, max: 12, linked: [], linkedTools: [] });

describe('the car chooser is on the menu when someone is choosing or checking a car', () => {
  it.each([
    '2021 Honda CR-V or Toyota RAV4?',
    'compare a 2020 mazda cx-5 with a subaru forester',
    'which years of the Ford Escape should I avoid',
    'is the 2019 jeep cherokee reliable',
    'what would a Tesla Model 3 cost me a year vs a Camry',
    'how safe is the kia telluride',
    'check this VIN before I buy',
    'best used car for a long commute',
    'gas or hybrid if I drive 20,000 miles',
    'Help me choose a car: something small and electric',
    'how many mpg does a prius get'
  ])('%s', (text) => expect(menu(text)).toContain('compare_cars'));

  it.each([
    'check my 2021 Honda CR-V for recalls',
    'how is tesla stock doing',
    'ford earnings this quarter',
    'rent a car in Lisbon for three days',
    'draw a red mustang on a beach',
    'write a poem about a car',
    'best car seat for a newborn',
    'what is civic duty',
    'convert 20 dollars to euros'
  ])('not for “%s”', (text) => expect(menu(text)).not.toContain('compare_cars'));

  it('leaves a recall question to the recall check and shares to the market', () => {
    expect(menu('check my 2021 Honda CR-V for recalls')).toContain('check_recalls');
    expect(menu('how is tesla stock doing')).toContain('get_stock');
  });
});
