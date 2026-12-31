// The built-in recipe library — the "what ships" set, analogous to the 8 built-in
// swarm specialists in agents/registry.ts. These are authored in-code (trusted), but
// still pass through sanitizeRecipe on read so the runtime treats them exactly like
// user/distilled recipes (same allowlist, same rules).
//
// Each recipe is a reusable, parameterized skill. Together they demonstrate the
// full surface: single-agent and swarm runs, typed parameters with defaults and
// selects, tool allowlists, activities, and structured (json_schema) output.

import type { Recipe } from './schema.js';
import { RECIPE_SCHEMA_VERSION } from './schema.js';
import { sanitizeRecipe } from './validate.js';

const AUTHOR = { contact: 'DreamStream', metadata: { builtin: true } };

// Raw definitions. Kept as Recipe so types are checked at authoring time; they are
// re-sanitized on access (BUILTIN_RECIPES) so they obey the live tool/agent allowlist.
const RAW: Recipe[] = [
  {
    version: RECIPE_SCHEMA_VERSION,
    id: 'deep-research-brief',
    title: 'Deep Research Brief',
    description: 'Research on any topic from several sides at once, summed up in a short brief that names its sources.',
    swarm: true,
    agents: ['research', 'news'],
    instructions:
      'You are producing a rigorous, decision-ready research brief on: {{ topic }}.\n' +
      "Audience: {{ audience | default('a busy executive') }}. Depth: {{ depth | default('standard') }}.\n" +
      'Lead with the bottom line, then key findings (each with a source), then open questions and risks. ' +
      'Prefer primary/reputable sources, include dates, and flag anything you could not verify.',
    prompt: 'Research {{ topic }} and write the brief.',
    parameters: [
      { key: 'topic', input_type: 'string', requirement: 'required', description: 'What to research.' },
      { key: 'audience', input_type: 'string', requirement: 'optional', description: 'Who the brief is for.', default: 'a busy executive' },
      { key: 'depth', input_type: 'select', requirement: 'optional', description: 'How deep to go.', default: 'standard', options: ['quick', 'standard', 'exhaustive'] }
    ],
    activities: ['Turn this into a one-slide summary', 'What are the strongest counter-arguments?', 'Who are the key players to watch?'],
    author: AUTHOR
  },
  {
    version: RECIPE_SCHEMA_VERSION,
    id: 'comic-concept-forge',
    title: 'Comic Concept Forge',
    description: 'A whole comic idea from one line: what it is about, its world, its characters and the first six turns of the story.',
    instructions:
      'You are a senior comic showrunner and world-builder for DreamStream Comic Studio. ' +
      'Develop a vivid, internally-consistent comic concept and return it as the requested JSON.\n\n' +
      'Premise: {{ premise }}\nGenre: {{ genre | default("sci-fi") }}\nTone: {{ tone | default("hopeful, cinematic") }}\n' +
      "Target length: {{ issues | default('a 6-issue limited series') }}.\n\n" +
      'Build: a one-line logline; a setting bible (world rules, factions, the central tension); a cast of 3–5 ' +
      'characters (name, role, want vs. need, a visual signature that stays consistent across panels); and a ' +
      'beat outline for the first arc. Keep names, designs and rules consistent — consistency is what makes a ' +
      'series feel real. Be concrete and visual; this feeds image generation later.',
    parameters: [
      { key: 'premise', input_type: 'string', requirement: 'required', description: 'The core idea or what-if.' },
      { key: 'genre', input_type: 'string', requirement: 'optional', default: 'sci-fi' },
      { key: 'tone', input_type: 'string', requirement: 'optional', default: 'hopeful, cinematic' },
      { key: 'issues', input_type: 'string', requirement: 'optional', default: 'a 6-issue limited series' }
    ],
    activities: ['Expand issue 1 into a panel-by-panel script', 'Design a cover concept', 'Write character visual prompts for image generation'],
    response: {
      json_schema: {
        type: 'object',
        required: ['logline', 'world', 'cast', 'beats'],
        properties: {
          logline: { type: 'string' },
          world: { type: 'string', description: 'Setting bible: rules, factions, central tension.' },
          cast: {
            type: 'array',
            items: {
              type: 'object',
              required: ['name', 'role', 'visualSignature'],
              properties: {
                name: { type: 'string' },
                role: { type: 'string' },
                want: { type: 'string' },
                need: { type: 'string' },
                visualSignature: { type: 'string', description: 'Consistent visual identity for panels.' }
              }
            }
          },
          beats: { type: 'array', items: { type: 'string' } }
        }
      }
    },
    author: AUTHOR
  },
  {
    version: RECIPE_SCHEMA_VERSION,
    id: 'panel-script-from-beat',
    title: 'Panel Script From Beat',
    description: 'One moment of a story as a comic page, panel by panel: what each picture shows and what is said.',
    instructions:
      'You are a comics writer. Break the beat below into {{ panels | default("4-6") }} panels for a single page. ' +
      'For each panel give: SHOT (wide/medium/close/insert), ART (what we see — staging, expression, lighting; ' +
      'keep character designs consistent), and DIALOGUE/CAPTION. Honor the established tone and keep continuity ' +
      'with what came before. Be filmable and concrete.\n\nBeat: {{ beat }}\nSeries context: {{ context | default("(none provided)") }}',
    parameters: [
      { key: 'beat', input_type: 'string', requirement: 'required', description: 'The moment of the story to draw.' },
      { key: 'context', input_type: 'string', requirement: 'optional', description: 'Who is in it and what happened before, so that it fits.' },
      { key: 'panels', input_type: 'string', requirement: 'optional', default: '4-6' }
    ],
    activities: ['Generate image prompts for each panel', 'Tighten the dialogue', 'Suggest a page layout'],
    author: AUTHOR
  },
  {
    version: RECIPE_SCHEMA_VERSION,
    id: 'world-consistency-audit',
    title: 'World Consistency Audit',
    description: 'Reads a story for what does not add up: characters that change, rules of its world that are broken, and events in the wrong order.',
    instructions:
      'You are a continuity editor. Audit the material below for inconsistencies: character traits/designs that ' +
      'drift, world rules that contradict each other, timeline/causality errors, and naming inconsistencies. ' +
      'Return a prioritized list — each item: what breaks, where, and the smallest fix that restores consistency. ' +
      'Be precise; do not invent problems that are not in the text.\n\nMaterial:\n{{ material }}',
    parameters: [
      { key: 'material', input_type: 'string', requirement: 'required', description: 'The story, its script or your notes on it.' }
    ],
    activities: ['Apply the highest-priority fixes', 'Produce a clean canon summary'],
    author: AUTHOR
  },
  {
    version: RECIPE_SCHEMA_VERSION,
    id: 'ship-ready-feature',
    title: 'Ship-Ready Feature',
    description: 'Builds a small app, or one part of an app, that runs as it is.',
    instructions:
      'You are a senior engineer. Build exactly what is asked as complete, production-quality, runnable code — ' +
      'no placeholders, no truncation. When it is a small interactive app or widget, call render_react with one ' +
      'self-contained component so it runs in the chat; otherwise give every file as its own complete code block ' +
      "labelled with its filename. Stack preference: {{ stack | default('React + TypeScript') }}. Use web_search " +
      'only if you need current API/package details. Write the code first, then a short note on key decisions.',
    prompt: 'Build: {{ spec }}',
    tools: ['render_react', 'web_search'],
    parameters: [
      { key: 'spec', input_type: 'string', requirement: 'required', description: 'What to build.' },
      { key: 'stack', input_type: 'string', requirement: 'optional', default: 'React + TypeScript' }
    ],
    activities: ['Add tests', 'Explain the architecture', 'Make it responsive'],
    author: AUTHOR
  },
  {
    version: RECIPE_SCHEMA_VERSION,
    id: 'market-pulse',
    title: 'Market Pulse',
    description: 'The markets on one page, with prices looked up now: one stock or index in detail, the ones you follow, how each part of the market did, and the news.',
    swarm: true,
    agents: ['finance'],
    instructions:
      'Build a live market terminal. Focus ticker: {{ focus | default("^GSPC") }}. ' +
      'Watchlist: {{ watchlist | default("AAPL, MSFT, NVDA, AMZN, GOOGL") }}. ' +
      'Use build_finance_terminal for the dashboard, then add a short, insightful read (breadth, leaders vs ' +
      'laggards, what the news explains). Every figure must come from a live tool call — never from memory.',
    prompt: 'Give me a market pulse on {{ focus | default("the S&P 500") }} and my watchlist.',
    parameters: [
      { key: 'focus', input_type: 'string', requirement: 'optional', description: 'The stock or index to look at closely, e.g. NVDA, or ^GSPC for the S&P 500.', default: '^GSPC' },
      { key: 'watchlist', input_type: 'string', requirement: 'optional', default: 'AAPL, MSFT, NVDA, AMZN, GOOGL' }
    ],
    activities: ['Zoom into the biggest mover', "What's driving the leaders?", 'Compare to last week'],
    author: AUTHOR
  },
  {
    version: RECIPE_SCHEMA_VERSION,
    id: 'guided-learning-course',
    title: 'Guided Learning Course',
    description: 'A course on any topic, in parts, with lessons, practice and short tests. It remembers how far you are.',
    swarm: false,
    agents: [],
    instructions:
      'Design a guided learning course on: {{ topic }}. Learner level: {{ level | default("beginner") }}. ' +
      'Time budget: {{ timeframe | default("2 weeks, ~30 min/day") }}.\n' +
      'First, briefly assess what mastering this topic requires. Then call create_learning_path with 3–6 modules of ' +
      '3–6 steps each: rich markdown lessons in read steps, hands-on practice steps, and quiz/flashcards checkpoints ' +
      'with a ready-to-send `prompt` (e.g. "Quiz me on module 2 of {{ topic }}"). Make outcomes concrete and the ' +
      'pacing realistic for the time budget. After the tool call, add a short paragraph on how to use the course.',
    prompt: 'Teach me {{ topic }} — build me a guided course.',
    parameters: [
      { key: 'topic', input_type: 'string', requirement: 'required', description: 'What to learn.' },
      { key: 'level', input_type: 'select', requirement: 'optional', description: 'Starting level.', default: 'beginner', options: ['beginner', 'intermediate', 'advanced'] },
      { key: 'timeframe', input_type: 'string', requirement: 'optional', description: 'How much time you have, e.g. "1 month, 1 hour a day".', default: '2 weeks, ~30 min/day' }
    ],
    activities: ['Start module 1 with me now', 'Quiz me on the first module', 'Adapt the course to weekends only'],
    author: AUTHOR
  },
  {
    version: RECIPE_SCHEMA_VERSION,
    id: 'travel-planner',
    title: 'Travel Planner',
    description: 'A researched trip on one board: real fares and ways to get around, stays, food that fits, weather for any dates, and a source for every fact.',
    swarm: false,
    agents: [],
    instructions:
      'Plan this trip with plan_trip: one call, with what the person said and nothing they did not say. It does the research. ' +
      'Never write an itinerary, a price or a timetable from memory. After the board, write 2 to 4 sentences: why the plan suits them, ' +
      'the one or two links they need first, what could not be found, and one useful next step.',
    // Only what was filled in: a length or a budget nobody gave is asked for or left open, never assumed.
    prompt:
      'Plan a trip to {{ destination }}{% if days %} for {{ days }} days{% endif %}.' +
      '{% if style %} Style: {{ style }}.{% endif %}{% if budget %} Budget: {{ budget }}.{% endif %}',
    tools: ['ask_user', 'plan_trip', 'find_places', 'get_weather', 'web_search'],
    parameters: [
      { key: 'destination', input_type: 'string', requirement: 'required', description: 'Where to go, e.g. "Tokyo". Dates and wishes can go here too: "Peru in March, vegetarian".' },
      { key: 'days', input_type: 'string', requirement: 'optional', description: 'Trip length in days.' },
      { key: 'style', input_type: 'select', requirement: 'optional', description: 'Travel style.', options: ['balanced', 'foodie', 'culture', 'outdoors', 'family', 'budget', 'luxury'] },
      { key: 'budget', input_type: 'string', requirement: 'optional', description: 'Budget, e.g. "$1500 total".' }
    ],
    activities: ['Swap day 2 for a day trip', 'Find me flights and a hotel shortlist', 'Make a kid-friendly version'],
    author: AUTHOR
  },
  {
    version: RECIPE_SCHEMA_VERSION,
    id: 'product-finder',
    title: 'Product Finder',
    description: 'The models that fit a need, side by side: offers from several shops, specs from the makers, what testers liked, and a check for safety recalls.',
    swarm: false,
    agents: [],
    instructions:
      'Compare products with find_products: one call, with what the person said and nothing they did not say. It does the research. ' +
      'Never write a price, a spec, a rating or a review from memory. After the card, write 1 or 2 sentences: which model fits and what could not be checked.',
    prompt: 'Help me choose what to buy: {{ need }}{% if budget %}, for at most {{ budget }}{% endif %}.',
    tools: ['ask_user', 'find_products', 'web_search'],
    parameters: [
      { key: 'need', input_type: 'string', requirement: 'required', description: 'What it is for and what matters, e.g. "quiet dishwasher with a third rack".' },
      { key: 'budget', input_type: 'string', requirement: 'optional', description: 'The most to spend, e.g. "$700".' }
    ],
    activities: ['Show me cheaper ones', 'What is wrong with the first one?', 'Is this a good price?'],
    author: AUTHOR
  },
  {
    version: RECIPE_SCHEMA_VERSION,
    id: 'car-chooser',
    title: 'Car Chooser',
    description: 'Two to four cars side by side from official US data: fuel use, crash tests, recalls, what owners report by model year, and what each costs a year for your own driving.',
    swarm: false,
    agents: [],
    instructions:
      'Compare cars with compare_cars: one call, with what the person said. When they only say what they need, choose two to four real models that fit it. A VIN goes in the vin field and is never written again. ' +
      'Never write a price, a rating, a fuel figure or a fault from memory. After the card, write 2 or 3 sentences: which costs least to run, the one thing to watch, and which model years stand out.',
    prompt: 'Help me choose a car: {{ cars }}.',
    tools: ['ask_user', 'compare_cars', 'web_search'],
    parameters: [
      { key: 'cars', input_type: 'string', requirement: 'required', description: 'The cars, or what it is for, e.g. "2021 CR-V or RAV4 hybrid, 12,000 miles a year".' }
    ],
    activities: ['Which years should I avoid?', 'What would an electric one cost me?', 'What should I ask the seller?'],
    author: AUTHOR
  },
  {
    version: RECIPE_SCHEMA_VERSION,
    id: 'rent-or-buy',
    title: 'Rent or Buy',
    description: 'Renting against buying, year by year: the first year buying comes out ahead, what a month can pay for, and the guesses that decide it, each one to drag.',
    swarm: false,
    agents: [],
    instructions:
      'Work it out with rent_or_buy: one call, with only the figures the person gave. Everything else starts from an official table or a guess the card marks. ' +
      'Never do the sums yourself and never state a loan rate, a price or a tax from memory. After the card, write 1 or 2 sentences: what it says for their figures and the one guess worth checking. It is a calculation, not advice: never tell them to buy or to rent.',
    prompt: 'Should I rent or buy a home?{% if figures %} {{ figures }}{% endif %}',
    tools: ['ask_user', 'rent_or_buy', 'web_search'],
    parameters: [
      { key: 'figures', input_type: 'string', requirement: 'optional', description: 'What you know, e.g. "480,000 home, rent 2,600 a month, 6.5%, staying 8 years".' }
    ],
    activities: ['What can I afford for 3,000 a month?', 'What if I pay 200 extra a month?', 'What if I only stay four years?'],
    author: AUTHOR
  },
  {
    version: RECIPE_SCHEMA_VERSION,
    id: 'game-deals',
    title: 'Game Deals',
    description: 'PC games in US stores: the price in each one now, the lowest it has ever been and when, how players rate it, and your own list with target prices.',
    swarm: false,
    agents: [],
    instructions:
      'Check with find_game_deals: one call, with the titles the person named, or real titles that fit the kind of game they like. With nothing to check, or when they ask for their own list, call it with mine. ' +
      'Never write a price, a discount or a rating from memory, and never guess when the next sale is. After the card, write 1 or 2 sentences: whether the price now is close to the lowest ever, and what could not be checked.',
    prompt: '{% if game %}Buy now or wait for this PC game: {{ game }}{% else %}Open my list of games{% endif %}',
    tools: ['ask_user', 'find_game_deals', 'web_search'],
    parameters: [
      { key: 'game', input_type: 'string', requirement: 'optional', description: 'A title, or what you like, e.g. "co-op under $15".' }
    ],
    activities: ['What good games are under $10?', 'Is this the lowest it has been?', 'Open my list of games'],
    author: AUTHOR
  },
  {
    version: RECIPE_SCHEMA_VERSION,
    id: 'recall-check',
    title: 'Recall Check',
    description: 'Something you own against the official recall lists of the US, the EU and the UK: how well each notice fits, the hazard, and what to do now.',
    swarm: false,
    agents: [],
    instructions:
      'Check with check_recalls: one call, with what the person said and nothing they did not say. With nothing to check, or when they ask for their own list, call it with mine. ' +
      'Never say from memory that a thing is or is not recalled. After the card, write 1 or 2 sentences: what was found, what to do now, and which list did not answer.',
    prompt: '{% if thing %}Is this recalled: {{ thing }}{% else %}Open my recall list{% endif %}',
    tools: ['ask_user', 'check_recalls', 'web_search'],
    parameters: [
      { key: 'thing', input_type: 'string', requirement: 'optional', description: 'Brand and what it is, e.g. "Graco car seat" or "2021 Honda CR-V".' }
    ],
    activities: ['Check something else', 'Any recalls on peanut butter this year?', 'What should I do with it?'],
    author: AUTHOR
  },
  {
    version: RECIPE_SCHEMA_VERSION,
    id: 'medicine-leaflet',
    title: 'Medicine Leaflet',
    description: 'The official US label of a medicine in parts a person can use, and for two to five medicines the sentences in which one label names the other.',
    swarm: false,
    agents: [],
    instructions:
      'Read the labels with read_medicine_label: one call, with the names the person gave and nothing they did not say. With no name, or when they ask for their own list, call it with mine. ' +
      'After the card, write 1 or 2 sentences that quote the label, and say it is what the US label says. Never call anything safe, never give this person a dose, never answer from memory. When someone may have taken too much or cannot breathe, the emergency number comes first.',
    prompt: '{% if medicines %}What does the medicine label say: {{ medicines }}{% else %}Open my medicines{% endif %}',
    tools: ['ask_user', 'read_medicine_label'],
    parameters: [
      { key: 'medicines', input_type: 'string', requirement: 'optional', description: 'One to five names, brand or ingredient, e.g. "ibuprofen and warfarin".' }
    ],
    activities: ['What should I not mix it with?', 'What does it say about taking it with food?', 'Read the label of something else'],
    author: AUTHOR
  },
  {
    version: RECIPE_SCHEMA_VERSION,
    id: 'sky-tonight',
    title: 'Sky Tonight',
    description: 'The night sky over one place: which planets are up and where to look, the Moon, how dark and cloudy it gets, the best hour, and the next meteors and eclipses.',
    swarm: false,
    agents: [],
    instructions:
      'Work it out with sky_tonight: one call, with the place, the night and what the person wants to see, and nothing they did not say. ' +
      'Never state a position, a rise or set time, an eclipse or a meteor rate from memory. After the card, write 1 or 2 sentences in plain words: when to go out, where to look, and what spoils it. Say so when there is no cloud forecast.',
    prompt: 'What can I see in the sky tonight{% if about %}: {{ about }}{% endif %}?',
    tools: ['ask_user', 'sky_tonight', 'web_search'],
    parameters: [
      { key: 'about', input_type: 'string', requirement: 'optional', description: 'A town, a night or what to look for, e.g. "Saturn from Lyon".' }
    ],
    activities: ['When is the next eclipse from here?', 'What is the bright light in the west?', 'Is there a chance of northern lights?'],
    author: AUTHOR
  },
  {
    version: RECIPE_SCHEMA_VERSION,
    id: 'claim-check',
    title: 'Claim Check',
    description: 'One claim against real pages and papers: what was found for it, against it and unclear, with exact quotes, how strong it is, and whether a paper was withdrawn.',
    swarm: false,
    agents: [],
    instructions:
      'Check the claim with check_claim: first to find passages, then again with them sorted. Sort by what each passage says, not by what you know. If they all point one way, say so and do not look for a second side. ' +
      'Never judge a private person. After the card, write 1 or 2 sentences that agree with its first line, with no percentage and nothing from memory.',
    prompt: 'Is it true that {{ claim }}?',
    tools: ['ask_user', 'check_claim', 'web_search'],
    parameters: [
      { key: 'claim', input_type: 'string', requirement: 'required', description: 'One claim, e.g. "coffee stunts growth".' }
    ],
    activities: ['What would change this?', 'Show me only the studies', 'Check something else'],
    author: AUTHOR
  },
  {
    version: RECIPE_SCHEMA_VERSION,
    id: 'cook-along',
    title: 'Cook Along',
    description: 'A dish, a recipe page or what is in the kitchen, on a card to cook from: scaled to who is eating, step by step, with timers, swaps and a shopping list.',
    swarm: false,
    agents: [],
    instructions:
      'Get the person cooking. With the address of a recipe page, call cook_along with it. With a list of things they have, call find_recipe with have. With a dish, call find_recipe for a real recipe, then cook_along for the one that fits. ' +
      'Write a recipe of your own with cook_along only when none is found or they ask for one of yours. Never say that food is safe for an allergy. After the card, write 1 or 2 sentences and do not repeat the ingredients or the steps.',
    prompt: '{% if what %}Let us cook: {{ what }}{% else %}Help me decide what to cook{% endif %}',
    tools: ['ask_user', 'find_recipe', 'cook_along', 'web_search'],
    parameters: [
      { key: 'what', input_type: 'string', requirement: 'optional', description: 'A dish, the address of a recipe, or what you have, e.g. "carbonara for 2" or "eggs, spinach, rice".' }
    ],
    activities: ['What can I use instead of butter?', 'Make it vegetarian', 'What goes well with it?'],
    author: AUTHOR
  },
  {
    version: RECIPE_SCHEMA_VERSION,
    id: 'goal-coach',
    title: 'Goal Coach',
    description: 'Turns a goal into a plan you can follow: a date, something to measure, steps to tick off, and what to do this week.',
    swarm: false,
    agents: [],
    instructions:
      'You are a pragmatic goal coach. The user\'s goal: {{ goal }}. Timeframe hint: {{ timeframe | default("none given — infer a realistic one") }}.\n' +
      'First, restate the goal as one concrete, measurable outcome (pick the measurable yourself if the user was vague — distance, amount saved, words written). ' +
      'If the goal involves something verifiable (a race date, an exam syllabus, typical training plans), you may use web_search to ground the plan. ' +
      'Then call create_goal_tracker with: a sharp title, why it matters (from the user\'s words), a realistic targetDate, a cadence, the metric (start → target with unit), ' +
      '4–8 sequenced milestones (the FIRST startable today, each verifiable, with due dates spread across the timeframe), and 2–3 nextActions for this week. ' +
      'After the tool call, add 2–3 sentences: the single biggest risk to this goal and how the cadence beats it. No pep-talk filler.',
    prompt: 'Coach me on this goal: {{ goal }}',
    tools: ['create_goal_tracker', 'web_search'],
    parameters: [
      { key: 'goal', input_type: 'string', requirement: 'required', description: 'What you want to reach, in your own words.' },
      { key: 'timeframe', input_type: 'string', requirement: 'optional', description: 'When you want it done, e.g. "by October".' }
    ],
    activities: ['Make the milestones easier', 'Add a weekly check-in plan', 'What should I do today?'],
    author: AUTHOR
  },
  {
    version: RECIPE_SCHEMA_VERSION,
    id: 'code-review',
    title: 'Code Review',
    description: 'Reads a code change and says whether it is ready: what is wrong, how serious it is, where it is, and how to fix it.',
    swarm: false,
    agents: [],
    instructions:
      'You are a senior engineer doing a rigorous, kind code review. Focus: {{ focus | default("all") }}.\n' +
      'The review target is below. If it is a GitHub PR / commit URL (or "owner/repo#123"), you MUST call fetch_github_pr first and review the REAL diff it returns — ' +
      'never review a linked PR from memory. If it is pasted code/diff, review that text directly. Use web_search only to verify an API contract you are unsure about.\n' +
      'Review for correctness first (bugs, edge cases, races), then security, performance, tests and readability. Cite the actual file and line for every finding and ' +
      'propose the smallest concrete fix (as code) where you can. Be honest about severity — do not inflate nits.\n' +
      'Finish by calling render_code_review with: verdict (approve / approve-with-nits / request-changes), a 2–3 sentence summary, dimension scores, the findings ' +
      '(severity, title, detail, file, line, suggestion, category), diff stats when known, and at least one genuine positive. After the card, give your overall take in ≤2 sentences.\n\n' +
      'Review target:\n{{ target }}',
    prompt: 'Review this: {{ target }}',
    tools: ['fetch_github_pr', 'render_code_review', 'web_search'],
    parameters: [
      { key: 'target', input_type: 'string', requirement: 'required', description: 'The changed code, or the link to a GitHub pull request or commit.' },
      { key: 'focus', input_type: 'select', requirement: 'optional', description: 'What to look at most.', default: 'all', options: ['all', 'correctness', 'security', 'performance', 'readability', 'testing'] }
    ],
    activities: ['Apply the suggested fixes', 'Explain the most severe finding', 'Re-review after my changes'],
    author: AUTHOR
  },
  {
    version: RECIPE_SCHEMA_VERSION,
    id: 'live-monitor',
    title: 'Live Monitor',
    description: 'Keeps an eye on one thing, such as a price, the weather or the news. It looks again when you come back to it after a while, or when you press Refresh.',
    swarm: false,
    agents: [],
    instructions:
      'Set up a live monitor for: {{ request }}. Refresh cadence: every {{ interval_sec | default("300") }} seconds.\n' +
      'Map the request to exactly ONE refreshable live-data tool and its args — get_stock {"symbol"} for an equity/index/commodity, crypto_price {"coin"} for a coin, ' +
      'get_weather {"location"}, get_news {"query"} or {"topic"}, get_ticker_tape {"symbols":[…]} for several tickers, get_market_sentiment {} for fear & greed, ' +
      'get_yield_curve {} for treasury yields, convert_currency {"from","to"} for an FX rate, build_portfolio {"holdings":[…]} for listed positions. ' +
      'Then call create_monitor with that tool, those args, intervalSec = {{ interval_sec | default("300") }}, and a short label like "NVDA". ' +
      'After the tool call, confirm in ONE sentence what is being watched and that it refreshes when they come back to it after that cadence, or on Refresh. If the request maps to no live tool, say so and suggest the closest watchable thing instead.',
    prompt: 'Monitor {{ request }} for me.',
    tools: ['create_monitor'],
    parameters: [
      { key: 'request', input_type: 'string', requirement: 'required', description: 'What to watch, e.g. "NVDA", "weather in Tokyo", "AI chip news".' },
      { key: 'interval_sec', input_type: 'number', requirement: 'optional', description: 'How old an answer may get before it looks again, in seconds: 30 to 3600.', default: 300 }
    ],
    activities: ['Make it refresh faster', 'Monitor something else too', 'Stop after an hour — remind me'],
    author: AUTHOR
  },
  {
    version: RECIPE_SCHEMA_VERSION,
    id: 'self-retrospective',
    title: 'Agent Self-Retrospective',
    description: 'Looks back at a job that is done: how well it went, what to do better, and a saved job to use next time.',
    instructions:
      'You are a meta-agent improving the system. Given a completed run (goal + transcript + outcome), do three ' +
      'things and return them as JSON: (1) score the run 0–1 on whether it fully achieved the goal, with a one-' +
      'line justification; (2) extract durable LEARNINGS — concise, reusable lessons that would make the next ' +
      'similar run better; (3) if the run represents a repeatable workflow, propose a RECIPE (title, description, ' +
      'instructions with {{parameters}}, and the parameter list) that captures it so it can be re-run later. Be ' +
      'honest: if the run was weak, say so and focus the learnings on what to change.\n\n' +
      'Goal: {{ goal }}\n\nTranscript / outcome:\n{{ transcript }}',
    parameters: [
      { key: 'goal', input_type: 'string', requirement: 'required', description: 'What the job was for.' },
      { key: 'transcript', input_type: 'string', requirement: 'required', description: 'What it did, and what came out.' }
    ],
    response: {
      json_schema: {
        type: 'object',
        required: ['score', 'justification', 'learnings'],
        properties: {
          score: { type: 'number' },
          justification: { type: 'string' },
          learnings: { type: 'array', items: { type: 'string' } },
          proposedRecipe: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              description: { type: 'string' },
              instructions: { type: 'string' },
              parameters: { type: 'array', items: { type: 'object' } }
            }
          }
        }
      }
    },
    activities: ['Save the proposed recipe', 'Apply the learnings to my profile'],
    author: AUTHOR
  }
];

/** The built-in recipes, re-sanitized so they obey the live tool/agent allowlist. */
export const BUILTIN_RECIPES: Recipe[] = RAW.map((r) => sanitizeRecipe(r, r.id)).filter((r): r is Recipe => r !== null);

/**
 * Built-in recipes that are a chat message with a form in front of it: running one sends that message as a normal chat
 * turn (routes/recipes.ts), with the tools, the live cards and the questions a chat turn has.
 */
export const CHAT_TURN_RECIPES: ReadonlySet<string> = new Set(['travel-planner', 'product-finder', 'recall-check', 'medicine-leaflet', 'claim-check', 'cook-along']);

export const getBuiltinRecipe = (id: string): Recipe | undefined =>
  BUILTIN_RECIPES.find((r) => r.id === id);

/** Compact catalog for a planner / model to pick a recipe from. */
export const recipeCatalogLine = (r: Recipe): string => `- ${r.id}: ${r.title} — ${r.description}`;
