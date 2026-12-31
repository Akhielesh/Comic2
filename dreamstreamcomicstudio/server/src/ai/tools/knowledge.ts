// Knowledge & reference tools — all free, keyless public APIs.
//
// Wikipedia, Free Dictionary, Datamuse, arXiv and Hacker News (books have their
// own file, books.ts). Each returns clean structured text the model synthesizes PLUS a
// rich artifact card where the data is genuinely structured (document /
// news_results); every network failure degrades to a message.

import type { ChatTool } from './types.js';
import type { DocumentArtifact, NewsItem, NewsResultsArtifact } from '../../../../apiTypes.js';
import { fetchJson, fetchText } from './http.js';
import { decodeText } from './pageTree.js';
import { notAnswered, notFound } from './sourceAnswers.js';
import { wikiSearch, wikiSummary } from './wikipedia.js';

// --- Wikipedia: search → summary (extract + thumbnail + canonical URL) ----------
// Both calls go through the shared helper (tools/wikipedia.ts), which comic research uses too.
const WIKI_HOST = 'en.wikipedia.org';

/** Map a Wikipedia summary to a document card — image, extract, source link. Pure. */
export const wikiToDocument = (w: {
  title: string;
  description?: string;
  extract: string;
  url: string;
  thumbnail?: string;
}): DocumentArtifact => ({
  title: w.title,
  subtitle: w.description,
  content:
    `${w.thumbnail ? `![${w.title}](${w.thumbnail})\n\n` : ''}${w.extract}\n\n` +
    `[Read the full article on Wikipedia](${w.url})`
});

export const wikiLookupTool: ChatTool = {
  name: 'wiki_lookup',
  description:
    'Look up an encyclopedic summary of a topic, person, place, event or concept from Wikipedia. Returns a concise factual extract with a source link and (when available) a thumbnail. Use for "who/what is…", background, definitions of named entities, and reference facts.',
  parameters: {
    type: 'object',
    properties: { query: { type: 'string', description: 'The topic/term to look up, e.g. "Marie Curie" or "black hole".' } },
    required: ['query']
  },
  execute: async (args, signal) => {
    const query = String(args?.query || '').trim();
    if (!query) return { content: 'No topic was provided to look up.', failure: 'input' };
    try {
      const [top] = await wikiSearch(WIKI_HOST, query, 1, { signal });
      if (!top) return notFound({ source: 'Wikipedia', title: `Look up ${query}`, search: query }, `No Wikipedia article found for "${query}".`);
      const summary = await wikiSummary(WIKI_HOST, top.key, { signal });
      const url = summary.url;
      const extract = summary.extract || top.excerpt?.replace(/<[^>]+>/g, '') || top.description || '';
      const content = `Wikipedia — ${summary.title || top.title}${summary.description ? ` (${summary.description})` : ''}:\n${extract}\nSource: ${url}\n(A document card with this summary is shown to the user — don't repeat the extract.)`;
      const thumb = summary.thumbnail;
      const doc = wikiToDocument({
        title: summary.title || top.title,
        description: summary.description,
        extract,
        url,
        thumbnail: thumb
      });
      return {
        content,
        citations: [{ url, title: summary.title || top.title, text: extract, readAt: new Date().toISOString(), credit: 'Wikipedia, CC BY-SA 4.0' }],
        ...(thumb ? { images: [{ url: thumb, title: summary.title || top.title, source: 'Wikipedia' }] } : {}),
        artifacts: [{ type: 'document', data: doc }]
      };
    } catch (err) {
      return notAnswered({ source: 'Wikipedia', title: `Look up ${query}`, search: query }, err, signal);
    }
  }
};

// --- Free Dictionary: definitions, part of speech, phonetics ---------------------
interface DictEntry {
  word?: string;
  phonetic?: string;
  meanings?: { partOfSpeech?: string; definitions?: { definition?: string; example?: string }[]; synonyms?: string[] }[];
}

/** Map a Free Dictionary entry to a document card — senses, examples, synonyms. Pure. */
export const dictToDocument = (entry: DictEntry, fallbackWord: string): DocumentArtifact => {
  const word = entry.word || fallbackWord;
  const sections = (entry.meanings || []).slice(0, 4).map((m) => {
    const defs = (m.definitions || [])
      .slice(0, 4)
      .map((d, i) => `${i + 1}. ${d.definition}${d.example ? `\n   - *“${d.example}”*` : ''}`)
      .join('\n');
    const syn = m.synonyms?.length ? `\n\n**Synonyms:** ${m.synonyms.slice(0, 8).join(', ')}` : '';
    return `## ${m.partOfSpeech || 'word'}\n\n${defs}${syn}`;
  });
  return {
    title: word,
    subtitle: entry.phonetic ? `Pronounced ${entry.phonetic}` : undefined,
    content: sections.join('\n\n'),
    filename: `definition-${word.toLowerCase()}`
  };
};

export const defineWordTool: ChatTool = {
  name: 'define_word',
  description:
    'Get the dictionary definition(s) of an English word — part of speech, meanings, example usage, phonetics and synonyms. Use when the user asks "what does X mean", "define X", or wants usage/synonyms of a specific word.',
  parameters: {
    type: 'object',
    properties: { word: { type: 'string', description: 'A single English word to define.' } },
    required: ['word']
  },
  execute: async (args, signal) => {
    const word = String(args?.word || '').trim().split(/\s+/)[0];
    if (!word) return { content: 'No word was provided to define.', failure: 'input' };
    try {
      const entries = await fetchJson<DictEntry[]>(
        `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word.toLowerCase())}`,
        { signal }
      );
      const entry = Array.isArray(entries) ? entries[0] : undefined;
      if (!entry?.meanings?.length) return notFound({ source: 'The dictionary', title: `Define ${word}`, search: `${word} definition` }, `No definition found for "${word}".`);
      const lines = entry.meanings
        .slice(0, 4)
        .map((m) => {
          const defs = (m.definitions || [])
            .slice(0, 2)
            .map((d) => `  • ${d.definition}${d.example ? ` — e.g. "${d.example}"` : ''}`)
            .join('\n');
          const syn = m.synonyms?.length ? `\n  synonyms: ${m.synonyms.slice(0, 6).join(', ')}` : '';
          return `(${m.partOfSpeech || 'word'})\n${defs}${syn}`;
        })
        .join('\n');
      return {
        content: `Definition of "${entry.word || word}"${entry.phonetic ? ` ${entry.phonetic}` : ''}:\n${lines}\n(A dictionary document card is shown to the user — don't repeat the definitions.)`,
        artifacts: [{ type: 'document', data: dictToDocument(entry, word) }]
      };
    } catch (err) {
      return notAnswered({ source: 'The dictionary', title: `Define ${word}`, search: `${word} definition` }, err, signal);
    }
  }
};

// --- Datamuse: synonyms / rhymes / related / "means like" -----------------------
// Deliberately text-only: a flat word list is for the model to weave into prose.
type WordRel = 'synonyms' | 'rhymes' | 'related' | 'antonyms' | 'sounds_like' | 'spelled_like';
const DATAMUSE_PARAM: Record<WordRel, string> = {
  synonyms: 'rel_syn',
  antonyms: 'rel_ant',
  rhymes: 'rel_rhy',
  related: 'ml',
  sounds_like: 'sl',
  spelled_like: 'sp'
};

export const wordAssocTool: ChatTool = {
  name: 'word_assoc',
  description:
    'Find words associated with a given word via Datamuse: synonyms, antonyms, rhymes, related words, words that sound like it, or words spelled like it. Use for brainstorming, naming, poetry/rhyming, vocabulary and word games.',
  parameters: {
    type: 'object',
    properties: {
      word: { type: 'string', description: 'The seed word.' },
      relation: {
        type: 'string',
        enum: ['synonyms', 'antonyms', 'rhymes', 'related', 'sounds_like', 'spelled_like'],
        description: 'Which kind of association to return (default "related").'
      }
    },
    required: ['word']
  },
  execute: async (args, signal) => {
    const word = String(args?.word || '').trim();
    const relation = (DATAMUSE_PARAM[(args?.relation as WordRel) || 'related'] ? (args?.relation as WordRel) : 'related') || 'related';
    if (!word) return { content: 'No seed word was provided.', failure: 'input' };
    try {
      const data = await fetchJson<{ word: string; score?: number }[]>(
        `https://api.datamuse.com/words?${DATAMUSE_PARAM[relation]}=${encodeURIComponent(word)}&max=20`,
        { signal }
      );
      if (!Array.isArray(data) || !data.length) return notFound({ source: 'The word list', title: `Find words for ${word}`, search: `${relation.replace('_', ' ')} of ${word}` }, `No ${relation.replace('_', ' ')} found for "${word}".`);
      return { content: `${relation.replace('_', ' ')} of "${word}": ${data.map((d) => d.word).join(', ')}` };
    } catch (err) {
      return notAnswered({ source: 'The word list', title: `Find words for ${word}`, search: `${relation.replace('_', ' ')} of ${word}` }, err, signal);
    }
  }
};

// --- arXiv: search research papers (Atom XML) -----------------------------------
const atomTag = (block: string, tag: string): string | undefined => {
  const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return m ? decodeText(m[1]).replace(/\s+/g, ' ').trim() : undefined;
};

export interface ArxivPaper {
  /** The whole abstract, for the source's words; the card shows `summary`. */
  abstract?: string;
  title: string;
  id: string;
  summary: string;
  authors: string[];
  published: string;
}

// Document (not resource_bundle) on purpose: papers are a linked reading list,
// not files — a bundle card would imply we're shipping the PDFs themselves.
/** Map parsed arXiv entries to a linked document card. Pure. */
export const papersToDocument = (query: string, papers: ArxivPaper[]): DocumentArtifact => ({
  title: `arXiv papers — ${query}`,
  subtitle: `${papers.length} most relevant result${papers.length === 1 ? '' : 's'}`,
  content: papers
    .map((p) => {
      const meta = [p.authors.join(', '), p.published].filter(Boolean).join(' · ');
      return `### [${p.title}](${p.id})\n\n${meta ? `*${meta}*\n\n` : ''}${p.summary}${p.summary.length >= 320 ? '…' : ''}`;
    })
    .join('\n\n'),
  filename: `arxiv-${query.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}`
});

export const searchPapersTool: ChatTool = {
  name: 'search_papers',
  description:
    'Search arXiv for academic / research papers (CS, physics, math, biology, economics, etc.). Returns titles, authors, abstracts and links. Use when the user asks about research, scientific papers, "latest work on X", or wants citations on a technical topic.',
  parameters: {
    type: 'object',
    properties: { query: { type: 'string', description: 'Research topic or keywords, e.g. "diffusion models" or "CRISPR gene editing".' } },
    required: ['query']
  },
  execute: async (args, signal) => {
    const query = String(args?.query || '').trim();
    if (!query) return { content: 'No research query was provided.', failure: 'input' };
    try {
      const xml = await fetchText(
        `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(query)}&start=0&max_results=5&sortBy=relevance`,
        { signal, accept: 'application/atom+xml, application/xml, text/xml' }
      );
      const entries = xml.match(/<entry\b[\s\S]*?<\/entry>/gi) || [];
      if (!entries.length) return notFound({ source: 'arXiv', title: `Find papers on ${query}`, search: `${query} research paper` }, `No arXiv papers found for "${query}". It holds physics, maths, computing and near fields: look on the web for others.`);
      const papers: ArxivPaper[] = entries.slice(0, 5).map((block) => {
        const title = atomTag(block, 'title') || 'Untitled';
        // arXiv's Atom ids are http:// links; the abstract pages are served over HTTPS.
        const id = (atomTag(block, 'id') || '').replace(/^http:\/\/arxiv\.org\//, 'https://arxiv.org/');
        const abstract = atomTag(block, 'summary') || '';
        const summary = abstract.slice(0, 320);
        const authors = (block.match(/<name>([\s\S]*?)<\/name>/gi) || [])
          .map((a) => a.replace(/<\/?name>/gi, '').trim())
          .slice(0, 3);
        const published = (atomTag(block, 'published') || '').slice(0, 10);
        return { title, id, summary, abstract, authors, published };
      });
      const content = `arXiv papers for "${query}":\n${papers
        .map(
          (p, i) =>
            `[${i + 1}] ${p.title}${p.authors.length ? ` — ${p.authors.join(', ')}` : ''}${p.published ? ` (${p.published})` : ''}\n${p.summary}…\n${p.id}`
        )
        .join('\n\n')}\n(A linked papers card is shown to the user — don't repeat the abstracts.)`;
      return {
        content,
        citations: papers.filter((p) => p.id).map((p) => ({
          url: p.id,
          title: p.title,
          ...(p.abstract ? { text: p.abstract, readAt: new Date().toISOString() } : {}),
          ...(p.published ? { publishedAt: p.published } : {})
        })),
        artifacts: [{ type: 'document', data: papersToDocument(query, papers) }]
      };
    } catch (err) {
      return notAnswered({ source: 'arXiv', title: `Find papers on ${query}`, search: `${query} research paper` }, err, signal);
    }
  }
};

// --- Hacker News (Algolia): top tech/startup stories ----------------------------
export interface HNHit {
  title?: string;
  url?: string;
  points?: number;
  author?: string;
  num_comments?: number;
  objectID?: string;
  created_at?: string;
}

/** Map Algolia HN hits to NewsItem[] for the news_results card (split reader for free). Pure. */
export const hnToNewsItems = (hits: HNHit[]): NewsItem[] =>
  hits
    .filter((h) => h.title)
    .map((h) => ({
      title: h.title!,
      url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
      source: 'Hacker News',
      publishedAt:
        h.created_at && !Number.isNaN(Date.parse(h.created_at)) ? new Date(h.created_at).toISOString() : undefined,
      snippet: `${h.points ?? 0} points · ${h.num_comments ?? 0} comments${h.author ? ` · by ${h.author}` : ''}`
    }));

export const hackerNewsTool: ChatTool = {
  name: 'hacker_news',
  description:
    'Search Hacker News for tech, startup, programming and science stories the developer community is discussing, ranked by points. Use for "what is HN talking about", trending tech/dev topics, or community sentiment on a technology.',
  parameters: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Topic/keywords, e.g. "rust", "openai", "self-hosting". Omit for current front-page stories.' }
    }
  },
  execute: async (args, signal) => {
    const query = String(args?.query || '').trim();
    try {
      const endpoint = query
        ? `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(query)}&tags=story&hitsPerPage=8`
        : 'https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=8';
      const data = await fetchJson<{ hits?: HNHit[] }>(endpoint, { signal });
      const hits = (data.hits || []).filter((h) => h.title).slice(0, 8);
      if (!hits.length) return notFound({ source: 'Hacker News', title: query ? `Find tech stories about ${query}` : 'Find the top tech stories', search: `${query || 'top'} tech news` }, `No Hacker News stories found${query ? ` for "${query}"` : ''}.`);
      const content = `Hacker News${query ? ` — "${query}"` : ' front page'}:\n${hits
        .map(
          (h, i) =>
            `[${i + 1}] ${h.title} — ${h.points ?? 0} pts, ${h.num_comments ?? 0} comments\n${
              h.url || `https://news.ycombinator.com/item?id=${h.objectID}`
            }`
        )
        .join('\n')}`;
      const citations = hits.map((h) => ({
        url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
        title: h.title
        // No words: points and comments are ours to count, not what the page says.
      }));
      const newsData: NewsResultsArtifact = { query, items: hnToNewsItems(hits) };
      return {
        content: `${content}\n(A news card with these stories is shown to the user — don't repeat the list.)`,
        citations,
        artifacts: [{ type: 'news_results', data: newsData }]
      };
    } catch (err) {
      return notAnswered({ source: 'Hacker News', title: query ? `Find tech stories about ${query}` : 'Find the top tech stories', search: `${query || 'top'} tech news` }, err, signal);
    }
  }
};

export const KNOWLEDGE_TOOLS: ChatTool[] = [
  wikiLookupTool,
  defineWordTool,
  wordAssocTool,
  searchPapersTool,
  hackerNewsTool
];
