// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WidgetFrame } from '../WidgetFrame';
import { WidgetGallery } from '../WidgetGallery';
import { CardLimitContext, useCardFrame, useSharedScale } from './flow';
import { LongBody, Surface, SurfaceBody, SurfaceTitle } from './Surface';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const tones = (root: HTMLElement) => [...root.querySelectorAll('[data-surface]')].map((el) => el.getAttribute('data-surface'));
const plain = <Surface tone="plain" header={<SurfaceTitle>Packing</SurfaceTitle>} />;
const framed = (node: React.ReactNode, over: Partial<React.ComponentProps<typeof WidgetFrame>> = {}) => <WidgetFrame type="note" densityAware title="Note" {...over}>{node}</WidgetFrame>;

describe('a plain surface', () => {
  it('has no edge in an answer, and is an ordinary card everywhere else', () => {
    expect(tones(render(framed(plain)).container)).toEqual(['plain']);
    cleanup();
    expect(tones(render(plain).container)).toEqual(['card']);
    cleanup();
    expect(tones(render(framed(plain, { forcedDensity: 'compact' })).container)).toEqual(['card']);
  });

  it('gets its edge back beside other cards', () => {
    const { container } = render(<WidgetGallery items={[{ key: 'a', node: framed(plain) }, { key: 'b', node: framed(plain) }]} />);
    expect(tones(container)).toEqual(['card', 'card']);
  });
});

describe('the space inside a card', () => {
  it('is the same above a body that begins the card as beside it', () => {
    const { container } = render(<Surface><SurfaceBody>Words</SurfaceBody></Surface>);
    const body = container.querySelector('[data-surface-body]')!;
    expect(body).toBe(body.parentElement!.firstElementChild);
    expect(body).toHaveClass('px-[var(--widget-pad)]', 'first:pt-[var(--widget-pad)]');
  });
});

describe('edges', () => {
  it('never draws a box in a box', () => {
    expect(tones(render(framed(<Surface><Surface /></Surface>)).container)).toEqual(['card', 'bare']);
    cleanup();
    // A short preview has the frame's edge.
    expect(tones(render(framed(<Surface />, { densityAware: false, densityHint: 'compact' })).container)).toEqual(['bare']);
  });
});

describe('a card that opens', () => {
  it('has one button, its title, and leaves its own controls alone', () => {
    const open = vi.fn();
    const save = vi.fn();
    render(<Surface onOpen={open} header={<SurfaceTitle>Checklist</SurfaceTitle>} right={<button onClick={save}>Save</button>} />);
    fireEvent.click(screen.getByRole('button', { name: 'Checklist' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(open).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('can ask the frame for the whole card', () => {
    const Card = () => {
      const { showAll } = useCardFrame();
      return showAll ? <button onClick={showAll}>open</button> : <p>whole</p>;
    };
    render(framed(<Card />, { densityHint: 'compact' }));
    fireEvent.click(screen.getByRole('button', { name: 'open' }));
    expect(screen.getByText('whole')).toBeTruthy();
  });
});

describe('one scale for a set', () => {
  const Card: React.FC<{ id: string; range: [number, number]; name?: string }> = ({ id, range, name }) => <i data-testid={id}>{useSharedScale(name, range).join(' to ')}</i>;
  const text = (id: string) => screen.getByTestId(id).textContent;

  it('is shared by the cards that ask for the same name, and by no others', () => {
    render(<WidgetGallery items={[
      { key: 'a', node: <Card id="a" name="temperature" range={[10, 20]} /> },
      { key: 'b', node: <Card id="b" name="temperature" range={[15, 31]} /> },
      { key: 'c', node: <Card id="c" name="rain" range={[0, 4]} /> },
      { key: 'd', node: <Card id="d" range={[1, 2]} /> }
    ]} />);
    expect(['a', 'b', 'c', 'd'].map(text)).toEqual(['10 to 31', '10 to 31', '0 to 4', '1 to 2']);
  });

  it('is the card’s own when it stands alone', () => {
    render(<Card id="a" name="temperature" range={[10, 20]} />);
    expect(text('a')).toBe('10 to 20');
  });
});

describe('a body longer than its card', () => {
  // Three pictures of 200 px, one under the other: jsdom has no layout, so each says where it is.
  const long = [0, 200, 400].map((top) => <img key={top} alt="" data-top={top} />);
  const place = () =>
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const top = Number(this.dataset.top ?? 0);
      return new DOMRect(0, top, 300, this.dataset.top ? 200 : 600);
    });
  const cutOf = (root: HTMLElement) => root.querySelector<HTMLElement>('[style*="height"]')?.style.height;
  afterEach(() => vi.restoreAllMocks());

  it('ends on a whole part and gives the rest on request', () => {
    place();
    const { container } = render(<LongBody limit={448} more="Show the whole document">{long}</LongBody>);
    expect(cutOf(container)).toBe('400px');
    fireEvent.click(screen.getByRole('button', { name: 'Show the whole document' }));
    expect(cutOf(container)).toBeUndefined();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('in a row to swipe the card itself ends, once, with its own way to the rest', () => {
    place();
    const { container } = render(
      <CardLimitContext.Provider value={420}>{framed(<Surface><LongBody>{long}</LongBody></Surface>, { snapshot: { type: 'note', data: { photos: [1, 2, 3] } } })}</CardLimitContext.Provider>
    );
    expect(cutOf(container)).toBe('400px');
    expect(tones(container)).toEqual(['bare']);
    expect(container.textContent).toContain('3 photos');
    fireEvent.click(screen.getByRole('button', { name: /Show all/ }));
    expect(tones(container)).toEqual(['card']);
  });
});
