// What a source is called and dated, and which sentence a mark follows.
import { describe, expect, it } from 'vitest';
import { canReadHere, checkedWords, claimAround, isBareUrl, publishedWords, readableUrl, siteOf, tileLetter } from './sourceText';

const claim = (html: string): string => {
  document.body.innerHTML = html;
  return claimAround(document.querySelector('[data-here]'));
};

describe('names', () => {
  it('uses the given name, the name people know, else the address', () => {
    expect(siteOf({ url: 'https://news.google.com/x', site: 'andina.pe' })).toBe('andina.pe');
    expect(siteOf({ url: 'https://en.wikipedia.org/wiki/Cusco' })).toBe('Wikipedia');
    expect(siteOf({ url: 'https://www.PeruRail.com/a' })).toBe('perurail.com');
    expect(siteOf({ url: 'nonsense' })).toBe('Source');
    expect([tileLetter('perurail.com'), tileLetter('The Guardian'), tileLetter('东方')]).toEqual(['P', 'G', '东']);
  });

  it('says an address the way a person would', () => {
    expect(readableUrl('https://www.perurail.com/trains/the-voyager?ref=x')).toEqual({ site: 'perurail.com', page: 'the voyager' });
    expect(readableUrl('https://a.example/p/8f3a9c0d1e2f4a5b')).toEqual({ site: 'a.example', page: '' });
    expect(readableUrl('https://a.example/item/123456').page).toBe('');
    expect(readableUrl('https://a.example/index.html').page).toBe('');
    expect(readableUrl(`https://a.example/${'very-'.repeat(30)}long`).page.length).toBeLessThanOrEqual(48);
  });

  it('knows when a link only repeats its address', () => {
    expect(isBareUrl('https://www.a.example/b/', 'https://a.example/b')).toBe(true);
    expect(isBareUrl('www.a.example/b', 'http://www.a.example/b')).toBe(true);
    expect(isBareUrl('The timetable', 'https://a.example/b')).toBe(false);
    expect(isBareUrl('a.example', 'https://a.example/deep/page')).toBe(false);
  });
});

describe('dates', () => {
  const now = new Date(2026, 11, 30, 15, 0);
  it('says today, the day, and the year only when it is another', () => {
    expect(publishedWords('2026-12-30', now)).toBe('Published today');
    expect(publishedWords('2026-11-03', now)).toMatch(/^Published .*3/);
    expect(publishedWords('2026-11-03', now)).not.toContain('2026');
    expect(publishedWords('2024-11-03', now)).toContain('2024');
    expect(checkedWords(new Date(2026, 11, 30, 14, 5).toISOString(), now)).toMatch(/^Checked today at .*05/);
    expect(checkedWords(new Date(2026, 11, 3, 14, 5).toISOString(), now)).toMatch(/^Checked .*3/);
    expect([publishedWords(undefined), checkedWords('soon')]).toEqual(['', '']);
  });
});

describe('claimAround', () => {
  it('the sentence a link stands in', () => {
    expect(claim('<p>The site opens at 6. The train takes <a data-here>1 h 30</a> from Ollanta. Go early.</p>')).toBe('The train takes 1 h 30 from Ollanta.');
  });

  it('a mark after a full stop belongs to the sentence that ended', () => {
    expect(claim('<p>Go early. The train takes 1 h 30. <a data-here data-source-mark>perurail.com</a></p>')).toBe('The train takes 1 h 30.');
    expect(claim('<p>The train takes 1 h 30.<a data-here data-source-mark>1</a> Go early.</p>')).toBe('The train takes 1 h 30.');
  });

  it('other marks and hidden words are not part of it', () => {
    expect(claim('<p>Tickets cost 152 soles <a data-source-mark>gob.pe</a><span class="sr-only">(opens)</span> each <a data-here data-source-mark>x</a></p>')).toMatch(/^Tickets cost 152 soles +each$/);
  });

  it('a mark alone beside a figure reads the row it is in', () => {
    expect(claim('<table><tbody><tr><th>Entrance fee</th><td>152 soles</td><td><a data-here data-source-mark>x</a></td></tr></tbody></table>')).toBe('Entrance fee 152 soles');
    expect(claim('<div><div>Entrance fee for adults</div><div><span><a data-here data-source-mark>x</a></span></div></div>')).toBe('Entrance fee for adults');
  });

  it('a card can say what the fact is', () => {
    expect(claim('<p>Other words. <span data-fact>Opens 6 am daily <a data-here data-source-mark>x</a></span></p>')).toBe('Opens 6 am daily');
    expect(claimAround(null)).toBe('');
  });
});

describe('canReadHere', () => {
  it('a page with words or a file the reader opens, not a video or a map', () => {
    for (const url of ['https://andina.pe/a', 'https://a.example/x.pdf']) expect(canReadHere(url), url).toBe(true);
    for (const url of ['https://www.youtube.com/watch?v=x', 'https://www.google.com/maps/place/x', 'mailto:a@b.example']) expect(canReadHere(url), url).toBe(false);
  });
});
