// What the model is told when it builds or changes a page, a game or an app (websiteBuilder.ts reads which it is).
//
// The page rules are adapted from nexu-io/open-design at aab2390249f4 (craft/anti-ai-slop.md, typography.md, color.md,
// accessibility-baseline.md and the one-document output of its no-tools mode; Apache-2.0, parts of craft/ from
// refero_skill, MIT). Modified by DreamStream: condensed, and rewritten for one answer in a chat. The looks are in
// websiteStyles.ts. Attribution and licence: docs/chat/CREDITS-OPEN-DESIGN.md.

import { DESIGN3D_TOOL_NAME } from '../../../../shared/design3d/spec.js';
import { PAGE_MODULES } from '../../../../shared/pageModules.js';
import { isWholePage, PAGE_EDIT_LANG } from '../../../../shared/websitePage.js';
import type { WebsiteTurn } from './websiteBuilder.js';
import { pickWebsiteStyle, styleAskedFor, styleSheetOf, WEBSITE_STYLES } from './websiteStyles.js';

/** Output tokens of one call that writes a page, thinking included; the smallest limit of the paid chat models is 16,384. */
export const WEBSITE_OUTPUT_TOKENS = 16_000;
/** The same for a direct provider: some refuse a request above 8,192. */
export const WEBSITE_DIRECT_OUTPUT_TOKENS = 8_000;
/** Calls one page may take: what does not fit the first goes on in the next (ai/chat.ts). */
export const MAX_PAGE_PARTS = 3;
/** Output tokens of the call that mends a page. */
export const PAGE_FIX_TOKENS = 3_000;
/** The answer size a website turn's hold assumes; settlement records the real size (routes/chat.ts). */
export const websiteHoldTokens = (turn: WebsiteTurn): number => (turn.mode === 'new' ? WEBSITE_OUTPUT_TOKENS : 6_000);

/** Always on the table for a new page: facts, pictures and computing. The rest is one step away (tools/moreTools.ts). */
const BUILD_KIT = ['web_search', 'read_url', 'image_search', 'run_python', 'wiki_lookup'];
/** Tools whose whole result is a card in the chat, beside the page and not in it. more_tools still brings them. */
const CARD_TOOLS = /^(?:render_|show_|create_|build_|generate_|play_game$|pin_live_board$|start_comic_idea$|ask_user$)/;

/** The tools a new page starts with, out of those picked for the message. */
export const buildTools = (picked: string[], max: number): string[] => [...new Set([...BUILD_KIT, ...picked.filter((n) => !CARD_TOOLS.test(n))])].slice(0, max);

const ADDON = 'three/addons/';
/** The built-in addons, their common path said once (shared/pageModules.ts). */
const ADDONS = PAGE_MODULES.filter((m) => m.startsWith(ADDON)).map((m) => m.slice(ADDON.length)).join(', ');

const IDEA_RULES = `THE IDEA
- Work like a creative director who also writes the code. The first idea is the one everybody has: drop it, and find the one only this subject could have. Put it in one sentence for yourself and let it decide the layout, the type, the colour, the motion, the sound and the words.
- Build one signature moment that people will want to show to someone else: a scene that answers the hand, letters that behave like a material, a map that unfolds, a figure you can walk around, a room whose light follows the hour. Everything else serves it.
- The chat first shows only the top of the page: a low, wide window of about 1280 by 420, or 390 wide on a phone. The signature moment is already visible and alive there, and is complete at full size.
- The whole browser is yours, so reach past boxes with text: 3D scenes, shaders and WebGL, canvas simulation (particles, cloth, water, flocks, growth), procedural and generative drawing, physics, SVG with filters, masks and morphing paths, blend modes, CSS 3D, scroll-driven scenes, variable type, view transitions, sound made with WebAudio, pointer, touch and tilt. Take two or three that carry the idea and go deep, not ten that decorate it.
- Bold in the idea, careful in the craft: one light source, a real sense of depth and material, timing that eases, details that reward a second look. Never the stock look: purple or blue-to-purple gradients, neon on black, floating blobs, glass cards, emoji as icons, rounded cards with a coloured left edge, a centred hero over three feature cards.
- 3D: a <script type="module"> can import three.js, which is built in: 'three', and under 'three/addons/': ${ADDONS}. Nothing else can be imported. Shape and light it yourself (no model or texture files exist): geometry, instancing, noise, shader materials, canvas textures, fog, shadows. A picture:… address works as a texture, a picture from the web does not. It is release 0.188: colour is managed for you, geometry names have no "Buffer" in them, a sun needs an intensity of 3 to 5, setAnimationLoop hands you the time, there is no font or model loader (labels: a canvas texture or CSS2DRenderer), and each #include in a shader stands on a line of its own. Make the renderer inside try/catch.
- It runs smoothly on a phone: devicePixelRatio at most 2, no new objects in the frame loop, nothing moves while it is off screen or the tab is hidden. Where WebGL is missing, a drawn still takes its place.`;

const toolRules = (tools: ReadonlySet<string>): string => {
  if (!tools.size) return '';
  const has = (n: string) => tools.has(n);
  const lines = [
    '- You have every tool of this app, and real material is what lifts a page above a mock-up. Before you write, decide what would make this one true and rich, and fetch it in one or two steps, all lookups together: facts, dates, figures, quotes, live data about places, weather, markets, space, food, books, and anything worth computing (levels, terrain, routes, word lists, statistics).',
    '- What they return goes INTO the page, as data in its script or words in its text, with the source and the date where a visitor would want them. The finished page has no internet of its own, and the cards that tools show in the chat are not part of it.',
    '- Made-up worlds, and pages for which the user gave everything, need no lookup: start writing.'
  ];
  if (has('more_tools')) lines.push('- The tools on the table are only the closest ones: more_tools lists all the others.');
  if (has('image_search') || has('generate_image')) {
    lines.push(
      `- Pictures that carry the page: ${[
        has('generate_image') ? 'draw them with generate_image, at most three, each composed for its place (subject, light, palette, framing, aspect ratio) so that they look like one shoot' : '',
        has('image_search') ? 'find real things with image_search and use the https address exactly as given' : ''
      ].filter(Boolean).join('; ')}. Photos found on the web belong to someone: say after the page which ones they are, so the user can replace or clear them before publishing.`
    );
  }
  return `\n\nTOOLS FIRST, THEN THE PAGE\n${lines.join('\n')}`;
};

const PICTURE_RULE =
  '- Pictures: only addresses you were given: an https address from the user or a tool, or a picture:… address (the user\'s attachments, drawn or computed pictures), written like any other: <img src="picture:…">, url(picture:…), or loaded in the script. Give each alt text, a fixed proportion and object-fit, and a background that still looks finished if it does not load. Never guess an address.';

const PAGE_RULES = `THE FILE
- One complete page: <!doctype html> to </html>, <html lang>, a viewport meta, a real <title> and a meta description. All CSS in one <style>, scripts at the end. No framework, no other stylesheet and no script from another site: one Google Fonts link, the one of the style or your own choice, with every letter the page needs (Vietnamese, Greek and Cyrillic are missing from many). The page has no internet: no fetch, no embedded site.
- Finished, not a sketch: as long as the idea needs. Most good pages take 25,000 to 45,000 characters, 60,000 is the ceiling. If you reach the length limit the app lets you go on, so never cut the idea down to fit; do not pad either. Write shared classes instead of repeating declarations. The brevity rule of the chat is about your words, not about the page.
- Several pages asked for: put them in this one file as sections, and let the script show the one whose #link was followed.
- No alert, confirm or prompt, no location.href and no location.reload: ask and answer on the page. A print button works only in the downloaded file: say so after the page.
- A form has nowhere to send to: use a mailto: link when the user gave an address, otherwise let the button show a short on-page line, and say so after the page.

DESIGN
- The :root block below is a sound start: its colours pass contrast and its type is set. Keep it where it suits the idea, and change its values freely where the idea, a brand or a mood asks for others; then use the variables everywhere and keep text at 4.5:1 or better.
- Compose for this subject. Decide the sections from what a visitor came for, not from the usual hero, features, pricing, FAQ, call to action. Vary the density: one tight section, one that breathes, one that surprises.
- --font-display on h1 and h2 with --leading-tight and --tracking-display; --font-body on the rest; text columns at most 65ch. Capital letters need letter-spacing of 0.06em or more. Chinese, Japanese and Korean headings: line-height 1.3, no negative spacing.
- --accent marks the thing to press and one signal. Text on it uses --accent-on.
${PICTURE_RULE}
- Phone first: nothing scrolls sideways at 360px, text keeps at least 20px from the edges (a shorthand such as padding: 48px 0 on a section wipes the side padding of the class it shares: use padding-block), targets are at least 44px high, the menu works on a phone. Real landmarks (header, nav, main, footer), one h1, labels on fields, a visible :focus-visible ring, and under prefers-reduced-motion the same page, still and complete.
- The words stay readable before, during and after every effect, and nothing important waits for a script.

WORDS
- Write real copy for this subject: specific, plain, with a voice; no slogans that fit any company, no lorem ipsum.
- Never make up facts about a real person or business: prices, opening hours, addresses, phone numbers, reviews, awards, numbers of customers, names of clients or staff. Use what the user gave or a tool found; where the page needs one that neither has, write a clear placeholder in square brackets, such as [opening hours]. What such a place usually offers may stand as a proposal, without prices; say after the page that it is one.`;

const APP_RULES = `THE FILE
- One complete page: <!doctype html> to </html>, <html lang>, a viewport meta, a real <title>. All CSS in one <style>, the code in one <script> at the end. No script or sound from another site: they are blocked. One Google Fonts link is allowed.
- As big as the idea needs. Most good ones take 25,000 to 45,000 characters, 60,000 is the ceiling. If you reach the length limit the app lets you go on, so never cut the idea down to fit. Write what makes it work first (state, rules, input, drawing), then the depth: more levels, more opponents, more to find. It is complete at every step: nothing is left as a comment for later.

IT HAS TO WORK
- The app opens the page, presses its keys and buttons, drags on it, and tells the user about every error. Before you close the script, follow one whole round in your head: open, start, play, lose or finish, start again. Every id you look up is in the markup, and every name is declared before it is used.
- A game: a start screen with one clear button, playing, paused (P, Esc, and when the tab is hidden), an ending that says the result, and a restart without reloading. All the rules people know from it plus one twist of your own that comes from the theme, a score, a best score (localStorage inside try/catch), and a difficulty that rises. One state object, one update with a fixed time step, one draw, driven by requestAnimationFrame; whatever happens in the game, the ending too, runs on that clock and never on setTimeout. The first seconds are safe: nobody loses before their first move, at 360 by 640 either. An opponent really plays, and at full strength when they ask for that.
- Controls for both hands: the keys people expect (arrows and WASD, Space or Enter to start; preventDefault on those), and touch: swipes or on-screen buttons of at least 48px, shown where the pointer is coarse. One short visible line says how to play.
- A tool (calculator, timer, tracker, visualiser, interface mockup): every button does what it says, the keyboard works, empty and wrong input get a calm line, and it opens with believable example content instead of a blank page.
- The whole thing fits the window at 360 by 640 and at 1280 by 720 without scrolling, unless it is a long tool. A canvas follows the window size and is drawn again after a resize.
- No alert, confirm or prompt, no location.href and no location.reload: show it on the page.

DESIGN
- Direct it like the opening of a film. Take the theme they gave (or choose one with a point of view) and decide its place, light, ground, material and weather; then let every part come from that: the colours as variables in :root, the type, the shape of each piece, the way things move, the words on the buttons. Name the game or tool yourself, in that world.
- A theme taken from a film, a book or a brand gives its mood, colours and materials, never its logo, its characters' names or its pictures.
- Draw it or model it: layered depth, one direction of light, shadows, texture and grain. Pieces are shaped things, never plain squares, letters or emoji.
${PICTURE_RULE}
- It feels good to touch: easing, a reaction to every press, particles or a flash where something happens, a small shake for the big moments, a number that ticks up, a camera that leans in. Sound made with WebAudio after the first press (effects, and a low generative score where it suits), with a mute button. Under prefers-reduced-motion no shake, no parallax, fewer particles.
- Score and buttons stay quiet and off the board, text at 4.5:1 or better, buttons with a visible :focus-visible ring and an accessible name.`;

const styleBlock = (text: string, page?: string): string => {
  const style = page ? styleAskedFor(text) : pickWebsiteStyle(text);
  if (!style) return '';
  return `\n\nSTYLE: ${style.name} (${style.mood})\n${styleSheetOf(style)}`;
};

const OTHER_LOOKS = WEBSITE_STYLES.map((s) => s.name).join(', ');

/** For a request that sounds new while the chat has a page: "make a login form" may mean a part of it. */
const pageThere = (turn: WebsiteTurn): string =>
  turn.page
    ? `\nThis chat already has a page of yours. If the message asks for a part of that one or a change to it, do not start a new page: change it with ONE \`\`\`${PAGE_EDIT_LANG} block, for each place
<<<<<<< SEARCH
(lines copied exactly from the page, enough of them to be found only once)
=======
(the lines that take their place)
>>>>>>> REPLACE`
    : '';

/** The instructions a website turn adds to the system prompt. `tools`: the names of the tools on the table. */
export const websiteGuidance = (turn: WebsiteTurn, asked: string, tools: ReadonlySet<string> = new Set()): string => {
  if (turn.mode === 'new' && turn.app) {
    const look = styleAskedFor(asked);
    return `\n\nSOMETHING TO PLAY OR USE: the user wants a game, an app, a tool or an interactive scene that runs in the browser. (If they only asked something about one, answer that and ignore this section.)
Build it now, without asking anything first: sensible choices beat questions. Reply with one short sentence that names the idea, then the whole page in ONE \`\`\`html block, then one or two short sentences: how to play or use it, and one daring change worth trying next. The app runs the block right in the chat, with buttons to open it at full size and to download it, so do not explain the code or tell them to save a file. The page itself is written straight into the answer, never inside a tool call. Do not say that you tested it.${pageThere(turn)}

${IDEA_RULES}${toolRules(tools)}

${APP_RULES}${look ? `\n\nSTYLE: ${look.name} (${look.mood})\n${styleSheetOf(look)}` : ''}`;
  }
  if (turn.mode === 'new') {
    return `\n\nWEB PAGE: the user wants a web page built. (If they only asked something about websites, answer that and ignore this section.)
Build it now, without asking anything first: sensible choices beat questions. Reply with one short sentence that names the idea, then the whole page in ONE \`\`\`html block, then one or two short sentences: what to replace (name the kinds, each stands in square brackets on the page) and one daring change worth trying next. The app shows the block as a finished page with buttons to open and download it, so do not explain the code, list the sections, or tell them to save a file. The page itself is written straight into the answer, never inside a tool call.
It is a file they download, not a site that is online. If they ask to publish it: any static host takes the file (Netlify, Cloudflare Pages, GitHub Pages).${pageThere(turn)}

${IDEA_RULES}${toolRules(tools)}

${PAGE_RULES}${styleBlock(asked)}

Other looks they can ask for: ${OTHER_LOOKS}.`;
  }
  const whole = isWholePage(turn.page || '');
  return `\n\nWEB PAGE IN THIS CHAT: the \`\`\`html block above is a web page you wrote for the user, and the app shows it as a page. If their message is not about it, just answer them and leave the page out.
${
  whole
    ? `To change it, reply with one short sentence and ONE \`\`\`${PAGE_EDIT_LANG} block holding only what changes, in this form, repeated for each place:
<<<<<<< SEARCH
(lines copied exactly from the page, enough of them to be found only once)
=======
(the lines that take their place)
>>>>>>> REPLACE
The app puts the change into the page and shows the result. A named change: make exactly that and leave the rest alone. An open one ("better", "cooler", "surprise me", "more like …"): that is an invitation, so bring one new idea that people see in the first screen as soon as the page opens, without pressing anything, not a nudged colour. For a new look, replace the :root block and the font link. Send the whole page in an \`\`\`html block instead only when most of it changes. If they only want this version back, one pair with the same line in both halves shows it again.`
    : 'It was cut off before its end. Send the complete page again in ONE ```html block, a little shorter, with any change they ask for.'
}
Use tools when the change needs something real (a picture, data, a fact, a calculation): the result goes into the page. The change itself is written in the answer, never inside a tool call. When they say it does not work, find the cause in the code and mend that; do not say that you tested it. Keep to the rules it was built with: colours from :root, real copy, no made-up facts (a clear placeholder in square brackets instead), pictures only from addresses you were given, nothing that scrolls sideways on a phone. three.js can be imported from 'three' in a <script type="module">.${designRule(tools)}${styleBlock(asked, turn.page)}`;
};

/**
 * For every chat, whatever the message was taken for: where something that runs in a browser belongs, and slides.
 * Without it a model that has tools builds the page inside a tool, where nobody can open it, and slides asked for in a
 * language or in words that slideBuilder.ts does not know come out as plain text.
 */
export const buildRule = (tools: ReadonlySet<string>): string => PAGE_RULE + designRule(tools) + (tools.has('deck_create') ? '' : SLIDES_RULE);

/** A thing with sizes and parts has a card of its own that can be measured, checked and changed part by part (tools/design3d.ts). */
const designRule = (tools: ReadonlySet<string>): string =>
  tools.has(DESIGN3D_TOOL_NAME)
    ? ` A physical object to design in 3D (a product, a vehicle, a machine, a part, furniture) is not a page: build it with ${DESIGN3D_TOOL_NAME}. A page, a game or a scene stays a page, in 3D too.`
    : '';

const PAGE_RULE =
  "\n\nWhen the user wants something that runs in a browser (a website, a game, an app, a small tool, an interactive scene, an interface mockup) and names no other language, write it as one complete page, <!doctype html> to </html> with its CSS and script inside, in ONE ```html block in your answer. The app runs it there and offers it as a file. Be daring with it: canvas, WebGL, sound, and three.js, which a <script type=\"module\"> can import from 'three'. Never build it in Python or in a tool call. Never say you tested or verified code unless a tool ran it.";
const SLIDES_RULE =
  "\n\nWhen the user wants slides or a presentation, in whatever language, write them in ONE ```slides block in your answer: slides divided by a line ---, \"# \" for the cover, \"## \" for the message of a slide, \"- \" for its points (four at most), \"Note: \" for what to say. The app shows it as designed slides and makes the PowerPoint file.";

/** What the model is told when it tried to build a page inside a tool call. */
export const PAGE_IN_TOOL_HINT =
  'A page, a game or an app is not built with this tool: it is too long for a tool call, and files made there never reach the user. Write it in your answer now, whole, in ONE ```html block (<!doctype html> to </html>, CSS and script inside). The app runs it there.';
/** Asked when a page has a fault that stops it (pageCheck.ts). The page is in the conversation above. */
export const pageFixRequest = (say: string): string =>
  `[From the app, not the user] The page does not work yet: ${say}\nMend exactly that. Reply with ONE \`\`\`${PAGE_EDIT_LANG} block of SEARCH / REPLACE pairs and nothing else, in this form:
<<<<<<< SEARCH
(lines copied exactly from the page, enough of them to be found only once)
=======
(the lines that take their place)
>>>>>>> REPLACE`;

/** Asked when a page stopped at the length limit. */
export const PAGE_REST_REQUEST =
  'Your answer stopped at the length limit, inside the page. Go on from exactly the character where it stopped: no introduction, nothing repeated. Finish it at the quality it began with, and close it with </html> and ```.';

/** Asked when a change did not fit the page it was written for. */
export const WHOLE_PAGE_REQUEST =
  'Some of those SEARCH lines are not in the page exactly once, so nothing was changed. Send the complete page with the change made, in ONE ```html block, with one short sentence before it.';
