import { afterEach, describe, expect, it } from 'vitest';
import { forgetPlaces, keepPlace, keptPlace, scrollRootOf } from './scrollMemory';

afterEach(() => {
  forgetPlaces();
  document.body.innerHTML = '';
});

describe('the place a list was left at', () => {
  it('is kept per key until it is forgotten', () => {
    keepPlace('a', { top: 700, view: { search: 'harbour' } });
    expect(keptPlace('a')).toEqual({ top: 700, view: { search: 'harbour' } });
    expect(keptPlace('b')).toBeUndefined();
    forgetPlaces();
    expect(keptPlace('a')).toBeUndefined();
  });

  it('is measured on the box that scrolls, or the page when none does', () => {
    document.body.innerHTML = '<main style="overflow-y:auto"><div><p id="in">a</p></div></main><div><p id="out">b</p></div>';
    expect(scrollRootOf(document.getElementById('in')!)).toBe(document.querySelector('main'));
    expect(scrollRootOf(document.getElementById('out')!)).toBe(document.scrollingElement ?? document.documentElement);
  });
});
