import React from 'react';
import { ExternalLink } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import { FOCUS_RING, OVERLAY } from '../../studioDesign';

/** Said over a map whose background did not load. The pins under it still work. It stands above the line with the map's authors, who are always named. */
export const MapNotice: React.FC<{ href?: string }> = ({ href }) => (
  <div role="status" className={cn(OVERLAY, 'absolute bottom-6 left-2 flex max-w-[calc(100%-1rem)] items-center gap-2 rounded-[var(--ds-radius-control)] px-2.5 py-1 text-xs leading-5')}>
    <span className="text-[var(--ds-muted)]">The street map isn't loading.</span>
    {href && (
      <a href={href} target="_blank" rel="noopener noreferrer" className={cn('inline-flex items-center gap-1 font-semibold text-[var(--ds-ink)] underline-offset-2 hover:underline coarse:min-h-11', FOCUS_RING)}>
        Open in Maps
        <ExternalLink aria-hidden="true" className="size-3" />
      </a>
    )}
  </div>
);
