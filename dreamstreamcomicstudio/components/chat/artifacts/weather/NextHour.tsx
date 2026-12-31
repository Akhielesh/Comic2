// Rain in the next hour and a half from the radar, minute by minute, with the sentence that matters: when to go.
import React from 'react';
import type { WeatherArtifact } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { stampAt } from '../../../../shared/weather/time';
import { Icon } from '../../../icons';
import { useMeasure } from '../kit';
import { useScrub } from '../kit/useScrub';
import { FOCUS_RING, RADIUS_CONTROL, WIDGET_BODY, WIDGET_CAPTION } from '../../studioDesign';
import { RAIN_FILL, rainDepth } from './HoursPlot';
import type { Forecast, Reader } from './model';
import { nextHourWords } from './words';

export const NextHour: React.FC<{ next: NonNullable<WeatherArtifact['nextHour']>; f: Forecast; reader: Reader; now: number; snow: boolean }> = ({ next, f, reader, now, snow }) => {
  const [attach, size] = useMeasure<HTMLDivElement>();
  const steps = next.steps.filter((s) => Date.parse(s.time) > now - 5 * 60_000);
  const W = size.width || 360;
  const clock = (i: number) => {
    const s = steps[i] ? stampAt(Date.parse(steps[i].time), f.tz) : null;
    return s ? reader.clock(s) : '';
  };
  const { index, bind } = useScrub({ count: steps.length, width: W, padL: 0, padR: 0, mode: 'band', label: 'Rain in the next hour from the radar', valueText: (i) => `${clock(i)}: ${steps[i]?.mmPerHour >= 0.1 ? `${reader.rain(steps[i].mmPerHour)} an hour` : 'dry'}` });
  const said = nextHourWords(steps, snow, now);
  if (!said) return null;
  const slot = W / steps.length;
  // The height follows the steps forecasters use, so a drizzle can be seen and a downpour still stands out.
  const tall = (mm: number) => (mm < 0.05 ? 0 : Math.min(30, 4 + 26 * Math.min(1, Math.sqrt(mm / 10))));
  const dry = steps.every((s) => s.mmPerHour < 0.1);
  return (
    <div data-next-hour="">
      <p className={cn('m-0 flex items-start gap-2', WIDGET_BODY)}><Icon name="umbrella" size={18} className="mt-px" />{said}</p>
      {dry ? null : (
        <div {...bind} ref={attach} dir="ltr" className={cn('mt-1.5 min-w-0 cursor-default select-none', RADIUS_CONTROL, FOCUS_RING)}>
          <svg aria-hidden="true" width={W} height={52} viewBox={`0 0 ${W} 52`} className="block max-w-full overflow-visible">
            {steps.map((s, i) => (tall(s.mmPerHour) ? <rect key={s.time} x={i * slot + 0.75} width={Math.max(1, slot - 1.5)} y={33 - tall(s.mmPerHour)} height={tall(s.mmPerHour)} rx="2" className={RAIN_FILL} opacity={rainDepth(s.mmPerHour) * (index === null || index === i ? 1 : 0.5)} /> : null))}
            <line x1="0" x2={W} y1={33.5} y2={33.5} stroke="var(--ds-hairline)" shapeRendering="crispEdges" />
            {[0, Math.floor((steps.length - 1) / 2), steps.length - 1].map((i, k) => (
              <text key={i} x={k === 0 ? 0 : k === 2 ? W : (i + 0.5) * slot} y={48} textAnchor={k === 0 ? 'start' : k === 2 ? 'end' : 'middle'} className="fill-[var(--ds-muted)] text-[12px] tabular-nums">{index !== null && k === 1 ? `${clock(index)}, ${steps[index].mmPerHour >= 0.1 ? `${reader.rain(steps[index].mmPerHour)} an hour` : 'dry'}` : k === 0 ? 'Now' : clock(i)}</text>
            ))}
          </svg>
        </div>
      )}
      <p className={cn('m-0 mt-0.5', WIDGET_CAPTION)}>From {next.source.name}.</p>
    </div>
  );
};
