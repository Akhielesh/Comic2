/** The Gallery's sample of a game built in chat (WebsiteCard): steer a boat, catch the lanterns, miss three and it ends. */
export const SAMPLE_GAME = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Lantern River</title>
<style>
:root { --night: #10203a; --water: #1a3357; --glow: #ffc46b; --paper: #f7ead2; }
* { box-sizing: border-box; }
html, body { height: 100%; margin: 0; }
body { background: var(--night); color: var(--paper); font: 17px/1.5 Georgia, serif; overflow: hidden; }
canvas { position: fixed; inset: 0; width: 100%; height: 100%; touch-action: none; }
.top { position: fixed; inset: 0 0 auto; display: flex; justify-content: space-between; padding: 18px 24px; font-size: 20px; font-variant-numeric: tabular-nums; }
.panel { position: fixed; inset: 0; display: grid; place-content: center; justify-items: center; gap: 14px; text-align: center; padding: 24px; }
.panel[hidden] { display: none; }
h1 { margin: 0; font-weight: 400; font-size: clamp(44px, 9vw, 92px); letter-spacing: -0.03em; line-height: 1; }
p { margin: 0; max-width: 34ch; }
button { min-height: 52px; padding: 0 28px; border: 0; border-radius: 999px; background: var(--glow); color: #2a1802; font: 600 18px Georgia, serif; cursor: pointer; }
button:focus-visible { outline: 3px solid var(--paper); outline-offset: 4px; }
</style>
</head>
<body>
<canvas id="river" aria-label="The river"></canvas>
<div class="top"><span id="score">0 lanterns</span><span id="lives">3 left</span></div>
<div class="panel" id="panel"><h1 id="title">Lantern River</h1><p id="hint">Steer with the arrow keys or your finger. Catch the lanterns. Miss three and the river keeps them.</p><button id="start">Start game</button></div>
<script>
const $ = (id) => document.getElementById(id);
const canvas = $('river'), pen = canvas.getContext('2d');
let w = 0, h = 0, boat = 0.5, steer = 0, lamps = [], score = 0, lives = 3, playing = false, last = 0, next = 0;
function size() {
  const d = window.devicePixelRatio || 1;
  w = innerWidth; h = innerHeight; canvas.width = w * d; canvas.height = h * d; pen.setTransform(d, 0, 0, d, 0, 0); draw();
}
function draw() {
  pen.fillStyle = '#10203a'; pen.fillRect(0, 0, w, h);
  pen.fillStyle = '#1a3357';
  for (let i = 0; i < 9; i++) pen.fillRect(((i * 173 + last / 40) % (w + 160)) - 160, (i + 0.5) * h / 9, 150, 2);
  for (const l of lamps) {
    const glow = pen.createRadialGradient(l.x * w, l.y * h, 2, l.x * w, l.y * h, 46);
    glow.addColorStop(0, 'rgba(255,196,107,.9)'); glow.addColorStop(1, 'rgba(255,196,107,0)');
    pen.fillStyle = glow; pen.fillRect(l.x * w - 46, l.y * h - 46, 92, 92);
    pen.fillStyle = '#ffc46b'; pen.fillRect(l.x * w - 9, l.y * h - 13, 18, 26);
  }
  const x = boat * w, y = h - 70;
  pen.fillStyle = '#f7ead2'; pen.beginPath(); pen.moveTo(x - 52, y); pen.lineTo(x + 52, y); pen.lineTo(x + 32, y + 24); pen.lineTo(x - 32, y + 24); pen.fill();
  pen.beginPath(); pen.moveTo(x, y - 48); pen.lineTo(x + 28, y - 6); pen.lineTo(x, y - 6); pen.fill();
}
function start() {
  boat = 0.5; lamps = []; score = 0; lives = 3; playing = true; next = 0; $('panel').hidden = true; tell(); last = performance.now(); requestAnimationFrame(tick);
}
function tell() { $('score').textContent = score + (score === 1 ? ' lantern' : ' lanterns'); $('lives').textContent = lives + ' left'; }
function tick(now) {
  if (!playing) return;
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  boat = Math.max(0.05, Math.min(0.95, boat + steer * dt * 0.8));
  if (now > next) { lamps.push({ x: 0.08 + Math.random() * 0.84, y: -0.05, v: 0.16 + score * 0.006 }); next = now + Math.max(500, 1300 - score * 30); }
  lamps = lamps.filter((l) => {
    l.y += l.v * dt;
    if (l.y * h > h - 78 && Math.abs(l.x - boat) * w < 62) { score++; tell(); return false; }
    if (l.y > 1.05) { lives--; tell(); return false; }
    return true;
  });
  draw();
  if (lives <= 0) { playing = false; $('title').textContent = 'Game over'; $('hint').textContent = 'You saved ' + score + '.'; $('start').textContent = 'Play again'; $('panel').hidden = false; $('start').focus(); return; }
  requestAnimationFrame(tick);
}
const way = { ArrowLeft: -1, a: -1, ArrowRight: 1, d: 1 };
addEventListener('keydown', (e) => { if (way[e.key]) { steer = way[e.key]; e.preventDefault(); } });
addEventListener('keyup', (e) => { if (way[e.key] === steer) steer = 0; });
canvas.addEventListener('pointermove', (e) => { boat = e.clientX / w; });
canvas.addEventListener('pointerdown', (e) => { boat = e.clientX / w; });
$('start').addEventListener('click', start);
addEventListener('resize', size);
size();
</script>
</body>
</html>`;

/** The same game with a slip only running it can find: the first lantern caught or missed stops it. */
export const SAMPLE_BROKEN_GAME = SAMPLE_GAME.replace("function tell() { $('score')", "function tell() { $('points')");
