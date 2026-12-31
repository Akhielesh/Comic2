import { describe, expect, it } from 'vitest';
import { amountIn, askIn, clip, dateIn, dueWords, isBulk, mailLead, senderName, sortMail } from './needs';

const person = { name: 'Dana Petrov', email: 'dana@example.org' };
const at = '2026-12-28T09:00:00Z';

describe('sorting a mail by what it asks', () => {
  it('a question from a person wants an answer, and shows the question', () => {
    expect(sortMail({ from: person, subject: 'Thursday', snippet: 'Hi Sam, could we move the review to 14:30? The room is free then.', date: at })).toEqual({ need: 'answer', words: 'Could we move the review to 14:30?' });
    expect(sortMail({ from: person, subject: 'Draft', snippet: 'I left two notes. Please confirm the dates before Friday.' }).words).toBe('Please confirm the dates before Friday.');
    expect(sortMail({ from: person, subject: 'Abendessen', snippet: 'Kannst du am Samstag? Wir kochen.' })).toEqual({ need: 'answer', words: 'Kannst du am Samstag?' });
    expect(sortMail({ from: person, subject: 'موعد', snippet: 'هل يمكنك الحضور يوم الخميس؟' }).need).toBe('answer');
  });

  it('a newsletter that asks a question wants nothing', () => {
    expect(sortMail({ from: { name: 'Weekly', email: 'newsletter@example.org' }, subject: 'Did you know?', snippet: 'What would you cook?' }).need).toBe('read');
    expect(sortMail({ from: person, bulk: true, subject: 'Survey', snippet: 'How did we do?' }).need).toBe('read');
    expect(sortMail({ from: person, category: 'updates', snippet: 'Was this you?' }).need).toBe('read');
    expect(isBulk({ from: { email: 'newsdesk.anna@example.org' } })).toBe(false);
  });

  it('a bill shows its amount and its day, a receipt is only to read', () => {
    expect(sortMail({ from: { name: 'Northwind Power', email: 'billing@example.org' }, category: 'updates', subject: 'Your bill for December', snippet: 'Amount due: €48.20 by January 4. See the bill online.', date: at })).toEqual({
      need: 'pay', words: 'Amount due: €48.20 by January 4.', amount: '€48.20', due: '2027-01-04'
    });
    expect(sortMail({ from: person, subject: 'Rechnung', snippet: 'Rechnung über 1.248,50 €, zahlbar bis 20. Dezember. Danke.', date: at })).toEqual({ need: 'pay', words: 'Rechnung über 1.248,50 €, zahlbar bis 20. Dezember.', amount: '1.248,50 €', due: '2026-12-20' });
    expect(sortMail({ from: person, subject: 'Receipt', snippet: 'Payment received: $38.97 for invoice 12. Thank you.' }).need).toBe('read');
    expect(sortMail({ from: person, category: 'promotions', subject: 'Offer ends', snippet: 'Bill yourself $5 less.' }).need).toBe('read');
  });

  it('knows words that start with an accent', () => {
    expect(sortMail({ from: person, subject: 'Facture', snippet: 'Échéance le 15 février : 120 € à payer.', date: at })).toMatchObject({ need: 'pay', amount: '120 €', due: '2027-02-15' });
  });

  it('a question of the person that nobody answered waits for others', () => {
    expect(sortMail({ from: person, lastFromMe: true, subject: 'Re: Quote', snippet: 'Can you send the new quote?' }).need).toBe('wait');
    expect(sortMail({ from: person, lastFromMe: true, subject: 'Re: Quote', snippet: 'Thank you, that works.' }).need).toBe('read');
  });
});

describe('the parts', () => {
  it('finds a question, an amount and a day', () => {
    expect(askIn('The build is 2.4 now. All good.')).toBeNull();
    expect(amountIn('Total 1.250,00 € net')).toBe('1.250,00 €');
    expect(amountIn('about 30 people')).toBeNull();
    expect(dateIn('zahlbar bis 4. Januar', at)).toBe('2027-01-04');
    expect(dateIn('échéance le 15 février 2027', at)).toBe('2027-02-15');
    expect(dateIn('due Dec 20', at)).toBe('2026-12-20');
    expect(dateIn('due 03/04', at)).toBeNull();
    expect(dateIn('February 30', at)).toBeNull();
  });
  it('says days as a person would', () => {
    expect(dueWords('2027-01-04', '2026-12-31')).toBe('due in 4 days');
    expect(dueWords('2026-12-31', '2026-12-31')).toBe('due today');
    expect(dueWords('2026-12-29', '2026-12-31')).toBe('was due 2 days ago');
  });
  it('names people and cuts at words', () => {
    expect(senderName({ name: '"Petrov, Dana"', email: 'd@example.org' })).toBe('Petrov, Dana');
    expect(senderName({ name: 'x@example.org', email: 'x@example.org' })).toBe('x');
    expect(senderName(null)).toBe('Unknown sender');
    expect(clip('one two three four', 12)).toBe('one two…');
  });
});

describe('the lead', () => {
  const of = (...names: string[]) => names.map((name) => ({ need: 'answer' as const, name }));
  it('names who waits', () => {
    expect(mailLead(of('Dana'), 'inbox')).toBe('Dana is waiting for your answer.');
    expect(mailLead(of('Dana', 'Dana', 'Lee'), 'inbox')).toBe('Dana and Lee are waiting for your answer.');
    expect(mailLead(of('Dana', 'Lee', 'Mo', 'Ann'), 'inbox')).toBe('Dana, Lee and 2 others are waiting for your answer.');
  });
  it('says when there is nothing to do', () => {
    expect(mailLead([], 'unread')).toBe('No unread mail.');
    expect(mailLead([{ need: 'read', name: 'A' }], 'inbox')).toBe('Nobody asks you for anything.');
    expect(mailLead([{ need: 'pay', name: 'A' }], 'inbox')).toBe('Nobody asks for an answer. One bill is waiting.');
  });
});
