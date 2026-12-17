// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { comicsHandoffPathFor, parseComicsHandoffPath } from './comicsHandoff';

const PROJECT = '0f8e1a2b-3c4d-4e5f-8a9b-0c1d2e3f4a5b';

describe('comicsHandoffPathFor: where the Studio says it is', () => {
  it('names the Studio page on the handoff list, exactly as the backend accepts it', () => {
    const cases: Array<[string, string, string]> = [
      ['/', '', '/'],
      ['/', '?view=dashboard', '/?view=dashboard'],
      ['/', '?view=gallery&sample=abc', '/?view=gallery'],
      ['/', '?view=settings&tab=security', '/?view=settings'],
      ['/', `?view=studio&id=${PROJECT}`, `/?view=studio&id=${PROJECT}`],
      ['/', `?view=comicstudio&id=${PROJECT}`, `/?view=studio&id=${PROJECT}`],
      ['/', `?id=${PROJECT}&view=studio`, `/?view=studio&id=${PROJECT}`]
    ];
    for (const [pathname, search, want] of cases) {
      const got = comicsHandoffPathFor({ pathname, search });
      expect(got, `${pathname}${search}`).toBe(want);
      expect(parseComicsHandoffPath(got)).toBe(want);
    }
  });

  it('falls back to the home page for anything else (the sign-in page, another product, a reader, a bad id)', () => {
    for (const [pathname, search] of [
      ['/', '?view=auth&mode=signin'],
      ['/', '?view=chat'],
      ['/', '?view=studio'],
      ['/', '?view=studio&id=not-a-project'],
      ['/c/Ab3dEf6hIj9kLm2nP', ''],
      ['/auth/callback', '?token_hash=x&type=magiclink'],
      ['/share/abc', ''],
      ['/models', '']
    ]) {
      expect(comicsHandoffPathFor({ pathname, search }), `${pathname}${search}`).toBe('/');
    }
  });
});
