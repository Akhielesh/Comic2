// @vitest-environment jsdom
// The handmade Gallery demos render (Settings → Gallery → Comic Studio), the chat's draft offer for a book among them:
// it offers the storyboard, never a whole new comic.
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { HandmadeGallery } from './HandmadeGallery';

afterEach(cleanup);

describe('HandmadeGallery', () => {
  it('shows the draft offer for a confirmed book as Make the storyboard', () => {
    render(<HandmadeGallery />);
    expect(screen.getByText(/The chat’s draft offer/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Make the storyboard' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Draft the whole comic' })).toBeNull();
  });
});
