import { describe, expect, it } from 'vitest';
import { claimTools } from './intents.js';
import { composeToolset } from './toolset.js';

const menu = (text: string): string[] => composeToolset({ text, max: 12, linked: [], linkedTools: [] });

describe('the evidence board is on the menu when someone asks whether something is so', () => {
  it.each([
    'Is it true that coffee stunts growth?',
    'fact check this: the moon landing was faked',
    'does cracking your knuckles cause arthritis',
    'what is the evidence that vitamin D helps with colds',
    'what does the research say about intermittent fasting?',
    'I heard that you swallow eight spiders a year in your sleep',
    'was the paper on arsenic life retracted?',
    'did they really find water on Mars',
    'is there any proof of life on Venus',
    'my aunt says that sugar makes children hyperactive'
  ])('%s', (text) => expect(menu(text)).toContain('check_claim'));

  it.each(['write a poem about the sea', 'convert 20 dollars to euros', 'what is the weather in Lisbon', 'does this function cause a memory leak', 'plan a trip to Peru', 'find me a quiet dishwasher'])('not for “%s”', (text) => {
    expect(claimTools(text)).toEqual([]);
    expect(menu(text)).not.toContain('check_claim');
  });
});
