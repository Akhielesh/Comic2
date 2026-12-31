// dr-chatlink: the two Chat comic cards. Ink only, no price, and their buttons only ask the App to open Comic Studio.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ComicIdeaCard } from './ComicIdeaCard';
import { ComicStatusCard } from './ComicStatusCard';
import { ChatComicsContext } from './chatComicsContext';
import { DensityProvider } from './kit';
import { CHAT_COMIC_EVENT, CHAT_IDEA_LEAD, type ChatComicRequest } from '../../../services/chatComicLink';
import type { Project } from '../../../types';

const stage = (drawn: number) => ({ v: 1, stage: 'draw', done: ['story', 'style', 'plan'], pages: 8, planned: 8, drawn, current: drawn, outOfDate: 0, drawing: 0, withheld: 0, failed: 0, looks: 0, paused: false, next: 'draw_rest' });

const listen = () => {
  const got: ChatComicRequest[] = [];
  const on = (e: Event) => { got.push((e as CustomEvent<ChatComicRequest>).detail); e.preventDefault(); };
  window.addEventListener(CHAT_COMIC_EVENT, on);
  return { got, stop: () => window.removeEventListener(CHAT_COMIC_EVENT, on) };
};

afterEach(cleanup);

describe('ComicIdeaCard', () => {
  it('shows the idea and Open in Comic Studio asks to fill in New comic', () => {
    const l = listen();
    render(<ComicIdeaCard data={{ title: 'Moon Fox', logline: 'A fox chases the moon.', format: 'Storybook', look: 'Ink wash', cast: [{ name: 'Wren', role: 'hero' }] }} />);
    expect(screen.getByText('A fox chases the moon.')).toBeTruthy();
    expect(screen.getByText('Storybook')).toBeTruthy();
    expect(screen.getByText(/Nothing is made until you send it/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Open “Moon Fox” in Comic Studio/ }));
    l.stop();
    expect(l.got).toEqual([{ kind: 'idea', name: 'Moon Fox', idea: expect.stringContaining(`${CHAT_IDEA_LEAD} A fox chases the moon.`) }]);
    expect(document.querySelector('[data-variant="create"]')).toBeNull();
  });

  it('says where to open it when nothing in this view can (the Gallery)', () => {
    render(<ComicIdeaCard data={{ title: 'Moon Fox', logline: 'A fox chases the moon.' }} />);
    fireEvent.click(screen.getByRole('button', { name: /in Comic Studio/ }));
    expect(screen.getByText(/Comic Studio opens this from your own chat/)).toBeTruthy();
  });
});

describe('ComicIdeaCard, read and changed', () => {
  const idea = { title: 'Moon Fox', logline: 'A fox chases the moon.', format: 'Storybook', pages: 8, feel: 'Cozy', beats: ['The moon drops.', 'Wren runs after it.', 'She gives it back.'], cast: [{ name: 'Wren', role: 'the fox' }] };
  const open = () => fireEvent.click(screen.getByRole('button', { name: /Open “Moon Fox” in Comic Studio/ }));

  it('at a glance says what it is about, how it is told and who is in it, and holds back the rest', () => {
    render(<DensityProvider value="compact"><ComicIdeaCard data={idea} /></DensityProvider>);
    expect(screen.getByText('A fox chases the moon.')).toBeTruthy();
    expect(screen.getByText('8 pages')).toBeTruthy();
    expect(screen.getByText('with Wren')).toBeTruthy();
    expect(screen.queryByText('Wren runs after it.')).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('tells the story in panels and takes the changed way, length and feel along', () => {
    const l = listen();
    render(<ComicIdeaCard data={idea} />);
    expect(within(screen.getByRole('list', { name: 'What happens' })).getAllByRole('listitem')).toHaveLength(3);
    expect((screen.getByRole('radio', { name: /Picture book/ }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: /Webtoon/ }));
    fireEvent.click(screen.getByRole('radio', { name: '12' }));
    fireEvent.change(screen.getByLabelText('Feel'), { target: { value: 'Funny' } });
    open();
    l.stop();
    const sent = (l.got[0] as { idea: string }).idea;
    expect(sent).toContain('Format: Webtoon, 12 pages');
    expect(sent).toContain('Feel: Funny');
    expect(sent).toContain('2. Wren runs after it.');
  });

  it('keeps the format as it was written until another is picked, and draws an old card without a story', () => {
    const l = listen();
    render(<ComicIdeaCard data={{ title: 'Moon Fox', logline: 'A fox chases the moon.', format: 'Three-act storybook' }} />);
    expect(screen.queryByRole('list', { name: 'What happens' })).toBeNull();
    open();
    l.stop();
    expect((l.got[0] as { idea: string }).idea).toContain('Format: Three-act storybook');
  });
});

describe('ComicStatusCard', () => {
  const data = { projectId: 'c1', title: 'Moon Fox', status: { v: 1 as const, stage: stage(3), needs: 'approval' }, updatedAt: 1 };

  it('says where the comic stands from its snapshot, and Open asks for that comic', () => {
    const l = listen();
    render(<ComicStatusCard data={data} />);
    expect(screen.getByText(/3 of 8 pages drawn/)).toBeTruthy();
    expect(screen.getByText('Waiting for your OK')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Open “Moon Fox”/ }));
    l.stop();
    expect(l.got).toEqual([{ kind: 'open', id: 'c1' }]);
    expect(document.body.textContent).not.toMatch(/\$|¢/);
  });

  it('prefers the chat’s live list for the same comic (fresher status, cover)', () => {
    const project = { id: 'c1', name: 'Moon Fox', createdAt: 1, updatedAt: 2, state: { studioStatus: { v: 1, stage: stage(6), needs: null }, coverImageUrl: 'https://example.test/c.png' } } as unknown as Project;
    render(<ChatComicsContext.Provider value={[project]}><ComicStatusCard data={data} /></ChatComicsContext.Provider>);
    expect(screen.getByText(/6 of 8 pages drawn/)).toBeTruthy();
    expect(screen.queryByText('Waiting for your OK')).toBeNull();
    expect(document.querySelector('img')?.getAttribute('src')).toBe('https://example.test/c.png');
    // The words are the live row's, so no "As of".
    expect(screen.queryByText(/^As of /)).toBeNull();
  });

  it('a listed comic whose row has no status yet shows the snapshot, saying when it was read', () => {
    const project = { id: 'c1', name: 'Moon Fox', createdAt: 1, updatedAt: 2, state: {} } as unknown as Project;
    render(<ChatComicsContext.Provider value={[project]}><ComicStatusCard data={{ ...data, updatedAt: Date.now() - 3 * 86_400_000 }} /></ChatComicsContext.Provider>);
    expect(screen.getByText(/3 of 8 pages drawn/)).toBeTruthy();
    expect(screen.getByText(/^As of /)).toBeTruthy();
  });

  it('a published comic reads Published, and an older row without a status never guesses', () => {
    render(<ComicStatusCard data={{ projectId: 'c2', title: 'Sea Song', published: true }} />);
    expect(screen.getByText('Published')).toBeTruthy();
    cleanup();
    render(<ComicStatusCard data={{ projectId: 'c3', title: 'Old One' }} />);
    expect(screen.getByText('Open to see where it stands')).toBeTruthy();
  });

  it('shows every page in its state, the five steps, and the other comics with what they wait on', () => {
    const l = listen();
    const other = (id: string, name: string, needs: string | null) => ({ id, name, createdAt: 1, updatedAt: 2, state: { studioStatus: { v: 1, stage: stage(2), needs } } }) as unknown as Project;
    render(<ChatComicsContext.Provider value={[other('a', 'Quiet Tea', null), other('b', 'Loud Rain', 'approval')]}><ComicStatusCard data={data} /></ChatComicsContext.Provider>);
    const pages = screen.getByRole('list', { name: 'Pages' });
    expect(within(pages).getAllByRole('listitem').map((x) => x.textContent)).toEqual(['3 drawn', '5 planned']);
    expect(document.querySelectorAll('.comic-pages .comic-sheet')).toHaveLength(8);
    expect(screen.getByRole('list', { name: 'From the story to its readers' }).querySelector('[aria-current="step"]')?.textContent).toMatch(/^Draw/);
    // The one that waits for the person comes first.
    const rows = screen.getAllByRole('button', { name: /^Open “(Quiet Tea|Loud Rain)”/ });
    expect(rows[0].textContent).toContain('Loud Rain');
    fireEvent.click(rows[0]);
    l.stop();
    expect(l.got).toEqual([{ kind: 'open', id: 'b' }]);
  });

  it('at a glance says where it stands and what it waits on, without the list', () => {
    render(<DensityProvider value="compact"><ComicStatusCard data={data} /></DensityProvider>);
    expect(screen.getByText(/3 of 8 pages drawn/)).toBeTruthy();
    expect(screen.getByText('Waiting for your OK')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });
});
