// Director tool group "book" (docs/features/comic-studio-v4.md § A book with all its parts): the parts of the book and
// the words on its cover, free; and the BOOK PARTS line that is there on every turn, so the Director speaks about the
// whole book by itself, once, at the right moment. Invented comics only.
import { describe, expect, it } from 'vitest';
import { BOOK_AUTO_PARTS, emptyRender, type AssetRef, type BookSettings, type ComicDoc, type Msg } from '../../../../shared/comic/doc.js';
import { DEFAULT_CAPS, type StudioCaps } from '../../../../shared/comic/capabilities.js';
import { MAX_TOOLS_PER_TURN } from '../extensions.js';
import { newSession, plannedDoc, testContext } from '../orchestrator.fakes.js';
import { sixPageDrawnDoc } from '../golden/fixtures.js';
import { GROUP_HINTS, buildTurnToolset, createDirectorTurn } from '../tools.js';
import { toolGroupById, toolGroups } from './index.js';
import { bookMoment, bookPartsStatus, bookPartsSummary, bookToolGroup } from './bookWords.js';

const asset = (path: string, at = 1): AssetRef => ({ path, source: 'generated', at, w: 800, h: 1200 });
const userSays = (text: string, at: number): Msg => ({ id: `m_${at}`, role: 'user', text, at });

/** A comic as a new one is made (every part on automatic), its pages planned. */
const newBook = (mutate?: (d: ComicDoc) => void, book: Partial<BookSettings> = {}): ComicDoc => {
  const doc = plannedDoc();
  doc.book = { titlePage: false, endPage: true, backCover: 'auto', firstPageRight: true, uniformTrim: true, pageNumbers: true, auto: [...BOOK_AUTO_PARTS], ...book };
  doc.pages = [...doc.pages, { ...doc.pages[2], id: 'pg_4', n: 4, panels: doc.pages[2].panels.map((p) => ({ ...p, id: `${p.id}x`, lines: [] })) }];
  mutate?.(doc);
  return doc;
};
const draw = (doc: ComicDoc, count: number, at = 100) => {
  doc.pages = doc.pages.map((p, i) => (i < count ? { ...p, render: { status: 'ready', history: [], asset: asset(`u/x/${p.id}.webp`, at + i) } } : { ...p, render: emptyRender() }));
};

const setup = (doc: ComicDoc, userText = '', caps?: StudioCaps) => {
  const session = newSession(doc);
  const ctx = testContext(session, caps ? { caps } : {});
  const turn = createDirectorTurn({ userText });
  const run = (name: string, args: Record<string, unknown>) => bookToolGroup.tools(ctx, turn).find((t) => t.spec.function.name === name)!.execute(args);
  return { session, ctx, turn, run };
};

describe('BOOK PARTS: what the book has, and what it lacks', () => {
  it('a new comic: all parts on, the cover and the name still to come', () => {
    expect(bookPartsStatus(newBook())).toEqual({
      words: "cover not drawn; “The End” and credits on; back cover on; page numbers on; no maker's name yet",
      missing: ['a cover', "the maker's name in the credits"]
    });
  });

  it('a part the person switched off is their choice, never missing', () => {
    const { words, missing } = bookPartsStatus(newBook(undefined, { endPage: false, backCover: 'none', pageNumbers: false, cover: 'none', author: 'Mina Vale', auto: ['titlePage'] }));
    expect(words).toBe("no cover (their choice); “The End” and credits off (their choice); back cover off (their choice); page numbers off (their choice); maker's name on it");
    expect(missing).toEqual([]);
  });

  it('the maker’s name itself never goes into the prompt', () => {
    expect(bookPartsSummary(newBook(undefined, { author: 'Mina Vale' }))).not.toContain('Mina');
  });

  it('an older comic can still be offered its parts; a short one, a strip and a handmade book are not', () => {
    const older = newBook((d) => delete d.book);
    expect(bookPartsStatus(older).missing).toEqual(['a cover', '“The End” with credits', 'a back cover', 'page numbers', "the maker's name in the credits"]);
    expect(bookPartsStatus(newBook((d) => (d.pages = d.pages.slice(0, 2)))).missing).toEqual(['a cover', "the maker's name in the credits"]);
    const strip = bookPartsStatus(newBook((d) => (d.format = { ...d.format, kind: 'strip' })));
    expect(strip.words).not.toContain('page numbers');
    expect(strip.missing).not.toContain('“The End” with credits');
    expect(bookPartsStatus(newBook((d) => (d.handmade = { at: 1 } as unknown as ComicDoc['handmade']))).missing).toEqual([]);
  });

  it('a cover on its way, drawn, and out of date', () => {
    const cover = (render: ComicDoc['cover']['render']) => bookPartsStatus(newBook((d) => (d.cover = { ...d.cover, render }))).words.split(';')[0];
    expect(cover({ status: 'rendering', history: [] })).toBe('cover being drawn');
    expect(cover({ status: 'ready', history: [], asset: asset('u/x/cover.webp') })).toBe('cover drawn');
    expect(cover({ status: 'stale', history: [], asset: asset('u/x/cover.webp') })).toBe('cover drawn, out of date');
  });
});

describe('BOOK PARTS: said once, at the right moment', () => {
  it('nothing while the book is being made', () => {
    expect(bookMoment(newBook())).toBeNull();
    const half = newBook((d) => draw(d, 2));
    expect(bookMoment(half)).toBeNull();
    expect(bookPartsSummary(half)).not.toMatch(/offer once/);
  });

  it('before the last page, on the person’s next message only, whatever language they write', () => {
    const doc = newBook((d) => {
      draw(d, 3);
      d.conversation = [userSays('तीसरा पन्ना बनाओ', 50), userSays('अब आगे', 200)];
    });
    expect(bookMoment(doc)).toBe('last_page');
    expect(bookPartsSummary(doc)).toMatch(/One page is left to draw: offer once a cover, the maker's name in the credits\.$/);
    expect(bookMoment({ ...doc, conversation: [...doc.conversation, userSays('नहीं', 300)] })).toBeNull();
  });

  it('nothing missing: the last page passes without a word, and the ending still leads', () => {
    const whole = (n: number) =>
      newBook(
        (d) => {
          draw(d, n);
          d.cover = { ...d.cover, render: { status: 'ready', history: [], asset: asset('u/x/cover.webp') } };
        },
        { author: 'Mina Vale' }
      );
    expect(bookPartsSummary(whole(3))).not.toMatch(/left to draw/);
    expect(bookPartsSummary(whole(4))).toMatch(/Every page is drawn: lead with how the book ends\.$/);
  });

  it('a restart in the middle, or a page redrawn, never repeats an offer made since the last picture', () => {
    const doc = newBook((d) => {
      draw(d, 4);
      d.conversation = [userSays('draw them all', 10), userSays('nice', 200), userSays('and now?', 300)];
    });
    expect(bookMoment(JSON.parse(JSON.stringify(doc)))).toBeNull();
    // Page 2 drawn again after all that: its first drawing still counts, so the offer does not come back.
    const again = structuredClone(doc);
    const page = again.pages[1];
    page.render = { status: 'ready', history: [{ path: page.render.asset!.path, at: page.render.asset!.at }] as never, asset: asset('u/x/again.webp', 400) };
    again.conversation.push(userSays('thanks', 500));
    expect(bookMoment(again)).toBeNull();
    expect(bookMoment({ ...again, conversation: again.conversation.slice(0, 2) })).toBe('ending');
  });
});

describe('the group: always there for the Director', () => {
  it('is registered, free, and offered from the first turn, before a page is written', () => {
    expect(toolGroupById('book')).toBe(bookToolGroup);
    const empty = newBook((d) => (d.pages = []));
    const { ctx } = setup(empty);
    const set = buildTurnToolset(ctx, createDirectorTurn({ userText: 'a comic about a lost kite' }), toolGroups());
    const names = set.tools.map((t) => t.spec.function.name);
    expect(names).toEqual(expect.arrayContaining(['set_book', 'set_cover_words']));
    for (const t of set.tools.filter((x) => /^set_(book|cover_words)$/.test(x.spec.function.name))) expect(t.spec.function.description).toMatch(/^FREE — /);
    expect(set.summaryLines.some((l) => l.startsWith('BOOK PARTS: cover not drawn;'))).toBe(true);
    expect(set.promptRules.some((r) => r.startsWith('BOOK PARTS:'))).toBe(true);
  });

  it('with no seat left its line and rule stay, once, and more_tools can bring the tools', () => {
    const { ctx } = setup(sixPageDrawnDoc());
    const crowded = createDirectorTurn({ userText: 'move page 2 to the end, make the balloons bigger, fix panel 1 on page 3 and publish it' });
    const set = buildTurnToolset(ctx, crowded, toolGroups());
    const names = set.tools.map((t) => t.spec.function.name);
    expect(names.length).toBeLessThanOrEqual(MAX_TOOLS_PER_TURN);
    expect(set.summaryLines.filter((l) => l.startsWith('BOOK PARTS:'))).toHaveLength(1);
    expect(set.promptRules.filter((r) => r.startsWith('BOOK PARTS:'))).toHaveLength(1);
    if (!names.includes('set_book')) expect(set.promptRules.some((r) => r.startsWith('Not loaded:') && r.includes('book'))).toBe(true);
  });

  it('a handmade book keeps its line and its switches, without the rule: its parts are the child’s to bring up', () => {
    const { ctx, session } = setup(newBook((d) => (d.handmade = { at: 1 } as unknown as ComicDoc['handmade'])));
    expect(bookToolGroup.promptRules!(session.doc, ctx)).toBe('');
    expect(bookMoment(session.doc)).toBeNull();
  });

  it('"braver at the end" is about the story, and "draw the cover" about the picture: neither seats the two tools first', () => {
    for (const say of ['make the owl a little braver at the end', 'draw the cover', 'a book about a lost kite']) expect(GROUP_HINTS.book!.test(say), say).toBe(false);
    for (const say of ['make "The End" bigger', 'no cover please', 'write Mina on the cover as the name', 'put the title lower on the cover']) expect(GROUP_HINTS.book!.test(say), say).toBe(true);
    // A translation ask keeps the language tools' seats.
    const { ctx } = setup(sixPageDrawnDoc());
    expect(buildTurnToolset(ctx, createDirectorTurn({ userText: 'translate the credits into Hindi' }), toolGroups()).groups).toContain('i18n');
  });

  for (const say of ['put my name on it', 'take the page numbers off', 'make the last page say to be continued', 'add a back cover', 'put the date on the cover', 'number the pages', 'I want credits at the end'])
    it(`"${say}" seats its tools on a drawn book`, () => {
      const { ctx } = setup(sixPageDrawnDoc());
      const names = buildTurnToolset(ctx, createDirectorTurn({ userText: say }), toolGroups()).tools.map((t) => t.spec.function.name);
      expect(names).toEqual(expect.arrayContaining(['set_book', 'set_cover_words']));
    });
});

describe('set_book', () => {
  it('sends only what changes; the other parts go on following the book', async () => {
    const { run, session } = setup(newBook());
    expect(await run('set_book', { pageNumbers: false, titlePage: true })).toBe('In the book now: Cover, title page, 4 pages, The End, back cover. Page numbers off. All free, made by software.');
    expect(session.doc.book).toMatchObject({ pageNumbers: false, titlePage: true, auto: ['endPage', 'backCover'] });
    expect(await run('set_book', { closing: 'to_be_continued' })).toContain('To be continued, back cover.');
    expect(session.doc.book).toMatchObject({ closing: 'to_be_continued' });
    await run('set_book', { closing: 'the_end', noCover: true });
    expect(session.doc.book?.closing).toBeUndefined();
    expect(session.doc.book?.cover).toBe('none');
    await run('set_book', { noCover: false });
    expect(session.doc.book?.cover).toBeUndefined();
    expect(await run('set_book', {})).toMatch(/^Error: Pass at least one/);
  });

  it('prints only a name the person gave here, as they wrote it', async () => {
    const { run, session } = setup(newBook(), 'please put my name in it, I am Mina Vale');
    expect(await run('set_book', { author: 'Theo Park' })).toMatch(/^Error: Nobody gave that name here/);
    expect(session.doc.book?.author).toBeUndefined();
    expect(await run('set_book', { author: 'Mina Vale' })).toMatch(/The name prints in the credits\./);
    expect(session.doc.book?.author).toBe('Mina Vale');
    expect(await run('set_book', { author: '' })).toMatch(/The name is off the book\./);
    expect(session.doc.book?.author).toBeUndefined();
  });

  it('a name joins the person’s own credits, and says when no page prints it', async () => {
    const { run, session } = setup(newBook(undefined, { credits: ['For the harbour cats'] }), 'sign it Mina');
    await run('set_book', { author: 'Mina' });
    expect(session.doc.book?.credits).toEqual(['Story by Mina', 'For the harbour cats']);
    const off = setup(newBook(undefined, { endPage: false, auto: ['titlePage'] }), 'sign it Mina');
    expect(await off.run('set_book', { author: 'Mina' })).toMatch(/prints once “The End” or the title page is on/);
  });

  it('credits nobody the person did not name', async () => {
    const { run, session } = setup(newBook(), 'credit my sister Ana for the art, and thank the harbour cats');
    expect(await run('set_book', { credits: ['Art by Ana', 'Story by Theo Park'] })).toMatch(/^Error: Nobody gave the name in “Story by Theo Park” here/);
    expect(session.doc.book?.credits).toBeUndefined();
    await run('set_book', { credits: ['Art by Ana', 'For the harbour cats', 'Made with love'] });
    expect(session.doc.book?.credits).toEqual(['Art by Ana', 'For the harbour cats', 'Made with love']);
    // Its own cast, today's date and the plain small words name nobody new.
    const year = new Date().getUTCFullYear();
    expect(await run('set_book', { credits: [`Starring: ${session.doc.cast[0].name}`, `Made: ${year}`, 'Lettering by software'] })).toMatch(/^In the book now/);
  });

  it('a child: a first name or a pen name, and what a shared link does with it', async () => {
    const caps: StudioCaps = { ...DEFAULT_CAPS, youngCreator: true };
    const { run, ctx, turn, session } = setup(newBook(), 'my name is Pim', caps);
    const spec = bookToolGroup.tools(ctx, turn)[0].spec.function;
    expect(JSON.stringify(spec.parameters)).toContain('A first name or a pen name only.');
    expect(bookToolGroup.promptRules!(session.doc, ctx)).toContain('a shared link does not show it');
    expect(await run('set_book', { author: 'Pim' })).toMatch(/A shared link does not show the name: say so\./);
  });

  it('page numbers are refused where there are none to print', async () => {
    const { run } = setup(newBook((d) => (d.format = { ...d.format, kind: 'webtoon' })));
    expect(await run('set_book', { pageNumbers: true })).toMatch(/^Error: This kind of comic has no page numbers/);
  });
});

describe('set_cover_words', () => {
  it('letters the words over the cover, free, and takes them off again', async () => {
    const { run, session, ctx } = setup(newBook((d) => (d.cover = { ...d.cover, lettering: 'overlay', render: { status: 'ready', history: [], asset: asset('u/x/cover.webp') } })), 'Put my name and the date on the cover: Mina Vale, 3/2027');
    const said = await run('set_cover_words', { title: 'Spice Run', line_above: 'Book one', badge: 'No. 2', name_and_date: 'Mina Vale · March 2027' });
    expect(said).toBe('On the cover now: title “Spice Run”, line above the title “Book one”, badge “No. 2”, name and date “Mina Vale · March 2027”. Free, no drawing.');
    expect(session.doc.cover).toMatchObject({ title: 'Spice Run', kicker: 'Book one', badge: { kind: 'text', text: 'No. 2' }, byline: 'Mina Vale · March 2027' });
    expect(ctx.session.doc.cover.render.asset?.path).toBe('u/x/cover.webp');
    expect(await run('set_cover_words', { name_and_date: '', badge: '' })).toContain('no badge, no name and date');
    expect(session.doc.cover.byline ?? null).toBeNull();
    expect(session.doc.cover.badge ?? null).toBeNull();
    expect(session.doc.cover.kicker).toBe('Book one');
  });

  it('is true about a cover that is not drawn, and about a title painted into the picture', async () => {
    const plain = setup(newBook(), 'by Mina Vale');
    expect(await plain.run('set_cover_words', { name_and_date: 'Mina Vale' })).toMatch(/It shows once the cover is drawn\./);
    const painted = setup(newBook((d) => (d.cover = { ...d.cover, lettering: 'in_art', render: { status: 'ready', history: [], asset: asset('u/x/cover.webp') } })), 'by Mina Vale');
    expect(await painted.run('set_cover_words', { title: 'Spice Run Two' })).toMatch(/painted into this cover.*offer that only if they ask/);
    expect(await painted.run('set_cover_words', { name_and_date: 'Mina Vale' })).not.toMatch(/painted/);
  });

  it('prints only a name and a date the person gave; today’s date is the one the studio may fill in', async () => {
    const now = new Date();
    const thisMonth = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(now);
    const { run, session } = setup(newBook(), 'Finish the cover in theory by tomorrow, with the date on it');
    expect(await run('set_cover_words', { name_and_date: 'Mina Vale · March 1987' })).toMatch(/^Error: Nobody gave “mina vale .*1987” here\. Ask which name or date/);
    expect(await run('set_cover_words', { name_and_date: 'Theo' })).toMatch(/^Error: Nobody gave “theo” here/);
    expect(session.doc.cover.byline).toBeUndefined();
    expect(await run('set_cover_words', { name_and_date: thisMonth })).toContain(`name and date “${thisMonth}”`);
    // The name already on the book is theirs, and so is one they wrote in another language's form.
    const named = setup(newBook(undefined, { author: 'Mina Vale' }));
    expect(await named.run('set_cover_words', { name_and_date: 'A comic by Mina Vale' })).toContain('name and date “A comic by Mina Vale”');
    const finnish = setup(newBook((d) => (d.format = { ...d.format, language: 'fi' })), 'laita kanteen Minan nimi');
    expect(await finnish.run('set_cover_words', { name_and_date: 'Mina' })).toContain('name and date “Mina”');
    const hebrew = setup(newBook((d) => (d.format = { ...d.format, language: 'he' })), 'הספר לדנה');
    expect(await hebrew.run('set_cover_words', { name_and_date: 'דנה' })).toContain('name and date “דנה”');
    const hyphen = setup(newBook(), 'sign it jean luc');
    expect(await hyphen.run('set_cover_words', { name_and_date: 'Jean-Luc' })).toContain('name and date “Jean-Luc”');
    const japanese = setup(newBook((d) => (d.format = { ...d.format, language: 'ja' })), '表紙に美奈と書いて');
    expect(await japanese.run('set_cover_words', { name_and_date: '美奈' })).toContain('name and date “美奈”');
  });

  it('leaves a handmade cover and a book without one alone, and keeps links and long lines out', async () => {
    const handmade = setup(newBook((d) => (d.handmade = { at: 1 } as unknown as ComicDoc['handmade'])));
    expect(await handmade.run('set_cover_words', { name_and_date: 'Pim' })).toMatch(/keeps its cover exactly as it was drawn/);
    expect(handmade.session.doc.cover.byline).toBeUndefined();
    const none = setup(newBook(undefined, { cover: 'none' }));
    expect(await none.run('set_cover_words', { name_and_date: 'Pim' })).toMatch(/This book has no cover/);
    const { run, session } = setup(newBook());
    expect(await run('set_cover_words', { name_and_date: 'see www.example.com' })).toMatch(/^Error: The name and date:/);
    expect(await run('set_cover_words', { badge: 'A very long badge' })).toMatch(/^Error: The badge is at most/);
    expect(await run('set_cover_words', { title: '  ' })).toMatch(/^Error: A cover needs its title/);
    expect(await run('set_cover_words', {})).toMatch(/^Error: Pass at least one/);
    expect(session.doc.cover.byline).toBeUndefined();
  });
});
