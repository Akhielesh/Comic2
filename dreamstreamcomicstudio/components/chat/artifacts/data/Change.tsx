import React from 'react';
import { cn } from '../../../../lib/utils';
import { Icon } from '../../../icons';
import { MUTED, STATUS_INK, WIDGET_CAPTION_SIZE } from '../../studioDesign';
import { VERDICT_STATE, VERDICT_WORDS, type Metric } from './metricModel';

const ink = (m: Metric): string => {
  const state = VERDICT_STATE[m.verdict];
  return state ? STATUS_INK[state] : MUTED;
};

/** How a number moved, in a figure with its direction, or its state in words when no change was given. */
export const Change: React.FC<{ metric: Metric; text?: string }> = ({ metric: m, text = m.change }) =>
  m.moved ? (
    <span data-change="" className={cn('inline-flex min-w-max items-center gap-1 tabular-nums', WIDGET_CAPTION_SIZE, ink(m))}>
      {m.dir ? <Icon name={m.dir > 0 ? 'trend-up' : 'trend-down'} size={14} /> : null}
      <bdi dir="ltr">{m.dir ? text : 'No change'}</bdi>
    </span>
  ) : m.verdict !== 'none' ? (
    <span className={cn('inline-block min-w-max', WIDGET_CAPTION_SIZE, ink(m))}>{VERDICT_WORDS[m.verdict]}</span>
  ) : null;
