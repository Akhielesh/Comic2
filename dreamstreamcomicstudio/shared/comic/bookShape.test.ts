// The right book for the reader (KID-3, docs/features/simple-creation.md § The right book): the book shape a kids
// audience or a young creator gets, length words, the Length tiles and the ops that set a comic up. Synthetic ideas only.
// A story's subject is never its reader, and the book's lettering is one the studio may write today.
import { describe, expect, it } from 'vitest';
import {
  BOOK_LENGTHS,
  BOOK_SHAPES,
  SECONDS_PER_PAGE,
  YOUNG_ASK_MAX,
  aBookWords,
  applyShapeOps,
  audienceInWords,
  bookLine,
  bookShapeFor,
  draftShape,
  lengthCounts,
  lengthOffered,
  lengthTiles,
  minutesWords,
  readingMinutes,
  shapeLettering,
  shapeOpen,
  wordsPerPageFor
} from './bookShape';
import { DEFAULT_FORMAT, createEmptyDoc, readAloudOf, type Card, type ComicDoc } from './doc';
import { draftPageCount } from './draftLength';
import { sanitizeLetteringStyleOpPatch } from './lettering/style';
import { PRO_EDIT_OPS_PATCHABLE, applyOps } from './ops';
import { effectiveRating } from './safety';

const blank = (brief: Partial<ComicDoc['brief']> = {}, format: Partial<ComicDoc['format']> = {}): ComicDoc => {
  const d = createEmptyDoc('book-shape', 'Untitled comic', 1);
  d.brief = { ...d.brief, ...brief };
  d.format = { ...d.format, ...format };
  return d;
};

describe('bookShapeFor', () => {
  it('a bedtime story for a 5-year-old is a 4-page picture book, rated G once set up', () => {
    const text = 'A bedtime story for my 5-year-old about a sleepy owl';
    const shape = bookShapeFor(blank(), 'balanced', text)!;
    expect(shape).toMatchObject({ audience: 'littleKids', kind: 'storybook', aspect: '3:4', pages: 4, lettering: shapeLettering('kids'), readAloud: true, young: false });
    expect(shape.audiencePatch).toBe('Little kids');
    const doc = applyOps(blank(), applyShapeOps(blank(), shape), 2);
    expect(doc.format).toMatchObject({ kind: 'storybook', pageAspect: '3:4', pageCount: 4 });
    expect(doc.letterStyle?.presetId).toBe(shapeLettering('kids'));
    // Read to me is on by the picture book's kind: nothing is stored, so a later switch to a comic turns it off.
    expect(doc.reader.readAloud).toBeUndefined();
    expect(readAloudOf(doc)).toBe(true);
    expect(readAloudOf(applyOps(doc, [{ op: 'format', patch: { kind: 'comic' } }], 3))).toBe(false);
    expect(doc.brief.audience).toBe('Little kids');
    expect(effectiveRating(doc).rating).toBe('G');
  });

  it('"a comic for kids about robots" stays a comic of 6 pages in the comic page shape', () => {
    const shape = bookShapeFor(blank(), 'balanced', 'A comic for kids about robots')!;
    expect(shape).toMatchObject({ audience: 'kids', kind: 'comic', pages: 6, aspect: DEFAULT_FORMAT.pageAspect, readAloud: false });
    const ops = applyShapeOps(blank(), shape);
    // The comic keeps its kind, its page shape and its count: only the kids lettering and the audience change.
    expect(ops.find((o) => o.op === 'format')).toBeUndefined();
    expect(ops.map((o) => o.op)).toEqual(['letter_style', 'brief']);
  });

  it('a manga for kids reads right to left', () => {
    const shape = bookShapeFor(blank(), 'balanced', 'a manga for kids about a ninja cat')!;
    expect(shape.kind).toBe('manga');
    const format = applyShapeOps(blank(), shape).find((o) => o.op === 'format');
    expect(format).toEqual({ op: 'format', patch: { kind: 'manga', readingDirection: 'rtl' } });
  });

  it('grown-ups keep today’s defaults: no shape at all', () => {
    expect(bookShapeFor(blank(), 'balanced', 'A noir thriller about a jazz club')).toBeNull();
    expect(bookShapeFor(blank({ audience: 'Adults' }), 'young', 'a short story')).toBeNull();
    expect(bookShapeFor(blank(), 'detailed', 'A comic for teens about a skate crew')).toBeNull();
  });

  it('a young creator with no audience gets a 4-page storybook, and the brief learns it is for kids', () => {
    const shape = bookShapeFor(blank(), 'young', 'a dragon who is scared of the dark')!;
    expect(shape).toMatchObject({ audience: 'kids', kind: 'storybook', pages: 4, young: true, audiencePatch: 'Kids' });
    // The young flag counts even when the voice is another one.
    expect(bookShapeFor(blank(), 'simple', 'a dragon', { young: true })!.pages).toBe(4);
  });

  it('a young creator asking for 100 pages gets 12, with the clamp to say so', () => {
    const shape = bookShapeFor(blank(), 'young', 'I want 100 pages about my cat')!;
    expect(shape.pages).toBe(YOUNG_ASK_MAX);
    expect(shape.clamped).toEqual({ asked: 100, pages: 12 });
    // Up to 8 is what they asked; a grown-up asking for 20 pages for kids gets 20.
    expect(bookShapeFor(blank(), 'young', 'make it 8 pages')!.clamped).toBeUndefined();
    expect(bookShapeFor(blank(), 'balanced', 'a 20 page comic for kids')!.pages).toBe(20);
  });

  it('never plans past the person’s page limit', () => {
    expect(bookShapeFor(blank(), 'young', 'I want 100 pages', { maxPages: 10 })!.pages).toBe(10);
    expect(bookShapeFor(blank(), 'balanced', 'a 30 page comic for kids', { maxPages: 24 })!.pages).toBe(24);
    expect(bookShapeFor(blank({ audience: 'kids 6-9' }), 'balanced', 'a dog', { maxPages: 3 })!.pages).toBe(3);
  });

  it('length words pick the shape’s Short or Long', () => {
    const kids = blank({ audience: 'kids 7-10' });
    expect(bookShapeFor(kids, 'balanced', 'a quick story about a lost kite')!.pages).toBe(4);
    expect(bookShapeFor(kids, 'balanced', 'a long adventure about a lost kite')!.pages).toBe(8);
    expect(bookShapeFor(kids, 'balanced', 'a chapter book about pirates')!.pages).toBe(8);
    expect(bookShapeFor(kids, 'balanced', 'a pirate ship, long ago')!.pages).toBe(6);
  });

  it('the brief’s audience wins over words, and a picture book is a kids book', () => {
    expect(bookShapeFor(blank({ audience: 'toddlers' }), 'balanced', 'a duck')!.audience).toBe('littleKids');
    expect(bookShapeFor(blank({}, { kind: 'storybook' }), 'balanced', 'a duck')).toMatchObject({ audience: 'kids', kind: 'storybook' });
    // A brief that already names its audience is not re-labelled.
    expect(bookShapeFor(blank({ audience: 'kids 6-9' }), 'balanced', 'a duck')!.audiencePatch).toBeUndefined();
  });
});

describe('audienceInWords', () => {
  it('finds a kids audience in the person’s own words', () => {
    expect(audienceInWords('a bedtime story for my 4 year old')).toBe('littleKids');
    expect(audienceInWords('something for toddlers')).toBe('littleKids');
    expect(audienceInWords('a children’s book about bees')).toBe('kids');
    expect(audienceInWords("a children's book about bees")).toBe('kids');
    expect(audienceInWords('a comic for kids 8-10')).toBe('kids');
    expect(audienceInWords('a bedtime story for my daughter')).toBe('kids');
  });

  it('names none for grown-ups or a passing mention of children', () => {
    expect(audienceInWords('a heist thriller')).toBeUndefined();
    expect(audienceInWords('a comic for adults about my kids leaving home')).toBeUndefined();
    expect(audienceInWords('my daughter is getting married')).toBeUndefined();
    expect(audienceInWords('')).toBeUndefined();
  });

  it('a story’s subject is not its reader: a character’s age, a search, a reunion or a lecture name no kids audience', () => {
    const grownIdeas = [
      'A horror comic about a 7-year-old girl haunted by her twin',
      'A story about a 5-year-old who finds a dragon',
      'A gritty crime drama about a 10-year-old witness to a murder',
      'A war story told through the eyes of an 8-year-old girl in 1944',
      'A horror comic about a haunted 7 year old doll',
      'A thriller where a mother searches for her missing 6-year-old son',
      'Police search for a 6-year-old boy lost in the fog',
      'A satirical comic about parenting toddlers',
      'A comic for my class reunion',
      'Something for my baby shower invitations',
      'A comic for my students about thermodynamics'
    ];
    for (const idea of grownIdeas) {
      expect(audienceInWords(idea), idea).toBeUndefined();
      // A grown-up's turn keeps today's defaults: no picture book, no kids lettering.
      expect(bookShapeFor(blank(), 'balanced', idea), idea).toBeNull();
    }
  });

  it('young readers named as readers still count: a school class, a reading age, a baby', () => {
    expect(audienceInWords('a comic for my kindergarten class about recycling')).toBe('kids');
    expect(audienceInWords('a story for our 2nd grade students')).toBe('kids');
    expect(audienceInWords('a picture story for ages 8-10')).toBe('kids');
    expect(audienceInWords('a story for readers aged 5')).toBeDefined();
    expect(audienceInWords('a bedtime story for my baby')).toBeDefined();
    expect(audienceInWords('a toddler book about colours')).toBe('littleKids');
  });
});

describe('the kids book’s lettering', () => {
  it('is a look the studio may write today: the Pro "kids" look once Pro looks are writable, else the free storybook look', () => {
    expect(shapeLettering('kids', true)).toBe('kids');
    expect(shapeLettering('kids', false)).toBe('storybook');
    expect(shapeLettering('kids')).toBe(PRO_EDIT_OPS_PATCHABLE ? 'kids' : 'storybook');
    // Redo on the set-up's receipt is a client patch: its lettering passes the same sanitizer every client write does.
    const shape = bookShapeFor(blank(), 'balanced', 'A comic for kids about robots')!;
    const op = applyShapeOps(blank(), shape).find((o) => o.op === 'letter_style')!;
    expect(op.op === 'letter_style' && sanitizeLetteringStyleOpPatch(op.patch, new Set(), { allowPro: PRO_EDIT_OPS_PATCHABLE })?.presetId).toBe(shape.lettering);
  });
});

describe('aBookWords: the book with its article', () => {
  it('says "an" before eight, eleven and eighteen', () => {
    expect(aBookWords('storybook', 4)).toBe('a 4-page picture book');
    expect(aBookWords('storybook', 8)).toBe('an 8-page picture book');
    expect(aBookWords('comic', 11)).toBe('an 11-page comic');
    expect(aBookWords('comic', 18)).toBe('an 18-page comic');
    expect(aBookWords('manga', 80)).toBe('an 80-page manga');
    expect(aBookWords('comic', 12)).toBe('a 12-page comic');
  });
});

describe('a length offered once is the person’s', () => {
  const lengthCardOf = (picked: string): Card =>
    ({ type: 'options', id: 'c1', about: 'pages', question: 'How long', options: [], blocking: false, picked }) as unknown as Card;
  // A young creator's robot comic was set up at 4 pages; they tapped 6 on How long, which is the default format again.
  const repicked = (cardPick: string): ComicDoc =>
    ({ ...blank(), conversation: [{ id: 'm1', role: 'assistant', text: 'Done.', at: 3, cards: [lengthCardOf(cardPick)] }] }) as ComicDoc;

  it('settles the shape: it still knows the reader, but never plans its own length or says it will set the book up', () => {
    const doc = repicked('len-6');
    expect(lengthOffered(doc)).toBe(true);
    expect(lengthOffered(blank(), [lengthCardOf('len-4')])).toBe(true);
    expect(lengthOffered(blank())).toBe(false);
    const shape = bookShapeFor(doc, 'young', 'a comic about a robot')!;
    expect(shape).toMatchObject({ audience: 'kids', pages: 4, settled: true });
    // The draft plans the child's 6, not the shape's 4.
    expect(draftPageCount(doc, 'a comic about a robot', 24, shape)).toBe(DEFAULT_FORMAT.pageCount);
    expect(bookLine(doc, shape)).not.toMatch(/sets it up/);
    // A parent's bedtime story they picked 6 for: the earlier "bedtime story" no longer plans Short over their pick.
    const bedtime = bookShapeFor(doc, 'balanced', 'A bedtime story for my 5-year-old about a sleepy owl')!;
    expect(draftPageCount(doc, 'A bedtime story for my 5-year-old about a sleepy owl', 24, bedtime)).toBe(DEFAULT_FORMAT.pageCount);
    // A count they state still wins.
    expect(draftPageCount(doc, 'a comic about a robot, 8 pages', 24, shape)).toBe(8);
    // A fresh comic still plans the shape's own length.
    const fresh = bookShapeFor(blank(), 'young', 'a comic about a robot')!;
    expect(fresh.settled).toBeUndefined();
    expect(draftPageCount(blank(), 'a comic about a robot', 24, fresh)).toBe(4);
  });
});

describe('lengthTiles', () => {
  it('three page-stack tiles, each a free page-count patch that says its reading minutes', () => {
    const tiles = lengthTiles(BOOK_SHAPES.littleKids);
    expect(tiles.map((t) => t.label)).toEqual(['4 pages', '6 pages', '8 pages']);
    expect(tiles.map((t) => t.consequence)).toEqual(['about 3 minutes', 'about 4 minutes', 'about 6 minutes']);
    expect(tiles[1]).toMatchObject({ id: 'len-6', visual: { kind: 'pages', count: 6 }, action: { type: 'patch', ops: [{ op: 'format', patch: { pageCount: 6 } }] } });
  });

  it('the comic’s own count joins as its own tile, in order', () => {
    expect(lengthTiles({ lengths: [4, 6, 8], pages: 4 }, 12).map((t) => t.id)).toEqual(['len-4', 'len-6', 'len-8', 'len-12']);
    expect(lengthTiles({ lengths: [4, 6, 8], pages: 4 }, 5).map((t) => t.id)).toEqual(['len-4', 'len-5', 'len-6', 'len-8']);
  });

  it('BOOK_LENGTHS is every length a shape offers, once, shortest first (the Book card and the server read it)', () => {
    expect(BOOK_LENGTHS).toEqual([...new Set([...BOOK_SHAPES.littleKids.lengths, ...BOOK_SHAPES.kids.lengths])].sort((a, b) => a - b));
    expect(BOOK_LENGTHS).toEqual([4, 6, 8]);
    expect(lengthCounts(BOOK_LENGTHS, 6)).toEqual([4, 6, 8]);
    expect(lengthCounts(BOOK_LENGTHS, 10)).toEqual([4, 6, 8, 10]);
    expect(lengthCounts(BOOK_LENGTHS, 0)).toEqual([4, 6, 8]);
  });

  it('reading minutes come from about 40 seconds a page', () => {
    expect(SECONDS_PER_PAGE).toBe(40);
    expect(readingMinutes(1)).toBe(1);
    expect(readingMinutes(6)).toBe(4);
    expect(minutesWords(1)).toBe('about 1 minute');
  });
});

describe('applyShapeOps', () => {
  it('changes only what differs, and is empty once the comic is that book', () => {
    const shape = bookShapeFor(blank(), 'balanced', 'a bedtime story for my 3-year-old')!;
    const doc = applyOps(blank(), applyShapeOps(blank(), shape), 2);
    expect(applyShapeOps(doc, shape)).toEqual([]);
  });

  it('never overrides a lettering pick or drawn-in lettering, and never writes Read to me', () => {
    const shape = bookShapeFor(blank(), 'balanced', 'a bedtime story for my 3-year-old')!;
    const picked = blank();
    picked.letterStyle = { ...(picked.letterStyle ?? { presetId: 'classic' }), presetId: 'noir', auto: false } as ComicDoc['letterStyle'];
    picked.reader = { ...picked.reader, readAloud: false };
    const ops = applyShapeOps(picked, shape);
    expect(ops.some((o) => o.op === 'letter_style')).toBe(false);
    expect(ops.some((o) => o.op === 'reader')).toBe(false);
    expect(applyShapeOps(blank(), shape).some((o) => o.op === 'reader')).toBe(false);
    const inArt = blank({}, { lettering: 'in_art' });
    expect(applyShapeOps(inArt, shape).some((o) => o.op === 'letter_style')).toBe(false);
  });
});

describe('the BOOK line and the writer’s budget', () => {
  it('tells the Director the studio sets the book up, and never to ask about length', () => {
    const shape = bookShapeFor(blank(), 'balanced', 'a bedtime story for my 5-year-old')!;
    expect(shapeOpen(blank())).toBe(true);
    expect(bookLine(blank(), shape)).toBe(
      "BOOK: 4-page picture book for little kids; the studio sets it up free this turn and says so. Don't repeat it or ask about length."
    );
    const set = applyOps(blank(), applyShapeOps(blank(), shape), 2);
    expect(shapeOpen(set)).toBe(false);
    expect(bookLine(set)).toBe('BOOK: 4-page picture book for little kids, about 25 words a page; never ask about length.');
    expect(bookLine(blank())).toBe('');
    // Once pages are planned the writer carries the budget: the Director's summary drops the line.
    expect(bookLine({ ...set, planStatus: 'planned' as ComicDoc['planStatus'] })).toBe('');
  });

  it('25 words a page for little kids, 45 for kids, none for grown-ups', () => {
    expect(wordsPerPageFor(blank({ audience: 'Little kids' }))).toBe(25);
    expect(wordsPerPageFor(blank({ audience: 'kids 8-10' }))).toBe(45);
    expect(wordsPerPageFor(blank({}, { kind: 'storybook' }))).toBe(45);
    expect(wordsPerPageFor(blank({ audience: 'adults' }))).toBeUndefined();
  });
});

describe('draftShape: the book a Director draft takes (the server draft and the client quote read the same)', () => {
  it('reads the idea for a kids audience; a Library format line or a grown-up idea gives none', () => {
    expect(draftShape(blank(), undefined, 'A bedtime story for my 5-year-old about a sleepy owl')).toMatchObject({ kind: 'storybook', pages: 4, aspect: '3:4' });
    expect(draftShape(blank(), undefined, 'A sleepy owl for my 5-year-old.\nFormat: 8-page comic, portrait, left to right.')).toBeNull();
    expect(draftShape(blank(), undefined, 'A heist in Lisbon')).toBeNull();
    expect(draftShape(blank(), undefined, '')).toBeNull();
  });

  it('a young creator: any idea is a kids book, and a big ask is clamped to 12', () => {
    expect(draftShape(blank(), 'young', 'A dragon who is scared of the dark')).toMatchObject({ audience: 'kids', young: true });
    expect(draftShape(blank(), undefined, 'A dragon who is scared of the dark', { young: true })).toMatchObject({ young: true });
    expect(draftShape(blank(), 'young', 'I want 100 pages about my cat')).toMatchObject({ pages: 12, clamped: { asked: 100, pages: 12 } });
    // Never past the person's page limit.
    expect(draftShape(blank(), 'young', 'I want 100 pages about my cat', { maxPages: 8 })!.pages).toBe(8);
  });
});
