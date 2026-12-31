import React from 'react';
import { DOCK_SLOT } from './video/playerStore';
import { PlayerSlot } from './video/Player';

/**
 * Where a video goes on when its place in the page goes away: another chat, another part of the studio. Mounted once at
 * the root of the studio. It takes no room itself; the player it holds is in a corner of the screen (video/playerStore.ts).
 */
export const FloatingVideoDock: React.FC = () => <PlayerSlot id={DOCK_SLOT} className="size-0" />;
