// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { exactLikeLiteral, likeLiteral, orFilterLikeLiteral } from './likePattern.js';

describe('likeLiteral', () => {
  it('keeps ordinary text, emails included, as it is', () => {
    expect(likeLiteral('reader.one+comics@example.com')).toBe('reader.one+comics@example.com');
  });

  it('escapes the ILIKE wildcards and the escape character so they match only themselves', () => {
    expect(likeLiteral('john_doe')).toBe('john\\_doe');
    expect(likeLiteral('50%')).toBe('50\\%');
    expect(likeLiteral('a\\b')).toBe('a\\\\b');
  });

  it('drops the PostgREST star, which has no escape', () => {
    expect(likeLiteral('*@example.com')).toBe('@example.com');
    expect(likeLiteral('***')).toBe('');
  });
});

describe('exactLikeLiteral', () => {
  it('escapes an address like likeLiteral when it holds no star', () => {
    expect(exactLikeLiteral('first_last@example.com')).toBe('first\\_last@example.com');
    expect(exactLikeLiteral('reader.one+comics@example.com')).toBe('reader.one+comics@example.com');
  });

  it('matches nothing for text holding a star, instead of a shorter address', () => {
    expect(exactLikeLiteral('a*b@example.com')).toBeNull();
    expect(exactLikeLiteral('*')).toBeNull();
  });
});

describe('orFilterLikeLiteral', () => {
  it('drops the characters that separate or group filters in an or() string', () => {
    expect(orFilterLikeLiteral('ann,id.eq.1')).toBe('annid.eq.1');
    expect(orFilterLikeLiteral('a(b)"c"')).toBe('abc');
  });

  it('still escapes wildcards and drops stars', () => {
    expect(orFilterLikeLiteral('team_*lead%')).toBe('team\\_lead\\%');
  });
});
