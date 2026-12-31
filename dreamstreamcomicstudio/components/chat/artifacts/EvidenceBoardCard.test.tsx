// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EvidenceBoardArtifact, EvidenceFinding } from '../../../apiTypes';
import { DensityProvider } from './kit';
import { EvidenceBoardCard } from './EvidenceBoardCard';
import { sourceOf } from './evidence/evidenceWords';
import { markOf } from './evidence/useMoves';

const find = (id: string, over: Partial<EvidenceFinding> = {}): EvidenceFinding => ({
  id, side: 'for', quote: `Words of ${id}.`, url: `https://${id}.example/page`, title: `Page ${id}`, site: `${id}.example`, date: '2025-03-02', readAt: '2026-01-02T00:00:00.000Z', kind: 'official', ...over
});
const review = find('review', { kind: 'study', journal: 'Journal of Tests', who: 'Marsh and 3 others', design: { type: 'review', words: 'systematic review' }, doi: '10.0000/a' });
const trial = find('trial', { kind: 'study', journal: 'Trial Letters', design: { type: 'trial', words: 'randomised trial' }, people: { count: 1204, words: '1,204 adults' }, doi: '10.0000/b' });
const agency = find('agency', { site: 'who.int', url: 'https://www.who.int/page' });
const forum = find('forum', { side: 'against', kind: 'opinion', date: undefined });
const small = find('small', { side: 'against', kind: 'study', journal: 'Small Letters', design: { type: 'trial', words: 'trial' }, people: { count: 40, words: '40 adults' }, doi: '10.0000/c' });
const gone = find('gone', { kind: 'study', journal: 'Lost Letters', doi: '10.0000/d', notice: { kind: 'retracted', date: '2024-05', url: 'https://doi.org/10.0000/x' } });

const board = (findings: EvidenceFinding[], over: Partial<EvidenceBoardArtifact> = {}): EvidenceBoardArtifact => ({
  id: 'claim-1', claim: 'Tests help people sleep', about: 'science', findings, pages: [],
  checks: { web: 'ok', papers: 'ok', notices: 'ok', factChecks: 'none' }, checkedAt: '2026-01-02T00:00:00.000Z', ...over
});
const full = board([review, trial, agency, forum, small, gone], {
  answer: 'It helps a little.', wouldChange: 'A larger trial.',
  pages: [{ url: 'https://shop.example/a', site: 'shop.example', title: 'A shop', state: 'nothing' }, { url: 'https://gate.example/b', site: 'gate.example', title: 'Behind a gate', state: 'unread' }]
});

const show = (data: EvidenceBoardArtifact, compact = false) => render(<DensityProvider value={compact ? 'compact' : 'detailed'}><EvidenceBoardCard data={data} /></DensityProvider>);
const say = () => (document.body.textContent ?? '').replace(/\u00a0/g, ' ');
const counts = () => [...document.querySelectorAll('.evidence-strip > [data-side]')].map((s) => s.textContent);
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const pick = async (quoteOf: string, item: string) => {
  fireEvent.keyDown(screen.getByRole('button', { name: `Move the quote from ${quoteOf}` }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: item }));
};

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the glance', () => {
  it('says the answer in one sentence, the separate sources on each side, and the strongest quotes with their pages', () => {
    show(full, true);
    expect(screen.getByRole('heading', { name: 'Tests help people sleep' })).toBeTruthy();
    expect(screen.getByText('The evidence found supports this, and nothing of weight stands against it.')).toBeTruthy();
    expect(say()).toContain('It helps a little.');
    expect(counts()).toEqual(['3 for', '2 against']);
    const link = screen.getByRole('link', { name: /Words of review/ });
    expect(link.getAttribute('href')).toBe('https://review.example/page');
    expect(link.textContent).toContain('Journal of Tests');
    // Settled: no quote from the weak side is held up as if it were its equal, and a withdrawn paper is not quoted.
    expect(say()).not.toContain('Words of forum');
    expect(say()).not.toContain('Words of gone');
    expect(say()).toContain('7 pages read');
  });

  it('shows one quote of each side when they weigh about the same', () => {
    show(board([agency, { ...review, side: 'against' }], { about: 'event' }), true);
    expect(say()).toContain('The evidence found points both ways.');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });

  it('never holds up a withdrawn paper, and says so when nothing else was found', () => {
    show(board([gone]), true);
    expect(say()).toContain('Only a withdrawn paper was found, and that does not count.');
    expect(say()).not.toContain('Words of gone');
    cleanup();
    // Not sorted yet, it is not held up either.
    show(board([{ ...gone, side: undefined }, { ...agency, side: undefined }]), true);
    expect(say()).toContain('Words of agency');
    expect(say()).not.toContain('Words of gone');
  });

  it('says beside a quote that its paper was doubted, or could not be looked up', () => {
    show(board([{ ...review, notice: { kind: 'concern', url: 'https://doi.org/10.0000/y' } }]), true);
    expect(screen.getByRole('link', { name: 'Its publisher warned about it' })).toBeTruthy();
    cleanup();
    show(board([{ ...review, doi: undefined }]), true);
    expect(say()).toContain('Not checked for withdrawal');
  });

  it('never cuts a quote that takes itself back', () => {
    show(board([{ ...agency, quote: 'Posts say that tests keep people awake at night. This is false.' }]), true);
    expect(screen.getByRole('link', { name: /This is false/ }).closest('p')?.className).not.toContain('line-clamp');
    cleanup();
    show(board([{ ...agency, quote: 'Tests were given to forty people in twelve towns for a year.' }]), true);
    expect(screen.getByRole('link', { name: /forty people/ }).closest('p')?.className).toContain('line-clamp-4');
  });

  it('says a mark\u2019s own words when it is pointed at', () => {
    show(full, true);
    const mark = screen.getByRole('button', { name: /^For, strong: Trial Letters/ });
    fireEvent.pointerEnter(mark, { pointerType: 'mouse' });
    expect(document.querySelector('[data-peek-line] [aria-hidden]')?.textContent).toContain('Trial Letters, \u201cWords of trial.\u201d');
  });

  it('says so when nothing was found, when it is not sorted, and when a search did not answer', () => {
    show(board([], { checks: { web: 'part', papers: 'missed', notices: 'none', factChecks: 'off' }, pages: [{ url: 'https://a.example', site: 'a.example', title: 'A', state: 'nothing' }] }), true);
    expect(say()).toContain('Nothing usable was found on this.');
    expect(say()).toContain('One of the two web searches did not answer');
    expect(document.querySelector('.evidence-strip')).toBeNull();
    cleanup();
    show(board([{ ...agency, side: undefined }]), true);
    expect(say()).toContain('Not sorted yet.');
  });

  it('says what a claim about a public person is, and is not', () => {
    show(board([agency], { person: 'the mayor of Larkhill' }), true);
    expect(say()).toContain('This is what named sources say, not a finding about the mayor of Larkhill.');
  });
});

describe('a copy saved by an older version', () => {
  const old = (findings: unknown) => ({ id: 'claim-1', claim: 'Tests help people sleep', findings, checkedAt: '2026-01-02T00:00:00.000Z' }) as unknown as EvidenceBoardArtifact;
  it.each([true, false])('is drawn, and says that it does not know what was checked (compact %s)', (compact) => {
    show(old([{ id: 'a', side: 'for', quote: 'Words of an old card.', url: 'https://old.example/a' }, { id: 'b', side: 'for' }]), compact);
    expect(say()).toContain('Words of an old card.');
    expect(say()).toContain('This saved copy does not say which searches ran.');
    expect(say()).not.toContain('Papers checked');
    expect(say()).not.toContain('We searched for it');
    expect(say()).not.toContain('No published fact check on this was found');
  });
  it('is drawn without any quote as well', () => {
    show(old(undefined));
    expect(say()).toContain('Nothing usable was found on this.');
  });
});

describe('the board', () => {
  it('says how many other pages carry one story, in words that fit one page too', () => {
    show(board([{ ...review, copies: [{ url: 'https://copy.example/a', site: 'copy.example' }] }]));
    expect(screen.getByRole('button', { name: '1 source: copy.example' }).textContent).toBe('The same study on 1 other site');
  });

  it('calls only those papers checked that were looked up', () => {
    show(board([review, { ...trial, doi: undefined }]));
    expect(say()).toContain('The other papers were checked for withdrawals and corrections at Crossref');
    expect(say()).toContain('1 paper here could not be checked for withdrawal.');
    expect(screen.getByRole('link', { name: /Words of trial/ }).closest('li')!.textContent).toContain('Not checked for withdrawal');
    cleanup();
    show(board([{ ...trial, doi: '10.0000/a,b' }]));
    expect(say()).not.toContain('checked for withdrawals and corrections at');
    cleanup();
    show(board([review, trial]));
    expect(say()).toContain('Papers checked for withdrawals and corrections at Crossref');
  });

  it('gives every quote its source, date, kind and the reason for its strength', () => {
    show(full);
    const row = screen.getByRole('link', { name: /Words of trial/ }).closest('li')!;
    expect(row.textContent).toContain('Strong \u00b7 A trial with 1,204 people.');
    expect(row.textContent?.replace(/\u00a0/g, ' ')).toContain('Trial Letters, 2 Mar 2025');
    expect(say()).toContain('A larger trial.');
    expect(say()).toContain('3 separate sources');
  });

  it('folds a weak side away when the matter is settled, and opens it on a press', () => {
    show(full);
    expect(say()).not.toContain('Words of forum');
    press('Show them');
    expect(say()).toContain('Words of forum');
    expect(say()).toContain('date not given');
  });

  it('says that nothing was found on the other side instead of making one up', () => {
    show(board([review, trial, agency]));
    expect(say()).toContain('Nothing was found that speaks against it. We searched for it.');
    cleanup();
    show(board([review, trial, agency], { checks: { web: 'part', papers: 'ok', notices: 'ok', factChecks: 'none' } }));
    expect(say()).toContain('Nothing was found that speaks against it, but one search did not answer.');
  });

  it('shows a withdrawn paper apart, with the notice, and never counts it', () => {
    show(full);
    expect(screen.getByRole('heading', { name: 'Withdrawn' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Withdrawn by its publisher' }).getAttribute('href')).toBe('https://doi.org/10.0000/x');
    expect(counts()).toEqual(['3 for', '2 against']);
    expect(screen.queryByRole('button', { name: 'Move the quote from Lost Letters' })).toBeNull();
  });

  it('counts pages with one story once and lists them', () => {
    show(board([{ ...agency, copies: [{ url: 'https://b.example/s', site: 'b.example' }, { url: 'https://c.example/s', site: 'c.example' }] }, review]));
    expect(screen.getByRole('button', { name: '2 sources: b.example, c.example' }).textContent).toBe('The same story on 2 other sites');
    expect(counts()[0]).toBe('2 for');
    expect(say()).toContain('Read 4 pages.');
  });

  it('counts only the kinds and strength that are chosen, and says so in the answer', () => {
    show(full);
    press('Studies 3');
    expect(say()).toContain('Counting only studies: most of the evidence found supports this.');
    expect(counts()).toEqual(['2 for', '1 against']);
    // The assistant\u2019s own lines were about all of it, so they step back.
    expect(say()).not.toContain('It helps a little.');
    expect(say()).not.toContain('A larger trial.');
    fireEvent.click(screen.getByRole('radio', { name: 'Strong' }));
    expect(say()).toContain('Counting only strong studies: everything found supports this.');
    expect(say()).toContain('in what you are counting');
    // A withdrawn paper stays in sight whatever is counted.
    expect(say()).toContain('Words of gone');
    press('Studies 3');
    press('Opinions 1');
    expect(say()).toContain('Counting only strong opinions: nothing usable was found on this.');
    press('Count all of them again');
    expect(counts()).toEqual(['3 for', '2 against']);
  });

  it('goes to a quote from its mark, also when its side is folded', async () => {
    show(full);
    press(/^Against, weak: forum.example/);
    await waitFor(() => expect(say()).toContain('Words of forum'));
    await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalled());
    expect(screen.getByRole('link', { name: /Words of forum/ }).closest('li')?.hasAttribute('data-on')).toBe(true);
  });

  it('shows published fact checks in their own words, and never when there are none to show', () => {
    show(board([agency], { checks: { ...full.checks, factChecks: 'read' }, factChecks: [{ claim: 'Tests cure poor sleep', claimant: 'a post', publisher: 'Plainly', url: 'https://plainly.example/a', date: '2025-01-09', rating: 'Mostly false' }] }));
    expect(say()).toContain('Plainly rated it \u201cMostly false\u201d, 9 Jan 2025');
    expect(say()).toContain('The claim they checked, from a post: \u201cTests cure poor sleep\u201d');
    expect(say()).toContain('not counted above');
    for (const [state, words] of [['off', 'were not looked up here'], ['missed', 'did not answer just now'], ['unkept', 'are not kept with a saved chat'], ['none', 'No published fact check on this was found']] as const) {
      cleanup();
      show(board([agency], { checks: { ...full.checks, factChecks: state } }));
      expect(say()).toContain(words);
    }
  });

  it('never gives a paper known by its year a day of its own', () => {
    expect(sourceOf({ ...review, date: '2025' })).not.toHaveProperty('publishedAt');
    expect(sourceOf({ ...review, date: '2025-03' })).not.toHaveProperty('publishedAt');
    expect(sourceOf(review).publishedAt).toBe('2025-03-02');
    show(board([{ ...review, date: '2025' }]));
    expect(say()).toContain('Marsh and 3 others, 2025');
  });

  it('lists what was read with nothing in it, and what could not be read', () => {
    show(full);
    press(/Read 7 pages\. 1 says nothing on this, 1 more could not be read\./);
    expect(screen.getByRole('link', { name: 'A shop' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Behind a gate' })).toBeTruthy();
  });

  it('names what did not answer', () => {
    show(board([review], { checks: { web: 'missed', papers: 'ok', notices: 'missed', factChecks: 'missed' } }));
    expect(say()).toContain('The web search did not answer, so this rests on papers alone.');
    expect(say()).toContain('Could not check just now whether any of these papers was withdrawn.');
    expect(say()).not.toContain('Papers checked for withdrawals');
  });
});

describe('a person\u2019s own reading', () => {
  it('moves a quote, says it was moved, and keeps it for the same claim', async () => {
    show(board([review, trial, agency]));
    await pick('Trial Letters', 'Count it against');
    expect(counts()).toEqual(['2 for', '1 against']);
    expect(say()).toContain('You changed one quote, so this is your own reading of it.');
    expect(JSON.parse(localStorage.getItem('ds.evidence.v1')!)['|claim-1'].value).toEqual({ [markOf(trial)]: 'against' });
    // Only where it went is kept, never what it says.
    expect(localStorage.getItem('ds.evidence.v1')).not.toContain('Words of');
    cleanup();
    show(board([review, trial, agency]), true);
    expect(counts()).toEqual(['2 for', '1 against']);
    cleanup();
    show(board([review, trial, agency]));
    press('Put it back');
    expect(counts()[0]).toBe('3 for');
    expect(localStorage.getItem('ds.evidence.v1')).toBe('{}');
  });

  it('never lands on another quote when the claim is checked again', async () => {
    show(board([review, trial, agency]));
    await pick('Trial Letters', 'Leave it out');
    expect(counts()[0]).toBe('2 for');
    cleanup();
    // A new check numbers its quotes anew: "trial" is now another page, and the trial has another number.
    const news = find('trial', { kind: 'news', site: 'gazette.example', url: 'https://gazette.example/a' });
    show(board([news, agency]));
    expect(counts()[0]).toBe('2 for');
    expect(say()).not.toContain('You changed');
    cleanup();
    show(board([news, { ...trial, id: '7b' }, agency]));
    expect(counts()[0]).toBe('2 for');
    expect(screen.getByRole('heading', { name: 'Left out by you' }).closest('section')!.textContent).toContain('Words of trial');
    cleanup();
    // The page now says something else: what was said about the old words does not count for the new ones.
    show(board([{ ...trial, quote: 'New words on the same page.' }, agency]));
    expect(counts()[0]).toBe('2 for');
  });

  it('leaves a quote out, lists it, and undoes it all at once', async () => {
    show(board([review, trial, agency]));
    await pick('Journal of Tests', 'Leave it out');
    expect(counts()[0]).toBe('2 for');
    const out = screen.getByRole('heading', { name: 'Left out by you' }).closest('section')!;
    expect(within(out).getByRole('button', { name: 'Put back' })).toBeTruthy();
    press('Undo all');
    expect(counts()[0]).toBe('3 for');
    expect(screen.queryByRole('heading', { name: 'Left out by you' })).toBeNull();
  });

  it('sorts quotes that nobody sorted yet, right on their rows', () => {
    show(board([{ ...review, side: undefined }, { ...agency, side: undefined }]));
    expect(say()).toContain('Not sorted yet.');
    fireEvent.click(within(screen.getByRole('group', { name: 'Where the quote from Journal of Tests belongs' })).getByRole('button', { name: 'For' }));
    expect(counts()).toEqual(['1 for', '0 against']);
    expect(say()).toContain('You sorted one quote');
    expect(screen.getByRole('heading', { name: 'Not sorted yet' })).toBeTruthy();
  });

  it('does not trip over a store that holds something else', () => {
    localStorage.setItem('ds.evidence.v1', JSON.stringify({ '|claim-1': { at: 1, owner: 'device', value: { [markOf(trial)]: 'elsewhere', q1: 'for', [markOf(review)]: 'out', agency: 'out' } } }));
    show(board([review, trial, agency]));
    expect(counts()[0]).toBe('2 for');
    cleanup();
    localStorage.setItem('ds.evidence.v1', 'not json');
    show(board([review, trial, agency]));
    expect(counts()[0]).toBe('3 for');
  });
});
