// The series studio's series page card (PUB-2): who can read it is a Segmented radio group (arrow keys), the fields read
// 16 px on a phone, and a young creator's Library choice waits for a grown-up's yes, as in the Share sheet. Synthetic doc.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ComicDoc } from '../../../shared/comic/doc';
import type { PublicationOwnerView } from '../../../shared/comic/publication';
import { makeSampleDoc } from '../conversation/testing/fixtures';
import { useGalleryStudio } from '../style/StyleSamplesGallery';
import { YOUNG_LIBRARY_CONFIRM } from '../share/ShareSheet';
import { SeriesStudio } from './SeriesStudio';

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const seriesDoc = (): ComicDoc =>
  makeSampleDoc({ id: 'set_moon', pages: [], brief: { title: 'Moon Pirates', notes: [] }, set: { v: 1, kind: 'series', members: [{ projectId: 'i1', n: 1 }] } } as Partial<ComicDoc>);

const Harness: React.FC<{ young: boolean; publish: ReturnType<typeof vi.fn>; scheduling?: boolean; publication?: () => Promise<PublicationOwnerView | null> }> = ({ young, publish, scheduling, publication }) => {
  const studio = useGalleryStudio(seriesDoc());
  return (
    <SeriesStudio
      studio={{ ...studio, caps: { ...studio.caps, ...(young ? { youngCreator: true as const } : {}), ...(scheduling ? { releaseScheduling: true as const } : {}) } }}
      onBack={() => undefined}
      api={{ publish: publish as never, publication: publication ?? (async () => null), change: async () => [] }}
    />
  );
};

const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

describe('SeriesStudio: the series page card', () => {
  it('chooses who can read it with the arrow keys (one tab stop), and its fields read 16 px on a phone', async () => {
    render(<Harness young={false} publish={vi.fn()} />);
    await flush();
    const group = screen.getByRole('radiogroup', { name: 'Who can read the series page' });
    const radios = screen.getAllByRole('radio');
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false']);
    expect(radios.filter((r) => r.getAttribute('tabindex') !== '-1')).toHaveLength(1);
    fireEvent.keyDown(radios[0], { key: 'ArrowRight' });
    expect(screen.getByRole('radio', { name: /Library \+ link/ })).toHaveAttribute('aria-checked', 'true');
    expect(group).toBeInTheDocument();
    for (const field of [screen.getByLabelText('Title'), screen.getByLabelText('One line about it')]) {
      expect(field.className).toMatch(/(^|\s)text-\[16px\](\s|$)/);
    }
  });

  it('a young creator’s Library publish asks for a grown-up first; Keep the family link publishes nothing', async () => {
    const publish = vi.fn(async () => null);
    render(<Harness young publish={publish} />);
    await flush();
    fireEvent.click(screen.getByRole('radio', { name: /Library \+ link/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Publish the series page' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent(YOUNG_LIBRARY_CONFIRM);
    expect(publish).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Keep the family link' }));
    expect(publish).not.toHaveBeenCalled();
    expect(screen.getByRole('radio', { name: /Link only/ })).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(screen.getByRole('radio', { name: /Library \+ link/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Publish the series page' }));
    fireEvent.click(screen.getByRole('button', { name: 'A grown-up said yes' }));
    await flush();
    expect(publish).toHaveBeenCalledExactlyOnceWith('set_moon', { visibility: 'public' });
  });

  it('anyone else publishes to the Library at once, and a link-only page never asks', async () => {
    const publish = vi.fn(async () => null);
    render(<Harness young={false} publish={publish} />);
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Publish the series page' }));
    await flush();
    expect(publish).toHaveBeenLastCalledWith('set_moon', { visibility: 'unlisted' });
    fireEvent.click(screen.getByRole('radio', { name: /Library \+ link/ }));
    fireEvent.click(screen.getByRole('button', { name: /series page/ }));
    await flush();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(publish).toHaveBeenLastCalledWith('set_moon', { visibility: 'public' });
  });
});

describe('SeriesStudio: issues still to come (PUB-5)', () => {
  const livePage = { visibility: 'public', status: 'live', slug: 'SeriesSlug0000001', languages: ['en'] } as unknown as PublicationOwnerView;

  it('hiding them on a live series page publishes the page again at the visibility it has, so readers see the change', async () => {
    const publish = vi.fn(async () => livePage);
    render(<Harness young={false} publish={publish} scheduling publication={async () => livePage} />);
    await flush();
    fireEvent.click(screen.getByRole('checkbox', { name: /Show issues still to come/ }));
    await flush();
    await flush();
    expect(publish).toHaveBeenCalledExactlyOnceWith('set_moon', { visibility: 'public' });
  });

  it('a series page that is not out yet takes the choice on its first publish (nothing is published now)', async () => {
    const publish = vi.fn(async () => null);
    render(<Harness young={false} publish={publish} scheduling />);
    await flush();
    fireEvent.click(screen.getByRole('checkbox', { name: /Show issues still to come/ }));
    await flush();
    expect(publish).not.toHaveBeenCalled();
  });
});
