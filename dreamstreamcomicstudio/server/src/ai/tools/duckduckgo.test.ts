import { describe, it, expect } from 'vitest';
import { parseDdgHtml, toImageResult } from './duckduckgo.js';

// A trimmed but representative DuckDuckGo HTML results fragment.
const SAMPLE = `
<div class="result results_links">
  <div class="result__body">
    <a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fone&amp;rut=abc">First &amp; Best Result</a>
    <a class="result__snippet" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fone">This is the <b>first</b> snippet.</a>
  </div>
</div>
<div class="result results_links">
  <div class="result__body">
    <a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.org%2Ftwo&amp;rut=def">Second Result</a>
    <a class="result__snippet" href="x">Second snippet text.</a>
  </div>
</div>
`;

describe('parseDdgHtml', () => {
  it('extracts titles, decoded URLs and snippets', () => {
    const results = parseDdgHtml(SAMPLE);
    expect(results).toHaveLength(2);
    expect(results[0]).toEqual({
      title: 'First & Best Result',
      url: 'https://example.com/one',
      snippet: 'This is the first snippet.'
    });
    expect(results[1].url).toBe('https://example.org/two');
    expect(results[1].title).toBe('Second Result');
  });

  it('respects the result limit', () => {
    expect(parseDdgHtml(SAMPLE, 1)).toHaveLength(1);
  });

  it('returns an empty array for non-result HTML', () => {
    expect(parseDdgHtml('<html><body>no results</body></html>')).toEqual([]);
  });
});

describe('toImageResult', () => {
  it('keeps the size, the small copy and the page of a found picture', () => {
    expect(toImageResult({ image: 'https://cdn.example.com/a.jpg', thumbnail: 'https://tse.example.com/a', title: 'A <b>red</b> fox &amp; cub', url: 'https://www.example.com/fox', width: 1600, height: '1067' })).toEqual({
      url: 'https://cdn.example.com/a.jpg',
      thumbnail: 'https://tse.example.com/a',
      title: 'A red fox & cub',
      source: 'https://www.example.com/fox',
      pageUrl: 'https://www.example.com/fox',
      width: 1600,
      height: 1067
    });
  });

  it('leaves out a size it cannot trust, and drops a row without a picture', () => {
    const odd = toImageResult({ image: 'https://cdn.example.com/a.jpg', width: 0, height: 400, url: 'javascript:alert(1)' });
    expect(odd).toMatchObject({ url: 'https://cdn.example.com/a.jpg', source: undefined, pageUrl: undefined });
    expect(odd).not.toHaveProperty('width');
    expect(odd).not.toHaveProperty('height');
    expect(toImageResult({ image: 'data:text/html,x' })).toBeNull();
    expect(toImageResult(null)).toBeNull();
  });
});
