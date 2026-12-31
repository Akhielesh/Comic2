// @vitest-environment node
// Captions read as words with their moments, and the file beside a film found by its name.
import { describe, expect, it } from 'vitest';
import type { FindHit } from '../../../services/reader/types';
import { captionsBeside, clock, clockWords, cueAt, readCues } from './captions';
import { SpokenWords } from './spokenWords';

const VTT = `WEBVTT

NOTE made by hand

1
00:00.500 --> 00:02.000 align:start
<v Mira>The <i>bell</i> &amp; the boat

00:00:02.500 --> 00:00:04.000
Nobody rang it.
Not once.
`;
const SRT = '1\r\n00:00:01,000 --> 00:00:02,000\r\n{\\an8}Première<script>alert(1)</script>\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\nThe café\r\n';

describe('captions', () => {
  it('reads both kinds and keeps only the words', () => {
    expect(readCues(VTT)).toEqual([{ from: 0.5, to: 2, text: 'Mira: The bell & the boat' }, { from: 2.5, to: 4, text: 'Nobody rang it.\nNot once.' }]);
    expect(readCues(SRT)).toEqual([{ from: 1, to: 2, text: 'Premièrealert(1)' }, { from: 3, to: 4, text: 'The café' }]);
    expect(readCues('Dear Mira,\nthis is a letter.')).toEqual([]);
  });

  it('reads lines that are nothing but the beginnings of tags quickly, and keeps a line to a line\'s length', () => {
    const at = performance.now();
    for (const text of ['<a'.repeat(200_000), `<v${' '.repeat(200_000)}`, '<v '.repeat(130_000), '{\\'.repeat(200_000), '&#'.repeat(200_000), '<v.'.repeat(130_000)]) {
      expect(readCues(`00:01.000 --> 00:02.000\n${text}\n`).every((cue) => cue.text.length < 2_100)).toBe(true);
    }
    expect(performance.now() - at).toBeLessThan(2_000);
    expect(readCues('00:01.000 --> 00:02.000\n<font color="#ffffff" face="Noto Sans">One</font> <v.loud Mira  Vale>two</v> 3 < 4 > 2\n')[0].text).toBe('One Mira  Vale: two 3 < 4 > 2');
  });

  it('knows which line is being said', () => {
    const cues = readCues(VTT);
    expect([0, 0.5, 2.2, 3, 99].map((at) => cueAt(cues, at))).toEqual([-1, 0, 0, 1, 1]);
  });

  it('says a time as a clock and as words', () => {
    expect([clock(0), clock(247), clock(3729), clock(Number.NaN)]).toEqual(['0:00', '4:07', '1:02:09', '0:00']);
    expect([clockWords(0), clockWords(61), clockWords(3729)]).toEqual(['0 seconds', '1 minute 1 second', '1 hour 2 minutes 9 seconds']);
  });

  it('finds the captions beside a film, in its folder and with its name', () => {
    const all = ['trip/film.mp4', 'trip/film.vtt', 'trip/film.en.srt', 'trip/film two.vtt', 'other/film.vtt', 'trip/filmed.vtt', 'trip/readme.txt'];
    expect(captionsBeside('trip/film.mp4', all)).toEqual([{ path: 'trip/film.vtt', name: 'Captions' }, { path: 'trip/film.en.srt', name: 'en' }, { path: 'trip/film two.vtt', name: 'two' }]);
  });
});

describe('what was said, as one text', () => {
  const words = new SpokenWords([...readCues(VTT), { from: 9, to: 11, text: 'Mira: The bell again' }]);

  it('gives a passage its moments and finds it again', () => {
    const at = words.text.indexOf('Nobody');
    const passage = words.passage(at, at + 25)!;
    expect(passage).toMatchObject({ text: 'Nobody rang it.\nNot once.', from: { in: 'time', seconds: 2.5 }, to: { in: 'time', seconds: 4 }, label: '0:02' });
    expect(words.locate(passage)).toEqual([at, at + 25]);
    expect(words.locate({ text: 'The bell', from: { in: 'time', seconds: 9 } })![0]).toBe(words.text.lastIndexOf('The bell'));
    expect(words.passage(3, 3)).toBeNull();
  });

  it('finds words with the time they are said at', async () => {
    const hits: FindHit[] = [];
    for await (const hit of words.find('BELL', { signal: new AbortController().signal })) hits.push(hit);
    expect(hits.map((h) => [h.match, h.label])).toEqual([['bell', '0:00'], ['bell', '0:09']]);
  });
});
