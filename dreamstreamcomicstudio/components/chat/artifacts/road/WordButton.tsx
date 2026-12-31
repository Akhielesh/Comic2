// A press that reads as words at the end of a line: it starts and ends where the text does, and still gives a finger 44 px.
import React from 'react';
import { cn } from '../../../../lib/utils';
import { COARSE_HIT_AREA } from '../../../ds';
import { FOCUS_RING, INK, RADIUS_CONTROL, TRANSITION, WIDGET_LABEL_SIZE } from '../../studioDesign';

export const WordButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement>> = ({ className, children, ...rest }) => (
  <button
    type="button"
    {...rest}
    className={cn('inline-flex shrink-0 items-center gap-1 font-medium underline decoration-[color:var(--ds-faint)] underline-offset-4 can-hover:hover:decoration-[color:var(--ds-ink)]', WIDGET_LABEL_SIZE, INK, RADIUS_CONTROL, TRANSITION, COARSE_HIT_AREA, FOCUS_RING, className)}
  >
    {children}
  </button>
);
