// @vitest-environment node
// styleLooksAsk (stylepick SC-0): an ask to SEE drawn looks of this comic (a look noun plus a count or a see/draw
// verb, typos included) versus a WHICH-look question, an ask to browse the free presets, words about looks already
// there, a lettering style, or words about other things.
import { describe, expect, it } from 'vitest';
import { drawnLooksRedirect, namesLook, styleLooksAsk } from './styleAsk.js';

describe('styleLooksAsk', () => {
  it.each([
    ['generate 3 of the best style options for this', 3, false],
    ['egernate 3 styles of the ebst styling iptiosn u think', 3, false],
    ['show me some looks', 3, false],
    ['draw 6 different art styles', 6, false],
    ['can you make a couple of style options', 2, false],
    ['10 looks please', 6, true],
    ['try a few looks for this comic', 3, false],
    ['Generate three looks.', 3, false],
    ['show me looks', 3, false],
    ['genrate 4 stlyes', 4, false],
    ['draw 1 look', 2, true],
    ['which 2 styles would suit it best? draw them', 2, false],
    ['explore several looks', 3, false],
    // A negation counts only right before the verb or the noun, in the same comma-separated part.
    ['generate 3 looks without text', 3, false],
    ['3 looks with no speech bubbles', 3, false],
    ['draw 4 styles, no need to be fancy', 4, false],
    ["I don't like these, show me 3 new looks", 3, false],
    // A drawing verb makes looks named with "the" an ask, and keeps the count.
    ['generate the 5 best styles for this', 5, false],
    ['draw a set of 5 looks', 5, false]
  ])('%s → %i looks', (text, count, clamped) => {
    expect(styleLooksAsk(text)).toMatchObject({ count, clamped });
  });

  it.each([
    'what style is this',
    'which style suits this story?',
    'make the text bigger',
    'give me 3 options for the ending',
    '3 variations of the cover',
    '2 versions of page 2',
    'change the lettering style',
    '3 balloon styles',
    'use the noir look',
    'I like this look',
    'make her look older',
    'it looks great, draw page 2',
    'make the style darker',
    'what styles can you show me?',
    'draw page 2 in a different style',
    'style it like a noir film',
    "don't draw any new styles yet",
    // Browsing the free presets is not an ask to draw.
    'show me the free styles',
    'show me the preset styles',
    'can I see the styles in the library',
    'show me your looks',
    'let me see the available styles',
    'show me the looks you have',
    // Words about looks already there.
    'none of the 3 looks work',
    'which of the 3 styles is best?',
    'the 2 styles you drew are too dark',
    'mix the 2 styles',
    'combine those two looks',
    'I picked 2 styles already, lock the first',
    // A verb in a negated part never makes a later which-question an ask.
    "don't draw yet. which styles fit?",
    '',
    '   '
  ])('%s → no', (text) => {
    expect(styleLooksAsk(text)).toBeNull();
  });

  // One page of the comic in several looks: the page comes back, and the clearest number in the whole message wins.
  it.each([
    ['page 1 in 4 styles', 4, 1],
    ['page one four ways', 4, 1],
    ['draw page 2 three different ways', 3, 2],
    ['show the first page 3 ways', 3, 1],
    ['page 3 in 5 looks please', 5, 3],
    ['I want to see my first page in different looks', 4, 1],
    ['Show me some looks. It must be a real page.', 3, 1],
    ['Can we see some looks for the opening page? Maybe 5 looks.', 5, 1],
    ['lets comapre stlyes on the opening page, five diferent sytles', 5, 1],
    ['I would like a reference picture of page 1', 4, 1]
  ])('%s → %i looks of page %i', (text, count, page) => {
    expect(styleLooksAsk(text)).toMatchObject({ count, clamped: false, page });
  });

  it('counts the looks a message names, and hands them back', () => {
    expect(styleLooksAsk('page 1 in noir, manga and watercolor')).toEqual({ count: 3, clamped: false, counted: true, page: 1, named: ['noir', 'manga', 'watercolor'] });
    expect(styleLooksAsk('Show me page 2 in noir ink and webtoon')).toEqual({ count: 2, clamped: false, counted: true, page: 2, named: ['noir ink', 'webtoon'] });
    expect(drawnLooksRedirect(styleLooksAsk('page 1 in noir, manga and watercolor')!)).toContain('page 1 and count 3 (and presetIds or directions only for looks they named: noir, manga, watercolor)');
  });

  it.each([
    ['show me 4 sample images', 4],
    ['Generate a sample image for me', 3],
    ['can you make 3 refrence pictures for the style', 3],
    ['show me smaple imges of the comic', 3],
    ['show me 3 stiles', 3],
    ['4 loks please', 4],
    ['first draw a sample image so I can see what it would be like', 3]
  ])('near spellings and sample pictures: %s → %i', (text, count) => {
    expect(styleLooksAsk(text)).toMatchObject({ count, clamped: false });
  });

  it('keeps two requests apart: page 2 is drawn, the looks are of no page', () => {
    expect(styleLooksAsk('draw page 2 and show me 3 looks')).toEqual({ count: 3, clamped: false, counted: true });
    expect(styleLooksAsk('change to 3 looks and 8 pages')).toEqual({ count: 3, clamped: false, counted: true });
  });

  it.each([
    // A number of something else is never a number of looks.
    'draw 4 pages in a noir style',
    'make page 3 4 panels in this style',
    'draw 3 friends with different looks',
    '4 ways to end page 1',
    // One look, or two drawings, is no set of looks.
    'draw page 1 in ink and pencil',
    'draw page 1 in noir, not manga',
    'draw page 1 in noir and page 2 in manga',
    'make page 1 in the same style as page 2',
    'I like the look, draw pages 1 to 4',
    // Pictures the person brought, or of something in the story.
    'use this reference image',
    'I uploaded 3 sample images of my dog',
    'I have 2 sample images',
    'make a sample image of the castle',
    'can I hear some voice samples',
    // Real words close to a look word.
    'draw 3 mages',
    'draw 4 books on the shelf',
    'keep it simple, 3 images',
    'she is a stylist with 3 hairstyles'
  ])('%s → no', (text) => {
    expect(styleLooksAsk(text)).toBeNull();
  });

  it('is total on odd input', () => {
    expect(styleLooksAsk(undefined as unknown as string)).toBeNull();
    expect(styleLooksAsk('looks '.repeat(5000))).toBeNull();
  });
});

describe('namesLook', () => {
  it.each([
    ['make it noir', 'Noir ink', true],
    ['I like the Watercolour one', 'Storybook watercolour', true],
    ['a manga look please', 'Manga screentone', true],
    ['en acuarela, porfavor', 'Acuárela suave', true],
    ['surprise me', 'Noir ink', false],
    ['more ink on her hands', 'Noir ink', false],
    ['', 'Noir ink', false]
  ])('%s, %s → %s', (text, name, yes) => {
    expect(namesLook(text, name)).toBe(yes);
  });
});
