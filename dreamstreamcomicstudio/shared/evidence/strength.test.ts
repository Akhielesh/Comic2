import { describe, expect, it } from 'vitest';
import type { EvidenceBoardArtifact, EvidenceFinding } from '../../apiTypes';
import { holdsFactChecks, savedBoard } from './keep';
import { wholeBoard } from './whole';
import { mustBeWhole, pointsBack, TURNS } from './quotes';
import { applyMoves, gapsOf, inOrder, originOf, passes, strengthLine, summarize, tierOf, tierWhy, unchecked, verdictLine, wouldChange } from './strength';

let n = 0;
const f = (o: Partial<EvidenceFinding>): EvidenceFinding => {
  n += 1;
  return { id: `${n}a`, quote: `Quote number ${n} from the page.`, url: `https://site${n}.example/a`, title: `Page ${n}`, site: `site${n}.example`, readAt: '2026-12-30T10:00:00Z', kind: 'page', ...o };
};
const review = (o: Partial<EvidenceFinding> = {}) => f({ kind: 'study', doi: `10.1000/r${n}`, design: { type: 'review', words: 'systematic review' }, ...o });

describe('how much one finding carries', () => {
  it('ranks a study by its type and size, only when the page states them', () => {
    expect(tierOf(review(), 'science')).toBe(3);
    const trial = (count?: number) => f({ kind: 'study', doi: '10.1000/t', design: { type: 'trial', words: 'randomised trial' }, ...(count ? { people: { count, words: `${count} people` } } : {}) });
    expect([tierOf(trial(), 'science'), tierOf(trial(99), 'science'), tierOf(trial(100), 'science'), tierOf(trial(999), 'science'), tierOf(trial(1000), 'science')]).toEqual([2, 1, 2, 2, 3]);
    expect(tierOf(f({ kind: 'study', design: { type: 'animal', words: 'in mice' } }), 'science')).toBe(1);
    expect(tierOf(f({ kind: 'study' }), 'science')).toBe(1);
    expect(tierWhy(trial(24), 'science')).toBe('A small trial with 24 people.');
    expect(tierWhy(f({ kind: 'study' }), 'science')).toBe('The page does not say what type of study.');
  });

  it('holds a preprint and a doubted paper down, and gives a withdrawn one nothing', () => {
    expect(tierOf(review({ preprint: true }), 'science')).toBe(1);
    expect(tierOf(review({ notice: { kind: 'concern', url: 'https://doi.org/x' } }), 'science')).toBe(1);
    expect(tierOf(review({ notice: { kind: 'corrected', url: 'https://doi.org/x' } }), 'science')).toBe(3);
    expect(tierOf(review({ notice: { kind: 'retracted', url: 'https://doi.org/x' } }), 'science')).toBeNull();
  });

  it('reads news as weak on science and fair on an event', () => {
    expect(tierOf(f({ kind: 'news' }), 'science')).toBe(1);
    expect(tierOf(f({ kind: 'news' }), 'event')).toBe(2);
    expect(tierOf(f({ kind: 'official', site: 'who.int' }), 'science')).toBe(3);
    expect(tierOf(f({ kind: 'official', site: 'smalltown.gov' }), 'science')).toBe(2);
  });

  it('never rates a body as strong on its own conduct', () => {
    const own = f({ kind: 'official', site: 'justice.gov', own: true });
    expect([tierOf(own, 'event'), tierOf(own, 'other')]).toEqual([2, 2]);
    expect(tierWhy(own, 'event')).toBe('An official body speaking about itself or its own government.');
    expect(tierOf(f({ kind: 'official', site: 'unhcr.org' }), 'event')).toBe(3);
  });

  it('gives a university or a medical body on its subject more than an encyclopedia, and its news pages no more', () => {
    const at = (url: string) => f({ kind: 'reference', url, site: new URL(url).hostname });
    expect(tierOf(at('https://extension.example.edu/coffee'), 'science')).toBe(2);
    expect(tierOf(at('https://www.cancer.org/coffee'), 'science')).toBe(2);
    expect(tierOf(at('https://news.example.edu/coffee'), 'science')).toBe(1);
    expect(tierOf(at('https://www.example.edu/news/coffee'), 'science')).toBe(1);
    expect(tierOf(at('https://en.wikipedia.org/wiki/Coffee'), 'science')).toBe(1);
  });
});

describe('the whole board', () => {
  it('says that everything points one way instead of making up another side', () => {
    const s = summarize([review({ side: 'against' }), review({ side: 'against' }), f({ kind: 'official', site: 'cdc.gov', side: 'against' })], 'science');
    // Three offices of one government are one voice.
    const three = summarize(['cdc.gov', 'nih.gov', 'fda.gov'].map((site) => f({ kind: 'official', site, side: 'against' })), 'science');
    expect(three).toMatchObject({ settled: false, sides: { against: { origins: 1 } } });
    expect(s).toMatchObject({ lean: 'against', settled: true, level: 'strong' });
    expect(verdictLine(s)).toBe('The evidence found is against this, and nothing of weight supports it.');
    expect(strengthLine(s)).toBe('3 separate sources: 2 reviews of studies and 1 official body.');
    expect(s.sides.for.origins).toBe(0);
  });

  it('stays settled when only an opinion stands on the other side, and not when a trial does', () => {
    const against = [review({ side: 'against' }), review({ side: 'against' }), f({ kind: 'official', site: 'nhs.uk', side: 'against' })];
    expect(summarize([...against, f({ kind: 'opinion', side: 'for' })], 'science').settled).toBe(true);
    const s = summarize([...against, f({ kind: 'study', doi: '10.1/q', design: { type: 'trial', words: 'trial' }, side: 'for' })], 'science');
    expect(s.settled).toBe(false);
    expect(verdictLine(s)).toBe('Most of the evidence found is against this.');
  });

  it('is never settled by official pages alone while somebody independent reports otherwise', () => {
    const officials = ['who.int', 'gov.uk', 'cdc.gov'].map((site) => f({ kind: 'official', site, side: 'against' }));
    expect(summarize(officials, 'event').settled).toBe(true);
    expect(summarize([...officials, f({ kind: 'opinion', side: 'for' })], 'event').settled).toBe(true);
    expect(summarize([...officials, f({ kind: 'reference', side: 'for' })], 'event').settled).toBe(false);
    // A government that denies what a separate body found does not outweigh it.
    const denied = summarize([...['justice.gov', 'state.gov', 'army.mil'].map((site) => f({ kind: 'official', site, own: true, side: 'against' })), f({ kind: 'official', site: 'ohchr.org', side: 'for' })], 'event');
    expect([denied.lean, denied.settled]).toEqual(['split', false]);
  });

  it('counts one site once, and each paper by itself', () => {
    const s = summarize([f({ kind: 'news', site: 'paper.example', side: 'for' }), f({ kind: 'news', site: 'paper.example', side: 'for' }), review({ site: 'doi.org', side: 'for' }), review({ site: 'doi.org', side: 'for' })], 'science');
    expect(s.sides.for.origins).toBe(3);
    expect(originOf(review({ doi: '10.1/AB' }))).toBe('10.1/ab');
  });

  it('does not count a withdrawn paper, whatever side it is on', () => {
    const s = summarize([review({ side: 'for', notice: { kind: 'retracted', url: 'https://doi.org/x' } })], 'science');
    expect(s).toMatchObject({ lean: 'none', withdrawn: 1 });
    expect(strengthLine(s)).toBe('Only a withdrawn paper was found, and that does not count.');
  });

  it('says when it is thin, split, unclear or empty', () => {
    const one = summarize([f({ kind: 'news', side: 'for' })], 'event');
    expect(verdictLine(one)).toBe('What little was found supports this.');
    expect(strengthLine(one)).toBe('It rests on one source, a news report.');
    expect(strengthLine(summarize([f({ kind: 'opinion', side: 'for' })], 'other'))).toBe('It rests on one source, an opinion.');
    expect(strengthLine(summarize([f({ kind: 'news', side: 'for' }), f({ kind: 'news', side: 'for' })], 'event'))).toBe('2 separate sources, none of them a study or an official body.');
    const split = summarize([review({ side: 'for' }), review({ side: 'against' })], 'science');
    expect(verdictLine(split)).toBe('The evidence found points both ways.');
    expect(strengthLine(split)).toBe('1 review of studies for, 1 review of studies against.');
    expect(verdictLine(summarize([review({ side: 'unclear' })], 'science'))).toBe('Nothing found settles this.');
    expect(verdictLine(summarize([], 'science'))).toBe('Nothing usable was found on this.');
    expect(verdictLine(summarize([f({})], 'science'))).toMatch(/^Not sorted yet/);
  });

  it('does not let a weak page beat what is unclear', () => {
    expect(summarize([f({ kind: 'opinion', side: 'for' }), review({ side: 'unclear' })], 'science').lean).toBe('unclear');
  });

  it('says what would change it for every outcome', () => {
    for (const about of ['science', 'event', 'other'] as const) {
      for (const list of [[], [review({ side: 'for' })], [review({ side: 'for' }), review({ side: 'against' })], [review({ side: 'unclear' })], [review({ side: 'for' }), review({ side: 'for' })]]) expect(wouldChange(summarize(list, about), about)).toMatch(/^[A-Z].*\.$/);
    }
  });
});

describe('what a person changes', () => {
  it('moves and takes out findings without touching the originals', () => {
    const list = [review({ id: 'a', side: 'for' }), review({ id: 'b', side: 'for' })];
    const moved = applyMoves(list, { a: 'against', b: 'out', nobody: 'out' });
    expect(moved.map((x) => [x.id, x.side])).toEqual([['a', 'against']]);
    expect(list[0].side).toBe('for');
    expect(applyMoves(list, {})[0]).toBe(list[0]);
  });

  it('filters by kind and strength, and keeps a withdrawn paper in sight', () => {
    const news = f({ kind: 'news', side: 'for' });
    expect(passes(news, { kinds: [], least: 2 }, 'science')).toBe(false);
    expect(passes(news, { kinds: ['news'], least: 1 }, 'science')).toBe(true);
    expect(passes(news, { kinds: ['study'], least: 1 }, 'science')).toBe(false);
    expect(passes(review({ notice: { kind: 'retracted', url: 'https://doi.org/x' } }), { kinds: [], least: 3 }, 'science')).toBe(true);
    expect(inOrder([news, review({ id: 'top' })], 'science')[0].id).toBe('top');
  });
});

describe('gaps and saved copies', () => {
  const checks = (o: Partial<EvidenceBoardArtifact['checks']>): EvidenceBoardArtifact['checks'] => ({ web: 'ok', papers: 'ok', notices: 'ok', factChecks: 'off', ...o });
  it('names each source that did not answer, and nothing when all did', () => {
    expect(gapsOf({ about: 'science', checks: checks({}) })).toEqual([]);
    expect(gapsOf({ about: 'science', checks: checks({ web: 'part', papers: 'missed', notices: 'missed' }) })).toHaveLength(3);
    expect(gapsOf({ about: 'science', checks: checks({ web: 'missed' }) })[0]).toMatch(/papers alone/);
  });

  it('says which papers could not be looked up, and that a saved copy does not know what was checked', () => {
    const found = [review({ doi: undefined }), review({ doi: '10.1000/a,b' }), review({ doi: '10.1000/ok' }), f({ kind: 'news' })];
    expect(found.map(unchecked)).toEqual([true, true, false, false]);
    expect(gapsOf({ about: 'science', checks: checks({}), findings: found })).toEqual(['2 papers here could not be checked for withdrawal.']);
    // Known to be withdrawn from its own page: that is checked enough.
    expect(unchecked(review({ doi: undefined, notice: { kind: 'retracted', url: 'https://a.example' } }))).toBe(false);
    expect(gapsOf({ about: 'science' })).toEqual(['This saved copy does not say which searches ran. Ask again for a full check.']);
  });

  it('draws a copy that lost some of its parts', () => {
    const old = { id: 'x', claim: 'c', findings: [{ quote: 'Words.', url: 'https://www.a.example/p' }, { url: 'https://b.example' }, null], checkedAt: '' } as unknown as EvidenceBoardArtifact;
    const d = wholeBoard(old);
    expect(d.findings).toEqual([expect.objectContaining({ id: 'q0', site: 'a.example', title: 'a.example', kind: 'page' })]);
    expect([d.pages, d.checks, d.about]).toEqual([[], {}, 'other']);
    expect(() => summarize(d.findings, d.about)).not.toThrow();
  });

  it('leaves published fact checks out of a saved copy', () => {
    const d: EvidenceBoardArtifact = { id: 'x', claim: 'c', about: 'science', findings: [], pages: [], checks: checks({ factChecks: 'read' }), factChecks: [{ claim: 'c', publisher: 'A checker', url: 'https://a.example', rating: 'False' }], checkedAt: '2026-12-30T10:00:00Z' };
    expect(holdsFactChecks(d)).toBe(true);
    const saved = savedBoard(d);
    expect(JSON.stringify(saved)).not.toContain('A checker');
    expect(saved.checks.factChecks).toBe('unkept');
    expect(holdsFactChecks(saved)).toBe(false);
    expect(holdsFactChecks({ ...d, example: true })).toBe(false);
    expect(holdsFactChecks(null)).toBe(false);
  });
});

describe('what a quote needs beside it', () => {
  it('knows a sentence that takes back the one before', () => {
    for (const s of ['This is false.', 'That is not true.', 'But doctors disagree.', 'However, it was small.', 'There is no evidence for this.', 'No study has found it.', 'Fact: it does not.', 'The claim has been debunked.', 'It isn\u2019t so.', 'Rating: False', '\u201cThat\u2019s wrong,\u201d she said.']) expect(TURNS.test(s), s).toBe(true);
    for (const s of ['They followed them for ten years.', 'It is sold in twelve towns.', 'Butter is made of milk.', 'Factories closed in May.', 'Notes are in the appendix.']) expect(TURNS.test(s), s).toBe(false);
  });
  it('knows one that speaks of what came before', () => {
    for (const s of ['It is not true.', 'They found nothing.', 'This is said often.', 'Such claims are common.', 'The claim was shared often.']) expect(pointsBack(s), s).toBe(true);
    for (const s of ['This study found nothing.', 'These results show a link.', 'Coffee is a drink.', 'The large trial found a link.', 'Italy grows none.']) expect(pointsBack(s), s).toBe(false);
  });
  it('never lets a card cut one that holds a denial', () => {
    expect(mustBeWhole('Coffee stunts growth, many say. This is false.')).toBe(true);
    expect(mustBeWhole('Coffee doesn\u2019t stunt growth.')).toBe(true);
    expect(mustBeWhole('Coffee was given to 40 children for a year.')).toBe(false);
  });
});
