/** The Gallery's sample of a page built in chat (WebsiteCard): the Warm look, for a bakery that does not exist. */
export const SAMPLE_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Bluebird Bakery</title>
<meta name="description" content="Naturally leavened bread and morning pastries, baked twice a day.">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Newsreader:opsz,wght@6..72,400;6..72,500&family=Figtree:wght@400;500;600&display=swap">
<style>
:root { --bg: #fbf6ee; --surface: #fffdf8; --tint: #f1e3cf; --fg: #201914; --fg-2: #4c4037; --muted: #75685e; --border: #ded2c3; --accent: #9b5b32; --accent-on: #ffffff; --font-display: "Newsreader", Georgia, serif; --font-body: "Figtree", system-ui, sans-serif; --gutter: clamp(16px, 4vw, 36px); --section-y: clamp(56px, 9.7vw, 112px); }
* { box-sizing: border-box; }
html { scroll-behavior: smooth; }
body { margin: 0; background: var(--bg); color: var(--fg); font: 17px/1.62 var(--font-body); }
.wrap { max-width: 1160px; margin: 0 auto; padding: 0 var(--gutter); }
header .wrap { display: flex; align-items: center; justify-content: space-between; min-height: 72px; gap: 16px; }
.name { font: 500 24px/1 var(--font-display); letter-spacing: -0.02em; }
nav a { display: inline-flex; align-items: center; min-height: 44px; padding: 0 12px; color: var(--fg-2); text-decoration: none; }
nav a:hover { color: var(--accent); }
h1, h2 { font-family: var(--font-display); font-weight: 400; letter-spacing: -0.025em; line-height: 1.02; margin: 0; }
h1 { font-size: clamp(44px, 8vw, 92px); max-width: 11ch; }
h2 { font-size: clamp(32px, 3.6vw, 42px); }
.hero { display: grid; grid-template-columns: 1.4fr 1fr; gap: 48px; align-items: end; padding-block: 48px var(--section-y); }
.hero p { max-width: 42ch; color: var(--fg-2); margin: 24px 0 28px; }
.button { display: inline-flex; align-items: center; min-height: 48px; padding: 0 22px; border-radius: 14px; background: var(--accent); color: var(--accent-on); font-weight: 600; text-decoration: none; }
.loaf { width: 100%; height: auto; display: block; }
.bake { background: var(--surface); border-block: 1px solid var(--border); padding: var(--section-y) 0; }
.bake .wrap { display: grid; grid-template-columns: 1fr 1.6fr; gap: 48px; }
dl { margin: 0; }
dl div { display: grid; grid-template-columns: 1fr auto; gap: 4px 24px; padding: 20px 0; border-top: 1px solid var(--border); }
dt { font: 500 24px/1.2 var(--font-display); }
dd { margin: 0; color: var(--muted); }
dd.time { font-variant-numeric: tabular-nums; color: var(--fg-2); }
dd.what { grid-column: 1 / -1; max-width: 52ch; }
footer { padding: 48px 0; color: var(--fg-2); }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
@media (max-width: 760px) { .hero, .bake .wrap { grid-template-columns: 1fr; gap: 32px; } .loaf { max-width: 280px; } nav a { padding: 0 8px; } }
@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } }
</style>
</head>
<body>
<header><div class="wrap"><div class="name">Bluebird Bakery</div><nav><a href="#bakes">Today</a><a href="#visit">Visit</a></nav></div></header>
<main>
<section class="wrap hero"><div><h1>Bread worth getting up for.</h1><p>Three flours, a starter we feed every morning, and an oven that is never quite off. The first loaves come out before the street wakes up.</p><a class="button" href="#bakes">See what is baking</a></div>
<svg class="loaf" viewBox="0 0 320 240" role="img" aria-label="A round loaf with a leaf cut into its crust"><ellipse cx="160" cy="206" rx="132" ry="14" fill="#f1e3cf"/><path d="M28 168C28 84 92 40 160 40s132 44 132 128c0 24-24 34-132 34S28 192 28 168Z" fill="#c98d58"/><path d="M160 66c-6 40-6 76 0 112M160 92c-22-4-40 2-56 18M160 92c22-4 40 2 56 18M160 124c-26-4-48 4-64 22M160 124c26-4 48 4 64 22" fill="none" stroke="#fbf6ee" stroke-width="7" stroke-linecap="round"/></svg></section>
<section class="bake" id="bakes"><div class="wrap"><h2>On the shelf today</h2><dl>
<div><dt>Country sourdough</dt><dd class="time">from 7:00</dd><dd class="what">Wheat, rye and a long night in the cold. Dark crust, open crumb.</dd></div>
<div><dt>Cardamom knots</dt><dd class="time">from 7:30</dd><dd class="what">Twisted by hand, brushed with syrup while they are still hot.</dd></div>
<div><dt>Seeded rye</dt><dd class="time">from 11:00</dd><dd class="what">Dense and a little sour. Keeps for a week, if it lasts that long.</dd></div>
</dl></div></section>
</main>
<footer id="visit"><div class="wrap">Bluebird Bakery, [street address]. Open [opening hours].</div></footer>
</body>
</html>`;

/** The same page sending itself away as soon as it opens. An empty page stands for the other site: a sample loads nothing. */
export const SAMPLE_LEAVING_PAGE = SAMPLE_PAGE.replace('</body>', "<script>location.replace('about:blank')</script>\n</body>");
