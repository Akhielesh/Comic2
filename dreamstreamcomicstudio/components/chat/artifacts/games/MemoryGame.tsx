import React, { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '../../../../lib/utils';
import { Icon, type IconName } from '../../../icons';
import { FOCUS_RING, RADIUS_CONTROL, hueChip } from '../../studioDesign';
import { GameShell, useGameAudio } from '../kit/game';
import { dealMemory } from './logic';
import { beats, keepTry, readTries, type Level } from './scores';

// Find the pairs. Two cards that do not match stay up until the next press or a moment longer, so nobody is rushed.
// Every picture has its own drawing, its own name and its own tint, so it does not rest on colour alone.

const FACES: { icon: IconName; name: string }[] = [
  { icon: 'rocket', name: 'rocket' }, { icon: 'fish', name: 'fish' }, { icon: 'flower', name: 'flower' }, { icon: 'guitar', name: 'guitar' },
  { icon: 'umbrella', name: 'umbrella' }, { icon: 'sailboat', name: 'sailing boat' }, { icon: 'moon', name: 'moon' }, { icon: 'tent', name: 'tent' },
  { icon: 'bike', name: 'bicycle' }, { icon: 'cake', name: 'cake' }, { icon: 'key', name: 'key' }, { icon: 'telescope', name: 'telescope' }
];
const SIZES: Record<Level, { cols: number; rows: number }> = { easy: { cols: 4, rows: 3 }, normal: { cols: 4, rows: 4 }, hard: { cols: 6, rows: 4 } };
const LOOK_FOR = 900;

export const MemoryGame: React.FC<{ level?: Level }> = ({ level = 'normal' }) => {
  const { cols, rows } = SIZES[level];
  const pairs = (cols * rows) / 2;
  const audio = useGameAudio();
  const [deck, setDeck] = useState<number[]>(() => dealMemory(pairs));
  const [open, setOpen] = useState<number[]>([]);
  const [found, setFound] = useState<ReadonlySet<number>>(new Set());
  const [turns, setTurns] = useState(0);
  const [phase, setPhase] = useState<'ready' | 'playing' | 'done'>('ready');
  const [tries, setTries] = useState(() => readTries('memory', level));
  const [record, setRecord] = useState(false);
  const back = useRef<number | undefined>(undefined);
  const table = useRef<HTMLDivElement>(null);

  const deal = useCallback(() => {
    window.clearTimeout(back.current);
    setDeck(dealMemory(pairs));
    setOpen([]);
    setFound(new Set());
    setTurns(0);
  }, [pairs]);
  useEffect(() => {
    deal();
    setPhase('ready');
    setTries(readTries('memory', level));
  }, [level, deal]);
  useEffect(() => () => window.clearTimeout(back.current), []);
  const start = () => {
    deal();
    setPhase('playing');
  };

  const turn = (i: number) => {
    if (phase !== 'playing' || found.has(i)) return;
    // Two that did not match are still up: they go down and this one comes up.
    const up = open.length === 2 ? [] : open;
    if (up.includes(i)) return;
    window.clearTimeout(back.current);
    const next = [...up, i];
    setOpen(next);
    if (next.length < 2) {
      audio.play('flip');
      return;
    }
    const count = turns + 1;
    setTurns(count);
    if (deck[next[0]] !== deck[next[1]]) {
      audio.play('flip');
      back.current = window.setTimeout(() => setOpen([]), LOOK_FOR);
      return;
    }
    const all = new Set([...found, ...next]);
    setFound(all);
    setOpen([]);
    if (all.size < deck.length) {
      audio.play('match');
      return;
    }
    setRecord(beats('memory', count, readTries('memory', level).best));
    setTries(keepTry('memory', level, count));
    setPhase('done');
    audio.play('win');
  };

  /** The arrows go from card to card, like on a table. */
  const walk = (e: React.KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[e.key];
    if (!by || phase !== 'playing') return;
    const cards = [...(table.current?.querySelectorAll('button') ?? [])];
    const at = cards.indexOf(document.activeElement as HTMLButtonElement);
    cards[at < 0 ? 0 : Math.max(0, Math.min(cards.length - 1, at + by))]?.focus();
  };

  const cover =
    phase === 'ready' ? { action: 'Play', onAction: start, low: true }
    : phase === 'done' ? { title: record ? `All found in ${turns} turns, your best so far` : `All found in ${turns} turns`, say: !record && tries.best ? `Your best is ${tries.best}` : undefined, action: 'Play again', onAction: start }
    : null;

  return (
    <GameShell
      title="Find the pairs"
      say="Turn over two at a time and remember where the pictures are."
      aspect={cols / rows}
      score={{ label: 'Turns', value: turns }}
      more={phase === 'playing' ? [{ label: 'Pairs', value: `${found.size / 2} of ${pairs}` }] : []}
      tries={tries}
      fewer
      levels
      cover={cover}
      ready={phase === 'ready'}
      framed={false}
      playing={false}
      onRestart={start}
      onKeyDown={walk}
      keys={[['Arrows', 'go to a card'], ['Space', 'turns it']]}
      audio={audio}
    >
      {({ width, height }) => {
        const gap = Math.max(5, Math.round(width * 0.02));
        const card = Math.min((width - gap * (cols - 1)) / cols, (height - gap * (rows - 1)) / rows);
        return (
          <div ref={table} dir="ltr" inert={phase === 'playing' ? undefined : true} className="grid h-full w-full" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)`, gridTemplateRows: `repeat(${rows}, 1fr)`, gap }}>
            {deck.map((value, i) => {
              const face = FACES[value % FACES.length];
              const matched = found.has(i);
              // Before anybody plays, a few lie open: that is what one looks for.
              const up = open.includes(i) || matched || (phase === 'ready' && i % 5 === 1);
              return (
                <button key={i} type="button" data-card="" onClick={() => turn(i)} aria-label={`Card ${i + 1}, ${up ? `${face.name}${matched ? ', found' : ''}` : 'face down'}`} className={cn('group/card [perspective:700px]', RADIUS_CONTROL, FOCUS_RING)} style={{ touchAction: 'manipulation' }}>
                  <span className={cn('relative block h-full w-full transition-transform duration-[var(--ds-motion-slow)] ease-[var(--ds-ease)] [transform-style:preserve-3d] motion-reduce:transition-none', up ? '[transform:rotateY(180deg)]' : 'can-hover:group-hover/card:-translate-y-0.5')}>
                    <span className={cn('absolute inset-0 bg-[var(--ds-well-strong)] [backface-visibility:hidden] can-hover:group-hover/card:bg-[var(--ds-active)]', RADIUS_CONTROL)} />
                    <span className={cn('absolute inset-0 flex items-center justify-center [backface-visibility:hidden] [transform:rotateY(180deg)]', RADIUS_CONTROL, hueChip(value % 7), matched && 'ds-settle')}>
                      {up ? <Icon name={face.icon} size={Math.round(card * 0.5)} /> : null}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        );
      }}
    </GameShell>
  );
};
