import React from 'react';
import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import type { CheckLevel } from '../../../../shared/design3d/engines';
import { cn } from '../../../../lib/utils';
import { STATUS_INK, type StatusState } from '../../studioDesign';

// What a check's level looks like everywhere in the 3D design interface: its word, its mark and its status
// colour. The mark has its own shape per level and the word always goes with it, so colour never carries it alone.

export const LEVEL_STATE: Record<CheckLevel, StatusState> = { ok: 'healthy', note: 'waiting', warn: 'attention', fail: 'error' };
export const LEVEL_WORD: Record<CheckLevel, string> = { ok: 'Fine', note: 'Note', warn: 'Look at this', fail: 'Problem' };
export const LEVEL_ICON: Record<CheckLevel, typeof Info> = { ok: CircleCheck, note: Info, warn: TriangleAlert, fail: CircleAlert };

/** The level's mark in its status ink, for the card's own surfaces (the stage's layer has its own inks). */
export const LevelIcon: React.FC<{ level: CheckLevel; className?: string }> = ({ level, className }) =>
  React.createElement(LEVEL_ICON[level], { className: cn('size-4 shrink-0', STATUS_INK[LEVEL_STATE[level]], className), 'aria-hidden': true });
