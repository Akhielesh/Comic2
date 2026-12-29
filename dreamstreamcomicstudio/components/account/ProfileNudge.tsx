// A finished profile needs a date of birth. It is asked for in one quiet line above My comics, never by moving the
// person to Settings: Add opens the field, Not now rests the line for two weeks on this device.

import React, { useState } from 'react';
import { CakeSlice } from 'lucide-react';
import { cn } from '../../lib/utils';
import { MUTED, RADIUS_PANEL } from '../chat/studioDesign';
import { Button } from '../ds/Button';

export const PROFILE_NUDGE_REST_MS = 14 * 24 * 60 * 60 * 1000;
export const profileNudgeKey = (userId: string): string => `ds:nudge:dob:${userId}`;

const resting = (userId: string, now: number): boolean => {
  try {
    return Number(localStorage.getItem(profileNudgeKey(userId))) > now;
  } catch {
    return false;
  }
};

export function ProfileNudge({ userId, onAdd, className }: { userId: string; onAdd: () => void; className?: string }) {
  const [hidden, setHidden] = useState(() => resting(userId, Date.now()));
  if (hidden) return null;
  const notNow = () => {
    setHidden(true);
    try {
      localStorage.setItem(profileNudgeKey(userId), String(Date.now() + PROFILE_NUDGE_REST_MS));
    } catch {
      /* storage blocked: it rests until the next load */
    }
  };
  return (
    <section
      aria-label="Finish your profile"
      data-slot="profile-nudge"
      className={cn('mb-6 flex flex-wrap items-center gap-x-3 gap-y-1 border border-[var(--ds-hairline)] bg-[var(--ds-well)] py-2 pl-4 pr-2', RADIUS_PANEL, className)}
    >
      <CakeSlice aria-hidden="true" className={cn('size-4 shrink-0', MUTED)} />
      <p className="m-0 min-w-0 flex-1 basis-56 text-[length:var(--ds-text-base)] leading-6 text-[var(--ds-ink)]">Add your date of birth to finish your profile.</p>
      <span className="ml-auto flex items-center gap-1">
        <Button size="sm" variant="outline" onClick={onAdd}>Add</Button>
        <Button size="sm" variant="ghost" onClick={notNow}>Not now</Button>
      </span>
    </section>
  );
}
