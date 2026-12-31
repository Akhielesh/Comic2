import { describe, expect, it } from 'vitest';
import { isLearned, isPolitics, speaksOfItself, voiceOf } from './bodies';

describe('whose voice a site is', () => {
  it('takes one government for one voice, and a state, a town, a court or another country for others', () => {
    expect([voiceOf('cdc.gov'), voiceOf('www.nih.gov'), voiceOf('ncbi.nlm.nih.gov'), voiceOf('navy.mil')]).toEqual(['gov:us', 'gov:us', 'gov:us', 'gov:us']);
    expect([voiceOf('dph.ca.gov'), voiceOf('azsos.gov'), voiceOf('michigan.gov')]).toEqual(['gov:us-ca', 'gov:us-az', 'gov:us-michigan']);
    expect(voiceOf('smithcounty.gov')).toBe('smithcounty.gov');
    expect(voiceOf('supremecourt.gov')).toBe('supremecourt.gov');
    expect([voiceOf('ons.gov.uk'), voiceOf('england.nhs.uk')]).toEqual(['gov:uk', 'gov:uk']);
    expect([voiceOf('health.gov.au'), voiceOf('health.nsw.gov.au')]).toEqual(['gov:au', 'gov:au-nsw']);
    expect(voiceOf('mofa.go.jp')).toBe('gov:jp');
  });
  it('takes the parts of one site for one voice, and the writers of a shared one for many', () => {
    expect([voiceOf('edition.cnn.com'), voiceOf('cnn.com')]).toEqual(['cnn.com', 'cnn.com']);
    expect([voiceOf('bbc.co.uk'), voiceOf('news.bbc.com')]).toEqual(['bbc.com', 'bbc.com']);
    expect([voiceOf('iarc.who.int'), voiceOf('who.int')]).toEqual(['who.int', 'who.int']);
    expect(voiceOf('one.substack.com')).not.toBe(voiceOf('two.substack.com'));
  });
});

describe('a body on its own conduct', () => {
  it('is a party to the question', () => {
    expect(speaksOfItself('justice.gov', 'The government hid the report on the flood', 'event')).toBe(true);
    expect(speaksOfItself('cdc.gov', 'The CDC changed its numbers', 'other')).toBe(true);
    expect(speaksOfItself('mofa.gov.cn', 'China built camps in the west of the country', 'event')).toBe(true);
    expect(speaksOfItself('gov.uk', 'British soldiers fired on the crowd', 'event')).toBe(true);
    expect(speaksOfItself('who.int', 'The World Health Organization ordered the lockdowns', 'event')).toBe(true);
  });
  it('is not one on anything else', () => {
    expect(speaksOfItself('health.gov', 'Coffee is bad for the health of children', 'science')).toBe(false);
    expect(speaksOfItself('cdc.gov', 'American children drink more coffee than others', 'science')).toBe(false);
    expect(speaksOfItself('bls.gov', 'Prices in America rose in May', 'event')).toBe(false);
    expect(speaksOfItself('unhcr.org', 'China built camps in the west of the country', 'event')).toBe(false);
    expect(speaksOfItself('gov.uk', 'China built camps in the west of the country', 'event')).toBe(false);
  });
  it('knows a politician\u2019s page and a teaching one by their address', () => {
    expect([isPolitics('smith.house.gov'), isPolitics('www.smith.senate.gov'), isPolitics('clerk.house.gov'), isPolitics('house.gov'), isPolitics('nih.gov')]).toEqual([true, true, false, false, false]);
    expect([isLearned('medicine.example.edu'), isLearned('example.ac.uk'), isLearned('cancer.org'), isLearned('education.example.com')]).toEqual([true, true, true, false]);
  });
});
