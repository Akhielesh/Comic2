import { describe, expect, it } from 'vitest';
import { composeToolset } from './toolset.js';
import { skyTools } from './intents.js';

const menu = (text: string): string[] => composeToolset({ text, max: 12, linked: [], linkedTools: [] });

describe('the night sky is on the menu when someone asks about it', () => {
  it.each([
    'what is that bright thing in the west',
    "What's the bright star next to the moon tonight?",
    'which planet is that low in the south east',
    'can I see Saturn tonight',
    'is Jupiter visible from here',
    'when is the next eclipse in Lisbon',
    'will there be northern lights in Tromsø this week',
    'are the Geminids worth staying up for',
    'when does the ISS pass over Berlin',
    'what phase is the moon in, is it a full moon',
    'best time for stargazing on Friday',
    'where is Mars in the sky right now',
    'when is it really dark in Reykjavik in June',
    'What can I see in the sky tonight?'
  ])('%s', (text) => {
    expect(skyTools(text)).toEqual(['sky_tonight']);
    expect(menu(text)).toContain('sky_tonight');
  });

  it.each([
    'play a Bruno Mars song',
    'how much does a used Saturn Vue cost',
    'write me a poem about the full moon',
    'draw a picture of the northern lights',
    'open the Eclipse IDE and fix this build',
    'what does Mercury retrograde mean for my horoscope',
    'what is the latest Mars rover news',
    'convert 20 dollars to euros',
    'how do I turn on the lights in the living room',
    'the star rating next to the title is wrong'
  ])('not for “%s”', (text) => expect(skyTools(text)).toEqual([]));
});
