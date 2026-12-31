import React, { useCallback, useEffect, useRef, useState } from 'react';
import { prefersReducedMotion } from '../../../ds/useReducedMotion';
import { withAlpha } from '../kit';
import { GameShell, dirFromKey, useGameAudio, useGameLoop, useGamepad, useThemeColors } from '../kit/game';
import { fitCanvas, roundBox } from './board';
import { beats, keepTry, readTries, type Level } from './scores';

// Brick breaker on a canvas. Everything is worked out on a field one by one, so it plays the same at every size. The
// paddle follows the pointer or the finger, or the arrows while they are held. The upper rows are worth more.

const ROWS = 5;
const COLS = 8;
const SIDE = 0.05;
const TOP = 0.1;
const SPACE = 0.012;
const BRICK_H = 0.042;
const BRICK_W = (1 - 2 * SIDE - SPACE * (COLS - 1)) / COLS;
const PADDLE_W = 0.2;
const PADDLE_H = 0.022;
const PADDLE_Y = 0.94;
const BALL = 0.0145;
const LIVES = 3;
const PACE: Record<Level, number> = { easy: 0.55, normal: 0.7, hard: 0.86 };
const FADE = 0.28;
/** What a brick of each row is worth, from the top. */
const WORTH = [50, 40, 30, 20, 10];
const ROW_HUE = [1, 2, 5, 3, 6];

type Phase = 'ready' | 'aiming' | 'playing' | 'waiting' | 'cleared' | 'over';
const allBricks = (): boolean[][] => Array.from({ length: ROWS }, () => Array.from({ length: COLS }, () => true));
const spot = (r: number, c: number) => ({ x: SIDE + c * (BRICK_W + SPACE), y: TOP + r * (BRICK_H + SPACE) });

export const BreakoutGame: React.FC<{ level?: Level }> = ({ level = 'normal' }) => {
  const colors = useThemeColors();
  const audio = useGameAudio();
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const [phase, setPhase] = useState<Phase>('ready');
  const [score, setScore] = useState(0);
  const [lives, setLives] = useState(LIVES);
  const [wall, setWall] = useState(1);
  const [tries, setTries] = useState(() => readTries('breakout', level));
  const [record, setRecord] = useState(false);

  const points = useRef(0);
  const bricks = useRef(allBricks());
  const falling = useRef<{ r: number; c: number; age: number }[]>([]);
  const trail = useRef<{ x: number; y: number }[]>([]);
  const paddle = useRef(0.5);
  const held = useRef(0);
  const ball = useRef({ x: 0.5, y: 0, vx: 0, vy: 0 });
  const pace = useRef(PACE[level]);
  const size = useRef({ w: 0, h: 0 });
  const calm = useRef(prefersReducedMotion());

  const rest = useCallback(() => {
    ball.current = { x: paddle.current, y: PADDLE_Y - PADDLE_H / 2 - BALL, vx: 0, vy: 0 };
    trail.current = [];
  }, []);

  const draw = useCallback(() => {
    const el = canvas.current;
    const S = size.current.w;
    if (!el || !S) return;
    const ctx = fitCanvas(el, S, size.current.h);
    if (!ctx) return;
    ctx.clearRect(0, 0, S, size.current.h);
    const brick = (r: number, c: number, alpha: number, drop: number) => {
      const p = spot(r, c);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = colors.ramp[ROW_HUE[r]];
      roundBox(ctx, p.x * S, (p.y + drop) * S, BRICK_W * S, BRICK_H * S, 0.009 * S);
      ctx.fill();
      ctx.globalAlpha = 1;
    };
    bricks.current.forEach((row, r) => row.forEach((there, c) => there && brick(r, c, 1, 0)));
    for (const f of falling.current) brick(f.r, f.c, 1 - f.age / FADE, 0.03 * (f.age / FADE));
    trail.current.forEach((p, i, all) => {
      ctx.fillStyle = withAlpha(colors.ink, (0.22 * (i + 1)) / all.length);
      ctx.beginPath();
      ctx.arc(p.x * S, p.y * S, BALL * S * (0.4 + (0.5 * i) / all.length), 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.fillStyle = colors.accent;
    roundBox(ctx, (paddle.current - PADDLE_W / 2) * S, (PADDLE_Y - PADDLE_H / 2) * S, PADDLE_W * S, PADDLE_H * S, S);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(ball.current.x * S, ball.current.y * S, BALL * S, 0, Math.PI * 2);
    ctx.fill();
  }, [colors]);

  const setWallTo = useCallback((n: number, fresh: boolean) => {
    bricks.current = allBricks();
    falling.current = [];
    pace.current = PACE[level] * (1 + (n - 1) * 0.1);
    paddle.current = 0.5;
    held.current = 0;
    rest();
    setWall(n);
    if (fresh) {
      points.current = 0;
      setScore(0);
      setLives(LIVES);
    }
  }, [level, rest]);
  useEffect(() => {
    setWallTo(1, true);
    setPhase('ready');
    setTries(readTries('breakout', level));
  }, [level, setWallTo]);

  const slide = useCallback((to: number) => {
    paddle.current = Math.max(PADDLE_W / 2, Math.min(1 - PADDLE_W / 2, to));
    if (!ball.current.vx && !ball.current.vy) rest();
  }, [rest]);

  const step = (dt: number) => {
    const b = ball.current;
    if (!calm.current) trail.current = [...trail.current, { x: b.x, y: b.y }].slice(-9);
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if (b.x < BALL) [b.x, b.vx] = [BALL, Math.abs(b.vx)];
    if (b.x > 1 - BALL) [b.x, b.vx] = [1 - BALL, -Math.abs(b.vx)];
    if (b.y < BALL) [b.y, b.vy] = [BALL, Math.abs(b.vy)];
    const top = PADDLE_Y - PADDLE_H / 2;
    if (b.vy > 0 && b.y + BALL >= top && b.y - BALL <= PADDLE_Y + PADDLE_H / 2 && Math.abs(b.x - paddle.current) <= PADDLE_W / 2 + BALL) {
      // Where it lands on the paddle is where it goes.
      const turn = Math.max(-1, Math.min(1, (b.x - paddle.current) / (PADDLE_W / 2))) * 1.05;
      b.vx = Math.sin(turn) * pace.current;
      b.vy = -Math.cos(turn) * pace.current;
      b.y = top - BALL;
      audio.play('flip');
    }
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++) {
        if (!bricks.current[r][c]) continue;
        const p = spot(r, c);
        const ix = Math.min(b.x + BALL, p.x + BRICK_W) - Math.max(b.x - BALL, p.x);
        const iy = Math.min(b.y + BALL, p.y + BRICK_H) - Math.max(b.y - BALL, p.y);
        if (ix <= 0 || iy <= 0) continue;
        if (ix < iy) b.vx = b.x < p.x + BRICK_W / 2 ? -Math.abs(b.vx) : Math.abs(b.vx);
        else b.vy = b.y < p.y + BRICK_H / 2 ? -Math.abs(b.vy) : Math.abs(b.vy);
        bricks.current[r][c] = false;
        if (!calm.current) falling.current.push({ r, c, age: 0 });
        points.current += WORTH[r];
        setScore(points.current);
        if (bricks.current.every((row) => !row.some(Boolean))) {
          rest();
          setPhase('cleared');
          audio.play('win');
        } else audio.play('hit');
        return;
      }
    if (b.y - BALL > 1) {
      rest();
      if (lives > 1) {
        setLives(lives - 1);
        setPhase('aiming');
        audio.play('hit');
      } else {
        setLives(0);
        setRecord(points.current > 0 && beats('breakout', points.current, readTries('breakout', level).best));
        setTries(keepTry('breakout', level, points.current));
        setPhase('over');
        audio.play('lose');
      }
    }
  };
  useGameLoop((dt) => {
    if (held.current) slide(paddle.current + held.current * dt * 1.15);
    falling.current = falling.current.map((f) => ({ ...f, age: f.age + dt })).filter((f) => f.age < FADE);
    // Two half steps: a fast ball never jumps over a brick.
    if (phase === 'playing') for (let i = 0; i < 2; i++) step(dt / 2);
    draw();
  }, phase === 'playing' || phase === 'aiming');
  useEffect(draw, [draw, phase, wall]);

  const shoot = () => {
    const lean = Math.random() * 0.6 - 0.3;
    ball.current.vx = Math.sin(lean) * pace.current;
    ball.current.vy = -Math.cos(lean) * pace.current;
    setPhase('playing');
  };
  const start = () => {
    setWallTo(1, true);
    setPhase('aiming');
  };
  const next = () => {
    setWallTo(wall + 1, false);
    setPhase('aiming');
  };
  const press = () => {
    if (phase === 'aiming') shoot();
    else if (phase === 'playing') setPhase('waiting');
    else if (phase === 'waiting') setPhase('playing');
    else if (phase === 'cleared') next();
    else start();
  };
  useGamepad({ onAxis: (x) => slide((x + 1) / 2), onAction: press, enabled: phase !== 'ready' });

  const live = phase === 'playing' || phase === 'aiming';
  const cover =
    phase === 'ready' ? { action: 'Play', onAction: start }
    : phase === 'waiting' ? { title: 'Waiting for you', action: 'Go on', onAction: () => setPhase('playing'), other: { label: 'Start again', onPress: start } }
    : phase === 'cleared' ? { title: `Wall ${wall} is down`, say: 'The next one is a little faster.', action: 'Next wall', onAction: next }
    : phase === 'over' ? { title: record ? `${score}, your best so far` : `You got ${score}`, say: !record && tries.best ? `Your best is ${tries.best}` : undefined, action: 'Play again', onAction: start }
    : null;

  return (
    <GameShell
      title="Brick breaker"
      say="Keep the ball up and take the wall down. The upper rows are worth more."
      score={{ label: 'Score', value: score }}
      more={[{ label: 'Balls', value: lives }, ...(wall > 1 ? [{ label: 'Wall', value: wall }] : [])]}
      tries={tries}
      levels
      cover={cover}
      ready={phase === 'ready'}
      playing={live}
      onAway={() => setPhase((p) => (p === 'playing' ? 'waiting' : p))}
      onRestart={start}
      onKeyDown={(e) => {
        const k = dirFromKey(e.key);
        if (k === 'action' && !e.repeat) press();
        else if (k === 'left' || k === 'right') held.current = k === 'left' ? -1 : 1;
      }}
      onKeyUp={(e) => {
        const k = dirFromKey(e.key);
        if (k === 'left' || k === 'right') held.current = 0;
      }}
      keys={[['Left, right', 'move'], ['Space', 'shoots, stops']]}
      audio={audio}
    >
      {({ width, height }) => (
        <canvas
          role="img"
          aria-label={`Brick breaker, score ${score}, ${lives} balls left`}
          ref={(el) => {
            canvas.current = el;
            size.current = { w: width, h: height };
            if (el) {
              if (!ball.current.vx && !ball.current.vy) rest();
              draw();
            }
          }}
          style={{ width, height, display: 'block' }}
          onPointerMove={(e) => {
            if (!live) return;
            const box = e.currentTarget.getBoundingClientRect();
            slide((e.clientX - box.left) / box.width);
          }}
          onPointerDown={() => {
            if (phase === 'aiming') shoot();
          }}
        />
      )}
    </GameShell>
  );
};
