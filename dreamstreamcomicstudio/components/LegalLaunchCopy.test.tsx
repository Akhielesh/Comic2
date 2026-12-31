import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { SUPPORT_EMAIL } from './legal/contacts';
import { PrivacyPolicy } from './PrivacyPolicy';
import { TermsOfService } from './TermsOfService';

describe('launch legal copy', () => {
  it('explains Stream Studio live-event data, infrastructure, and retention in the privacy policy', () => {
    render(<PrivacyPolicy onBack={vi.fn()} />);

    expect(screen.getByText(/Stream Studio live-event data/i)).toBeInTheDocument();
    expect(screen.getByText(/event titles, schedules, host and viewer display names/i)).toBeInTheDocument();
    expect(screen.getByText(/Cloudflare Workers, Durable Objects, and R2/i)).toBeInTheDocument();
    expect(screen.getByText(/replay segments are designed to expire after about 24 hours/i)).toBeInTheDocument();
  });

  it('names OpenRouter, which passes on the words and the pictures, among the providers', () => {
    render(<PrivacyPolicy onBack={vi.fn()} />);

    const item = screen.getByText('OpenRouter:').closest('li');
    // Text goes through it too (server/src/comic/textModels.ts), not only pictures (imageClient.ts).
    expect(item).toHaveTextContent('OpenRouter: Passes text and picture requests from Comic Studio, most of Chat and part of Image Studio to the company that makes the model.');
  });

  it('says what the AI companies receive from Comic Studio, and who they are', () => {
    render(<PrivacyPolicy onBack={vi.fn()} />);

    const comic = screen.getByText(/^In Comic Studio, stories, messages/).closest('p');
    // The makers of the text models (textModels.ts) and of the picture models (shared/comic/models.ts).
    for (const company of ['Google', 'Anthropic', 'OpenAI', 'Black Forest Labs', 'ByteDance']) expect(comic).toHaveTextContent(company);
    expect(comic).toHaveTextContent(/photos of a handmade book you ask us to read/i);
    expect(comic).toHaveTextContent(/lines of a Table read go to Google/i);
    expect(comic).toHaveTextContent(/checks them for unsafe content/i);
  });

  it('gives an address to write to, and says that a picked photo loses its hidden data', () => {
    render(<PrivacyPolicy onBack={vi.fn()} />);

    expect(screen.getByRole('link', { name: SUPPORT_EMAIL })).toHaveAttribute('href', `mailto:${SUPPORT_EMAIL}`);
    // services/photoPrivacy.ts in the browser, server/src/comic/assets.ts for the photos of a comic.
    expect(screen.getByText(/its location and other hidden data are removed before it is saved/i)).toBeInTheDocument();
  });

  it('covers interest registration, optional receipts, consent to updates and the front-page cookie', () => {
    render(<PrivacyPolicy onBack={vi.fn()} />);

    const interest = screen.getByText('Interest registration.').closest('li');
    expect(interest).toHaveTextContent(/address and optional answers you submit, the registration page, time and updates preference/i);
    expect(interest).toHaveTextContent(/send a receipt when enabled/i);
    expect(interest).toHaveTextContent(/ask us to remove your registration/i);
    expect(interest).toHaveTextContent(/product updates require your permission and an email confirmation/i);
    expect(interest).toHaveTextContent(/unsubscribe from an update at any time/i);
    const cookie = screen.getByText(/ds_member/).closest('p')!;
    expect(cookie).toHaveTextContent(/only while you are signed in on dreamstreamstudio\.ai/i);
    expect(cookie).toHaveTextContent(/which front page to show/i);
    expect(cookie).toHaveTextContent(/no identifier/i);
  });

  it('says where your own API keys live: this browser, and encrypted on our servers with your account', () => {
    render(<PrivacyPolicy onBack={vi.fn()} />);

    const device = screen.getByText('Your own API keys:').closest('li');
    // The app's requests carry the device's keys (services/apiClient.ts), so the copy names no narrower set of requests.
    expect(device).toHaveTextContent(/kept in this browser's local storage and sent to our servers over an encrypted connection with your requests\./i);
    const account = screen.getByText('Keys saved to your account:').closest('li');
    // Keys saved to the account are encrypted by the server (server/src/lib/secureStore.ts) and read on the
    // server to call the provider (server/src/middleware/accountKeys.ts); the browser never decrypts them.
    expect(account).toHaveTextContent(/our servers encrypt each key before it is stored, and use it on our servers to call that provider for you/i);
    // Deleting a key on a device that holds it updates the account copy too (services/byokSync.ts, services/cloudSync.ts).
    expect(account).toHaveTextContent(/Deleting a key in Settings on a device that holds it also removes it from your account\./i);
    expect(account).not.toHaveTextContent(/at any time/i);
    const faq = screen.getByText('Where are my API keys stored?').closest('li');
    expect(faq).toHaveTextContent(/encrypted on our servers with your account, where each key is used to call its provider for you\./i);
    expect(document.body).not.toHaveTextContent(/client-side after login|decryption occurs client-side|Flux keys/i);
  });

  it('credits the open-source software and the shared data, and leads to the full notices', () => {
    render(<TermsOfService onBack={vi.fn()} />);

    // Built with the app from what is really in it (scripts/notices.mjs).
    expect(screen.getByRole('link', { name: 'third-party notices' })).toHaveAttribute('href', '/THIRD-PARTY-NOTICES.txt');
    const list = screen.getByRole('heading', { name: 'Software and data credits' }).nextElementSibling!.nextElementSibling!;
    for (const [source, licence] of [['OpenStreetMap contributors', 'ODbL'], ['Wikivoyage', 'CC BY-SA 4.0'], ['date-holidays', 'CC BY-SA 4.0'], ['GeoNames', 'CC BY 4.0'], ['Meteostat', 'CC BY 4.0']]) {
      const row = [...list.querySelectorAll('li')].find((li) => li.textContent!.includes(source));
      expect(row, source).toHaveTextContent(licence);
    }
    expect(list).toHaveTextContent('This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.');
  });

  it('sets launch-safe Stream Studio terms for private links, beta limits, and billing approval', () => {
    render(<TermsOfService onBack={vi.fn()} />);

    expect(screen.getByText(/Private studio, guest, admin, or recap links are bearer capability links/i)).toBeInTheDocument();
    expect(screen.getByText(/controlled beta/i)).toBeInTheDocument();
    expect(screen.getByText(/recording and replay availability are not guaranteed/i)).toBeInTheDocument();
    expect(screen.getByText(/subscriptions, paid plans, credit packs, or overage billing are not active unless/i)).toBeInTheDocument();
  });
});
