import React from 'react';
import { SUPPORT_EMAIL } from './legal/contacts';
import { FRONT_PAGE_STAY_PARAM } from '../services/productHost';

const results = {
  confirmed: {
    heading: 'Your subscription is confirmed',
    detail: 'You’re subscribed to DreamStream product updates. You can unsubscribe from any update email.'
  },
  unsubscribed: {
    heading: 'You’re unsubscribed',
    detail: 'You’ve opted out of marketing emails. You can still receive messages needed for your account.'
  },
  invalid: {
    heading: 'This confirmation link is no longer valid',
    detail:
      'It may have expired or been used already. Use the newest confirmation email from us, or add your email to the list again on the DreamStream home page.'
  },
  'unsub-invalid': {
    heading: 'This unsubscribe link is no longer valid',
    detail: 'Use the unsubscribe link in your latest update email, or contact support for help.'
  }
} as const;

type ResultStatus = keyof typeof results;

/**
 * Where a person whose confirmation link is spent can ask again: the home page's list card (HomePage `#stay-updated`,
 * the same POST /api/newsletter/subscribe). The page sends them there rather than offering a resend button, because the
 * list only mails a new confirmation while interest emails are on, and its reply never says (by design).
 * It goes through the front page's escape hatch (?home=1): the bare '/' sends a browser without the member hint, which
 * is most newsletter readers, to Comic Studio (services/productHost.ts frontPageToComicsUrl), whose landing has no list
 * card. Relative, so it also works on previews and localhost.
 */
export const JOIN_AGAIN_HREF = `/?${FRONT_PAGE_STAY_PARAM}=1#stay-updated`;

/** The API redirects to this exact form. Leave invitations, shared projects and auth callbacks to their own handlers. */
export function newsletterLinkStatus(url: URL): ResultStatus | null {
  if (url.pathname !== '/' || url.hash || url.searchParams.size !== 1) return null;
  const status = url.searchParams.get('newsletter');
  return status && Object.hasOwn(results, status) ? status as ResultStatus : null;
}

export function NewsletterLinkResult({ status }: { status: ResultStatus }) {
  const { heading, detail } = results[status];
  return (
    <main className="grid min-h-dvh place-items-center bg-[var(--ds-canvas)] p-6 text-[var(--ds-ink)]">
      <section className="w-full max-w-md space-y-5" aria-labelledby="newsletter-result">
        <p className="text-sm text-[var(--ds-muted)]">DreamStream Studio</p>
        <h1 id="newsletter-result" className="text-3xl font-semibold tracking-tight">{heading}</h1>
        <p className="leading-relaxed text-[var(--ds-muted)]">{detail}</p>
        <div className="flex flex-wrap items-center gap-x-6">
          <a className="ds-link inline-flex min-h-11 items-center font-semibold underline underline-offset-4" href="/">Continue to DreamStream</a>
          {status === 'invalid' && (
            <a className="ds-link inline-flex min-h-11 items-center underline underline-offset-4" href={JOIN_AGAIN_HREF}>Add my email again</a>
          )}
          {(status === 'invalid' || status === 'unsub-invalid') && (
            <a className="ds-link inline-flex min-h-11 items-center underline underline-offset-4" href={`mailto:${SUPPORT_EMAIL}`}>Contact support</a>
          )}
        </div>
      </section>
    </main>
  );
}
