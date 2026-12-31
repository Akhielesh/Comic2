import { describe, expect, it } from 'vitest';
import { shoppingTools } from './intents.js';
import { composeToolset } from './toolset.js';

const menu = (text: string): string[] => composeToolset({ text, max: 12, linked: [], linkedTools: [] });

describe('the product finder is on the menu when someone is choosing a thing to buy', () => {
  it.each([
    'quiet dishwasher under 700',
    'running shoes for flat feet',
    'laptop for video, 1500',
    'What are the best noise cancelling headphones?',
    'Is $480 a good price for the Bosch SHE53C85N?',
    'alternatives to the Dyson V15',
    'Sony WH-1000XM5 vs Bose QC Ultra headphones',
    'which stroller should I get',
    'I need a new vacuum for pet hair',
    'gift ideas for a coffee lover'
  ])('%s', (text) => {
    expect(shoppingTools(text)).toEqual(['find_products']);
    expect(menu(text)).toContain('find_products');
  });

  it.each([
    'should I buy Nvidia stock?',
    'how do I fix a leaking dishwasher',
    'my laptop won’t turn on',
    'is my stroller recalled?',
    'should I buy a house or rent',
    'weather in Lisbon tomorrow',
    'write a poem about shoes in the rain',
    'best way to learn Spanish',
    'what is the capital of Peru'
  ])('not for “%s”', (text) => expect(shoppingTools(text)).toEqual([]));
});
