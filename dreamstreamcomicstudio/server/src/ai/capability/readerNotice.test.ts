// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { CapabilityNotice } from '../../../../apiTypes.js';
import { readerNotice, readerNotices } from './readerNotice.js';

const notice = (message: string, fix?: string): CapabilityNotice => ({ tool: 'x', level: 'info', message, ...(fix ? { fix } : {}) });

describe('a notice as the person reads it', () => {
  it('keeps what happened and drops the line for whoever runs the app', () => {
    expect(readerNotice(notice('No Finnhub key is set, so prices come from a delayed source.', 'Set FINNHUB_API_KEY on the server.'))).toEqual(notice('Prices come from a delayed source.'));
  });

  it('names no setting and never says "not configured"', () => {
    for (const message of ['SERPER_API_KEY is missing', 'Image search is not configured', 'Set YOUTUBE_API_KEY to turn this on']) {
      const out = readerNotice(notice(message)).message;
      expect(out).not.toMatch(/[A-Z]+_[A-Z]+|configured/);
      expect(out).toMatch(/not set up here yet/);
    }
  });

  it('keeps a fix the person can carry out, and any plain notice as it is', () => {
    const theirs = notice('Your Google Calendar connection has run out.', 'Reconnect it under Connectors.');
    expect(readerNotice(theirs)).toEqual(theirs);
    expect(readerNotice(notice('The NASDAQ page did not load.')).message).toBe('The NASDAQ page did not load.');
  });

  it('says each line once', () => {
    expect(readerNotices([notice('AAA_KEY missing'), notice('BBB_KEY missing'), notice('Other')])?.map((n) => n.message)).toEqual([expect.stringMatching(/not set up/), 'Other']);
    expect(readerNotices(undefined)).toBeUndefined();
  });
});
