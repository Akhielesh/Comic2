// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  SNIPPETS_PER_ANSWER, SNIPPET_MAX, SNIPPET_MAX_UNLINKED, canonicalUrl, claimsFor, copyWords, linkedPages, matchedRun, numberedPages,
  numberMarks, passageFor, sentencesOf, settleCitations
} from './citations';

const marked = (words: string, claim: string): string | null => {
  const run = matchedRun(words, claim);
  return run ? words.slice(run.at, run.end) : null;
};

describe('copyWords', () => {
  it('leaves short text alone, on one line', () => {
    expect(copyWords('  Trains leave\n at   06:10. ')).toBe('Trains leave at 06:10.');
    expect(copyWords(undefined)).toBe('');
  });

  it('cuts after a whole word and never goes over the limit', () => {
    const out = copyWords('word '.repeat(200));
    expect(out.length).toBeLessThanOrEqual(SNIPPET_MAX);
    expect(out).toMatch(/word…$/);
  });

  it('cuts a text without spaces where it is', () => {
    expect(copyWords('東京駅'.repeat(300))).toHaveLength(SNIPPET_MAX);
  });
});

describe('matchedRun', () => {
  const words = 'The site opens daily from 6 am. Tickets for circuit 2 cost 152 soles for foreign adults and sell out weeks ahead. Bring your passport.';

  it('marks the stretch that says what the claim says', () => {
    expect(marked(words, 'A ticket for circuit 2 costs 152 soles for an adult')).toBe('Tickets for circuit 2 cost 152 soles for foreign adults');
  });

  it('a figure is enough on its own, whatever way it is written', () => {
    expect(marked('Entry is 1,200 yen at the door.', 'It costs 1200')).toBe('1,200');
    expect(marked('Doors open at 07:45 each day.', 'opens 7:45')).toContain('07:45');
  });

  it('one word in common is chance, and shared small words are nothing', () => {
    expect(marked(words, 'The passport of the king')).toBeNull();
    expect(marked(words, 'This is what they have and that is that')).toBeNull();
    expect(marked(words, '')).toBeNull();
  });

  it('accents, case and plurals do not hide a match', () => {
    expect(marked('El tren a Machu Picchu sale de Ollantaytambo.', 'Trains leave OLLANTAYTAMBÓ for Machu Picchu')).toBe('Machu Picchu sale de Ollantaytambo');
  });

  it('reads languages written without spaces', () => {
    expect(marked('桜の見頃は四月上旬です。混雑します。', '四月上旬が見頃')).toContain('四月上旬');
  });
});

describe('passageFor', () => {
  const page = [
    '# Trains to Machu Picchu',
    'Menu',
    'This guide explains how to reach the ruins by rail from Cusco and the Sacred Valley.',
    '## Schedules',
    'The first train leaves Ollantaytambo at 05:05. The journey to Aguas Calientes takes 1 hour 30 minutes. Trains run all year.',
    '## Prices',
    'A return ticket on the Expedition costs from 134 dollars.'
  ].join('\n');

  it('gives the sentence the claim stands on with its neighbours, never across a heading', () => {
    expect(passageFor(page, ['The train from Ollantaytambo takes 1 hour 30 minutes'])).toBe(
      'The first train leaves Ollantaytambo at 05:05. The journey to Aguas Calientes takes 1 hour 30 minutes. Trains run all year.'
    );
    expect(passageFor(page, ['from 134 dollars return'])).toBe('A return ticket on the Expedition costs from 134 dollars.');
  });

  it('is always made of words of the page', () => {
    for (const claim of ['takes 1 hour 30', 'reach the ruins by rail', 'nothing like it']) {
      for (const s of passageFor(page, [claim], 90).replace(/…/g, '').split('. ')) expect(page).toContain(s.trim());
    }
  });

  it('without a match it is how the page begins, past the menu', () => {
    expect(passageFor(page, ['quantum chromodynamics lattice'])).toContain('This guide explains how to reach the ruins');
    expect(passageFor('', ['x'])).toBe('');
  });

  it('keeps the matched part of one very long sentence', () => {
    const long = `${'filler clause, '.repeat(60)}the ticket costs 152 soles for adults, ${'another clause, '.repeat(30)}`;
    const out = passageFor(long, ['ticket costs 152 soles']);
    expect(out.length).toBeLessThanOrEqual(SNIPPET_MAX);
    expect(out).toContain('152 soles');
  });
});

describe('sentencesOf', () => {
  it('does not end a sentence inside a price or an address', () => {
    const text = 'It costs 3.50 at gob.pe today. Next one!  Last';
    expect(sentencesOf(text).map((s) => text.slice(s.at, s.end))).toEqual(['It costs 3.50 at gob.pe today.', 'Next one!', 'Last']);
  });
});

describe('what an answer says about a page', () => {
  const answer = [
    'The train takes [1 h 30](https://www.perurail.com/trains/?utm_source=x) from Ollantaytambo.',
    '- Tickets: https://en.wikipedia.org/wiki/Machu_Picchu_(disambiguation).',
    '',
    'Go early [2].'
  ].join('\n');

  it('finds linked pages whatever way the address is written', () => {
    expect([...linkedPages(answer)]).toEqual(['https://perurail.com/trains', 'https://en.wikipedia.org/wiki/Machu_Picchu_(disambiguation)']);
    expect(claimsFor(answer, 'http://perurail.com/trains')).toEqual(['The train takes 1 h 30 from Ollantaytambo.']);
  });

  it('reads the numbers of a source list, and only of a list', () => {
    expect(numberedPages(`Go early [2].\n\n**Sources**\n[1] PeruRail, https://perurail.com/a\n- [2] Wiki: <https://en.wikipedia.org/wiki/X>.`)).toEqual(
      new Map([[1, 'https://perurail.com/a'], [2, 'https://en.wikipedia.org/wiki/X']])
    );
    expect(numberedPages('## Sources\n1. [PeruRail](https://perurail.com/a)\n2. Wiki https://en.wikipedia.org/wiki/X')).toEqual(
      new Map([[1, 'https://perurail.com/a'], [2, 'https://en.wikipedia.org/wiki/X']])
    );
    expect(numberedPages('1. Open https://perurail.com/a\n2. Pay at https://perurail.com/b')).toEqual(new Map());
  });
});

describe('numberMarks', () => {
  it('reads one, several and a range, and leaves links and definitions alone', () => {
    const text = 'Go early [1], by bus [2, 4] or train [3-5]. See [6](https://a.example) and\n[7]: https://b.example';
    expect(numberMarks(text).map((m) => m.numbers)).toEqual([[1], [2, 4], [3, 4, 5]]);
    expect(numberMarks('a year [2024] and [x]')).toEqual([]);
  });
});

describe('settleCitations', () => {
  it('one entry per page: the first keeps its place, a later one fills in what was missing', () => {
    expect(
      settleCitations([
        { url: 'https://www.perurail.com/a', title: 'PeruRail' },
        { url: 'https://inkaterra.example/b' },
        { url: 'http://perurail.com/a/', title: 'Other title', snippet: 'Trains leave at 05:05.', readAt: '2026-12-01T10:00:00Z', publishedAt: '2026-11-03' }
      ])
    ).toEqual([
      { url: 'https://www.perurail.com/a', title: 'PeruRail', snippet: 'Trains leave at 05:05.', readAt: '2026-12-01T10:00:00Z', publishedAt: '2026-11-03' },
      { url: 'https://inkaterra.example/b' }
    ]);
  });

  it('takes the passage the answer used from a page that was read, and never sends the page', () => {
    const text = 'Welcome to our site about Peru and its many trains.\n## Tickets\nTickets for circuit 2 cost 152 soles for adults.';
    const [out] = settleCitations(
      [{ url: 'https://a.example/t', title: 'Tickets', snippet: 'Welcome to our site about Peru.', text }],
      'A ticket for [circuit 2 costs 152 soles](https://a.example/t).'
    );
    expect(out.snippet).toBe('Tickets for circuit 2 cost 152 soles for adults.');
    expect(out).not.toHaveProperty('text');
  });

  it('uses the sentence that carries the source’s number when the answer is numbered', () => {
    const text = 'The valley is green and the ruins are famous.\nThe last bus down leaves at 17:30 every day.';
    const [out] = settleCitations([{ url: 'https://a.example/t', text }], 'Take the last bus at 17:30 [1].\n\nSources\n[1] The ruins are famous https://a.example/t');
    expect(out.snippet).toContain('leaves at 17:30');
    expect(out.n).toBe(1);
  });

  it('says which source a number is only when that is certain', () => {
    const one = [{ url: 'https://a.example/1', n: 1 }, { url: 'https://a.example/2', n: 2 }];
    expect(settleCitations(one, 'Go early [2].')).toEqual([{ url: 'https://a.example/1' }, { url: 'https://a.example/2', n: 2 }]);
    expect(settleCitations(one, 'Go early.')).toEqual([{ url: 'https://a.example/1' }, { url: 'https://a.example/2' }]);
    // A second search counts from 1 again.
    const two = [...one, { url: 'https://b.example/1', n: 1 }];
    expect(settleCitations(two, 'Go early [2].').some((c) => c.n)).toBe(false);
    // The answer's own list settles it.
    expect(settleCitations(two, 'Go early [2].\n\n[2] Buses https://b.example/1').map((c) => c.n)).toEqual([undefined, undefined, 2]);
  });

  it('caps each source and the answer, and gives the words to the pages the answer links to first', () => {
    const long = (n: number) => `Page ${n} says ${'something quite long about the place '.repeat(30)}`;
    const many = Array.from({ length: 60 }, (_, n) => ({ url: `https://a.example/${n}`, snippet: long(n) }));
    const out = settleCitations(many, 'See [the last](https://a.example/59).');
    const size = out.reduce((sum, c) => sum + (c.snippet?.length ?? 0), 0);
    expect(out).toHaveLength(60);
    expect(size).toBeLessThanOrEqual(SNIPPETS_PER_ANSWER);
    expect(out[59].snippet!.length).toBeGreaterThan(SNIPPET_MAX_UNLINKED);
    expect(out[0].snippet!.length).toBeLessThanOrEqual(SNIPPET_MAX_UNLINKED);
    expect(out.some((c) => !c.snippet)).toBe(true);
  });

  it('a source without words stays a plain link', () => {
    expect(settleCitations([{ url: 'https://a.example/t', title: 'T' }], 'Anything')).toEqual([{ url: 'https://a.example/t', title: 'T' }]);
  });
});

describe('canonicalUrl', () => {
  it('is one address per page', () => {
    expect(canonicalUrl('http://WWW.Example.com/a/?utm_source=x#top')).toBe('https://example.com/a');
    expect(canonicalUrl('not a url')).toBe('not a url');
  });
});
