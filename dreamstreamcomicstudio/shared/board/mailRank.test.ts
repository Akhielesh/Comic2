// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { rankMail, type RankableMail } from './mailRank';

const now = new Date('2026-12-28T12:00:00Z');
const mail = (id: string, o: Partial<RankableMail> & { by?: string; h?: number } = {}): RankableMail => ({
  id, threadId: o.threadId ?? id, subject: o.subject ?? '', snippet: o.snippet ?? '', unread: o.unread ?? true, starred: o.starred, important: o.important,
  from: { name: o.by ?? 'Sam Lee', email: `${(o.by ?? 'sam lee').toLowerCase().replace(/\s/g, '.')}@example.com` }, date: new Date(now.getTime() - (o.h ?? 2) * 3_600_000).toISOString()
});

describe('rankMail', () => {
  it('puts people who ask and things with a deadline above newsletters, and says why', () => {
    const r = rankMail([
      mail('news', { by: 'newsletter', subject: 'Last chance: 40% off, sale ends tonight', snippet: 'Unsubscribe' }),
      mail('ask', { subject: 'Draft', snippet: 'Could you review this by Friday?' }),
      mail('bill', { by: 'no-reply', subject: 'Payment failed for your plan' }),
      mail('hello', { by: 'Jo Park', subject: 'Photos', snippet: 'Here they are' })
    ], { now });
    expect(r.map((x) => x.mail.id)).toEqual(['ask', 'bill', 'hello']);
    expect(r.map((x) => x.reason)).toEqual(['Has a deadline', 'A bill or a payment', 'From a person']);
  });

  it('shows a conversation once, by its newest message, and not when the reader wrote last', () => {
    const me = ['me@example.com'];
    const thread = [mail('a1', { threadId: 't', subject: 'Lunch?', h: 5 }), { ...mail('a2', { threadId: 't', subject: 'Re: Lunch?', h: 1 }), from: { name: 'Me', email: 'me@example.com' } }];
    expect(rankMail(thread, { now, me })).toEqual([]);
    expect(rankMail([thread[0], mail('a3', { threadId: 't', subject: 'Re: Lunch?', h: 0 })], { now, me }).map((x) => x.mail.id)).toEqual(['a3']);
  });

  it('leaves out snoozed mail until its time, hidden mail, and old sign-in codes', () => {
    const list = [mail('s', { subject: 'Question?' }), mail('h', { by: 'Jo Park', subject: 'Question?' }), mail('c', { by: 'no-reply', subject: 'Your verification code is 123', h: 3 })];
    expect(rankMail(list, { now, snoozed: [{ id: 's', until: '2026-12-29T09:00:00Z' }], hidden: new Set(['h']) })).toEqual([]);
    expect(rankMail(list, { now, snoozed: [{ id: 's', until: '2026-12-28T09:00:00Z' }] }).map((x) => x.mail.id).sort()).toEqual(['h', 's']);
  });

  it('copes with missing fields', () => {
    expect(rankMail([{ id: 'x' }, { id: 'y', date: 'nonsense', from: null, unread: true }], { now })).toEqual([]);
  });
});
