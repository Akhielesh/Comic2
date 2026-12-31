// A free recording, played on the card: its parts, where you are in one, and how fast it is read. The sound comes from
// the Internet Archive, straight to the browser, and only once play is pressed.
import React, { useEffect, useRef, useState } from 'react';
import type { BookAudio } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { hoursWords } from '../../../../shared/books/match';
import { IconButton } from '../../../ds/IconButton';
import { Select } from '../../../ds/Select';
import { Slider } from '../../../ds/Slider';
import { Icon } from '../../../icons';
import { WIDGET_BODY, WIDGET_CAPTION } from '../../studioDesign';
import { GlanceMeta, useWidgetView } from '../kit';
import { QuietLink } from '../MarketParts';

const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const SPEEDS = ['1', '1.25', '1.5', '2'];

export const AudioPlayer: React.FC<{ audio: BookAudio }> = ({ audio }) => {
  const [at, setAt] = useWidgetView<number>(`book-part-${audio.url}`, 0);
  const [speed, setSpeed] = useWidgetView<string>('book-speed', '1');
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const sound = useRef<HTMLAudioElement>(null);
  const carryOn = useRef(false);
  const part = audio.parts[Math.min(at, audio.parts.length - 1)];
  const seconds = length ?? part?.seconds ?? 0;

  useEffect(() => {
    if (sound.current) sound.current.playbackRate = Number(speed);
  }, [speed, at]);
  // Another part: from its start, and on without a second press when the last one was playing.
  useEffect(() => {
    setTime(0);
    setLength(null);
    setFailed(false);
    if (carryOn.current) void sound.current?.play().catch(() => setPlaying(false));
    carryOn.current = false;
  }, [part?.url]);

  if (!part) return <p className={cn('m-0', WIDGET_BODY)}><QuietLink href={audio.url}>Listen at LibriVox</QuietLink></p>;
  const go = (to: number) => {
    carryOn.current = playing;
    setAt(to);
  };
  const press = () => {
    if (playing) return sound.current?.pause();
    setFailed(false);
    void sound.current?.play().catch(() => setFailed(true));
  };
  return (
    <div className="flex flex-col gap-2">
      {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
      <audio
        ref={sound}
        src={part.url}
        preload="none"
        onPlay={(e) => { e.currentTarget.playbackRate = Number(speed); setPlaying(true); }}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onDurationChange={(e) => Number.isFinite(e.currentTarget.duration) && setLength(e.currentTarget.duration)}
        onError={() => { setPlaying(false); setFailed(true); }}
        onEnded={() => {
          if (at + 1 >= audio.parts.length) return;
          carryOn.current = true;
          setAt(at + 1);
        }}
      />
      <div className="flex items-center gap-3">
        <IconButton label={playing ? 'Pause' : `Play ${part.title}`} variant="default" onClick={press} className="shrink-0">
          <Icon name={playing ? 'pause' : 'play'} size={20} />
        </IconButton>
        <div className="min-w-0 flex-1">
          <Slider
            aria-label="Place in this part"
            value={Math.min(time, seconds || 0)}
            min={0}
            max={Math.max(1, Math.round(seconds))}
            step={1}
            largeStep={30}
            disabled={!seconds}
            valueText={(v) => `${clock(v)} of ${clock(seconds)}`}
            onValueChange={(v) => {
              setTime(v);
              if (sound.current) sound.current.currentTime = v;
            }}
          />
        </div>
        <span className={cn('shrink-0 tabular-nums', WIDGET_CAPTION)}>{`${clock(time)}${seconds ? ` of ${clock(seconds)}` : ''}`}</span>
      </div>
      <div className="flex gap-2">
        <Select aria-label="Part" size="sm" wrapperClassName="flex-1" value={String(at)} onChange={(e) => go(Number(e.target.value))} options={audio.parts.map((p, i) => ({ value: String(i), label: `${i + 1}. ${p.title}` }))} />
        <Select aria-label="Reading speed" size="sm" wrapperClassName="w-36 shrink-0" value={speed} onChange={(e) => setSpeed(e.target.value)} options={SPEEDS.map((s) => ({ value: s, label: s === '1' ? 'Normal speed' : `${s} times` }))} />
      </div>
      {failed ? <p role="status" className={cn('m-0', WIDGET_BODY)}>This part did not play here. <QuietLink href={audio.url}>Try it at LibriVox</QuietLink>.</p> : null}
      <GlanceMeta items={[audio.minutes ? `${hoursWords(audio.minutes)} in all` : null, <>Read by <QuietLink href={audio.url}>LibriVox volunteers</QuietLink></>, audio.language ? null : 'Language not stated', 'Public domain in the USA']} />
    </div>
  );
};
