// @vitest-environment jsdom
// The main home page's copy stays current (the landing's rule, landingCopy.test.tsx): no dated eyebrow, no hand-typed
// model id in the chat preview (its chip names what a new chat really shows, services/chatStorage.ts), sentence-case
// buttons, no "coming soon" promise; and a `#stay-updated` link (the newsletter's spent-link page) lands on the list card.
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../services/supabase', () => ({
  supabase: { from: vi.fn(), auth: { onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })) } }
}));
vi.mock('./Turnstile', () => ({ Turnstile: () => null, resetTurnstile: vi.fn() }));
vi.mock('../services/clientConfig', () => ({ turnstileEnabled: () => false, buildApiUrl: (p: string) => p }));
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: null }) }));

import { HOME_ANCHORS, HomePage } from './HomePage';
import { ChatModelChip } from './chat/ChatModelChip';
import { NEW_CHAT_MODEL_NAME, createEmptySession } from '../services/chatStorage';
import { JOIN_AGAIN_HREF } from './NewsletterLinkResult';

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
  vi.restoreAllMocks();
});

const renderHome = () =>
  render(<HomePage onEnterStudio={vi.fn()} onViewComics={vi.fn()} onOpenPrivacy={vi.fn()} onOpenTerms={vi.fn()} onNavigate={vi.fn()} />);

const MONTHS = /\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\b/;
/** A model id as a registry spells it (vendor name, a hyphen, a version): never hand-typed into the page. */
const MODEL_ID = /\b(?:claude|gpt|gemini|llama|mistral|o\d)-[\w.-]+/i;

describe('HomePage copy', () => {
  it('has no dated eyebrow, no model id, no "coming soon" and no Title Case "Sign In First"', () => {
    const { container } = renderHome();
    const text = container.textContent || '';
    expect(text).not.toMatch(MONTHS);
    expect(text).not.toMatch(MODEL_ID);
    expect(text).not.toMatch(/\bcoming soon\b/i);
    expect(text).toContain('Beta focus');
    expect(screen.queryByRole('button', { name: 'Sign In First' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign in first' })).toBeInTheDocument();
  });

  it('the chat preview’s chip names what a new chat shows', () => {
    const { container } = renderHome();
    const chip = container.querySelector('[data-slot="home-chat-model"]');
    expect(chip).toHaveTextContent(NEW_CHAT_MODEL_NAME);
    // The same name the chat itself starts on, and the name its header chip draws for that session (the chip spells
    // Auto's name itself; a rename there must reach this preview too).
    const session = createEmptySession();
    expect(session.modelName).toBe(NEW_CHAT_MODEL_NAME);
    cleanup();
    const { container: header } = render(
      <ChatModelChip modelId={session.modelId} modelName={session.modelName} source={session.source} autoMode={session.autoMode} onClick={vi.fn()} />
    );
    expect(header.querySelector('.truncate.font-medium')).toHaveTextContent(new RegExp(`^${NEW_CHAT_MODEL_NAME}$`));
  });

  it('a #stay-updated or #home-faq link opens the page on that section', () => {
    expect(HOME_ANCHORS).toEqual(['home-faq', 'stay-updated']);
    expect(new URL(JOIN_AGAIN_HREF, 'https://dreamstreamstudio.ai').hash).toBe('#stay-updated');
    const scrolled: string[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.id);
    };
    try {
      window.history.replaceState(null, '', JOIN_AGAIN_HREF);
      renderHome();
      expect(scrolled).toEqual(['stay-updated']);
      cleanup();
      scrolled.length = 0;
      window.history.replaceState(null, '', '/#home-faq');
      renderHome();
      expect(scrolled).toEqual(['home-faq']);
      cleanup();
      scrolled.length = 0;
      window.history.replaceState(null, '', '/#elsewhere');
      renderHome();
      expect(scrolled).toEqual([]);
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });
});
