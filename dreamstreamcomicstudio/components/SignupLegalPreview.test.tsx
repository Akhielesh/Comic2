// @vitest-environment jsdom
import React from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { historyLayers } from './comicstudio/mobile/backStack';

afterEach(async () => {
  cleanup();
  // A dialog closed or unmounted from the UI pops its history entry a tick later. Let that traversal land before the
  // next test's fresh modules listen for Back, so it is never read as a Back that closes the next test's dialog.
  await waitFor(() => expect(historyLayers()).toEqual([]));
  vi.doUnmock('./PrivacyPolicy');
  vi.resetModules();
});

const loadingIn = (dialog: HTMLElement) => dialog.querySelector('[data-slot="loading-state"]');

const loadPreview = async () => (await import('./SignupLegalPreview')).SignupLegalPreview;

describe('the sign-up form previews the Terms and the Privacy Policy without putting them in the first load', () => {
  it('imports neither document statically: their text loads with the preview, in the pages’ own chunks', () => {
    const source = readFileSync(path.join(__dirname, 'SignupLegalPreview.tsx'), 'utf8');
    expect(source).not.toMatch(/^import[^;]*['"]\.\/(PrivacyPolicy|TermsOfService)['"]/m);
    expect(source).toContain("import('./PrivacyPolicy')");
    expect(source).toContain("import('./TermsOfService')");
  });

  it('opens a document in the dialog once it loads, and Return to signup puts focus back on its link', async () => {
    const SignupLegalPreview = await loadPreview();
    render(<SignupLegalPreview />);
    expect(document.body.textContent).toBe('I accept the Terms and Conditions and Privacy Policy.');
    const privacy = screen.getByRole('link', { name: 'Privacy Policy' });
    expect(privacy).toHaveAttribute('href', '/?view=privacy');
    fireEvent.click(privacy);
    const dialog = screen.getByRole('dialog', { name: 'Privacy Policy' });
    expect(dialog).toBeInTheDocument();
    expect(await within(dialog).findByRole('heading', { level: 1, name: 'Privacy Policy' })).toBeInTheDocument();
    await waitFor(() => expect(loadingIn(dialog)).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Return to signup' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(privacy).toHaveFocus();
    await waitFor(() => expect(historyLayers()).toEqual([]));

    fireEvent.click(screen.getByRole('link', { name: 'Terms and Conditions' }));
    const terms = screen.getByRole('dialog', { name: 'Terms and Conditions' });
    expect(await within(terms).findByRole('heading', { level: 1, name: /Terms/ })).toBeInTheDocument();
    await waitFor(() => expect(loadingIn(terms)).toBeNull());
  });

  it('a modified click still opens the page itself, with nothing prevented', async () => {
    const SignupLegalPreview = await loadPreview();
    render(<SignupLegalPreview />);
    const terms = screen.getByRole('link', { name: 'Terms and Conditions' });
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
    terms.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a document that fails to load says so, offers it in a new tab, and Try again loads it', async () => {
    let fail = true;
    vi.doMock('./PrivacyPolicy', async () => {
      if (fail) throw new Error('Failed to fetch dynamically imported module');
      return { PrivacyPolicy: () => <h1>Privacy Policy</h1> };
    });
    const SignupLegalPreview = await loadPreview();
    render(<SignupLegalPreview />);
    fireEvent.click(screen.getByRole('link', { name: 'Privacy Policy' }));
    expect(screen.getByRole('status')).toHaveTextContent('Loading the Privacy Policy…');
    expect(await screen.findByText("The Privacy Policy didn't load")).toBeInTheDocument();
    const page = screen.getByRole('link', { name: 'open it in a new tab' });
    expect(page).toHaveAttribute('href', '/?view=privacy');
    expect(page).toHaveAttribute('target', '_blank');
    fail = false;
    vi.resetModules();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Privacy Policy' })).toBeInTheDocument();
  });
});
