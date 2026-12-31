// Slash-command "skills" for the chat composer — the goose-style way to invoke a
// recipe by typing `/research fusion energy` instead of describing it. Each skill maps
// a short command (+ the free text after it) to a built-in recipe and the parameter
// values to run it with. The composer shows a live menu as you type `/`, and the run is
// streamed back into the conversation via /api/recipes/run.
//
// Curation rule: every skill is a real feature with its own backing recipe — no thin
// parameter presets. (The old /deepresearch, /science and /stock variants were folded
// into /research and /market: `research` now reads depth cues like "deep …" from the
// argument itself, and `market` takes the ticker directly.)
//
// Adding a skill is a single entry here.

export type SkillCategory = 'create' | 'research' | 'learn' | 'life' | 'build';

export interface ChatSkill {
  /** Canonical command typed after `/` (lowercase, no spaces). */
  command: string;
  /** Extra commands that resolve to the same skill. */
  aliases?: string[];
  label: string;
  description: string;
  /** A simple glyph shown in the menu (kept dependency-free). */
  emoji: string;
  /** Which shelf the skill sits on (Skills page sections, menu badge). */
  category: SkillCategory;
  /** The built-in recipe id this skill runs. */
  recipeId: string;
  /** Human name of the main argument (used as the input hint). */
  argName: string;
  /** Whether the skill needs text after the command to run. */
  argRequired: boolean;
  /** Turn the free text after the command into recipe parameter values. */
  buildValues: (arg: string) => Record<string, unknown>;
  /** A command that is an ordinary chat message: the words to send. The recipe then only backs the Recipes page. */
  message?: (arg: string) => string;
}

/** Display order + labels for the Skills page sections. */
export const SKILL_CATEGORIES: { id: SkillCategory; label: string }[] = [
  { id: 'create', label: 'Create' },
  { id: 'research', label: 'Research' },
  { id: 'learn', label: 'Learn' },
  { id: 'life', label: 'Life' },
  { id: 'build', label: 'Build' }
];

export const CHAT_SKILLS: ChatSkill[] = [
  {
    command: 'learn',
    aliases: ['course', 'teach', 'study'],
    label: 'Guided learning',
    description: 'Turn any topic into a progress-tracked course — modules, lessons, hands-on practice, quiz checkpoints',
    emoji: '🎓',
    category: 'learn',
    recipeId: 'guided-learning-course',
    argName: 'topic',
    argRequired: true,
    buildValues: (arg) => ({ topic: arg })
  },
  {
    command: 'trip',
    aliases: ['travel', 'itinerary', 'vacation'],
    label: 'Trip planner',
    description: 'Researches fares, ways to get around, stays, food that fits you and the weather, and shows one board with a source for every fact',
    emoji: '🧳',
    category: 'life',
    recipeId: 'travel-planner',
    argName: 'destination (e.g. "Tokyo, 5 days")',
    argRequired: true,
    buildValues: (arg) => {
      // "Tokyo, 5 days" / "5 days in Tokyo" → destination + days
      const m = arg.match(/(\d+)\s*(?:days?|d)\b/i);
      const destination = arg
        .replace(/(\d+)\s*(?:days?|d)\b/i, '')
        .replace(/\b(in|for|to)\b/gi, ' ')
        .replace(/[,·]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      return { destination: destination || arg, ...(m ? { days: m[1] } : {}) };
    },
    // Their own words, whole: "Peru in March, vegetarian, from Boston" holds more than a place and a number.
    message: (arg) => `Plan a trip${/^(?:to|in|from|for|around|through)\b/i.test(arg) ? '' : ':'} ${arg}`
  },
  {
    command: 'shop',
    aliases: ['buy', 'product', 'products'],
    label: 'Product finder',
    description: 'Finds models that fit what you need and compares them: shop prices, specs, what testers say and safety recalls, each with its link',
    emoji: '🛒',
    category: 'life',
    recipeId: 'product-finder',
    argName: 'what you need (e.g. "quiet dishwasher under 700")',
    argRequired: true,
    buildValues: (arg) => ({ need: arg }),
    message: (arg) => `Help me choose what to buy: ${arg}`
  },
  {
    command: 'car',
    aliases: ['cars', 'vehicle'],
    label: 'Car chooser',
    description: 'Compares cars with official US data: what each costs you a year to run, crash tests, recalls, and which model years owners complain about',
    emoji: '🚗',
    category: 'life',
    recipeId: 'car-chooser',
    argName: 'cars or what it is for (e.g. "2021 CR-V or RAV4 hybrid")',
    argRequired: true,
    buildValues: (arg) => ({ cars: arg }),
    message: (arg) => `Help me choose a car: ${arg}`
  },
  {
    command: 'home',
    aliases: ['rent', 'mortgage', 'house'],
    label: 'Rent or buy',
    description: 'Finds the first year buying a home comes out ahead of renting, or what a monthly figure can pay for, and shows the guesses that decide it',
    emoji: '🏠',
    category: 'life',
    recipeId: 'rent-or-buy',
    argName: 'your figures (e.g. "480,000 home, rent 2,600 a month")',
    argRequired: false,
    buildValues: (arg) => (arg ? { figures: arg } : {}),
    message: (arg) => (arg ? `Should I rent or buy: ${arg}` : 'Should I rent or buy a home?')
  },
  {
    command: 'game-deals',
    aliases: ['games', 'gamedeals', 'steam'],
    label: 'Game deals',
    description: 'PC game prices in each store, the lowest ever, and whether to buy now or wait. On its own it opens your list of games',
    emoji: '🎮',
    category: 'life',
    recipeId: 'game-deals',
    argName: 'a game, or what you like (e.g. "co-op under $15")',
    argRequired: false,
    buildValues: (arg) => (arg ? { game: arg } : {}),
    message: (arg) => (arg ? `Buy now or wait for this PC game: ${arg}` : 'Open my list of games')
  },
  {
    command: 'recall',
    aliases: ['recalls', 'recalled'],
    label: 'Recall check',
    description: 'Looks for something you own in the official recall lists of the US, the EU and the UK, and says what to do. On its own it opens the list of things you keep',
    emoji: '🛟',
    category: 'life',
    recipeId: 'recall-check',
    argName: 'what to check (e.g. "Graco car seat")',
    argRequired: false,
    buildValues: (arg) => (arg ? { thing: arg } : {}),
    message: (arg) => (arg ? `Is this recalled: ${arg}` : 'Open my recall list')
  },
  {
    command: 'medicine',
    aliases: ['leaflet', 'medicines', 'label'],
    label: 'Medicine leaflet',
    description: 'Reads the official US label of a medicine part by part, and finds where one label names another. On its own it opens the list you keep on this device',
    emoji: '💊',
    category: 'life',
    recipeId: 'medicine-leaflet',
    argName: 'one to five names (e.g. "ibuprofen and warfarin")',
    argRequired: false,
    buildValues: (arg) => (arg ? { medicines: arg } : {}),
    message: (arg) => (arg ? `What does the medicine label say: ${arg}` : 'Open my medicines')
  },
  {
    command: 'sky',
    aliases: ['stars', 'stargazing', 'eclipse', 'moon'],
    label: 'Sky tonight',
    description: 'What is up tonight and where to look: planets, the Moon, meteors, northern lights and the next eclipse from where you are, with the best hour to go out',
    emoji: '🔭',
    category: 'life',
    recipeId: 'sky-tonight',
    argName: 'a town, or what you want to see (e.g. "Saturn from Lyon")',
    argRequired: false,
    buildValues: (arg) => (arg ? { about: arg } : {}),
    message: (arg) => (arg ? `What can I see in the sky tonight: ${arg}` : 'What can I see in the sky tonight?')
  },
  {
    command: 'check',
    aliases: ['factcheck', 'fact-check', 'claim', 'evidence'],
    label: 'Evidence board',
    description: 'Looks into one claim and shows what was found for it, against it and unclear, each with the exact quote and its page',
    emoji: '⚖️',
    category: 'research',
    recipeId: 'claim-check',
    argName: 'a claim (e.g. "coffee stunts growth")',
    argRequired: true,
    buildValues: (arg) => ({ claim: arg }),
    message: (arg) => `Is it true that ${arg.replace(/^(?:is it true that|that)\s+/i, '').replace(/\?+$/, '')}?`
  },
  {
    command: 'cook',
    aliases: ['recipe', 'recipes', 'cooking'],
    label: 'Cook along',
    description: 'Finds a real recipe for a dish or for what you have, and puts it on a card to cook from: scaled, step by step, with timers and a shopping list',
    emoji: '🍳',
    category: 'life',
    recipeId: 'cook-along',
    argName: 'a dish, a recipe page or what you have (e.g. "eggs, spinach, rice")',
    argRequired: false,
    buildValues: (arg) => (arg ? { what: arg } : {}),
    message: (arg) => (arg ? `Let us cook: ${arg}` : 'Help me decide what to cook')
  },
  {
    command: 'research',
    aliases: ['deepresearch', 'deep-research', 'deep', 'dr', 'investigate'],
    label: 'Deep research',
    description: 'Multi-agent investigation that reads real sources → a cited, decision-ready brief. Say "deep …" for the exhaustive dossier',
    emoji: '🔬',
    category: 'research',
    recipeId: 'deep-research-brief',
    argName: 'topic (prefix "deep" or "quick" to set depth)',
    argRequired: true,
    buildValues: (arg) => {
      // Depth cues live in the argument: "/research deep dive on fusion" → exhaustive,
      // "/research quick look at fusion" → quick. Default stays 'standard'.
      const DEEP = /^(?:deep(?:[\s-]?dive)?|deeply|exhaustive(?:ly)?|thorough(?:ly)?|comprehensive|in[\s-]?depth)\b[:,]?\s*/i;
      const QUICK = /^(?:quick(?:ly)?|brief(?:ly)?|fast)\b[:,]?\s*/i;
      let topic = arg.trim();
      let depth: 'quick' | 'standard' | 'exhaustive' = 'standard';
      if (DEEP.test(topic)) {
        depth = 'exhaustive';
        topic = topic.replace(DEEP, '');
      } else if (QUICK.test(topic)) {
        depth = 'quick';
        topic = topic.replace(QUICK, '');
      }
      if (depth !== 'standard') {
        // Strip the leftover connector: "deep research on X" → "X", "quick look at Y" → "Y".
        topic = topic.replace(/^(?:research|dive|dig|look)?\s*(?:into|on|about|at)\s+/i, '').trim();
      }
      return { topic: topic || arg.trim(), depth };
    }
  },
  {
    command: 'market',
    aliases: ['markets', 'stock', 'stocks', 'ticker', 'quote', 'finance', 'financial'],
    label: 'Market pulse',
    description: 'A live markets terminal — focus quote, index ribbon, watchlist, sector heatmap & the news behind the moves',
    emoji: '📈',
    category: 'research',
    recipeId: 'market-pulse',
    argName: 'ticker (optional, e.g. NVDA)',
    argRequired: false,
    buildValues: (arg) => (arg ? { focus: arg.trim() } : {})
  },
  {
    command: 'comic',
    aliases: ['concept', 'series'],
    label: 'Comic concept forge',
    description: 'Forge a complete series concept — logline, world bible, cast with consistent visual signatures, first-arc beats',
    emoji: '💥',
    category: 'create',
    recipeId: 'comic-concept-forge',
    argName: 'premise',
    argRequired: true,
    buildValues: (arg) => ({ premise: arg })
  },
  {
    command: 'script',
    aliases: ['panels', 'page'],
    label: 'Panel script',
    description: 'Direct a story beat into a shot-listed page — SHOT, ART and DIALOGUE for every panel, continuity kept',
    emoji: '🎬',
    category: 'create',
    recipeId: 'panel-script-from-beat',
    argName: 'beat',
    argRequired: true,
    buildValues: (arg) => ({ beat: arg })
  },
  {
    command: 'audit',
    aliases: ['consistency', 'continuity'],
    label: 'Continuity audit',
    description: 'Hunt down continuity breaks — character drift, contradicted world rules, timeline errors — each with its smallest fix',
    emoji: '🔎',
    category: 'create',
    recipeId: 'world-consistency-audit',
    argName: 'material to audit',
    argRequired: true,
    buildValues: (arg) => ({ material: arg })
  },
  {
    command: 'build',
    aliases: ['app', 'code', 'ship'],
    label: 'Ship a feature',
    description: 'Implement a small app or feature as complete, runnable code — full files, no placeholders, notes on key decisions',
    emoji: '⚙️',
    category: 'build',
    recipeId: 'ship-ready-feature',
    argName: 'spec',
    argRequired: true,
    buildValues: (arg) => ({ spec: arg })
  },
  {
    command: 'goal',
    aliases: ['goals', 'habit', 'okr', 'resolution'],
    label: 'Goal coach',
    description: 'Turn any goal into a tracked plan — target date, measurable metric, milestones you check off, next actions for this week',
    emoji: '🎯',
    category: 'life',
    recipeId: 'goal-coach',
    argName: 'goal (e.g. "run a 10k by October")',
    argRequired: true,
    buildValues: (arg) => ({ goal: arg })
  },
  {
    command: 'code-review',
    aliases: ['codereview', 'cr', 'pr'],
    label: 'Code review',
    description: 'A grounded review with a verdict card — paste code or drop a GitHub PR link and it reviews the REAL diff: findings, file:line, fixes',
    emoji: '🧐',
    category: 'build',
    recipeId: 'code-review',
    argName: 'code, or a GitHub PR URL',
    argRequired: true,
    buildValues: (arg) => ({ target: arg })
  },
  {
    command: 'loop',
    aliases: ['monitor', 'watch', 'repeat'],
    label: 'Live monitor',
    description: 'Keep a live widget fresh — "/loop 5m NVDA" reads the quote again when you come back after 5 min, or on Refresh; works for stocks, weather, news, crypto & more',
    emoji: '🔄',
    category: 'research',
    recipeId: 'live-monitor',
    argName: 'interval + what to watch (e.g. "5m NVDA stock")',
    argRequired: true,
    buildValues: (arg) => {
      // A leading "30s" / "5m" / "1h" token sets the cadence; the rest is the request.
      const m = arg.match(/^(\d+)\s*(s|sec|secs|seconds?|m|min|mins|minutes?|h|hr|hrs|hours?)\b[:,]?\s*/i);
      let intervalSec = 300;
      let request = arg.trim();
      if (m) {
        const n = Number(m[1]);
        const unit = m[2].toLowerCase();
        intervalSec = unit.startsWith('h') ? n * 3600 : unit.startsWith('m') ? n * 60 : n;
        request = arg.slice(m[0].length).trim();
      }
      // The tool clamps to 30s–1h; mirror it here so the recipe shows honest values.
      intervalSec = Math.max(30, Math.min(3600, intervalSec));
      return { request: request || arg.trim(), interval_sec: intervalSec };
    }
  }
];

const byName = new Map<string, ChatSkill>();
for (const s of CHAT_SKILLS) {
  byName.set(s.command, s);
  for (const a of s.aliases || []) byName.set(a, s);
}

export const findSkill = (command: string): ChatSkill | undefined =>
  byName.get(command.trim().toLowerCase());

/** True while the user is typing a command (a leading `/` with no space yet).
 * Hyphens are part of command names (`/code-review`, `/deep-research`). */
export const isSlashQuery = (text: string): boolean => /^\/[a-zA-Z][a-zA-Z-]*$/.test(text) || text === '/';

/** The partial command being typed (chars after `/`, before any space). */
export const slashQuery = (text: string): string => (isSlashQuery(text) ? text.slice(1).toLowerCase() : '');

/** Skills whose command/alias/label match the partial query (for the menu). */
export const filterSkills = (query: string): ChatSkill[] => {
  const q = query.trim().toLowerCase();
  if (!q) return CHAT_SKILLS;
  const hit = (s: ChatSkill) =>
    s.command.startsWith(q) ||
    (s.aliases || []).some((a) => a.startsWith(q)) ||
    s.label.toLowerCase().includes(q);
  // Prefix matches on the command rank first.
  return CHAT_SKILLS.filter(hit).sort((a, b) => Number(b.command.startsWith(q)) - Number(a.command.startsWith(q)));
};

/** Parse a full composer string `/command rest...` into a skill + its argument. */
export const parseSkillInput = (text: string): { skill: ChatSkill; arg: string } | null => {
  const m = text.match(/^\/([a-zA-Z][a-zA-Z-]*)(?:\s+([\s\S]*))?$/);
  if (!m) return null;
  const skill = findSkill(m[1]);
  if (!skill) return null;
  return { skill, arg: (m[2] || '').trim() };
};
