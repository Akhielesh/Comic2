import React, { useMemo } from 'react';
import type { WeatherArtifact } from '../../../apiTypes';
import { useCompact } from './kit';
import { useNow } from './liveWords';
import { useTempUnit } from '../trip/temperature';
import { readerOf, readForecast } from './weather/model';
import { WeatherGlance } from './weather/WeatherGlance';
import { WeatherDetail } from './weather/WeatherDetail';

// The weather card (docs/design/widgets.md). The data is one forecast with what stands beside it: official warnings, the
// radar's next hour, the usual weather of the week, other places. What is drawn is worked out in weather/model.ts, and the
// words in shared/weather, the same rules the server uses for its own answer.
//
//  - A glance: a sentence that decides something and one drawing with the hours and the days on one scale.
//  - The full card: the same hours in lanes to read together, the days, the best hours for something outside, the sun and
//    the moon, the radar, and a second place to compare.

export const WeatherStation: React.FC<{ data: WeatherArtifact }> = ({ data }) => {
  const compact = useCompact();
  const now = useNow(60_000);
  const [unit, setUnit] = useTempUnit();
  const reader = useMemo(() => readerOf(unit), [unit]);
  // Once an hour the first hour is over; every minute "now" moves on.
  const minute = Math.floor(now / 60_000) * 60_000;
  const forecast = useMemo(() => readForecast(data, minute), [data, minute]);
  const others = useMemo(() => (data.others ?? []).filter((o) => o?.location && Array.isArray(o.daily)).map((o) => readForecast(o, minute)), [data.others, minute]);
  return compact ? (
    <WeatherGlance data={data} f={forecast} others={others} reader={reader} now={now} />
  ) : (
    <WeatherDetail data={data} f={forecast} others={others} reader={reader} now={now} setUnit={setUnit} />
  );
};
