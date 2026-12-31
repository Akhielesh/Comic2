import React from 'react';
import { cn } from '../../../../lib/utils';
import { WIDGET_BODY, WIDGET_MEASURE } from '../../studioDesign';
import { passagePieces } from './bookWords';

/** Words from a scanned page, with the ones that were remembered marked. */
export const Passage: React.FC<{ words: string; className?: string }> = ({ words, className }) => (
  <blockquote className={cn('m-0', WIDGET_BODY, WIDGET_MEASURE, className)}>
    {passagePieces(words).map((p, i) => (p.hit ? <mark key={i} className="bg-transparent font-semibold text-inherit underline decoration-[color:var(--ds-faint)] decoration-2 underline-offset-4">{p.text}</mark> : <React.Fragment key={i}>{p.text}</React.Fragment>))}
  </blockquote>
);
