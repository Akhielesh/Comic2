import React from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { JOIN_AGAIN_HREF, newsletterLinkStatus, NewsletterLinkResult } from './NewsletterLinkResult';
import { MAIN_ORIGIN, frontPageToComicsUrl } from '../services/productHost';

afterEach(cleanup);

describe('outcomes of newsletter links', () => {
  it.each([
    ['confirmed', 'Your subscription is confirmed'],
    ['unsubscribed', 'You’re unsubscribed'],
    ['invalid', 'This confirmation link is no longer valid'],
    ['unsub-invalid', 'This unsubscribe link is no longer valid']
  ])('shows the %s outcome without an account', (key, heading) => {
    const status = newsletterLinkStatus(new URL('https://dreamstreamstudio.ai/?newsletter=' + key));
    expect(status).toBe(key);
    if (!status) throw new Error('Missing status');
    render(<NewsletterLinkResult status={status} />);
    expect(screen.getByRole('heading', { name: heading })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Continue to DreamStream' }).getAttribute('href')).toBe('/');
    expect(Boolean(screen.queryByRole('link', { name: 'Contact support' }))).toBe(key.includes('invalid'));
    expect(Boolean(screen.queryByRole('link', { name: 'Add my email again' }))).toBe(key === 'invalid');
    // No dead ends and no unbacked promises (landingCopy.test.tsx's ban).
    expect(document.body.textContent).not.toMatch(/coming soon|you can request a new confirmation/i);
  });

  it('a spent confirmation link says where to ask again, and links there', () => {
    render(<NewsletterLinkResult status="invalid" />);
    expect(document.body).toHaveTextContent('add your email to the list again on the DreamStream home page');
    expect(screen.getByRole('link', { name: 'Add my email again' }).getAttribute('href')).toBe(JOIN_AGAIN_HREF);
    expect(JOIN_AGAIN_HREF).toBe('/?home=1#stay-updated');
    const joinAgain = new URL(JOIN_AGAIN_HREF, MAIN_ORIGIN);
    // The edge serves it as the main home page, even with no member hint (the bare '/' would go to Comic Studio,
    // whose landing has no list card).
    expect(frontPageToComicsUrl({ url: joinAgain.href, method: 'GET', cookie: null }, true)).toBeNull();
    expect(frontPageToComicsUrl({ url: new URL('/#stay-updated', MAIN_ORIGIN).href, method: 'GET', cookie: null }, true)).not.toBeNull();
    // The link's own URL never re-renders this page: it is application routing (the home page's list card).
    expect(newsletterLinkStatus(joinAgain)).toBeNull();
    // No resend button: the list only mails a new confirmation while interest emails are on.
    expect(screen.queryByRole('button')).toBeNull();
  });
  it.each(['/?newsletter=unknown', '/?newsletter=constructor', '/?newsletter=confirmed&invite=xyz',
    '/?newsletter=confirmed#access_token=test', '/c/test?newsletter=confirmed', '/auth/callback?newsletter=confirmed'])(
    'leaves %s to application routing', path => {
      expect(newsletterLinkStatus(new URL(path, 'https://dreamstreamstudio.ai'))).toBeNull();
    }
  );
});
