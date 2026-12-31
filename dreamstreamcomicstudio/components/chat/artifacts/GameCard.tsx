import React, { useMemo } from 'react';
import type { GameArtifact, GameKind } from '../../../apiTypes';
import { useWidgetView } from './kit';
import { GameChoiceContext, type GameChoice } from './kit/game';
import { BreakoutGame } from './games/BreakoutGame';
import { Game2048 } from './games/Game2048';
import { MemoryGame } from './games/MemoryGame';
import { SnakeGame } from './games/SnakeGame';
import type { Level } from './games/scores';

// One small game to play in the chat. The card opens the one that was asked for, and from there another game or
// another level is one press away; both are kept with the card.
const KINDS: readonly GameKind[] = ['snake', 'breakout', '2048', 'memory'];
const LEVELS: readonly Level[] = ['easy', 'normal', 'hard'];

export const GameCard: React.FC<{ data: GameArtifact }> = ({ data }) => {
  const [game, onGame] = useWidgetView<GameKind>('game', KINDS.includes(data?.game) ? data.game : 'snake');
  const [level, onLevel] = useWidgetView<Level>('level', data?.difficulty && LEVELS.includes(data.difficulty) ? data.difficulty : 'normal');
  const choice = useMemo<GameChoice>(() => ({ game, onGame, level, onLevel }), [game, onGame, level, onLevel]);
  return (
    <GameChoiceContext.Provider value={choice}>
      {game === 'breakout' ? <BreakoutGame level={level} /> : game === '2048' ? <Game2048 /> : game === 'memory' ? <MemoryGame level={level} /> : <SnakeGame level={level} />}
    </GameChoiceContext.Provider>
  );
};
