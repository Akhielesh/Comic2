import React from 'react';
import type { GameKind } from '../../../../apiTypes';
import type { BoardTile } from '../../../../shared/board/types';
import { GameCard } from '../../artifacts/GameCard';

export const GameTile: React.FC<{ tile: BoardTile }> = ({ tile }) => {
  const game = (typeof tile.args.game === 'string' ? tile.args.game : 'snake') as GameKind;
  const difficulty = typeof tile.args.difficulty === 'string' ? (tile.args.difficulty as 'easy' | 'normal' | 'hard') : undefined;
  return <GameCard data={{ game, ...(difficulty ? { difficulty } : {}) }} />;
};
