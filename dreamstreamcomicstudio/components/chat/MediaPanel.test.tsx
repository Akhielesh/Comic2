import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { MediaPanel } from './MediaPanel';

afterEach(cleanup);

describe('MediaPanel', () => {
  it('plays a video in place and links to its own page', () => {
    render(<MediaPanel data={{ kind: 'video', url: 'https://player.example/1', title: 'Clip', sourceUrl: 'https://video.example/1' }} />);
    expect(screen.getByTitle('Clip').getAttribute('src')).toBe('https://player.example/1');
    expect(screen.getByRole('link', { name: 'Open original' }).getAttribute('href')).toBe('https://video.example/1');
  });
});
