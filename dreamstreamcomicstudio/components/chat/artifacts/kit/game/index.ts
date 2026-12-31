// Dependency-free game-engine kit — the shared building blocks every game widget
// composes (a delta-time loop, theme-resolved canvas colors, input helpers, and the
// GameShell with the score, the tries and the whole screen). Import from
// '@/components/chat/artifacts/kit/game'.

export { useGameLoop } from './useGameLoop';
export { useThemeColors } from './useThemeColors';
export type { GameColors } from './useThemeColors';
export { dirFromKey, isGameKey, useSwipe } from './useInput';
export type { Dir } from './useInput';
export { useGameAudio } from './useGameAudio';
export type { GameAudio, SoundName } from './useGameAudio';
export { useGamepad } from './useGamepad';
export { GameShell } from './GameShell';
export { GameChoiceContext } from './GameShell';
export type { GameChoice, GameCover, GameDims } from './GameShell';
