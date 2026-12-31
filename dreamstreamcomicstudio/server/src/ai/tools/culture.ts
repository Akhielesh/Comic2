// Culture & entertainment tools — Pokémon, trivia, anime, jokes, advice and fun facts
// (films and series: screen.ts; recipes and drinks: cookAlong.ts). All free.
// Structured results also emit rich artifact cards (document / metric_board)
// so they render as widgets and pin to dashboards.

import type { ChatTool } from './types.js';
import type { DocumentArtifact, MetricBoardArtifact, MetricTile } from '../../../../apiTypes.js';
import { fetchJson } from './http.js';
import { titleFit } from './screen.js';
import { notAnswered, notFound } from './sourceAnswers.js';

const decode = (s: string): string =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&#x27;|&apos;|&rsquo;/g, "'")
    .replace(/&eacute;/g, 'é')
    .replace(/&[a-z0-9#]+;/gi, ' ');
const stripHtml = (s: string): string => decode(s.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50);

// --- PokéAPI --------------------------------------------------------------------

export interface PokemonData {
  name?: string;
  id?: number;
  height?: number;
  weight?: number;
  types?: { type: { name: string } }[];
  stats?: { base_stat: number; stat: { name: string } }[];
  sprites?: { front_default?: string; other?: { 'official-artwork'?: { front_default?: string } } };
}

const MAX_BASE_STAT = 255; // The Pokédex cap (Blissey's 255 HP).
const STAT_LABEL: Record<string, string> = {
  hp: 'HP',
  attack: 'Attack',
  defense: 'Defense',
  'special-attack': 'Sp. Atk',
  'special-defense': 'Sp. Def',
  speed: 'Speed'
};

/** Map a PokéAPI record to a stat metric board (base stats as progress rings). Pure. */
export const pokemonToMetrics = (d: PokemonData): MetricBoardArtifact => {
  const tiles: MetricTile[] = (d.stats || []).map((s) => ({
    label: STAT_LABEL[s.stat.name] || s.stat.name,
    value: s.base_stat,
    progress: { value: s.base_stat, max: MAX_BASE_STAT }
  }));
  tiles.push({ label: 'Type', value: (d.types || []).map((t) => t.type.name).join(' / ') || '—' });
  tiles.push({ label: 'Height', value: (d.height || 0) / 10, unit: 'm' });
  tiles.push({ label: 'Weight', value: (d.weight || 0) / 10, unit: 'kg' });
  const name = d.name ? d.name[0].toUpperCase() + d.name.slice(1) : 'Pokémon';
  return { title: `#${d.id ?? '?'} ${name}`, columns: 3, tiles, source: { name: 'PokéAPI', url: 'https://pokeapi.co' } };
};

export const pokemonInfoTool: ChatTool = {
  name: 'pokemon_info',
  description:
    'Get details about a Pokémon — types, height/weight, base stats and artwork (via PokéAPI). Use for Pokémon questions, team-building, or game references.',
  parameters: {
    type: 'object',
    properties: { name: { type: 'string', description: 'Pokémon name or Pokédex number, e.g. "pikachu", "charizard", "150".' } },
    required: ['name']
  },
  execute: async (args, signal) => {
    const name = String(args?.name || '').trim().toLowerCase();
    if (!name) return { content: 'No Pokémon was provided.', failure: 'input' };
    try {
      const d = await fetchJson<PokemonData>(`https://pokeapi.co/api/v2/pokemon/${encodeURIComponent(name)}`, { signal });
      if (!d.name) return notFound({ source: 'The Pokémon list', title: `Look up ${name}`, search: `${name} Pokémon types and base stats` }, `No Pokémon found named "${name}".`);
      const types = (d.types || []).map((t) => t.type.name).join(', ');
      const stats = (d.stats || []).map((s) => `${s.stat.name} ${s.base_stat}`).join(', ');
      const content =
        `#${d.id} ${d.name[0].toUpperCase() + d.name.slice(1)}\n` +
        `• Type: ${types || '—'}\n` +
        `• Height: ${(d.height || 0) / 10} m · Weight: ${(d.weight || 0) / 10} kg\n` +
        `• Base stats: ${stats}\n` +
        `(A stat board is shown to the user — don't repeat the numbers.)`;
      const art = d.sprites?.other?.['official-artwork']?.front_default || d.sprites?.front_default;
      return {
        content,
        ...(art ? { images: [{ url: art, title: d.name, source: 'PokéAPI' }] } : {}),
        artifacts: [{ type: 'metric_board', data: pokemonToMetrics(d) }]
      };
    } catch (err) {
      return notAnswered({ source: 'The Pokémon list', title: `Look up ${name}`, search: `${name} Pokémon types and base stats` }, err, signal);
    }
  }
};

// --- Open Trivia DB -------------------------------------------------------------
// Deliberately text-only: the questions feed the model's interactive generate_quiz
// flow — rendering answers in a display card would spoil the quiz.
const TRIVIA = {
  source: 'The question collection',
  title: 'Make a quiz',
  routes: [{ kind: 'send' as const, label: 'Make a quiz on a topic instead', text: 'Make me a quiz of 5 questions about general knowledge, with a source for each answer' }]
};
export const triviaQuestionsTool: ChatTool = {
  name: 'trivia_questions',
  description:
    'Fetch trivia/quiz questions with answers across categories and difficulties (via Open Trivia DB). Use to create a quiz, "ask me trivia", or generate quiz content.',
  parameters: {
    type: 'object',
    properties: {
      amount: { type: 'number', description: 'How many questions (1-10, default 5).' },
      difficulty: { type: 'string', enum: ['easy', 'medium', 'hard'], description: 'Optional difficulty.' }
    }
  },
  execute: async (args, signal) => {
    const amount = Math.min(10, Math.max(1, typeof args?.amount === 'number' ? Math.floor(args.amount) : 5));
    const diff = ['easy', 'medium', 'hard'].includes(String(args?.difficulty)) ? `&difficulty=${args.difficulty}` : '';
    try {
      const d = await fetchJson<{ response_code: number; results?: { category: string; question: string; correct_answer: string; incorrect_answers: string[]; difficulty: string }[] }>(
        `https://opentdb.com/api.php?amount=${amount}&type=multiple${diff}`,
        { signal }
      );
      if (!d.results?.length) return notAnswered(TRIVIA, new Error('no questions came back'), signal);
      const content = d.results
        .map((q, i) => {
          const options = [...q.incorrect_answers.map(stripHtml), stripHtml(q.correct_answer)].sort();
          return `Q${i + 1} (${q.category} · ${q.difficulty}): ${stripHtml(q.question)}\n   Options: ${options.join(' | ')}\n   Answer: ${stripHtml(q.correct_answer)}`;
        })
        .join('\n\n');
      return { content };
    } catch (err) {
      return notAnswered(TRIVIA, err, signal);
    }
  }
};

// --- Jikan (MyAnimeList) --------------------------------------------------------

export interface AnimeData {
  title?: string;
  title_english?: string;
  /** Every name it goes by, the shortened ones included. */
  titles?: { title?: string }[];
  score?: number;
  episodes?: number;
  year?: number;
  status?: string;
  synopsis?: string;
  url?: string;
  images?: { jpg?: { image_url?: string } };
  genres?: { name: string }[];
}

/** Map a Jikan anime record to a document card (poster, facts, synopsis). Pure. */
export const animeToDocument = (a: AnimeData): DocumentArtifact => {
  const name = a.title_english || a.title || 'Anime';
  const img = a.images?.jpg?.image_url;
  const facts = [
    `- **Score:** ${a.score != null ? `${a.score}/10` : '—'}`,
    `- **Episodes:** ${a.episodes ?? '—'}`,
    `- **Year:** ${a.year ?? '—'}`,
    `- **Status:** ${a.status || '—'}`,
    `- **Genres:** ${a.genres?.map((g) => g.name).join(', ') || '—'}`
  ].join('\n');
  return {
    title: `${name}${a.year ? ` (${a.year})` : ''}`,
    subtitle: a.genres?.length ? a.genres.map((g) => g.name).join(' · ') : undefined,
    content:
      `${img ? `![${name}](${img})\n\n` : ''}${facts}\n\n` +
      `${a.synopsis ? `${a.synopsis.slice(0, 2000)}\n\n` : ''}` +
      `${a.url ? `[More on MyAnimeList](${a.url})` : ''}`.trim(),
    filename: `anime-${slug(name)}`
  };
};

export const animeInfoTool: ChatTool = {
  name: 'anime_info',
  description:
    'Look up an anime — score, episodes, year, genres and synopsis (via Jikan / MyAnimeList). Use for anime questions, recommendations, or "what is X anime about".',
  parameters: {
    type: 'object',
    properties: { query: { type: 'string', description: 'Anime title, e.g. "Attack on Titan", "Spirited Away".' } },
    required: ['query']
  },
  execute: async (args, signal) => {
    const query = String(args?.query || '').trim();
    if (!query) return { content: 'No anime title was provided.', failure: 'input' };
    try {
      const d = await fetchJson<{ data?: AnimeData[] }>(
        `https://api.jikan.moe/v4/anime?q=${encodeURIComponent(query)}&limit=1&sfw=true`,
        { signal }
      );
      const a = d.data?.[0];
      if (!a?.title) return notFound({ source: 'The anime list', title: `Look up ${query}`, search: `${query} anime episodes and rating` }, `No anime found for "${query}".`);
      const name = `${a.title_english || a.title}${a.year ? ` (${a.year})` : ''}`;
      // The list puts something first for any words: another title is offered, never shown as the one asked for.
      if (titleFit(query, [a.title, a.title_english, ...(a.titles ?? []).map((t) => t.title)]) === 'other') {
        return notFound(
          { source: 'The anime list', title: `Look up ${query}`, search: `${query} anime`, routes: [{ kind: 'send', label: `I meant ${name}`.slice(0, 80), text: `Look up the anime ${name}` }] },
          `The anime list has nothing called "${query}". The closest match is ${name}, which is another title. Say so and ask if they meant that one. Give no facts about "${query}" from memory.`
        );
      }
      const content =
        `${name} — ${a.status || ''}\n` +
        `• Score: ${a.score != null ? `${a.score}/10` : '—'} · Episodes: ${a.episodes ?? '—'}\n` +
        `• Genres: ${a.genres?.map((g) => g.name).join(', ') || '—'}\n` +
        `${a.synopsis ? `\n${a.synopsis.slice(0, 500)}` : ''}\n(An anime card is shown to the user — don't repeat the synopsis.)`;
      const img = a.images?.jpg?.image_url;
      return {
        content,
        ...(img ? { images: [{ url: img, title: a.title, source: 'MyAnimeList' }] } : {}),
        ...(a.url ? { citations: [{ url: a.url, title: a.title }] } : {}),
        artifacts: [{ type: 'document', data: animeToDocument(a) }]
      };
    } catch (err) {
      return notAnswered({ source: 'The anime list', title: `Look up ${query}`, search: `${query} anime episodes and rating` }, err, signal);
    }
  }
};

// --- Dad joke -------------------------------------------------------------------
// Deliberately text-only: a one-line joke needs delivery, not a widget.
const JOKE = { source: 'The joke collection', title: 'Tell a joke' };
export const randomJokeTool: ChatTool = {
  name: 'random_joke',
  description: 'Get a random clean joke (via icanhazdadjoke). Use when the user asks for a joke or wants to lighten the mood.',
  parameters: { type: 'object', properties: {} },
  execute: async (_args, signal) => {
    try {
      const d = await fetchJson<{ joke?: string }>('https://icanhazdadjoke.com/', { signal, accept: 'application/json' });
      return d.joke ? { content: d.joke } : notAnswered(JOKE, new Error('no joke came back'), signal);
    } catch (err) {
      return { ...notAnswered(JOKE, err, signal), content: 'The joke collection did not answer. Tell a short clean joke of your own instead; no need to mention the source.' };
    }
  }
};

// --- Advice slip ----------------------------------------------------------------
// Deliberately text-only: a single sentence of advice reads best as prose.
const ADVICE = { source: 'The advice collection', title: 'Get a piece of advice' };
export const randomAdviceTool: ChatTool = {
  name: 'random_advice',
  description: 'Get a random piece of advice (via Advice Slip). Use when the user asks for advice, a tip, or some wisdom.',
  parameters: { type: 'object', properties: {} },
  execute: async (_args, signal) => {
    try {
      const d = await fetchJson<{ slip?: { advice?: string } }>(`https://api.adviceslip.com/advice?t=${Date.now()}`, { signal });
      return d.slip?.advice ? { content: d.slip.advice } : notAnswered(ADVICE, new Error('nothing came back'), signal);
    } catch (err) {
      return { ...notAnswered(ADVICE, err, signal), content: 'The advice collection did not answer. Give one short piece of everyday advice of your own, as your own words.' };
    }
  }
};

// --- Useless / random fact ------------------------------------------------------
// Deliberately text-only: the payload is one sentence — a card would outweigh the fact.
const FACT = { source: 'The fact collection', title: 'Find a surprising fact', search: 'surprising fact with a source' };
export const uselessFactTool: ChatTool = {
  name: 'useless_fact',
  description: 'Get a random interesting (often useless) trivia fact. Use for "tell me a random fact" or fun filler content.',
  parameters: { type: 'object', properties: {} },
  execute: async (_args, signal) => {
    try {
      const d = await fetchJson<{ text?: string; source_url?: string }>('https://uselessfacts.jsph.pl/api/v2/facts/random?language=en', { signal });
      if (!d.text) return notAnswered(FACT, new Error('no fact came back'), signal);
      return { content: d.text, ...(d.source_url ? { citations: [{ url: d.source_url, title: 'Source' }] } : {}) };
    } catch (err) {
      return notAnswered(FACT, err, signal);
    }
  }
};

export const CULTURE_TOOLS: ChatTool[] = [
  pokemonInfoTool,
  triviaQuestionsTool,
  animeInfoTool,
  randomJokeTool,
  randomAdviceTool,
  uselessFactTool
];
