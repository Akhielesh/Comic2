import { describe, expect, it } from 'vitest';
import {
  DELETION_GRACE_DAYS,
  deletionCopy,
  deletionDateLabel,
  isDeletionConfirmed,
  keepAccountCopy,
  parseDeletionStatus,
  purgeAfterFor,
  welcomeBackCopy
} from './accountDeletion';

describe('account deletion, shared', () => {
  it('accepts the typed word however it is cased or spaced, and nothing else', () => {
    expect(isDeletionConfirmed('DELETE')).toBe(true);
    expect(isDeletionConfirmed('  delete ')).toBe(true);
    expect(isDeletionConfirmed('Delete')).toBe(true);
    expect(isDeletionConfirmed('DELET')).toBe(false);
    expect(isDeletionConfirmed('DELETE ME')).toBe(false);
    expect(isDeletionConfirmed(undefined)).toBe(false);
    expect(isDeletionConfirmed(true)).toBe(false);
  });

  it('accepts the word typed in full width (a Japanese, Chinese or Korean keyboard), still nothing else', () => {
    expect(isDeletionConfirmed('ＤＥＬＥＴＥ')).toBe(true);
    expect(isDeletionConfirmed('ｄｅｌｅｔｅ')).toBe(true);
    expect(isDeletionConfirmed('\u3000ＤＥＬＥＴＥ\u3000')).toBe(true);
    expect(isDeletionConfirmed('ＤＥＬＥＴ')).toBe(false);
    expect(isDeletionConfirmed('削除')).toBe(false);
  });

  it('names the UTC day, the same everywhere', () => {
    expect(deletionDateLabel('2027-01-09T23:30:00.000Z')).toBe('January 9, 2027');
    expect(deletionDateLabel('2027-01-10T00:30:00.000Z')).toBe('January 10, 2027');
    expect(deletionDateLabel('nope')).toBe('in 30 days');
  });

  it('counts the grace from the request', () => {
    const at = Date.parse('2026-12-10T12:00:00.000Z');
    expect(purgeAfterFor(at)).toBe('2027-01-09T12:00:00.000Z');
    expect(purgeAfterFor(at + 3_600_000)).toBe('2027-01-09T13:00:00.000Z');
    expect(DELETION_GRACE_DAYS).toBe(30);
  });

  it('never comes due while the day before the named day is still going on somewhere', () => {
    // Asked at 9 pm on December 10 in Los Angeles (05:00 UTC the next day), and told January 10.
    const due = purgeAfterFor(Date.parse('2026-12-11T05:00:00.000Z'));
    expect(due).toBe('2027-01-10T12:00:00.000Z');
    expect(deletionDateLabel(due)).toBe('January 10, 2027');
    expect(new Date(due).toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles' })).toBe('1/10/2027');
    expect(new Date(due).toLocaleDateString('en-US', { timeZone: 'Pacific/Honolulu' })).toBe('1/10/2027');
  });

  it('reads a status defensively', () => {
    expect(parseDeletionStatus(null)).toBeNull();
    expect(parseDeletionStatus({ state: 'scheduled' })).toBeNull();
    expect(parseDeletionStatus({ available: false, state: 'none' })).toEqual({ available: false, state: 'none' });
    expect(parseDeletionStatus({ available: true, state: 'scheduled', purgeAfter: '2027-01-09T12:00:00.000Z', requestedAt: '2026-12-10T12:00:00.000Z' }))
      .toEqual({ available: true, state: 'scheduled', purgeAfter: '2027-01-09T12:00:00.000Z', requestedAt: '2026-12-10T12:00:00.000Z' });
    // A pending state with no date is not trusted (no gate with "deleted on undefined").
    expect(parseDeletionStatus({ available: true, state: 'scheduled' })).toEqual({ available: true, state: 'none' });
    expect(parseDeletionStatus({ available: true, state: 'odd' })?.state).toBe('none');
    expect(parseDeletionStatus({ available: true, state: 'none', details: { paidPlan: 'yes', nurseries: 2.7 } })?.details)
      .toEqual({ paidPlan: false, nurseries: 2, classicPublic: 0 });
    expect(parseDeletionStatus({ available: true, state: 'none', details: { paidPlan: true, nurseries: 0, classicPublic: 3 } })?.details)
      .toEqual({ paidPlan: true, nurseries: 0, classicPublic: 3 });
    // The classic comics a request made private ride on a scheduled status only; the plan note on Keep's answer only.
    expect(parseDeletionStatus({ available: true, state: 'scheduled', purgeAfter: '2027-01-09T12:00:00.000Z', keptPrivate: 2 })?.keptPrivate).toBe(2);
    expect(parseDeletionStatus({ available: true, state: 'none', keptPrivate: 2 })?.keptPrivate).toBeUndefined();
    expect(parseDeletionStatus({ available: true, state: 'none', planEnded: true })?.planEnded).toBe(true);
    expect(parseDeletionStatus({ available: true, state: 'none', planEnded: 'yes' })?.planEnded).toBeUndefined();
    expect(parseDeletionStatus({ available: true, state: 'none', planEnding: true })?.planEnding).toBe(true);
    expect(parseDeletionStatus({ available: true, state: 'scheduled', purgeAfter: '2027-01-09T12:00:00.000Z', planEnding: true })?.planEnding).toBeUndefined();
  });

  it('tells adults and young creators the same truths, without money', () => {
    const details = { paidPlan: true, nurseries: 1, classicPublic: 0 };
    const adult = deletionCopy({ young: false, purgeDate: 'January 9, 2027', details });
    const young = deletionCopy({ young: true, purgeDate: 'January 9, 2027', details });
    for (const copy of [adult, young]) {
      const all = [copy.title, copy.askFirst, copy.goesLead, ...copy.goes, ...copy.also, copy.kept, copy.atOnce, copy.grace].join(' ');
      expect(all).not.toMatch(/\$|¢|cents?\b|dollars?/i);
      expect(copy.grace).toContain('January 9, 2027');
      expect(copy.goes.join(' ')).toMatch(/comics/);
      expect(copy.goes.join(' ')).toMatch(/allowance/);
      expect(copy.also).toHaveLength(2);
      expect(copy.kept).toMatch(/law/);
      expect(copy.confirmLabel).toContain('DELETE');
    }
    expect(young.askFirst).toMatch(/grown-up/);
    expect(adult.askFirst).toBeUndefined();
    expect(deletionCopy({ young: false, purgeDate: 'x' }).also).toEqual([]);
    expect(deletionCopy({ young: false, purgeDate: 'x', details: { paidPlan: false, nurseries: 3, classicPublic: 0 } }).also[0]).toMatch(/3 Stream Studio nurseries/);
  });

  it('says what is kept exactly as the purge keeps it', () => {
    const adult = deletionCopy({ young: false, purgeDate: 'x' });
    expect(adult.kept).toBe('We keep only what the law or payments require: receipts held by our payment processor, safety records that no longer name you, and your address if you unsubscribed from our emails, so we never write to it again. None of it holds your comics or anything you wrote.');
    expect(adult.kept).not.toMatch(/records of safety reports/);
  });

  it('says first that classic comics stay private even if the account is kept', () => {
    const one = { paidPlan: false, nurseries: 0, classicPublic: 1 };
    const two = { paidPlan: false, nurseries: 0, classicPublic: 2 };
    expect(deletionCopy({ young: false, purgeDate: 'x', details: one }).also).toEqual([
      'Your classic comic that anyone with the link can read becomes private for good, even if you keep your account.'
    ]);
    expect(deletionCopy({ young: false, purgeDate: 'x', details: two }).also[0]).toMatch(/^Your 2 classic comics .* become private for good/);
    expect(deletionCopy({ young: true, purgeDate: 'x', details: one }).also[0]).toBe('Your old comic that anyone could read stays private, even if you keep your account.');
  });

  it('words the welcome-back screen for each state, promising only what Keep my account restores', () => {
    const scheduled = welcomeBackCopy('January 9, 2027', 'scheduled');
    expect(scheduled.title).toBe('Your account is set to be deleted on January 9, 2027');
    expect(scheduled.body).toBe('Keep it and your comics, share links and Library listings come back as they were. Or continue, and it’s deleted for good on that day.');
    expect(scheduled.body).not.toMatch(/everything/);
    expect(welcomeBackCopy('January 9, 2027', 'scheduled', { keptPrivate: 1 }).body).toMatch(/Your classic comic that anyone with the link could read stays private\./);
    expect(welcomeBackCopy('January 9, 2027', 'scheduled', { keptPrivate: 3 }).body).toMatch(/Your 3 classic comics .* stay private\./);
    expect(welcomeBackCopy('January 9, 2027', 'purging').body).toMatch(/can’t be stopped/);
  });

  it('after Keep my account, says plainly when the plan ended, without money', () => {
    expect(keepAccountCopy({}).message).toBe('Your comics, share links and Library listings are back as they were.');
    const ended = keepAccountCopy({ planEnded: true });
    expect(ended.message).toMatch(/Your plan ended while your account was set to be deleted/);
    expect(ended.message).not.toMatch(/\$|¢|cents?\b|dollars?|Billing/i);
    const ending = keepAccountCopy({ planEnding: true });
    expect(ending.message).toMatch(/Your plan is still set to end: turn its renewal back on in Settings › Billing\./);
    expect(ending.message).not.toMatch(/\$|¢|cents?\b|dollars?/i);
  });
});
