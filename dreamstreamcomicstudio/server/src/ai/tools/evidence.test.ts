// @vitest-environment node
// check_claim: two searches and the registers in, passages out; then the sorting back in, checked. Every name, site and
// finding here is made up.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EvidenceBoardArtifact } from '../../../../apiTypes.js';
import { __resetProviderUsage } from '../../lib/providerUsage.js';
import { __resetHostPace } from '../../lib/hostPace.js';
import { __resetGather } from '../evidence/gather.js';
import { __resetEvidenceSources } from '../evidence/sources.js';
import { makeEvidenceTool } from './evidence.js';
import type { ToolExecResult } from './types.js';

const search = vi.hoisted(() => vi.fn());
const read = vi.hoisted(() => vi.fn());
const wiki = vi.hoisted(() => vi.fn());
vi.mock('./search.js', async (orig) => ({ ...(await orig<object>()), webSearch: search }));
vi.mock('./readArticle.js', async (orig) => ({ ...(await orig<object>()), readArticleKept: read }));
vi.mock('./wikipedia.js', async (orig) => ({ ...(await orig<object>()), wikiSearch: wiki }));

const CLAIM = 'Coffee stunts growth in children';
const hit = (url: string, title = 'Coffee and growth') => ({ url, title, snippet: 'A search snippet that is never quoted.' });
const ok = (...results: object[]) => ({ results, provider: 'x', tried: ['x'], status: results.length ? 'ok' : 'empty' });
const down = { results: [], provider: 'none', tried: [], status: 'error', missed: [{ source: 'x', why: 'timeout', reason: 'no answer in time' }] };
const PAGES: Record<string, { title: string; text: string; more?: object }> = {
  'https://www.health.gov/coffee': { title: 'Coffee and children', text: 'Coffee is a drink. There is no evidence that coffee stunts the growth of children at usual amounts, officials found.' },
  'https://www.example-gazette.com/a': { title: 'Coffee does not stunt growth, study finds', text: `A new study found that coffee does not stunt the growth of children, Dr. Ana Lee told reporters on Monday. ${'It followed pupils in twelve towns for ten years and measured them each spring with the same tools. '.repeat(2)}`, more: { siteName: 'Example Gazette', publishedAt: '2026-05-04T08:00:00Z', byline: 'By Sam Writer' } },
  'https://www.other-herald.com/b': { title: 'Coffee does not stunt growth', text: `A new study found that coffee does not stunt the growth of children, Dr. Ana Lee told reporters on Monday. ${'It followed pupils in twelve towns for ten years and measured them each spring with the same tools. '.repeat(2)}`, more: { siteName: 'Other Herald', publishedAt: '2026-05-05T08:00:00Z' } },
  'https://www.example-blog.substack.com/p': { title: 'Why I keep coffee from my kids', text: 'I have seen that coffee stunts growth in children, and no result will change my mind on this.' },
  'https://www.tea.example/x': { title: 'Tea', text: 'Tea is grown on hills in many places around the world and has been for a long time.' }
};
const PAPER = {
  DOI: '10.1000/review.1', title: ['Coffee and growth in children: a systematic review'], author: [{ given: 'Bo', family: 'Kim' }], issued: { 'date-parts': [[2021, 3]] }, type: 'journal-article', 'container-title': ['Journal of Growth'],
  abstract: '<jats:p>We included 12,400 children. Coffee did not affect growth in children in any of the studies found.</jats:p>'
};
const BAD = { DOI: '10.1000/bad.2', title: ['Coffee stunts growth in children: a randomised trial'], issued: { 'date-parts': [[2015]] }, type: 'journal-article', abstract: '<jats:p>We found that coffee reduced growth in children by a large amount.</jats:p>' };
const NOTICES = { message: { items: [{ DOI: '10.1000/ret.2', 'update-to': [{ DOI: '10.1000/bad.2', type: 'retraction', updated: { 'date-parts': [[2016, 7, 1]] } }] }] } };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
let registers: (url: string) => Response;
const fetched = vi.fn();

beforeEach(() => {
  __resetGather();
  __resetEvidenceSources();
  __resetProviderUsage();
  __resetHostPace();
  for (const m of [search, read, wiki, fetched]) m.mockReset();
  search.mockImplementation(async (q: string) => (q === CLAIM ? ok(hit('https://www.example-gazette.com/a'), hit('https://www.example-blog.substack.com/p'), hit('https://www.youtube.com/watch?v=1'), hit('https://closed.example/z', 'Closed page')) : ok(hit('https://www.health.gov/coffee'), hit('https://www.other-herald.com/b'), hit('https://www.tea.example/x'))));
  read.mockImplementation(async (url: string) => {
    const p = PAGES[url];
    return p ? { url, host: new URL(url).hostname, title: p.title, blocks: [{ type: 'p', text: p.text }], ok: true, access: 'open', ...p.more } : { url, host: 'x', blocks: [], ok: false, access: 'refused', reason: 'fetch_failed' };
  });
  registers = (url) => (url.includes('filter=updates') ? json(NOTICES) : json({ message: { items: [PAPER, BAD] } }));
  vi.stubGlobal('fetch', async (url: string) => {
    fetched(String(url));
    return registers(String(url));
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const cardOf = (r: ToolExecResult) => r.artifacts?.[0]?.data as EvidenceBoardArtifact;
const FIRST = { claim: CLAIM, against: 'coffee no effect on height children', about: 'science', papers_about: 'coffee growth children' };
const idFor = (r: ToolExecResult, part: string): string => new RegExp(`(\\d+[a-c]): "[^"]*${part}`).exec(r.content)?.[1] ?? 'none';

describe('the first call', () => {
  it('reads the pages, counts copies once, checks papers for withdrawal and hands out numbered passages', async () => {
    const r = await makeEvidenceTool().execute(FIRST);
    const d = cardOf(r);
    expect(d).toMatchObject({ claim: CLAIM, about: 'science', checks: { web: 'ok', papers: 'ok', notices: 'ok', factChecks: 'off' } });
    expect(d.findings.every((f) => f.side === undefined)).toBe(true);
    const news = d.findings.find((f) => f.site === 'example-gazette.com')!;
    expect(news).toMatchObject({ kind: 'news', who: 'Sam Writer', date: '2026-05-04', copies: [{ url: 'https://www.other-herald.com/b', site: 'other-herald.com', title: 'Coffee does not stunt growth' }] });
    expect(d.findings.find((f) => f.doi === '10.1000/review.1')).toMatchObject({ kind: 'study', design: { type: 'review' }, people: { count: 12400 }, abstract: true, journal: 'Journal of Growth', url: 'https://doi.org/10.1000/review.1' });
    expect(d.findings.find((f) => f.doi === '10.1000/bad.2')?.notice).toEqual({ kind: 'retracted', date: '2016-07-01', url: 'https://doi.org/10.1000/ret.2' });
    expect(d.pages).toEqual(expect.arrayContaining([expect.objectContaining({ site: 'tea.example', state: 'nothing' }), expect.objectContaining({ site: 'closed.example', state: 'unread' })]));
    expect(r.content).toContain('WITHDRAWN');
    expect(r.content).toContain('counted once');
    // A search snippet is never quoted, and a video page is never read.
    expect(JSON.stringify(d)).not.toContain('never quoted');
    expect(read.mock.calls.map((c) => c[0])).not.toContain('https://www.youtube.com/watch?v=1');
  });

  it('asks nothing again for the same claim', async () => {
    await makeEvidenceTool().execute(FIRST);
    const calls = [search.mock.calls.length, fetched.mock.calls.length];
    await makeEvidenceTool().execute({ ...FIRST, claim: `Is it true that ${CLAIM}?` });
    expect([search.mock.calls.length, fetched.mock.calls.length]).toEqual(calls);
  });

  it('says which source did not answer and still works with the rest', async () => {
    registers = () => json({ message: 'busy' }, 500);
    search.mockImplementation(async (q: string) => (q === CLAIM ? down : ok(hit('https://www.health.gov/coffee'))));
    const r = await makeEvidenceTool().execute(FIRST);
    expect(cardOf(r).checks).toMatchObject({ web: 'part', papers: 'missed', notices: 'none' });
    expect(r.content).toMatch(/One of the two web searches did not answer/);
    expect(r.content).toMatch(/register of papers did not answer/);
  });

  it('says that withdrawals could not be checked when that one question fails', async () => {
    registers = (url) => (url.includes('filter=updates') ? json({ nothing: 1 }) : json({ message: { items: [PAPER] } }));
    const d = cardOf(await makeEvidenceTool().execute(FIRST));
    expect(d.checks.notices).toBe('missed');
    expect(d.findings.some((f) => f.doi)).toBe(true);
  });

  it('fails plainly when nothing could be asked, and makes no card', async () => {
    search.mockResolvedValue(down);
    registers = () => json({}, 503);
    const r = await makeEvidenceTool().execute(FIRST);
    expect(r).toMatchObject({ failed: true, failure: 'provider', retryable: true });
    expect(r.artifacts).toBeUndefined();
    expect(r.content).toMatch(/Do not answer it from memory/);
  });

  it('does not take "nothing to quote" for "false"', async () => {
    search.mockResolvedValue(ok(hit('https://www.tea.example/x')));
    registers = () => json({ message: { items: [] } });
    const r = await makeEvidenceTool().execute(FIRST);
    expect(r.failure).toBe('empty');
    expect(r.content).toMatch(/not proof that the claim is false/);
  });

  it('stops when the person stops', async () => {
    const stop = new AbortController();
    search.mockImplementation(async () => {
      stop.abort(new Error('stopped'));
      return down;
    });
    await expect(makeEvidenceTool().execute(FIRST, stop.signal)).rejects.toThrow('stopped');
  });

  it('puts a paper asked about by its number on the board', async () => {
    search.mockResolvedValue(ok());
    registers = (url) => (url.includes('filter=updates') ? json(NOTICES) : url.includes('/works/10.1000%2Fbad.2') ? json({ message: BAD }) : json({ message: { items: [] } }));
    const r = await makeEvidenceTool().execute({ claim: 'The paper 10.1000/bad.2 was retracted', about: 'other' });
    expect(cardOf(r).findings[0]).toMatchObject({ doi: '10.1000/bad.2', notice: { kind: 'retracted' }, quote: 'We found that coffee reduced growth in children by a large amount.' });
  });
});

describe('papers and their numbers', () => {
  const STUDY = 'https://journals.plos.org/plosone/article?page=1';
  const study = (title: string, text: string, more: object = {}, blocks: object[] = []) => ({ title, more: { ...more, blocks: [{ type: 'p', text }, ...blocks] }, text });
  const only = (page: ReturnType<typeof study>, url = STUDY) => {
    PAGES[url] = page;
    search.mockResolvedValue(ok(hit(url, page.title)));
  };
  afterEach(() => {
    delete PAGES[STUDY];
  });
  const SAYS = 'We found that coffee did not affect the growth of children in twelve towns over ten years.';
  const at = (d: EvidenceBoardArtifact) => d.findings.find((f) => f.url === STUDY || f.copies?.some((c) => c.url === STUDY))!;

  it('never gives a paper the number, the journal or the withdrawal of a paper it cites', async () => {
    only(study('Coffee in twelve towns', SAYS, {}, [{ type: 'p', text: 'An earlier trial (doi: 10.1000/bad.2) said otherwise about coffee and the growth of children, and has been criticised.' }]));
    const d = cardOf(await makeEvidenceTool().execute(FIRST));
    expect(at(d)).toMatchObject({ kind: 'study', title: 'Coffee in twelve towns' });
    expect(at(d).doi).toBeUndefined();
    expect(at(d).notice).toBeUndefined();
    expect(at(d).date).toBeUndefined();
  });

  it('copies nothing from a record with another title', async () => {
    only(study('A wholly different paper on tea and sleep', SAYS, { doi: '10.1000/review.1' }));
    const f = at(cardOf(await makeEvidenceTool().execute(FIRST)));
    expect(f.doi).toBe('10.1000/review.1');
    expect(f.journal).toBeUndefined();
    // With the same title it does.
    __resetGather();
    only(study('Coffee and growth in children: a systematic review', SAYS, { doi: '10.1000/review.1' }));
    expect(at(cardOf(await makeEvidenceTool().execute(FIRST)))).toMatchObject({ journal: 'Journal of Growth', date: '2021-03' });
  });

  it('knows a withdrawn paper from its own page, and says which paper could not be looked up', async () => {
    registers = (url) => (url.includes('filter=updates') ? json({ message: { items: [] } }) : json({ message: { items: [PAPER] } }));
    only(study('RETRACTED: Coffee in twelve towns', SAYS));
    const gone = at(cardOf(await makeEvidenceTool().execute(FIRST)));
    expect(gone).toMatchObject({ title: 'Coffee in twelve towns', notice: { kind: 'retracted', url: STUDY } });
    __resetGather();
    only(study('Coffee in twelve towns', `This article has been retracted at the request of its authors. ${SAYS}`));
    expect(at(cardOf(await makeEvidenceTool().execute(FIRST))).notice?.kind).toBe('retracted');
    __resetGather();
    only(study('Coffee in twelve towns', SAYS));
    const r = await makeEvidenceTool().execute(FIRST);
    expect(at(cardOf(r)).notice).toBeUndefined();
    expect(r.content).toMatch(/1 paper here could not be checked for withdrawal\./);
    expect(r.content).toMatch(/Coffee in twelve towns \([^)]*could not be checked for withdrawal/);
  });

  it('does not say it asked the register when no paper here can be asked about', async () => {
    registers = (url) => (url.includes('filter=updates') ? json({ message: { items: [] } }) : json({ message: { items: [] } }));
    only(study('Coffee in twelve towns', SAYS));
    const d = cardOf(await makeEvidenceTool().execute(FIRST));
    expect(d.checks.notices).toBe('none');
    expect(fetched.mock.calls.some((c) => String(c[0]).includes('filter=updates'))).toBe(false);
  });

  it('reads a headline about a withdrawn paper as news, not as the paper', async () => {
    const url = 'https://www.example-gazette.com/retracted';
    PAGES[url] = { title: 'Retracted: the coffee study everybody shared', text: 'The journal said on Monday that the study on coffee and the growth of children was taken back.', more: { siteName: 'Example Gazette', publishedAt: '2026-05-04T08:00:00Z' } };
    search.mockResolvedValue(ok(hit(url)));
    const d = cardOf(await makeEvidenceTool().execute(FIRST));
    expect(d.findings.find((f) => f.url === url)).toMatchObject({ kind: 'news', title: 'Retracted: the coffee study everybody shared' });
    expect(d.findings.find((f) => f.url === url)?.notice).toBeUndefined();
    delete PAGES[url];
  });
});

describe('a government on itself', () => {
  it('is marked as a party to the question', async () => {
    const claim = 'The government hid the report on coffee and children';
    PAGES['https://www.health.gov/report'] = { title: 'Statement on the report', text: 'The report on coffee and children was never hidden, and the government published it in May.' };
    search.mockResolvedValue(ok(hit('https://www.health.gov/report')));
    const r = await makeEvidenceTool().execute({ claim, about: 'event', against: 'report on coffee published' });
    expect(cardOf(r).findings[0]).toMatchObject({ kind: 'official', own: true });
    expect(r.content).toContain('speaking about itself');
    delete PAGES['https://www.health.gov/report'];
  });
});

describe('the second call', () => {
  it('sorts the passages, keeps every quote ours, and takes the place of the first card', async () => {
    const tool = makeEvidenceTool();
    const one = await tool.execute(FIRST);
    const two = await tool.execute({
      claim: CLAIM,
      sorted: [
        { id: idFor(one, 'no evidence that coffee'), side: 'against' },
        { id: idFor(one, 'A new study found'), side: 'against', who: 'Dr. Ana Lee' },
        { id: idFor(one, 'Coffee did not affect'), side: 'against', quote: 'Coffee always helps, says a made-up line that is not there' },
        { id: idFor(one, 'I have seen'), side: 'for', who: 'Somebody Famous' },
        { id: idFor(one, 'We found that coffee reduced'), side: 'for' },
        { id: '99a', side: 'for' }, { id: '1a', side: 'true' }, 'junk', null,
        // One passage cannot stand on both sides.
        { id: idFor(one, 'no evidence that coffee'), side: 'for' }
      ],
      answer: 'Studies of 12,400 children found no effect on growth.',
      would_change: 'A large trial that finds slower growth.'
    });
    const d = cardOf(two);
    expect(two.replaces).toEqual([cardOf(one)]);
    expect(d.id).toBe(cardOf(one).id);
    expect(d.findings.map((f) => f.side)).toEqual(['against', 'against', 'against', 'for', 'for']);
    expect(d.findings[1].who).toBe('Dr. Ana Lee');
    expect(d.findings[2].quote).toMatch(/^Coffee did not affect|^We included/);
    expect(d.findings[2].quote).not.toContain('made-up');
    expect(d.findings[3].who).toBeUndefined();
    expect(d).toMatchObject({ answer: 'Studies of 12,400 children found no effect on growth.', wouldChange: 'A large trial that finds slower growth.' });
    expect(two.content).toMatch(/Separate sources: 1 for, 3 against, 0 unclear/);
    expect(two.content).toMatch(/1 withdrawn paper on the card, not counted/);
    expect(two.citations?.length).toBe(5);
  });

  it('takes the whole passage, never a piece the assistant cut out of it', async () => {
    const url = 'https://www.example-gazette.com/rumour';
    const text = 'Coffee stunts growth in children, says a post that was shared many times. This is false.';
    PAGES[url] = { title: 'What we know about coffee', text };
    search.mockResolvedValue(ok(hit(url)));
    const tool = makeEvidenceTool();
    const one = await tool.execute(FIRST);
    const two = await tool.execute({ claim: CLAIM, sorted: [{ id: idFor(one, 'shared many times'), side: 'for', quote: 'Coffee stunts growth in children, says a post that was shared' }] });
    expect(cardOf(two).findings[0].quote).toBe(text);
    delete PAGES[url];
  });

  it('leaves out a sentence with a figure nobody quoted', async () => {
    const tool = makeEvidenceTool();
    const one = await tool.execute(FIRST);
    const two = await tool.execute({ claim: CLAIM, sorted: [{ id: idFor(one, 'no evidence that coffee'), side: 'against' }], answer: 'It is false for 97% of children.' });
    expect(cardOf(two).answer).toBeUndefined();
    expect(two.content).toMatch(/left off the card/);
  });

  it('takes an empty sorting as "nothing usable", and unknown ids as a mistake', async () => {
    const tool = makeEvidenceTool();
    await tool.execute(FIRST);
    expect(cardOf(await tool.execute({ claim: CLAIM, sorted: [] })).findings).toEqual([]);
    expect(await tool.execute({ claim: CLAIM, sorted: [{ id: '77c', side: 'for' }] })).toMatchObject({ failure: 'input' });
  });

  it('keeps two claims of one answer apart, and asks for the first step when there was none', async () => {
    const tool = makeEvidenceTool();
    expect(await tool.execute({ claim: CLAIM, sorted: [] })).toMatchObject({ failure: 'input' });
    await tool.execute(FIRST);
    await tool.execute({ ...FIRST, claim: 'Coffee helps growth in children' });
    expect(await tool.execute({ claim: 'Something else entirely', sorted: [] })).toMatchObject({ failure: 'input' });
    expect(cardOf(await tool.execute({ claim: 'Coffee helps growth in children', sorted: [] })).claim).toBe('Coffee helps growth in children');
  });

  it('finds what the first call found when each call builds the tool anew for one request', async () => {
    const ctx = {};
    await makeEvidenceTool(ctx).execute(FIRST);
    expect(cardOf(await makeEvidenceTool(ctx).execute({ claim: CLAIM, sorted: [] })).claim).toBe(CLAIM);
  });
});

describe('people', () => {
  it('searches nothing about somebody in the person\u2019s own life', async () => {
    const r = await makeEvidenceTool().execute({ ...FIRST, claim: 'My neighbour stole a bike' });
    expect(r.artifacts).toBeUndefined();
    expect([search.mock.calls.length, wiki.mock.calls.length, fetched.mock.calls.length]).toEqual([0, 0, 0]);
  });
  it('searches nothing about a name no encyclopedia knows, even when the assistant did not say it was a person', async () => {
    wiki.mockResolvedValue([{ key: 'x', title: 'Jordan River' }]);
    for (const args of [{ claim: 'Jordan Example stole the money' }, { claim: 'Jordan Example moved to Harbor Town', person: 'Jordan Example' }]) {
      const r = await makeEvidenceTool().execute(args);
      expect(r).toMatchObject({ failure: 'input' });
      expect(search).not.toHaveBeenCalled();
    }
  });
  it('does not take the assistant\u2019s word that a name is nobody, when it looks like somebody\u2019s', async () => {
    wiki.mockResolvedValue([]);
    for (const claim of ['Jordan Example lives in Harbor Town', 'Zorblat Quex has cancer', 'Zorblat Quex was fired last week']) {
      const r = await makeEvidenceTool().execute({ claim, person: 'none' });
      expect(r, claim).toMatchObject({ failure: 'input' });
      expect(r.content).not.toContain('call again with person "none"');
    }
    // Nor when the name only stands in the words for the search.
    expect(await makeEvidenceTool().execute({ ...FIRST, against: 'Jordan Example coffee interview' })).toMatchObject({ failure: 'input' });
    expect(search).not.toHaveBeenCalled();
    // A name that may be a mill or a town: its word is taken.
    await makeEvidenceTool().execute({ claim: 'Zorblat Quex opened in 1920', person: 'none' });
    expect(search).toHaveBeenCalled();
  });
  it('asks which one is meant when several people go by a name', async () => {
    wiki.mockResolvedValue([{ key: 'x', title: 'Jordan Example', description: 'Topics referred to by the same term' }]);
    const r = await makeEvidenceTool().execute({ claim: 'Jordan Example stole the money', person: 'Jordan Example' });
    expect(r).toMatchObject({ failure: 'input' });
    expect(r.content).toMatch(/Several people are called Jordan Example/);
    expect(search).not.toHaveBeenCalled();
  });
  it('looks into a claim that names a town or a drink like any other', async () => {
    wiki.mockResolvedValue([{ key: 'x', title: 'Harbor Kettle', description: 'Brand of coffee' }]);
    const r = await makeEvidenceTool().execute({ ...FIRST, claim: 'Harbor Kettle coffee stunts growth in children' });
    expect(cardOf(r).person).toBeUndefined();
  });
  it('says so when that could not be looked up', async () => {
    wiki.mockRejectedValue(new Error('down'));
    expect(await makeEvidenceTool().execute({ claim: 'Jordan Example stole the money' })).toMatchObject({ failure: 'provider' });
    expect(search).not.toHaveBeenCalled();
  });
  it('looks into a public person, and marks the card as what others say', async () => {
    wiki.mockResolvedValue([{ key: 'Jordan_Example', title: 'Jordan Example (politician)', description: 'Politician' }]);
    const tool = makeEvidenceTool();
    const r = await tool.execute({ ...FIRST, claim: 'Jordan Example said that coffee stunts growth in children', person: 'Jordan Example' });
    expect(cardOf(r).person).toBe('Jordan Example');
    expect((await tool.execute({ claim: 'Jordan Example said that coffee stunts growth in children', sorted: [] })).content).toMatch(/Never say yourself/);
  });
});

describe('published fact checks', () => {
  beforeEach(() => vi.stubEnv('GOOGLE_FACTCHECK_API_KEY', 'k'));
  const review = { claims: [{ text: CLAIM, claimReview: [{ publisher: { name: 'A Checker' }, url: 'https://checker.example/a', textualRating: 'False' }] }] };
  it('are read with a key, in the publisher\u2019s own words, and asked for again each time', async () => {
    registers = (url) => (url.includes('factchecktools') ? json(review) : url.includes('filter=updates') ? json(NOTICES) : json({ message: { items: [PAPER] } }));
    const d = cardOf(await makeEvidenceTool().execute(FIRST));
    expect(d.checks.factChecks).toBe('read');
    expect(d.factChecks).toEqual([{ claim: CLAIM, publisher: 'A Checker', url: 'https://checker.example/a', rating: 'False' }]);
    await makeEvidenceTool().execute(FIRST);
    expect(fetched.mock.calls.filter((c) => String(c[0]).includes('factchecktools'))).toHaveLength(2);
    // The key travels in a header, never in an address that could be logged.
    expect(fetched.mock.calls.every((c) => !String(c[0]).includes('key='))).toBe(true);
  });
  it('say when they did not answer, and when there are none', async () => {
    registers = (url) => (url.includes('factchecktools') ? json({}, 500) : json({ message: { items: [] } }));
    expect(cardOf(await makeEvidenceTool().execute(FIRST)).checks.factChecks).toBe('missed');
    registers = (url) => (url.includes('factchecktools') ? json({}) : json({ message: { items: [] } }));
    __resetProviderUsage();
    expect(cardOf(await makeEvidenceTool().execute(FIRST)).checks.factChecks).toBe('none');
  });
});
