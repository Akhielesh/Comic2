// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { BoardTile } from '../../../../shared/board/types';
import { EmbedTile } from './EmbedTile';

const tile = (url: string): BoardTile => ({ id: 't', tool: 'embed', args: { url }, label: 'A film', density: 'detailed' });

it('tells the player the site and never the page, whoever the player is', () => {
  const { rerender } = render(<EmbedTile tile={tile('https://www.youtube.com/watch?v=dQw4w9WgXcQ')} />);
  expect(screen.getByTitle('A film')).toHaveAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
  rerender(<EmbedTile tile={tile('https://vimeo.com/76979871')} />);
  expect(screen.getByTitle('A film')).toHaveAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
});
