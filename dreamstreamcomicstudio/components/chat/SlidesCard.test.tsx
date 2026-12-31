// Slides made in chat: the finished card shows every slide and downloads a real PowerPoint file, the building card
// draws only what has fully arrived, and a block with no slide in it says so.
import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const saved = vi.hoisted(() => ({ files: [] as { blob: Blob; fileName: string; mime: string; size: number }[] }));
// The file is really built; only the browser's save is held back.
vi.mock('../../services/platformExport', async (original) => ({
  ...(await original<typeof import('../../services/platformExport')>()),
  downloadPlatformFile: (file: (typeof saved.files)[number]) => saved.files.push(file)
}));
vi.mock('./ReactPlayground', () => ({ default: () => null }));

import type { ChatTurn } from '../../services/chatStorage';
import { pictureAddress } from '../../shared/pagePictures';
import { ChatMarkdown } from './ChatMarkdown';
import { ChatPictures, useChatPictures } from './chatPictures';
import { SAMPLE_SLIDES } from './gallery/sampleSlides';
import { SlidesCard } from './SlidesCard';

const bytesOf = (blob: Blob): Promise<ArrayBuffer> =>
  new Promise((done, fail) => {
    const r = new FileReader();
    r.onload = () => done(r.result as ArrayBuffer);
    r.onerror = () => fail(r.error);
    r.readAsArrayBuffer(blob);
  });

beforeEach(() => {
  saved.files = [];
});
afterEach(() => vi.restoreAllMocks());

describe('SlidesCard: finished', () => {
  it('shows the slides, and goes through them with the buttons and the strip', () => {
    render(<SlidesCard code={SAMPLE_SLIDES} />);
    expect(screen.getByRole('img', { name: 'Slide 1 of 10: Season one in review' })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Previous slide' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Next slide' }));
    expect(screen.getByRole('img', { name: 'Slide 2 of 10: The room was too small on the first night.' })).toBeTruthy();
    expect(screen.getByText(/Everyone in the room remembers the queue/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Show slide 10:/ }));
    expect((screen.getByRole('button', { name: 'Next slide' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('10 of 10')).toBeTruthy();
  });

  it('a chart in the preview names its values and categories', () => {
    render(<SlidesCard code={SAMPLE_SLIDES} />);
    fireEvent.click(screen.getByRole('button', { name: /^Show slide 5:/ }));
    const chart = within(screen.getByRole('region', { name: 'Selected slide' })).getByRole('img', { name: 'bar chart: Sign-ups' });
    expect([...chart.querySelectorAll('text')].map((t) => t.textContent)).toEqual(['Sign-ups', '0', '50', '100', '150', 'Week 1', 'Week 2', 'Week 3', 'Week 4']);
    expect(chart.querySelectorAll('rect')).toHaveLength(4);
  });

  it('downloads a PowerPoint file with every slide, its notes and its spacing', async () => {
    render(<SlidesCard code={SAMPLE_SLIDES} />);
    fireEvent.click(screen.getByRole('button', { name: /download \.pptx/i }));
    await waitFor(() => expect(saved.files).toHaveLength(1), { timeout: 20_000 });
    expect(saved.files[0].fileName).toMatch(/\.pptx$/);
    const zip = await JSZip.loadAsync(await bytesOf(saved.files[0].blob));
    expect(Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))).toHaveLength(10);
    const points = await zip.file('ppt/slides/slide4.xml')!.async('string');
    expect(points).toContain('People stood along the back wall');
    expect(points).toContain('<a:spcAft>');
    expect(await zip.file('ppt/notesSlides/notesSlide4.xml')!.async('string')).toContain('front-of-house');
    await screen.findByText(/^Downloaded\./);
  }, 30_000);

  it('says how many slides did not go in, and that a picture is missing', () => {
    const many = Array.from({ length: 62 }, (_, i) => `## Slide ${i + 1}\n- One`).join('\n---\n');
    const { rerender } = render(<SlidesCard code={many} />);
    expect(screen.getByText('A file holds 60 slides, so the last 2 are not here. Ask for the rest as a second deck.')).toBeTruthy();
    rerender(<SlidesCard code={'# Bees\n![A bee on a leaf](picture:00000000)'} />);
    expect(screen.getByText('A picture could not be put in. Its description stands in its place.')).toBeTruthy();
    expect(screen.getAllByText('A bee on a leaf').length).toBeGreaterThan(0);
    rerender(<SlidesCard code={SAMPLE_SLIDES} />);
    expect(screen.queryByText(/not here|put in/)).toBeNull();
  });

  it('a block that holds no slide says so, with nothing to download', () => {
    render(<SlidesCard code={'theme: Midnight\n---\n'} />);
    expect(screen.getByText('These slides did not arrive. Ask for them again.')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('SlidesCard: with a picture of the chat', () => {
  // A white square, as small as a picture can be.
  const DOT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==';
  const code = `# Bees\n---\n## Up close\n![A bee on a leaf](${pictureAddress(DOT)})\n- Five eyes`;
  const Chat: React.FC<{ turns: ChatTurn[]; streaming?: boolean }> = ({ turns, streaming }) => (
    <ChatPictures.Provider value={useChatPictures(turns)}>
      <SlidesCard code={code} streaming={streaming} />
    </ChatPictures.Provider>
  );
  const made = [{ id: '1', role: 'assistant', content: '', images: [{ url: DOT }] }] as unknown as ChatTurn[];

  it('puts it on its slide as soon as the chat has it', () => {
    const { rerender } = render(<Chat turns={[]} />);
    expect(screen.getByText(/could not be put in/)).toBeTruthy();
    rerender(<Chat turns={made} />);
    expect(screen.queryByText(/could not be put in/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Show slide 2:/ }));
    const slide = within(screen.getByRole('region', { name: 'Selected slide' }));
    expect(slide.getByRole('img', { name: 'A bee on a leaf' }).getAttribute('src')).toBe(DOT);
  });

  it('waits for one that comes with the end of the answer, instead of calling it lost', () => {
    const Answer: React.FC<{ turns: ChatTurn[]; streaming: boolean }> = ({ turns, streaming }) => (
      <ChatPictures.Provider value={useChatPictures(turns)}>
        <ChatMarkdown text={`Here.\n\n\`\`\`slides\n${code}\n\`\`\`\n\nWant a slide`} streaming={streaming} />
      </ChatPictures.Provider>
    );
    const { rerender } = render(<Answer turns={[]} streaming />);
    expect(screen.getByText('Making your slides')).toBeTruthy();
    expect(screen.getByText('Five eyes')).toBeTruthy();
    expect(screen.queryByText(/could not be put in/)).toBeNull();
    expect(screen.queryByRole('button', { name: /download \.pptx/i })).toBeNull();
    rerender(<Answer turns={made} streaming={false} />);
    expect(screen.queryByText(/could not be put in/)).toBeNull();
    expect(screen.getByRole('button', { name: /download \.pptx/i })).toBeTruthy();
  });

  it('draws it while the slides are still being written', () => {
    const { container } = render(<Chat turns={made} streaming />);
    expect(container.querySelector('img')?.getAttribute('src')).toBe(DOT);
  });

  it('and it goes into the PowerPoint file, with its description', async () => {
    render(<Chat turns={made} />);
    fireEvent.click(screen.getByRole('button', { name: /download \.pptx/i }));
    await waitFor(() => expect(saved.files).toHaveLength(1), { timeout: 20_000 });
    const zip = await JSZip.loadAsync(await bytesOf(saved.files[0].blob));
    const media = Object.keys(zip.files).filter((f) => /^ppt\/media\/.+\.png$/.test(f));
    expect(media).toHaveLength(1);
    expect(await zip.file(media[0])!.async('base64')).toBe(DOT.split(',')[1]);
    expect(await zip.file('ppt/slides/slide2.xml')!.async('string')).toContain('descr="A bee on a leaf"');
  }, 30_000);
});

describe('SlidesCard: while the answer arrives', () => {
  it('says what is happening and draws the newest slide, without the line that is still being written', () => {
    const code = '# Bees\nA short talk\n---\n## Why they matter\n- They carry pollen\n- Without them, no app';
    const { container, rerender } = render(<SlidesCard code={code} streaming />);
    expect(screen.getByRole('status').textContent).toBe('Making your slides');
    expect(screen.getByText('2 slides')).toBeTruthy();
    expect(container.textContent).toContain('They carry pollen');
    expect(container.textContent).not.toContain('Without them');
    expect(screen.queryByRole('button')).toBeNull();
    rerender(<SlidesCard code={`${code}les\n`} streaming />);
    expect(container.textContent).toContain('Without them, no apples');
  });

  it('before the first whole line there is only the status', () => {
    const { container } = render(<SlidesCard code="theme: Midni" streaming />);
    expect(container.textContent).toBe('Making your slides');
  });
});

describe('a slides block in an answer', () => {
  const answer = (end: string): string => `Here they are.\n\n\`\`\`slides\n${SAMPLE_SLIDES}${end}`;

  it('is a building card while it arrives, and the deck once it is whole, even while the words after it still come', () => {
    const { rerender } = render(<ChatMarkdown text={answer('')} streaming />);
    expect(screen.getByRole('status').textContent).toBe('Making your slides');
    rerender(<ChatMarkdown text={answer('```\n\nWant a slide')} streaming />);
    expect(screen.queryByText('Making your slides')).toBeNull();
    expect(screen.getByRole('button', { name: /download \.pptx/i })).toBeTruthy();
  });

  it('an answer that was stopped inside its block still shows the slides it has', () => {
    render(<ChatMarkdown text={'```slides\n# Bees\n---\n## Why\n- One'} />);
    expect(screen.getByRole('img', { name: 'Slide 1 of 2: Bees' })).toBeTruthy();
  });
});
