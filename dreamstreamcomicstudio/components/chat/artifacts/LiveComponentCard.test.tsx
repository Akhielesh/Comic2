// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DensityProvider } from './kit';
import { LegacyCodeStudioCard } from './LegacyCodeStudioCard';
import { LiveComponentCard } from './LiveComponentCard';

const saved = vi.hoisted(() => ({ zip: vi.fn() }));
vi.mock('../../../services/chatUtils', async (load) => ({ ...(await load<typeof import('../../../services/chatUtils')>()), triggerDownload: saved.zip }));
vi.mock('./LiveComponentSandbox', () => ({ default: ({ code, height }: { code: string; height: number }) => <p>{`running ${code} at ${height}`}</p> }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const tip = { title: 'Tip calculator', description: 'Split a bill.', code: 'the code', height: 300 };

describe('a small tool made in the chat', () => {
  it('runs nothing until it is asked to, then runs in place, in a glance too', async () => {
    render(<DensityProvider value="compact"><LiveComponentCard data={tip} /></DensityProvider>);
    expect(screen.queryByText(/running/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(await screen.findByText('running the code at 300')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Taller' }));
    expect(screen.getByText('running the code at 420')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText(/running/)).toBeNull();
  });

  it('shows its code in full, and asks for a change in words', () => {
    const heard = vi.fn();
    window.addEventListener('dreamstream:compose', heard);
    render(<LiveComponentCard data={tip} />);
    fireEvent.click(screen.getByRole('button', { name: /How it is made/ }));
    expect(screen.getByText('the code')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ask for a change' }));
    expect((heard.mock.calls[0][0] as CustomEvent<{ text: string }>).detail.text).toBe('Change "Tip calculator": ');
    window.removeEventListener('dreamstream:compose', heard);
  });

  it('says so when it came without its code', () => {
    render(<LiveComponentCard data={{ code: '' }} />);
    expect(screen.getByText('A small tool came without its code, so there is nothing to start.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
  });
});

describe('an app made before the studio closed', () => {
  const app = { title: 'Habit tracker', files: [{ path: '/App.tsx', content: 'one\ntwo\n' }, { path: '../../etc/x.css', content: 'a {}' }] };
  it('keeps all of its files, with clean names', () => {
    render(<DensityProvider value="compact"><LegacyCodeStudioCard data={app} /></DensityProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Download all' }));
    expect(saved.zip.mock.calls[0][0]).toBe('habit-tracker.zip');
  });

  it('lets each file be read, and says that it no longer runs', () => {
    render(<LegacyCodeStudioCard data={app} />);
    expect(screen.getByText(/no longer runs here/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /^etc\/x\.css/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^App\.tsx 2 lines/ }));
    expect(screen.getByText(/one\s+two/)).toBeTruthy();
    cleanup();
    render(<LegacyCodeStudioCard data={{ title: 'x', files: [] }} />);
    expect(screen.getByText(/was not saved with this chat/)).toBeTruthy();
  });
});
