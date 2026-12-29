import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { MediaPanel } from './MediaPanel';

afterEach(cleanup);

describe('MediaPanel', () => {
  it('shows a picture with labelled zoom controls and a way to keep it, and no turning buttons', () => {
    render(<MediaPanel data={{ kind: 'image', url: 'data:image/png;base64,AAAA', title: 'My sketch' }} />);
    expect(screen.getByRole('group', { name: 'My sketch' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(screen.getByRole('button', { name: 'Back to full view, now 1.5x' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Save picture' }).getAttribute('download')).toBe('my-sketch.png');
    expect(screen.queryByRole('button', { name: 'Next picture' })).toBeNull();
  });

  it('starts again at full view for another picture', () => {
    const { rerender } = render(<MediaPanel data={{ kind: 'image', url: 'https://cdn.example/1.jpg' }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    rerender(<MediaPanel data={{ kind: 'image', url: 'https://cdn.example/2.jpg' }} />);
    expect(screen.getByRole('button', { name: 'Zoom out' })).toHaveProperty('disabled', true);
  });

  it('plays a video in place and links to its own page', () => {
    render(<MediaPanel data={{ kind: 'video', url: 'https://player.example/1', title: 'Clip', sourceUrl: 'https://video.example/1' }} />);
    expect(screen.getByTitle('Clip').getAttribute('src')).toBe('https://player.example/1');
    expect(screen.getByRole('link', { name: 'Open original' }).getAttribute('href')).toBe('https://video.example/1');
  });

  it('shows a document and offers to save it', () => {
    render(<MediaPanel data={{ kind: 'pdf', url: 'data:application/pdf;base64,AAAA', title: 'Script.pdf' }} />);
    expect(screen.getByTitle('Script.pdf').tagName).toBe('IFRAME');
    expect(screen.getByRole('link', { name: 'Save' }).getAttribute('download')).toBe('Script.pdf');
  });
});
