// The `adaptive-reply` QA scene (kids-talk KID-1): one <main>, the reply in the chosen voice with the rest behind More,
// the voice's chips, and no chips under a reply that asks.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { clearQaOps } from '../../../components/comicstudio/testing/qaController';
import { CHIP_CAPS } from '../../../shared/comic/chipPolicy';
import { fullReplyText } from '../../../shared/comic/voice';
import { ADAPTIVE_REPLIES } from '../../../components/comicstudio/voice/AdaptiveReplyGallery';
import scene, { adaptiveReplySceneDoc } from './adaptive-reply';

const at = (search: string) => window.history.replaceState(null, '', `/qa/comic-qa.html?surface=app&scene=adaptive-reply${search}`);

afterEach(() => {
  cleanup();
  clearQaOps();
  localStorage.clear();
  at('');
});

const chips = () => within(screen.getByRole('group', { name: 'Next steps' })).getAllByRole('button');

describe('adaptive-reply QA scene', () => {
  it('balanced: one main, the reply folded behind More, three chips', () => {
    at('');
    render(<scene.Scene />);
    expect(scene.id).toBe('adaptive-reply');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'More' })).toBeInTheDocument();
    expect(chips()).toHaveLength(CHIP_CAPS.balanced);
  });

  it('young: two chips, and the reply split loses nothing', () => {
    at('&voice=young');
    render(<scene.Scene />);
    expect(chips()).toHaveLength(CHIP_CAPS.young);
    const reply = adaptiveReplySceneDoc('young', 'phone', 'reply').conversation[1];
    expect(fullReplyText(reply)).toBe(ADAPTIVE_REPLIES.young);
  });

  it('switching the voice re-renders the reply in it', () => {
    at('');
    render(<scene.Scene />);
    fireEvent.click(screen.getByRole('radio', { name: 'Detailed' }));
    expect(chips()).toHaveLength(CHIP_CAPS.detailed);
  });

  it('a reply that asks shows its options and no chips', () => {
    at('&state=question');
    render(<scene.Scene />);
    expect(screen.getByRole('button', { name: /Bright red/ })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Next steps' })).toBeNull();
  });
});
