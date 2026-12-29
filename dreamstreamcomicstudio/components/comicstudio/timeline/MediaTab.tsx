// The board's "Assets" tab (contract §13.2 tab ownership: media → P1-TIMELINE): every picture of this comic.

import React from 'react';
import { BoardPage } from '../board/boardLayout';
import type { StudioController } from '../types';
import { MediaBin } from './MediaBin';

export const MediaTab: React.FC<{ studio: StudioController }> = ({ studio }) => (
  <BoardPage label="Assets">
    <MediaBin studio={studio} />
  </BoardPage>
);

export default MediaTab;
