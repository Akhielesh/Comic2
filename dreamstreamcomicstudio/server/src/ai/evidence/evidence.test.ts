import { afterEach, describe, expect, it, vi } from 'vitest';
import { ownDoi } from './gather.js';
import { checkedSentence, isPrivateMatter, namesIn } from './guards.js';
import { designIn, doiIn, isPreprint, kindOf, peopleIn } from './kinds.js';
import { originsOf, paragraphsOf, passagesOn, sentencesIn, sharedText, type StoryPage } from './passages.js';
import { __resetEvidenceSources, crossrefNotices, crossrefPapers, dateParts, factChecksFrom, fromInverted, noticesFrom, paperFromCrossref, paperFromOpenAlex, summaryText, titleMarks } from './sources.js';
import { headlineWords } from '../tools/storyMatch.js';
import { isOnPage } from '../trip/read.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  __resetEvidenceSources();
});

// Made-up records in the shape the registers document.
const record = (o: object = {}) => ({
  DOI: '10.1000/ABC.1', title: ['Coffee and height in children: a systematic review'], author: [{ given: 'Ana', family: 'Lee' }, { given: 'Bo', family: 'Kim' }, { name: 'Growth Group' }],
  issued: { 'date-parts': [[2021, 3, 9]] }, type: 'journal-article', 'container-title': ['Journal of Growth'], 'is-referenced-by-count': 120,
  abstract: '<jats:title>Abstract</jats:title><jats:p>Coffee is widely drunk. We found no link between coffee and height (p &lt; 0.05 for none).</jats:p>', ...o
});

describe('kind of page', () => {
  const kind = (url: string, more = {}, claim = 'Coffee stunts growth') => kindOf({ url, title: 'A page', ...more }, claim);
  it('tells the kinds apart by address, section and title', () => {
    expect(kind('https://www.thelancet.com/journals/x')).toBe('study');
    expect(kind('https://pubmed.ncbi.nlm.nih.gov/123/')).toBe('study');
    expect(kind('https://www.nih.gov/news')).toBe('official');
    expect(kind('https://www.gov.uk/guidance/x')).toBe('official');
    expect(kind('https://www.health.gov.au/x')).toBe('official');
    expect(kind('https://www.nature.com/articles/s41586-020-1')).toBe('study');
    expect(kind('https://www.nature.com/articles/d41586-020-1')).toBe('news');
    expect(kind('https://www.reuters.com/fact-check/x')).toBe('factcheck');
    expect(kind('https://www.reuters.com/world/x')).toBe('news');
    expect(kind('https://www.theguardian.com/commentisfree/x')).toBe('opinion');
    expect(kind('https://www.nytimes.com/x', { section: 'Opinion' })).toBe('opinion');
    expect(kind('https://en.wikipedia.org/wiki/Coffee')).toBe('reference');
    expect(kind('https://someone.substack.com/p/x')).toBe('opinion');
  });
  it('reads a page of the very name the claim is about as the company', () => {
    expect(kind('https://www.brewmax.com/faq', {}, 'BrewMax coffee is free of caffeine')).toBe('company');
    expect(kind('https://www.brewmax.co.uk/faq', {}, 'BrewMax coffee is free of caffeine')).toBe('company');
    expect(kind('https://www.brewmax.com/faq')).toBe('page');
  });
  it('calls an unknown paper a newsroom only when it says so and dates its story', () => {
    expect(kind('https://www.example.com/x', { siteName: 'Springfield Gazette', publishedAt: '2026-01-02' })).toBe('news');
    expect(kind('https://www.example.com/x', { siteName: 'Springfield Gazette' })).toBe('page');
    expect(kind('not a url')).toBe('page');
  });
  it('does not take a politician\u2019s own page for an official one, and knows who teaches', () => {
    expect(kind('https://smith.house.gov/media/press-releases/x')).toBe('opinion');
    expect(kind('https://www.whitehouse.gov/briefings/x')).toBe('opinion');
    expect(kind('https://www.janeforsenate.com/issues')).toBe('opinion');
    expect(kind('https://clerk.house.gov/Votes/1')).toBe('official');
    expect(kind('https://sos.ga.gov/x')).toBe('official');
    expect(kind('https://www.sos.state.tx.us/x')).toBe('official');
    expect(kind('https://www.electoralcommission.org.uk/x')).toBe('official');
    expect(kind('https://www.unhcr.org/x')).toBe('official');
    expect(kind('https://extension.example.edu/coffee')).toBe('reference');
    expect(kind('https://people.example.edu/~someone/coffee')).toBe('page');
    expect(kind('https://www.cancer.org/coffee')).toBe('reference');
  });
  it('knows a preprint', () => expect([isPreprint('https://www.medrxiv.org/content/x'), isPreprint('https://www.bmj.com/content/1')]).toEqual([true, false]));
});

describe('type and size of a study', () => {
  it('takes the type from the title, then from what the paper says of itself', () => {
    expect(designIn('Coffee and height: a systematic review and meta-analysis', '')).toEqual({ type: 'review', words: 'systematic review and meta-analysis' });
    expect(designIn('Coffee and height', 'Earlier meta-analyses disagree. We conducted a randomised, double-blind, placebo-controlled trial in 12 schools.')).toEqual({ type: 'trial', words: 'randomised, double-blind, placebo-controlled trial' });
    expect(designIn('Coffee and height', 'A nationwide cohort study.')?.type).toBe('cohort');
  });
  it('says nothing when the page names several types and claims none', () => {
    expect(designIn('Coffee and height', 'Some cite a clinical trial. Others cite a cohort study.')).toBeUndefined();
    expect(designIn('Coffee and height', 'Coffee was given.')).toBeUndefined();
  });
  it('reads how many took part only from words that say so', () => {
    expect(peopleIn('We included 1,256,407 children from ten studies.')).toEqual({ count: 1256407, words: 'included 1,256,407 children' });
    expect(peopleIn('In 2019 people drank more. The sample (n = 652) was small.')?.count).toBe(652);
    expect(peopleIn('Data from 1.2 million women were used.')?.count).toBe(1_200_000);
    expect(peopleIn('24 healthy adult men took part in the test.')?.count).toBe(24);
    expect(peopleIn('In 2019 people drank more coffee.')).toBeUndefined();
    expect(peopleIn('Coffee is popular.')).toBeUndefined();
  });
  it('finds a DOI in an address or a text, without its neighbours', () => {
    expect(doiIn('https://doi.org/10.1000/ABC.1')).toBe('10.1000/abc.1');
    expect(doiIn('https://example.org/doi/full/10.1000/abc.1?x=1')).toBe('10.1000/abc.1');
    expect(doiIn('See (doi:10.1000/abc.1).')).toBe('10.1000/abc.1');
    expect(doiIn('https://www.medrxiv.org/content/10.1101/2020.01.01.123v2.full')).toBe('10.1101/2020.01.01.123');
    expect(doiIn('no paper here')).toBeUndefined();
  });
  it('takes for a page\u2019s own number only one the page gives as its own', () => {
    expect(ownDoi(['Coffee and height', 'https://doi.org/10.1000/own.1', 'As shown before (doi: 10.1000/cited.9), coffee is drunk.'])).toBe('10.1000/own.1');
    expect(ownDoi(['DOI: 10.1000/own.1'])).toBe('10.1000/own.1');
    expect(ownDoi(['Text.', 'Cite this article: Lee A. Coffee and height. J Growth 2021. https://doi.org/10.1000/own.1'])).toBe('10.1000/own.1');
    expect(ownDoi(['As shown before (doi: 10.1000/cited.9), coffee is drunk.', 'Lee A. Coffee. https://doi.org/10.1000/cited.9'])).toBeUndefined();
  });
});

describe('passages', () => {
  const about = headlineWords('Coffee stunts growth in children');
  const paragraphs = paragraphsOf([
    { type: 'h', text: 'Coffee stunts growth?' },
    { type: 'p', text: 'Coffee is a drink. Dr. Lee and colleagues found that coffee does not affect the growth of children, even at three cups a day.   They followed them for ten years.' },
    { type: 'p', text: 'Subscribe to our newsletter for more on coffee and growth in children and other results.' },
    { type: 'p', text: 'Does coffee stunt growth in children and in teenagers as our readers often ask?' },
    { type: 'list', text: '', items: [{ text: 'A second review also showed no effect of coffee on the growth of young children.' }] },
    { type: 'table', text: 'coffee growth children', rows: [] }
  ]);
  it('cuts whole sentences that bear on the claim, each word for word from the page', () => {
    const got = passagesOn(paragraphs, about).map((p) => p.text);
    expect(got[0]).toBe('Dr. Lee and colleagues found that coffee does not affect the growth of children, even at three cups a day.');
    expect(got).toContain('A second review also showed no effect of coffee on the growth of young children.');
    expect(got.join(' ')).not.toMatch(/newsletter|ask\?/);
    for (const q of got) expect(isOnPage(paragraphs.join('\n'), q)).toBe(true);
  });
  it('never cuts a quote so that it says the opposite of its page', () => {
    const only = (...p: string[]) => passagesOn(p, about).map((x) => x.text);
    // The next sentence takes it back, however long the first one is.
    const long = 'Posts that were shared thousands of times this week say that drinking coffee every day stunts the growth of young children for good.';
    expect(only(`${long} This is false.`)).toEqual([`${long} This is false.`]);
    expect(only(`${long} There is no evidence for it, say doctors. They have looked.`)).toEqual([`${long} There is no evidence for it, say doctors.`]);
    expect(only(`${long} However, the study behind it was never published.`)[0]).toMatch(/never published\.$/);
    // Newspapers put every sentence in a paragraph of its own.
    expect(only(long, 'But that is not what the study found.')).toEqual([`${long} But that is not what the study found.`]);
    expect(only(`Claim: ${long}`, 'Rating: False')).toEqual([`Claim: ${long} Rating: False`]);
    // With a neighbour too long to stand beside it, it is not quoted at all.
    expect(only(`${long} This claim is not true, ${'and it goes on and on about other things that nobody asked for here '.repeat(9)}.`)).toEqual([]);
    // An ordinary next sentence is left where it is.
    expect(only(`${long} They have two million readers.`)).toEqual([long]);
  });
  it('gives a sentence that points back the one it points to, and drops it when there is none', () => {
    const back = 'It is said to stunt the growth of children who drink coffee every single day of the week.';
    expect(passagesOn([`An old story about coffee is wrong. ${back}`], about).map((x) => x.text)).toEqual([`An old story about coffee is wrong. ${back}`]);
    expect(passagesOn(['', back], about)).toEqual([]);
    // "This study" says itself what it speaks of.
    const study = 'This study found that coffee does not affect the growth of children at three cups a day or less.';
    expect(passagesOn(['', study], about).map((x) => x.text)).toEqual([study]);
  });
  it('quotes nothing across a heading, and not what stands under "Claim"', () => {
    const p = paragraphsOf([
      { type: 'h', text: 'Claim' }, { type: 'p', text: 'Drinking coffee every day stunts the growth of children for the rest of their lives.' },
      { type: 'h', text: 'Rating' }, { type: 'p', text: 'False' },
      { type: 'h', text: 'Myth 3: coffee stunts growth' }, { type: 'p', text: 'Studies of children found no effect of coffee on growth, at any age and in any country.' }
    ]);
    expect(passagesOn(p, about).map((x) => x.text)).toEqual(['Studies of children found no effect of coffee on growth, at any age and in any country.']);
  });
  it('splits a page of initials without reading it again and again', () => {
    const start = performance.now();
    sentencesIn('A. '.repeat(33_000));
    passagesOn(['Coffee growth children found. '.repeat(3_500)], about);
    expect(performance.now() - start).toBeLessThan(3_000);
  });
  it('gives nothing for a page about something else', () => expect(passagesOn(['Tea is grown on hills in many places around the world, and has been for a long time.'], about)).toEqual([]));
  it('does not end a sentence at an abbreviation', () => expect(sentencesIn('Smith et al. found it. It holds.').map(({ from, to }) => 'Smith et al. found it. It holds.'.slice(from, to).trim())).toEqual(['Smith et al. found it.', 'It holds.']));
});

describe('copies of one story', () => {
  const words = (from: number, n: number) => Array.from({ length: n }, (_, i) => `word${from + i}`).join(' ');
  const page = (o: Partial<StoryPage>): StoryPage => ({ title: 'A title', text: words(0, 60), dois: [], retells: true, ...o });
  it('counts twenty copies as one', () => expect(originsOf(Array.from({ length: 20 }, (_, i) => page({ text: `${words(0, 200)} site${i}` })))).toEqual([Array.from({ length: 20 }, (_, i) => i)]));
  it('keeps separate stories apart', () => expect(originsOf([page({}), page({ text: words(1000, 60) })])).toHaveLength(2));
  it('puts a report that rests on one paper behind that paper, but not one that names several', () => {
    const paper = page({ doi: '10.1/a', dois: ['10.1/a'], retells: false, text: words(500, 60) });
    expect(originsOf([page({ dois: ['10.1/a'] }), paper])).toEqual([[1, 0]]);
    expect(originsOf([page({ dois: ['10.1/a', '10.1/b'] }), paper])).toHaveLength(2);
  });
  it('counts one paper on two sites once, also when only one of them gives its number', () => {
    const title = 'Coffee and height in young children: a ten year study';
    const paper = (o: Partial<StoryPage>) => page({ retells: false, title, ...o });
    expect(originsOf([paper({ text: words(0, 60) }), paper({ doi: '10.1/a', text: words(500, 60) })])).toHaveLength(1);
    // The reviewed version stands for its own draft.
    expect(originsOf([paper({ doi: '10.1/draft', preprint: true }), paper({ doi: '10.1/a' })])).toEqual([[1, 0]]);
    expect(originsOf([paper({}), paper({ title: 'Coffee and height in young children: a second study' })])).toHaveLength(2);
  });
  it('never takes two papers or official pages for one because they share words', () => expect(originsOf([page({ retells: false }), page({ retells: false })])).toHaveLength(2));
  it('joins two agency stories with one headline', () => {
    const wire = (n: number) => page({ title: 'Minister Rivera resigns over Harbor bridge report', text: `BERLIN (Reuters) ${words(n, 60)}` });
    expect(originsOf([wire(0), wire(500)])).toHaveLength(1);
  });
  it('does not judge a few words', () => expect(sharedText('one two three four five six', 'one two three four five six')).toBe(0));
});

describe('the register of papers', () => {
  it('reads a record by its field names', () => {
    expect(paperFromCrossref(record())).toEqual({
      doi: '10.1000/abc.1', url: 'https://doi.org/10.1000/abc.1', title: 'Coffee and height in children: a systematic review', who: 'Ana Lee and others', journal: 'Journal of Growth', date: '2021-03-09', cited: 120,
      summary: 'Coffee is widely drunk. We found no link between coffee and height (p < 0.05 for none).'
    });
  });
  it('leaves out notices, books and records with nothing to show, and copes with odd fields', () => {
    expect(paperFromCrossref(record({ title: ['Retraction: Coffee and height'] }))).toBeNull();
    expect(paperFromCrossref(record({ type: 'book-chapter' }))).toBeNull();
    expect(paperFromCrossref(record({ DOI: 7 }))).toBeNull();
    expect(paperFromCrossref(null)).toBeNull();
    expect(paperFromCrossref(record({ author: 'x', issued: { 'date-parts': [[null]] }, 'container-title': [], abstract: undefined, 'is-referenced-by-count': '9' }))).toEqual({ doi: '10.1000/abc.1', url: 'https://doi.org/10.1000/abc.1', title: 'Coffee and height in children: a systematic review' });
  });
  it('knows a withdrawn paper by its title and by the notice on its record', () => {
    expect(paperFromCrossref(record({ title: ['RETRACTED: Coffee and height'] }))).toMatchObject({ title: 'Coffee and height', notice: { kind: 'retracted' } });
    expect(paperFromCrossref(record({ 'updated-by': [{ DOI: '10.1000/corr', type: 'correction', updated: { 'date-parts': [[2022, 1, 1]] } }, { DOI: '10.1000/ret', type: 'retraction', updated: { 'date-parts': [[2023, 5, 2]] } }] }))?.notice).toEqual({ kind: 'retracted', date: '2023-05-02', url: 'https://doi.org/10.1000/ret' });
  });
  it('tells the mark of a withdrawn paper from a title that has the word in it', () => {
    for (const t of ['RETRACTED: Coffee and height', 'RETRACTED ARTICLE: Coffee and height', '[Retracted] Coffee and height', 'WITHDRAWN: Coffee and height', 'Retracted - Coffee and height', 'RETRACTED Coffee and height', 'Coffee and height (Retracted article. See vol. 3, 2004)', 'Coffee and height [WITHDRAWN]']) expect(titleMarks(t), t).toEqual({ title: 'Coffee and height', withdrawn: true });
    for (const t of ['Withdrawn patients in trials of coffee', 'Retracted papers are still cited', 'Withdrawal symptoms after coffee', 'WITHDRAWN PATIENTS IN TRIALS']) expect(titleMarks(t), t).toEqual({ title: t, withdrawn: false });
    expect(paperFromCrossref(record({ title: ['Withdrawal symptoms after coffee in children'] }))?.title).toBe('Withdrawal symptoms after coffee in children');
    for (const t of ['Retraction Note: Coffee and height', 'Correction to: Coffee and height', 'Erratum', 'Retraction for Lee et al., Coffee and height', 'Notice of Retraction: Coffee', 'Expression of Concern: Coffee and height']) expect(paperFromCrossref(record({ title: [t] })), t).toBeNull();
    expect(paperFromOpenAlex({ doi: '10.1000/a', title: 'WITHDRAWN: Coffee and height' })).toMatchObject({ title: 'Coffee and height', notice: { kind: 'retracted' } });
  });
  it('matches notices to the papers asked about, the gravest first', () => {
    const body = { message: { items: [
      { DOI: '10.1000/n1', issued: { 'date-parts': [[2022]] }, 'update-to': [{ DOI: '10.1000/ABC.1', type: 'erratum' }] },
      { DOI: '10.1000/n2', 'update-to': [{ DOI: '10.1000/abc.1', type: 'Retraction', updated: { 'date-parts': [[2023, 5]] } }] },
      { DOI: '10.1000/n3', 'update-to': [{ DOI: '10.1000/other', type: 'retraction' }, { DOI: '10.1000/two', type: 'new_version' }] }
    ] } };
    const got = noticesFrom(body, ['10.1000/abc.1', '10.1000/two']);
    expect([...got]).toEqual([['10.1000/abc.1', { kind: 'retracted', date: '2023-05', url: 'https://doi.org/10.1000/n2' }]]);
  });
  it('never reads an unknown shape as "nothing found"', () => {
    expect(() => noticesFrom({ status: 'ok' }, ['10.1/a'])).toThrow(/shape/);
    expect(() => noticesFrom([], ['10.1/a'])).toThrow(/shape/);
    expect(noticesFrom({ message: { items: [] } }, ['10.1/a']).size).toBe(0);
  });
  it('asks for a summary, keeps the answer, and names a contact only when one is set', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ message: { items: [record(), { junk: true }] } }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const got = await crossrefPapers('coffee height', { timeoutMs: 5_000 });
    expect(got).toHaveLength(1);
    await crossrefPapers('Coffee height', { timeoutMs: 5_000 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = String((fetchMock.mock.calls[0] as unknown[])[0]);
    expect(url).toContain('query.bibliographic=coffee%20height');
    expect(url).not.toContain('mailto');
    vi.stubEnv('CROSSREF_MAILTO', 'data@product.example');
    await crossrefNotices(['10.1000/abc.1', '10.1000/a,b'], { timeoutMs: 5_000 }).catch(() => undefined);
    const second = String((fetchMock.mock.calls[1] as unknown[])[0]);
    expect(second).toContain('filter=updates:10.1000%2Fabc.1&');
    expect(second).toContain('mailto=data%40product.example');
  });
  it('dates to what is known', () => expect([dateParts({ 'date-parts': [[2020, 13]] }), dateParts({ 'date-parts': [[2020, 2, 3]] }), dateParts({}), dateParts('x')]).toEqual(['2020', '2020-02-03', undefined, undefined]));
  it('drops the headings of a summary and keeps its words', () => expect(summaryText('<jats:sec><jats:title>Background</jats:title><jats:p>One.</jats:p></jats:sec><jats:sec><jats:title>Results</jats:title><jats:p>Two &amp; three.</jats:p></jats:sec>')).toBe('One. Two & three.'));
});

describe('the second register', () => {
  it('puts a summary back in order', () => expect(fromInverted({ no: [2], We: [0], found: [1], link: [3], bad: ['x', -1] })).toBe('We found no link'));
  it('reads a work by its field names', () => {
    expect(paperFromOpenAlex({ doi: 'https://doi.org/10.1000/ABC.1', title: 'Coffee and height', publication_year: 2020, type: 'article', cited_by_count: 5, is_retracted: true, abstract_inverted_index: { Yes: [0] }, authorships: [{ author: { display_name: 'Ana Lee' } }], primary_location: { source: { display_name: 'Journal of Growth' } } }))
      .toEqual({ doi: '10.1000/abc.1', url: 'https://doi.org/10.1000/abc.1', title: 'Coffee and height', who: 'Ana Lee', journal: 'Journal of Growth', date: '2020', summary: 'Yes', cited: 5, notice: { kind: 'retracted', url: 'https://doi.org/10.1000/abc.1' } });
    const dated = (publication_date: string) => paperFromOpenAlex({ doi: '10.1000/a', title: 'T', publication_year: 2020, publication_date })?.date;
    expect([dated('2020-05-07'), dated('2020-01-01'), dated('soon')]).toEqual(['2020-05-07', '2020', '2020']);
    expect(paperFromOpenAlex({ title: 'No DOI' })).toBeNull();
    expect(paperFromOpenAlex('x')).toBeNull();
  });
});

describe('published fact checks', () => {
  const claim = { text: 'Coffee stunts growth', claimant: 'A viral post', claimDate: '2024-01-01T00:00:00Z', claimReview: [{ publisher: { name: 'A Checker', site: 'checker.example' }, url: 'https://checker.example/coffee', title: 'Does coffee stunt growth?', reviewDate: '2024-02-03T00:00:00Z', textualRating: 'Mostly false', languageCode: 'en' }] };
  it('keeps the publisher\u2019s own rating words', () => expect(factChecksFrom({ claims: [claim] })).toEqual([{ claim: 'Coffee stunts growth', claimant: 'A viral post', publisher: 'A Checker', url: 'https://checker.example/coffee', title: 'Does coffee stunt growth?', date: '2024-02-03', rating: 'Mostly false' }]));
  it('reads an empty answer as none, and an unknown shape as no answer', () => {
    expect(factChecksFrom({})).toEqual([]);
    expect(() => factChecksFrom({ claims: 'x' })).toThrow(/shape/);
    expect(factChecksFrom({ claims: [{ ...claim, claimReview: [{ publisher: {}, url: 'javascript:alert(1)', textualRating: 'x' }] }] })).toEqual([]);
  });
});

describe('what it will not do', () => {
  it('leaves private people alone, but not what they said', () => {
    for (const c of ['My neighbour stole my bike', 'my ex is cheating on me', 'Our boss, who is mean, lies about pay', 'That guy is a criminal', 'My daughter got ill from the vaccine']) expect(isPrivateMatter(c), c).toBe(true);
    for (const c of ['My doctor says vitamin C cures colds', 'A friend told me that coffee stunts growth', 'Teachers earn less than plumbers', 'Mothers who drink coffee have smaller babies', 'My friend says the moon landing was faked']) expect(isPrivateMatter(c), c).toBe(false);
  });
  it('leaves somebody alone who is known by a first name and a place', () => {
    for (const c of ['Priya from accounting was fired', 'Tomas from next door is ill', 'Dana from my gym is pregnant']) expect(isPrivateMatter(c), c).toBe(true);
    for (const c of ['Coffee from Kenya is stronger', 'Nurses at work drink more coffee']) expect(isPrivateMatter(c), c).toBe(false);
  });
  it('finds every name a claim may be about, not companies or lines in capitals', () => {
    const names = (claim: string) => namesIn(claim).map((n) => [n.name, n.surely]);
    expect(names('Jordan Example stole the money')).toEqual([['Jordan Example', true]]);
    expect(names('Is Jordan Example a criminal')).toEqual([['Jordan Example', true]]);
    // Nothing bad is said, and it is still somebody.
    expect(names('Jordan Example was born in May')).toEqual([['Jordan Example', true]]);
    for (const c of ['Zorblat Quex has cancer', 'Zorblat Quex was fired last week', 'Zorblat Quex owes money', 'Zorblat Quex is undocumented', 'Zorblat Quex is gay', 'Zorblat Quex is married']) expect(names(c), c).toEqual([['Zorblat Quex', true]]);
    // It may be a town or a film: the assistant may say so.
    expect(names('Zorblat Quex opened in 1920')).toEqual([['Zorblat Quex', false]]);
    expect(names('Beyond Kettle tea causes cancer')).toEqual([['Beyond Kettle', false]]);
    expect(names('Harbor Bank committed fraud')).toEqual([]);
    expect(names('Doris Bank committed fraud')).toEqual([['Doris Bank', true]]);
    expect(names('Coffee Stunts Growth In Young Children')).toEqual([]);
  });
  it('lets a sentence through only when its figures stand in the quotes', () => {
    const quotes = ['We studied 1,256,407 children and found no link. Risk fell by 12%.'];
    expect(checkedSentence('Studies of 1,256,407 children found no link', quotes, 'x')).toBe('Studies of 1,256,407 children found no link.');
    expect(checkedSentence('Risk fell by 12% in one study.', quotes, 'x')).toBe('Risk fell by 12% in one study.');
    expect(checkedSentence('Studies of 900,000 children found no link.', quotes, 'x')).toBeUndefined();
    expect(checkedSentence('There is a 95% chance that it is false.', quotes, 'x')).toBeUndefined();
    expect(checkedSentence('It is almost certain, with a high probability.', quotes, 'x')).toBeUndefined();
    expect(checkedSentence('The minister lied about the numbers.', quotes, 'x')).toBeUndefined();
    expect(checkedSentence('One study says \u201cno link\u201d at all.', quotes, 'x')).toBeUndefined();
    expect(checkedSentence('Large studies \u2014 all of them \u2014 found **no** link.', quotes, 'x')).toBe('Large studies, all of them, found no link.');
    expect(checkedSentence(7, quotes, 'x')).toBeUndefined();
  });
});
