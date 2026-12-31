import React, { useCallback, useEffect, useRef, useState } from 'react';
import { prefersReducedMotion } from '../../../ds/useReducedMotion';
import { withAlpha } from '../kit';
import { GameShell, dirFromKey, useGameAudio, useGameLoop, useGamepad, useSwipe, useThemeColors, type Dir } from '../kit/game';
import { fitCanvas } from './board';
import { opposite, stepSnake, type Point } from './logic';
import { beats, keepTry, readTries, type Level } from './scores';

// Snake on a canvas. It steps from cell to cell at a steady pace on every screen, and is drawn gliding between the
// cells. Arrows or a swipe steer; Space or a tap stops and goes on.

const COLS = 17;
const ROWS = 17;
const PACE: Record<Level, { first: number; least: number; step: number }> = {
  easy: { first: 0.17, least: 0.1, step: 0.003 },
  normal: { first: 0.13, least: 0.075, step: 0.0035 },
  hard: { first: 0.095, least: 0.055, step: 0.004 }
};
const FIRST: Point[] = [{ x: 8, y: 8 }, { x: 7, y: 8 }, { x: 6, y: 8 }];
/** The one on the board before anybody plays: long enough to say what the game is. */
const SHOWN: Point[] = [[11, 5], [10, 5], [9, 5], [8, 5], [8, 4], [8, 3], [7, 3], [6, 3], [5, 3], [5, 4], [5, 5], [5, 6], [4, 6], [3, 6]].map(([x, y]) => ({ x, y }));
const LOOK: Record<Dir, Point> = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };

const freeCell = (snake: Point[]): Point => {
  let p: Point;
  do p = { x: Math.floor(Math.random() * COLS), y: Math.floor(Math.random() * ROWS) };
  while (snake.some((s) => s.x === p.x && s.y === p.y));
  return p;
};

type Phase = 'ready' | 'playing' | 'waiting' | 'over';

export const SnakeGame: React.FC<{ level?: Level }> = ({ level = 'normal' }) => {
  const pace = PACE[level];
  const colors = useThemeColors();
  const audio = useGameAudio();
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const [phase, setPhase] = useState<Phase>('ready');
  const [score, setScore] = useState(0);
  const [tries, setTries] = useState(() => readTries('snake', level));
  const [record, setRecord] = useState(false);

  const snake = useRef<Point[]>(FIRST);
  /** Where the tail was a step ago, while it still draws in. */
  const left = useRef<Point | null>(null);
  const dir = useRef<Dir>('right');
  /** Turns pressed ahead of the next steps, so two quick presses both count. */
  const turns = useRef<Dir[]>([]);
  const food = useRef<Point>({ x: 12, y: 8 });
  const spent = useRef(0);
  const beat = useRef(pace.first);
  const size = useRef({ w: 0, h: 0 });
  const calm = useRef(prefersReducedMotion());

  const draw = useCallback(() => {
    const el = canvas.current;
    if (!el || !size.current.w) return;
    const { w, h } = size.current;
    const ctx = fitCanvas(el, w, h);
    if (!ctx) return;
    const cell = Math.min(w / COLS, h / ROWS);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = colors.faint;
    for (let x = 1; x < COLS; x++) for (let y = 1; y < ROWS; y++) ctx.fillRect(x * cell - 0.5, y * cell - 0.5, 1, 1);
    const shown = phase === 'ready';

    const mid = (p: Point) => ({ x: (p.x + 0.5) * cell, y: (p.y + 0.5) * cell });
    const f = mid(shown ? { x: 14, y: 5 } : food.current);
    ctx.fillStyle = colors.ramp[1];
    ctx.beginPath();
    ctx.arc(f.x, f.y + cell * 0.05, cell * 0.33, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = colors.ramp[5];
    ctx.lineWidth = Math.max(1.5, cell * 0.12);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(f.x, f.y - cell * 0.24);
    ctx.quadraticCurveTo(f.x + cell * 0.05, f.y - cell * 0.42, f.x + cell * 0.2, f.y - cell * 0.42);
    ctx.stroke();

    const t = calm.current || phase !== 'playing' ? 1 : Math.min(1, spent.current / beat.current);
    const s = shown ? SHOWN : snake.current;
    const lerp = (a: Point, b: Point): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    const path = [lerp(s[1], s[0]), ...s.slice(1), ...(left.current && t < 1 ? [lerp(left.current, s[s.length - 1])] : [])].map(mid);
    ctx.strokeStyle = colors.ramp[5];
    ctx.lineJoin = 'round';
    ctx.lineWidth = cell * 0.74;
    ctx.beginPath();
    path.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.stroke();
    // A lighter line along the back, so a long one that lies against itself still reads as one body.
    ctx.strokeStyle = withAlpha(colors.raised, 0.35);
    ctx.lineWidth = cell * 0.14;
    ctx.stroke();
    const look = LOOK[dir.current];
    const side = { x: -look.y, y: look.x };
    for (const k of [-1, 1]) {
      const eye = { x: path[0].x + look.x * cell * 0.12 + side.x * k * cell * 0.18, y: path[0].y + look.y * cell * 0.12 + side.y * k * cell * 0.18 };
      ctx.fillStyle = colors.raised;
      ctx.beginPath();
      ctx.arc(eye.x, eye.y, cell * 0.13, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = colors.ink;
      ctx.beginPath();
      ctx.arc(eye.x + look.x * cell * 0.04, eye.y + look.y * cell * 0.04, cell * 0.07, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [colors, phase]);

  useGameLoop((dt) => {
    spent.current += dt;
    while (spent.current >= beat.current) {
      spent.current -= beat.current;
      const turn = turns.current.shift();
      if (turn && !opposite(dir.current, turn)) dir.current = turn;
      const before = snake.current;
      const step = stepSnake(before, dir.current, food.current, COLS, ROWS);
      if (step.dead) {
        const got = before.length - FIRST.length;
        setRecord(got > 0 && beats('snake', got, readTries('snake', level).best));
        setTries(keepTry('snake', level, got));
        setPhase('over');
        audio.play('lose');
        break;
      }
      left.current = step.ate ? null : before[before.length - 1];
      snake.current = step.snake;
      if (step.ate) {
        food.current = freeCell(step.snake);
        beat.current = Math.max(pace.least, beat.current - pace.step);
        setScore(step.snake.length - FIRST.length);
        audio.play('eat');
      }
    }
    draw();
  }, phase === 'playing');
  useEffect(draw, [draw]);

  const start = useCallback(() => {
    snake.current = FIRST;
    left.current = null;
    dir.current = 'right';
    turns.current = [];
    food.current = freeCell(FIRST);
    spent.current = 0;
    beat.current = pace.first;
    setScore(0);
    setPhase('playing');
  }, [pace]);
  // Another level is another game.
  useEffect(() => {
    snake.current = FIRST;
    dir.current = 'right';
    setScore(0);
    setPhase('ready');
    setTries(readTries('snake', level));
  }, [level]);

  const press = () => {
    if (phase === 'playing') setPhase('waiting');
    else if (phase === 'waiting') setPhase('playing');
    else start();
  };
  const steer = (d: Dir) => {
    if (phase === 'ready') start();
    else if (phase === 'waiting') setPhase('playing');
    else if (phase === 'over') return;
    const last = turns.current[turns.current.length - 1] ?? dir.current;
    if (turns.current.length < 2 && d !== last && !opposite(last, d)) turns.current.push(d);
  };
  const swipe = useSwipe(steer, press);
  useGamepad({ onDir: steer, onAction: press, enabled: phase !== 'ready' });

  const cover =
    phase === 'ready' ? { action: 'Play', onAction: start }
    : phase === 'waiting' ? { title: 'Waiting for you', action: 'Go on', onAction: () => setPhase('playing'), other: { label: 'Start again', onPress: start } }
    : phase === 'over' ? { title: record ? `${score}, your best so far` : `You got ${score}`, say: !record && tries.best ? `Your best is ${tries.best}` : undefined, action: 'Play again', onAction: start }
    : null;

  return (
    <GameShell
      title="Snake"
      say="Eat, grow, and keep clear of the walls and of yourself."
      score={{ label: 'Score', value: score }}
      tries={tries}
      levels
      cover={cover}
      ready={phase === 'ready'}
      playing={phase === 'playing'}
      onAway={() => setPhase((p) => (p === 'playing' ? 'waiting' : p))}
      onRestart={start}
      onKeyDown={(e) => {
        const k = dirFromKey(e.key);
        if (k === 'action') press();
        else if (k) steer(k);
      }}
      keys={[['Arrows', 'turn'], ['Space', 'stops']]}
      audio={audio}
    >
      {({ width, height }) => (
        <canvas
          role="img"
          aria-label={`Snake, ${score} eaten`}
          ref={(el) => {
            canvas.current = el;
            size.current = { w: width, h: height };
            if (el) draw();
          }}
          style={{ width, height, display: 'block' }}
          {...swipe}
        />
      )}
    </GameShell>
  );
};
