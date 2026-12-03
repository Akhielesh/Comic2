import { describe, expect, it } from 'vitest';
import { isPublicComicPath, legacyShareHref, parsePublicComicPath, readerStartFromSearch } from './publicComicRoute';

const SLUG = 'AbCdEfGhIjKlMnOpQ';

describe('parsePublicComicPath', () => {
  it('reads the slug, the title tail and the embed route', () => {
    expect(parsePublicComicPath(`/c/${SLUG}`)).toEqual({ slug: SLUG, embed: false });
    expect(parsePublicComicPath(`/c/${SLUG}/`)).toEqual({ slug: SLUG, embed: false });
    expect(parsePublicComicPath(`/c/${SLUG}/the-saffron-thief`)).toEqual({ slug: SLUG, embed: false });
    expect(parsePublicComicPath(`/c/${SLUG}/embed`)).toEqual({ slug: SLUG, embed: true });
  });

  it('turns a malformed /c/ path into the same dead link (empty slug), never another view', () => {
    expect(parsePublicComicPath('/c/short')).toEqual({ slug: '', embed: false });
    expect(parsePublicComicPath(`/c/${SLUG}x`)).toEqual({ slug: '', embed: false });
    expect(parsePublicComicPath(`/c/${SLUG}/Bad Tail`)).toEqual({ slug: '', embed: false });
    expect(parsePublicComicPath(`/c/${SLUG}/a/b`)).toEqual({ slug: '', embed: false });
    expect(parsePublicComicPath('/c/<script>')).toEqual({ slug: '', embed: false });
    expect(parsePublicComicPath('/c')).toEqual({ slug: '', embed: false });
  });

  it('ignores every other path', () => {
    expect(parsePublicComicPath('/')).toBeNull();
    expect(parsePublicComicPath('/comics')).toBeNull();
    expect(parsePublicComicPath('/share/abc')).toBeNull();
    expect(parsePublicComicPath(undefined)).toBeNull();
    expect(isPublicComicPath('/cart')).toBe(false);
    expect(isPublicComicPath(`/c/${SLUG}`)).toBe(true);
  });
});

describe('readerStartFromSearch', () => {
  it('reads and clamps the page, including when an old link specifies Guided View', () => {
    expect(readerStartFromSearch('?p=3')).toEqual({ page: 3 });
    expect(readerStartFromSearch('?p=0')).toEqual({ page: 0 });
    expect(readerStartFromSearch('?p=9999')).toEqual({ page: 500 });
    expect(readerStartFromSearch('?p=2&guided=1&panel=4')).toEqual({ page: 2 });
    expect(readerStartFromSearch('?panel=4')).toEqual({});
  });

  it('ignores junk', () => {
    expect(readerStartFromSearch('?p=-1&guided=yes&panel=0')).toEqual({});
    expect(readerStartFromSearch('?p=1e3')).toEqual({});
    expect(readerStartFromSearch('')).toEqual({});
    expect(readerStartFromSearch(null)).toEqual({});
  });
});

// fx-readerchrome: a legacy /?view=read&id= link to a public comic moves to its full /c/<slug> reader.
describe('legacyShareHref', () => {
  const pub = { slug: SLUG, visibility: 'public' as const };
  it('moves to /c/<slug>, keeping the page (the cover too) and the edition, and nothing else', () => {
    expect(legacyShareHref(pub, '?view=read&id=1234')).toBe(`/c/${SLUG}`);
    expect(legacyShareHref(pub, '?view=read&id=1234&p=3&lang=hi')).toBe(`/c/${SLUG}?p=3&lang=hi`);
    expect(legacyShareHref(pub, '?view=read&id=1234&p=0')).toBe(`/c/${SLUG}?p=0`);
    expect(legacyShareHref(pub, '?view=read&id=1234&lang=zh-Hans&board=1&token=x')).toBe(`/c/${SLUG}?lang=zh-Hans`);
    expect(legacyShareHref(pub, '?p=abc&lang=<script>')).toBe(`/c/${SLUG}`);
    expect(legacyShareHref(pub, undefined)).toBe(`/c/${SLUG}`);
  });

  it('only for a live public publication with a well-formed slug', () => {
    expect(legacyShareHref({ slug: SLUG, visibility: 'unlisted' }, '?p=2')).toBeNull();
    expect(legacyShareHref({ slug: 'short', visibility: 'public' }, '?p=2')).toBeNull();
    expect(legacyShareHref({ slug: '../../evil', visibility: 'public' }, '')).toBeNull();
    expect(legacyShareHref(null, '?p=2')).toBeNull();
    expect(legacyShareHref(undefined, '?p=2')).toBeNull();
  });
});
