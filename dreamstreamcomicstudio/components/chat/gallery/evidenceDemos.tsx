// Made-up claims and findings for the gallery: no real study, body, newsroom or person. Every address is on a name that
// is kept for examples, so no link leads to somebody who never said this.
import React from 'react';
import type { EvidenceBoardArtifact, EvidenceFinding } from '../../../apiTypes';
import { EvidenceBoardCard } from '../artifacts/EvidenceBoardCard';
import { agoIso, relDay } from './demoDates';

const at = agoIso(6);
const year = (back: number): string => relDay(-365 * back).slice(0, 4);

type Words = Omit<EvidenceFinding, 'id' | 'readAt' | 'url' | 'title'> & { path: string; title?: string };
const findings = (list: Words[]): EvidenceFinding[] =>
  list.map(({ path, title, ...f }, i) => ({ ...f, id: `f${i + 1}`, url: `https://${f.site}/${path}`, title: title ?? f.journal ?? f.site, readAt: at }));

export const evidenceWalks: EvidenceBoardArtifact = {
  id: 'sample-walks',
  claim: 'A short walk after dinner helps you sleep',
  about: 'science',
  answer: 'People who walked fell asleep a little sooner, most of all when they had trouble sleeping before.',
  findings: findings([
    { side: 'for', kind: 'study', site: 'sleep-review.example', path: 'walks', journal: 'Sample Journal of Sleep', title: 'Evening walking and sleep: a review of trials', who: 'Marsh and 6 others', date: year(1), quote: 'Across 14 trials, people who walked in the evening fell asleep 9 minutes sooner on average than people who did not.', design: { type: 'review', words: 'review of trials' }, people: { count: 2310, words: '2,310 people' }, doi: '10.0000/sample.1', abstract: true },
    { side: 'for', kind: 'study', site: 'walking-trial.example', path: 'trial', journal: 'Sample Annals of Movement', title: 'Twenty minutes after dinner: a randomised trial', who: 'Okoro and 11 others', date: `${year(2)}-03`, quote: 'The walking group slept 17 minutes longer per night after eight weeks.', design: { type: 'trial', words: 'randomised trial' }, people: { count: 1204, words: '1,204 adults' }, doi: '10.0000/sample.2', abstract: true },
    { side: 'for', kind: 'official', site: 'health-office.example', path: 'sleep', title: 'Sleeping better without medicine', who: 'Northbay Health Office', date: relDay(-210), quote: 'Light activity in the evening, such as a walk, is a good first step for most adults who sleep badly.' },
    { side: 'for', kind: 'news', site: 'morning-post.example', path: 'walks', title: 'Why a walk beats the sofa', who: 'Dana Reyes', date: relDay(-33), quote: 'Nearly everyone in the study said they felt sleepier at bedtime on the days they had walked.', copies: [{ url: 'https://larkhill-news.example/walks', site: 'larkhill-news.example' }, { url: 'https://coast-daily.example/health/walks', site: 'coast-daily.example' }, { url: 'https://evening-line.example/walks', site: 'evening-line.example' }] },
    { side: 'for', kind: 'company', site: 'stridewell.example', path: 'blog/sleep', title: 'Walk your way to sleep', who: 'Stridewell, a maker of step counters', quote: 'Our users sleep up to 40 minutes longer when they close their evening ring.' },
    { side: 'against', kind: 'study', site: 'late-exercise.example', path: 'paper', journal: 'Sample Sleep Letters', title: 'Exercise close to bedtime', who: 'Lindqvist and Rao', date: year(4), quote: 'Brisk walking within one hour of bedtime was followed by a longer time to fall asleep.', design: { type: 'trial', words: 'crossover trial' }, people: { count: 62, words: '62 volunteers' }, doi: '10.0000/sample.3', abstract: true, notice: { kind: 'corrected', date: `${year(3)}-09`, url: 'https://late-exercise.example/correction' } },
    { side: 'against', kind: 'opinion', site: 'quiet-evenings.example', path: 'rest', title: 'Leave the evening alone', who: 'Tomas Hale', date: relDay(-95), quote: 'The evening is for winding down, and a walk is one more task on the list.' },
    { side: 'unclear', kind: 'study', site: 'steps-cohort.example', path: 'cohort', journal: 'Sample Epidemiology', title: 'Steps and sleep in a town', who: 'Ferreira and 20 others', date: year(1), quote: 'Daily steps were linked to better sleep, but the time of day was not recorded.', design: { type: 'cohort', words: 'prospective cohort' }, people: { count: 8450, words: '8,450 residents' }, abstract: true },
    { side: 'for', kind: 'study', site: 'sleep-review.example', path: 'withdrawn', journal: 'Sample Journal of Rest', title: 'Walking cures poor sleep', who: 'Vance and 3 others', date: year(6), quote: 'Every one of the participants slept through the night after two weeks of walking.', design: { type: 'trial', words: 'trial' }, people: { count: 90, words: '90 participants' }, doi: '10.0000/sample.5', abstract: true, notice: { kind: 'retracted', date: `${year(5)}-02`, url: 'https://sleep-review.example/withdrawal' } }
  ]),
  pages: [
    { url: 'https://garden-club.example/walks', site: 'garden-club.example', title: 'Ten walks around the lake', state: 'nothing' },
    { url: 'https://sleep-shop.example/pillows', site: 'sleep-shop.example', title: 'Which pillow is right for you', state: 'nothing' },
    { url: 'https://journal-gate.example/article', site: 'journal-gate.example', title: 'Activity timing and sleep quality', state: 'unread' }
  ],
  checks: { web: 'ok', papers: 'ok', notices: 'ok', factChecks: 'none' },
  checkedAt: at,
  example: true
};

export const evidenceSettled: EvidenceBoardArtifact = {
  id: 'sample-seawater',
  claim: 'Seawater is safe to drink once it has been boiled',
  about: 'science',
  answer: 'Boiling kills germs and leaves the salt behind.',
  wouldChange: 'Nothing small would. The salt stays in the pot, and anyone can measure it.',
  findings: findings([
    { side: 'against', kind: 'study', site: 'water-review.example', path: 'salt', journal: 'Sample Reviews of Water', title: 'Drinking seawater: a systematic review', who: 'Adeyemi and 8 others', date: year(3), quote: 'Boiling does not lower the salt in seawater, and drinking it takes more water out of the body than it puts in.', design: { type: 'review', words: 'systematic review' }, people: { count: 5120, words: '5,120 people' }, doi: '10.0000/sample.6', abstract: true },
    { side: 'against', kind: 'study', site: 'water-trial.example', path: 'salt', journal: 'Sample Journal of Thirst', title: 'Salt load and thirst', who: 'Berg and 14 others', date: year(5), quote: 'Water at the salt level of the open sea raised thirst and blood salt in every group.', design: { type: 'trial', words: 'controlled trial' }, people: { count: 1015, words: '1,015 adults' }, doi: '10.0000/sample.7', abstract: true },
    { side: 'against', kind: 'official', site: 'coast-guard.example', path: 'survival', title: 'Water at sea', who: 'Northbay Coast Guard', date: relDay(-400), quote: 'Never drink seawater, boiled or not. Boiling removes germs, not salt.' },
    { side: 'against', kind: 'reference', site: 'open-handbook.example', path: 'seawater', title: 'Seawater', date: relDay(-60), quote: 'To make seawater drinkable the salt has to be taken out, for example by distilling it.' },
    { side: 'for', kind: 'opinion', site: 'boat-forum.example', path: 'thread/88', title: 'Boiled seawater?', who: 'a forum member', date: relDay(-800), quote: 'I boil it on the boat and I have never been ill.' }
  ]),
  pages: [{ url: 'https://recipes.example/pasta-water', site: 'recipes.example', title: 'Cooking pasta in seawater', state: 'nothing' }],
  checks: { web: 'ok', papers: 'ok', notices: 'ok', factChecks: 'read' },
  factChecks: [{ claim: 'Boiling makes seawater drinkable', claimant: 'a video that was shared widely', publisher: 'Plainly Checked', url: 'https://plainly-checked.example/seawater', title: 'No, boiling does not make seawater drinkable', date: relDay(-300), rating: 'False' }],
  checkedAt: at,
  example: true
};

export const evidenceEvent: EvidenceBoardArtifact = {
  id: 'sample-night-bus',
  claim: 'The mayor of Larkhill cancelled the night bus to save money',
  about: 'event',
  person: 'the mayor of Larkhill',
  findings: findings([
    { side: 'for', kind: 'news', site: 'larkhill-news.example', path: 'night-bus', title: 'Night bus to end in spring', who: 'Dana Reyes', date: relDay(-19), quote: 'The mayor\u2019s budget removes the night bus from April, which saves the town 310,000 a year.', copies: [{ url: 'https://coast-daily.example/larkhill/night-bus', site: 'coast-daily.example' }] },
    { side: 'against', kind: 'official', own: true, site: 'larkhill-council.example', path: 'minutes', title: 'Minutes of the council meeting', who: 'Larkhill Council', date: relDay(-21), quote: 'The night bus is paused from April while the road at the station is rebuilt, and returns in the autumn timetable.' }
  ]),
  pages: [{ url: 'https://bus-fans.example/routes', site: 'bus-fans.example', title: 'All night routes', state: 'unread' }],
  checks: { web: 'part', papers: 'off', notices: 'none', factChecks: 'off' },
  checkedAt: at,
  example: true
};

/** The same quotes before anybody sorted them, and a search that came back with little. */
export const evidenceUnsorted: EvidenceBoardArtifact = { ...evidenceWalks, id: 'sample-walks-unsorted', answer: undefined, findings: evidenceWalks.findings.slice(0, 4).map(({ side: _side, ...f }) => f) };
export const evidenceNothing: EvidenceBoardArtifact = { ...evidenceWalks, id: 'sample-walks-nothing', answer: undefined, findings: [], checks: { web: 'part', papers: 'missed', notices: 'none', factChecks: 'missed' } };

export const EVIDENCE_DEMOS: { title: string; type: string; category: 'News & knowledge'; state?: true; node: React.ReactNode }[] = [
  { title: 'Evidence board (for and against on one spine · count only some kinds · move a quote)', type: 'evidence_board', category: 'News & knowledge', node: <EvidenceBoardCard data={evidenceWalks} /> },
  { title: 'Evidence board · it all points one way', type: 'evidence_board', category: 'News & knowledge', state: true, node: <EvidenceBoardCard data={evidenceSettled} /> },
  { title: 'Evidence board · it points both ways, about a public person', type: 'evidence_board', category: 'News & knowledge', state: true, node: <EvidenceBoardCard data={evidenceEvent} /> },
  { title: 'Evidence board · not sorted yet', type: 'evidence_board', category: 'News & knowledge', state: true, node: <EvidenceBoardCard data={evidenceUnsorted} /> },
  { title: 'Evidence board · nothing found, and two sources did not answer', type: 'evidence_board', category: 'News & knowledge', state: true, node: <EvidenceBoardCard data={evidenceNothing} /> }
];
