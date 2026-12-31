// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { leadIn, ruleIn, validityIn } from './leads.js';

describe('leadIn', () => {
  it.each([
    ['Apply at least 4 weeks before you travel.', { n: 4, unit: 'week' }],
    ['Book 2-3 weeks in advance.', { n: 3, unit: 'week' }],
    ['Tickets sell out: book two to three months ahead', { n: 3, unit: 'month' }],
    ['You should apply for an ETA at least 72 hours before departure.', { n: 3, unit: 'day' }],
    ['The yellow fever vaccine must be given 10 days before travel.', { n: 10, unit: 'day' }],
    ['See a clinic a month before the trip, and buy tablets 2 days before you leave.', { n: 1, unit: 'month' }],
    ['Visit your doctor at least 8 weeks before your trip', { n: 8, unit: 'week' }]
  ])('%s', (text, lead) => {
    expect(leadIn(text)).toEqual(lead);
  });
  it.each([
    'Complete the arrival card within 3 days before arrival.', 'You can register up to 30 days before you travel.', 'Queues are long by late morning', 'Arrive 2 hours before the flight',
    'Your passport must be issued less than 10 years before the date you enter.', 'Stay 90 days', 'A test taken no more than 2 days before travel', 'The museum was closed for three weeks'
  ])('nothing for "%s"', (text) => {
    expect(leadIn(text)).toBeNull();
  });
});

describe('validityIn', () => {
  it.each([
    ['Your passport must be valid for at least 6 months after the date you arrive.', { months: 6, from: 'arrival' }],
    ['Passports must be valid for six months from the date of entry.', { months: 6, from: 'arrival' }],
    ['Your passport must have an expiry date at least 3 months after the day you plan to leave the Schengen area.', { months: 3, from: 'departure' }],
    ['For a passport from the United States: Passports must have at least six (6) months of validity beyond the period of stay.', { months: 6, from: 'departure' }],
    ['Your passport must have an expiry date at least 90 days after you leave.', { months: 3, from: 'departure' }],
    ['Passports must be valid for the duration of your stay.', { months: 0, from: 'departure' }],
    ['Passport must be valid for at least 6 months at the time of entry', { months: 6, from: 'arrival' }]
  ])('%s', (text, rule) => {
    expect(validityIn(text)).toEqual(rule);
  });
  it.each([
    'Passports need six months validity.', 'Citizens do not need a visa for stays of up to 90 days.', 'Your visa is valid for 6 months from arrival.', 'Your passport needs one blank page.', 'Your passport must be valid.'
  ])('nothing for "%s"', (text) => {
    expect(validityIn(text)).toBeNull();
  });
});

it('a rule stands only on the notes it belongs to', () => {
  expect(ruleIn('advice', 'Leave three days before the election.')).toEqual({});
  expect(ruleIn('health', 'Passports valid for 6 months from entry. See a doctor 6 weeks before you go.')).toEqual({ lead: { n: 6, unit: 'week' } });
});
