// What a tile shows when it has no card yet: still loading, nothing to load, or not connected.
import React, { useEffect, useState } from 'react';
import type { TileSize } from '../../../../shared/board/types';
import { cn } from '../../../../lib/utils';
import { Button, Skeleton } from '../../../ds';
import { MUTED, WRAP_TEXT } from '../../studioDesign';

/** The inset of anything that is not a full card. */
export const TilePad: React.FC<{ children: React.ReactNode }> = ({ children }) => <div className="flex min-h-0 flex-1 flex-col px-3 pb-3">{children}</div>;

/** After this long the wait says so. */
export const SLOW_AFTER_MS = 8000;

const useSlow = (since: number | undefined): boolean => {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!since) return;
    const timer = window.setTimeout(() => setSlow(true), Math.max(0, SLOW_AFTER_MS - (Date.now() - since)));
    return () => window.clearTimeout(timer);
  }, [since]);
  return slow;
};

/** A skeleton in the shape of what is coming, under a line that names it. */
export const TileLoading: React.FC<{ words: string; size: TileSize; since?: number }> = ({ words, size, since }) => {
  const slow = useSlow(since);
  return (
    <div role="status" aria-label={words} className="flex min-h-0 flex-1 flex-col gap-2">
      <p className={cn('m-0 text-xs leading-4', MUTED, WRAP_TEXT)}>
        {words}
        {slow && <span className="block">Taking longer than usual</span>}
      </p>
      {size === 's' || size === 'm' ? (
        <>
          <Skeleton className="h-7 w-24" />
          <Skeleton className="min-h-3 w-full flex-1" />
        </>
      ) : (
        <>
          <Skeleton className="h-8 w-40" />
          <Skeleton className="min-h-6 w-full flex-1" />
          <Skeleton shape="text" className="w-3/4" />
          <Skeleton shape="text" className="w-1/2" />
        </>
      )}
    </div>
  );
};

export interface TileNoticeProps {
  title: string;
  text?: string;
  tone?: 'plain' | 'alert';
  actions?: { label: string; onClick: () => void; primary?: boolean }[];
}

/** A short reason and what to do about it. */
export const TileNotice: React.FC<TileNoticeProps> = ({ title, text, tone = 'plain', actions = [] }) => (
  <div role={tone === 'alert' ? 'alert' : undefined} className="flex min-h-0 flex-1 flex-col items-start justify-center gap-2">
    <div className="min-w-0">
      <p className={cn('m-0 text-[13px] font-medium leading-5 text-[var(--ds-ink)]', WRAP_TEXT)}>{title}</p>
      {text && <p className={cn('m-0 text-xs leading-4', MUTED, WRAP_TEXT)}>{text}</p>}
    </div>
    {actions.length > 0 && (
      <div className="flex flex-wrap gap-1.5">
        {actions.map((action) => (
          <Button key={action.label} size="sm" variant={action.primary ? 'default' : 'outline'} onClick={action.onClick}>
            {action.label}
          </Button>
        ))}
      </div>
    )}
  </div>
);
