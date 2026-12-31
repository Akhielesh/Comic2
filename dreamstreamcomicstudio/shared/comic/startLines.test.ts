// The one reader of a start's idea (startLines.ts): the words and the lines come apart and go back together, the Library's
// and Chat's own lines read as picks, and the words ask for a kind, a length or a feel only when the person does.
import { describe, expect, it } from 'vitest';
import { LAYOUT_LINE } from './draftLength.js';
import { feelAsked, formatLine, formatOfLine, joinIdea, kindAsked, lengthAsks, lengthNote, lookOfLines, readStart, scriptPages, splitIdea, startLengths, startFeels, startLooks, usualOf, withFeel, withKind, withLook, withPages } from './startLines.js';
import { STYLE_PRESETS } from './stylePresets.js';

const ORIGINAL = 'Format: 8-page manga, portrait, right to left.\nArt direction: Black-and-white manga. Black ink and screentone, expressive close-ups and right-to-left panel order.\nLayout: manga\nPage shape: 3:4';

describe('an idea, apart and together', () => {
  it('splits the words from the lines after them and puts them back unchanged', () => {
    const idea = `A cat who runs a bakery.\n\nShe only opens at night.\n\n${ORIGINAL}`;
    const { words, lines } = splitIdea(idea);
    expect(words).toBe('A cat who runs a bakery.\n\nShe only opens at night.');
    expect(lines.art).toBe('Art direction: Black-and-white manga. Black ink and screentone, expressive close-ups and right-to-left panel order.');
    expect(joinIdea(words, lines)).toBe(idea);
    expect(splitIdea(ORIGINAL)).toMatchObject({ words: '' });
    expect(joinIdea('', splitIdea(ORIGINAL).lines)).toBe(ORIGINAL);
  });

  it('reads Chat’s lines, keeps its Cast line in the words, and finds them above the person’s own words', () => {
    const { words, lines } = splitIdea('Idea from a chat: A fox learns to paint.\n\nFormat: Storybook, 6 pages\nLook: Ink wash\nCast: Wren (the fox)\n\nMy own words, kept.');
    expect(words).toBe('Idea from a chat: A fox learns to paint.\n\nCast: Wren (the fox)\n\nMy own words, kept.');
    expect(formatOfLine(lines.format)).toEqual({ kind: 'storybook', pages: 6 });
    expect(lookOfLines(lines)).toEqual({ name: 'Ink wash', spec: 'Ink wash' });
  });

  it('leaves a story’s own lines alone', () => {
    const script = 'MARA: I heard it too.\nLOOK: the door is open.\n\nLook: she runs.\n\nMARA: Wait!';
    expect(splitIdea(script)).toEqual({ words: script, lines: {} });
    const mixed = 'The format: unknown.\nA story about a design: the plan.';
    expect(splitIdea(mixed)).toEqual({ words: mixed, lines: {} });
  });

  it('the last line of a kind wins', () => {
    expect(splitIdea('A fox.\n\nFormat: 4 pages.\n\nFormat: 8-page manga.').lines.format).toBe('Format: 8-page manga.');
  });
});

describe('picks as lines', () => {
  it('writes and reads each kind and length', () => {
    expect(formatLine({ kind: 'strip', pages: 1 })).toBe('Format: 1-page strip.');
    expect(formatLine({ kind: 'storybook' })).toBe('Format: picture book.');
    expect(formatLine({ pages: 8 })).toBe('Format: 8 pages.');
    expect(formatLine({ pages: 1 })).toBe('Format: 1 page.');
    expect(formatLine({})).toBeUndefined();
    for (const f of [{ kind: 'strip', pages: 1 }, { kind: 'webtoon', pages: 12 }, { kind: 'storybook' }, { pages: 8 }] as const) expect(formatOfLine(formatLine(f))).toEqual(f);
  });

  it('a new length keeps a Library book’s own line; a new kind drops its page plan', () => {
    const lines = splitIdea(ORIGINAL).lines;
    const longer = withPages(lines, 12);
    expect(longer.format).toBe('Format: 12-page manga, portrait, right to left.');
    // Still the line a Director draft reads.
    expect(longer.format).toMatch(new RegExp(LAYOUT_LINE.source, 'i'));
    expect(longer.layout).toBe('Layout: manga');
    const comic = withKind(lines, 'comic');
    expect(comic).toEqual({ art: lines.art, format: 'Format: 8-page comic.' });
    expect(withPages(withKind(lines, undefined), undefined)).toEqual({ art: lines.art });
  });

  it('a feel and a look come and go; a new look replaces a Library book’s art direction', () => {
    expect(withFeel({}, 'cozy')).toEqual({ feel: 'Feel: Cozy.' });
    expect(withFeel({ feel: 'Feel: Cozy.' }, undefined)).toEqual({});
    const picked = withLook(splitIdea(ORIGINAL).lines, 'retro-pop');
    expect(picked.art).toBeUndefined();
    expect(lookOfLines(picked)).toEqual({ presetId: 'retro-pop', name: 'Retro pop' });
    expect(withLook(picked, undefined).look).toBeUndefined();
  });

  it('every look reads back by its name, and by the spelled-out line a Studio path writes', () => {
    for (const p of STYLE_PRESETS) {
      expect(lookOfLines(withLook({}, p.id))?.presetId).toBe(p.id);
      expect(lookOfLines({ art: `Art direction: ${p.name}. ${p.spec.replace(/\s+/g, ' ').trim()}` })?.presetId).toBe(p.id);
    }
    // A Library book's own ligne claire is not the preset of that name.
    expect(lookOfLines({ art: 'Art direction: Ligne claire. Fine, unbroken ink contours, flat turquoise and ochre colours.' })).toMatchObject({ name: 'Ligne claire', spec: expect.stringContaining('turquoise') });
  });
});

describe('what the words ask for', () => {
  it.each([
    ['A 12-page manga about a baker', 'manga'],
    ['Turn this into a picture book', 'storybook'],
    ['a funny newspaper strip about my cat', 'strip'],
    ['A four-panel comic about Mondays', 'strip'],
    ['Make it a webtoon', 'webtoon'],
    ['I want a graphic novel set in 1930s Lisbon', 'comic'],
    ['A webtoon. Actually, make it a manga.', 'manga']
  ])('%s is a %s', (words, kind) => expect(kindAsked(words)).toBe(kind));

  it.each(['A girl who reads a manga about ninjas', 'She finds a graphic novel in the attic', 'A comic about a lighthouse', 'He owns a comic book shop', 'A manga artist loses her pen', 'He said "this is a picture book" and laughed'])(
    '%s names no kind',
    (words) => expect(kindAsked(words)).toBeUndefined()
  );

  it.each([
    ['A funny comic about a goose', 'funny'],
    ['a short, spooky bedtime story', 'spooky'],
    ['Two robots fall in love. Keep it cozy.', 'cozy'],
    ['A murder mystery set on a train', 'mysterious'],
    ['A romance about two rival bakers', 'romantic'],
    ['the tone should be quiet', 'quiet']
  ])('%s feels %s', (words, feel) => expect(feelAsked(words)).toBe(feel));

  it.each(['A scary monster who only wants a friend', 'A quiet girl meets a dragon', 'The funny thing is, he never came back', 'A comic about a lighthouse'])('%s names no feel', (words) =>
    expect(feelAsked(words)).toBeUndefined()
  );

  it('a script’s own pages are its length', () => {
    expect(scriptPages('PAGE 1\nPANEL 1: Rain.\n\nPAGE 2\nPANEL 1: Sun.\n\nPage 3 (splash)')).toBe(3);
    expect(scriptPages('## Page 1\nx\n## Page 2\ny')).toBe(2);
    expect(scriptPages('Page 12 was torn out.\nPage 13 too.')).toBeUndefined();
    expect(scriptPages('PAGE 1\nOnly one.')).toBeUndefined();
  });
});

describe('the whole start', () => {
  it('a pick wins over the words, and both are told apart', () => {
    const read = readStart('A funny 12-page manga about a goose.\n\nFormat: 4-page comic.');
    expect(read.picked).toMatchObject({ kind: 'comic', pages: 4 });
    expect(read.said).toEqual({ kind: 'manga', pages: 12, feel: 'funny' });
    expect(read.shape).toBeNull();
  });

  it('a book for a small child is a short picture book', () => {
    const read = readStart('A bedtime story for my 5-year-old about a sleepy bear');
    expect(read.said).toMatchObject({ kind: 'storybook', pages: 4 });
    expect(read.shape).toMatchObject({ audience: 'littleKids' });
  });

  it('keeps to the account’s page limit, and a young creator’s own', () => {
    expect(readStart('A 40-page manga about a baker', { maxPages: 10 }).said.pages).toBe(10);
    expect(readStart('A fox.\n\nFormat: 24-page comic.', { young: true }).picked.pages).toBe(12);
    expect(readStart('A fox and an owl', { young: true }).said).toEqual({});
  });

  it('kids are offered no scary, romantic or grim choices, and their own lengths', () => {
    expect(startFeels(true).map((f) => f.id)).toEqual(['funny', 'cozy', 'exciting', 'mysterious', 'quiet']);
    expect(startLooks(true).map((l) => l.id)).not.toContain('noir-ink');
    expect(startLooks(false)).toHaveLength(STYLE_PRESETS.length);
    expect(startLengths(readStart('A fox', { young: true }).shape, 40)).toEqual([4, 6, 8]);
    expect(startLengths(null, 10, 7)).toEqual([1, 4, 6, 7, 8]);
  });

  it('reads a very long script quickly', () => {
    const script = Array.from({ length: 4000 }, (_, i) => `MARA: Line ${i} of a long, long night on the water.`).join('\n');
    const t = performance.now();
    readStart(script);
    expect(performance.now() - t).toBeLessThan(400);
  });
});

describe('a length written in the words', () => {
  it.each([
    ['A 15-page comic about a tide pool', { text: '15 pages', pages: 15 }],
    ['A tide pool comic, 15-20 pages.', { text: '15 to 20 pages', pages: 18, from: 15, to: 20 }],
    ['A 15 to 20 page comic about a tide pool', { text: '15 to 20 pages', pages: 18, from: 15, to: 20 }],
    ['Make it between 10 and 14 pages', { text: '10 to 14 pages', pages: 12, from: 10, to: 14 }],
    ['A tide pool comic. Ten to twelve pages please', { text: '10 to 12 pages', pages: 11, from: 10, to: 12 }],
    ['A tide pool comic, 20–16 pages', { text: '16 to 20 pages', pages: 18, from: 16, to: 20 }],
    ['A tide pool comic, 8 or 10 pages', { text: '8 or 10 pages', pages: 8, from: 8, to: 10 }],
    ['A 15-20 page comic. Actually make it 6 pages', { text: '6 pages', pages: 6 }],
    ['PAGE 1\nA door.\nPAGE 2\nA stair.\nPAGE 3\nA bell.', { text: '3 pages', pages: 3, script: true }]
  ])('%s', (words, wrote) => {
    const read = readStart(words);
    expect(read.wrote).toEqual(wrote);
    expect(read.said.pages).toBe(wrote.pages);
  });

  it.each([
    'She read 15 to 20 pages of her diary',
    'A comic for ages 6-8 about a kite',
    'Between tides and storms, two keepers trade letters',
    'A short story about a kite',
    'Un cómic de 15 páginas sobre un faro'
  ])('%s writes none', (words) => expect(readStart(words).wrote).toBeUndefined());

  it('says a limit as a limit, the account’s and a young creator’s', () => {
    expect(readStart('A 100-page comic about a kite', { maxPages: 40 }).wrote).toEqual({ text: '100 pages', pages: 40, limit: 40 });
    const young = readStart('A kite comic, 15-20 pages', { young: true, maxPages: 40 });
    expect(young.wrote).toEqual({ text: '15 to 20 pages', pages: 12, from: 15, to: 20, limit: 12 });
    expect(lengthNote(young)).toEqual({ text: 'You wrote 15 to 20 pages. Your comic can have up to 12.' });
  });

  it('asks when the words and the pick differ, until the pick is made with those words in view', () => {
    const read = readStart('A 15-page comic about a kite.\n\nFormat: 8 pages.');
    expect(lengthAsks(read)).toBe(true);
    expect(lengthNote(read)).toEqual({ text: 'You wrote 15 pages. Use 15 or 8?', use: [15, 8] });
    expect(lengthAsks(read, '15 pages')).toBe(false);
    expect(lengthNote(read, '15 pages')).toBeNull();
    // The words say another number since: that is a new question.
    expect(lengthAsks(read, '12 pages')).toBe(true);
  });

  it('has nothing to ask when they agree, inside a written range, or when only a length word was said', () => {
    for (const [words, line] of [
      ['A 15-page comic about a kite', '15 pages'],
      ['A kite comic, 15-20 pages', '16 pages'],
      ['A short story about a kite', '12 pages'],
      ['A comic about a kite', '12 pages'],
      ['Un cómic de 15 páginas sobre un faro', '8 pages']
    ]) expect(lengthNote(readStart(`${words}.\n\nFormat: ${line}.`))).toBeNull();
  });

  it('asks about a script’s own pages, and names the limit in the question', () => {
    const script = 'PAGE 1\nA door.\nPAGE 2\nA stair.\nPAGE 3\nA bell.';
    expect(lengthNote(readStart(`${script}\n\nFormat: 8 pages.`))?.text).toBe('Your script has 3 pages. Use 3 or 8?');
    expect(lengthNote(readStart('A 100-page comic about a kite.\n\nFormat: 8 pages.', { maxPages: 40 }))).toEqual({
      text: 'You wrote 100 pages. Your comic can have up to 40. Use 40 or 8?',
      use: [40, 8]
    });
  });

  it('says what a range comes to', () => {
    expect(lengthNote(readStart('A kite comic, 15-20 pages'))).toEqual({ text: 'You wrote 15 to 20 pages. We’ll make 18.' });
    expect(lengthNote(readStart('A 15-page comic about a kite'))).toBeNull();
  });
});

describe('what this person usually makes', () => {
  it('reads the kind and the look they saved, as picks', () => {
    expect(usualOf([{ content: 'Comic look: Noir ink (preset noir-ink)' }, { content: 'Comic format: Manga · 2:3 pages · right to left' }])).toEqual({ kind: 'manga', look: 'Look: Noir ink.' });
  });
  it('keeps a look in their own words, and says nothing for rows it does not know', () => {
    expect(usualOf([{ content: 'Comic look: Soft crayon on brown paper' }])).toEqual({ look: 'Look: Soft crayon on brown paper.' });
    expect(usualOf([{ content: 'Prefers short answers' }, { content: 'Comic format: 2:3 pages' }])).toEqual({});
  });
});
