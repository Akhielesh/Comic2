// Practice cards: a quiz, a deck of cards, an SQL exercise and a code exercise. The model writes them; this file reads
// what it wrote, keeps only what the card can use, and says in words what was left out so the model can put it right.
// The SQL exercise is tried here first (in the same throwaway database the card uses), so nobody is given a task whose
// tables do not load. Nothing here calls a network.

import type { CodeExerciseArtifact, CodeExerciseTest, Flashcard, FlashcardsArtifact, QuizArtifact, QuizChoice, QuizQuestion, QuizQuestionType, SqlExerciseArtifact } from '../../../../apiTypes.js';
import { runSql, type SqlRunResult } from '../../services/sqlRunner.js';
import type { ChatTool } from './types.js';

const MOST_QUESTIONS = 40;
const MOST_CARDS = 200;
const MOST_CHECKS = 8;

const str = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
/** Code keeps its spaces. */
const code = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v.trim() ? v.replace(/^\n+|\s+$/g, '').slice(0, max) : undefined);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const strings = (v: unknown, max: number, most: number): string[] => list(v).map((x) => str(typeof x === 'number' ? String(x) : x, max)).filter((x): x is string => !!x).slice(0, most);
const web = (v: unknown): string | undefined => {
  try {
    const u = new URL(String(v));
    return u.protocol === 'https:' ? u.toString().slice(0, 600) : undefined;
  } catch {
    return undefined;
  }
};
const density = (v: unknown): 'compact' | 'detailed' | undefined => (v === 'compact' || v === 'detailed' ? v : undefined);
const DENSITY = { type: 'string', enum: ['compact', 'detailed'], description: '"compact" for something small beside an answer, "detailed" when practising is the point.' };
/** Leaves out what was not given, so a saved card holds only what it shows. */
const given = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && !(Array.isArray(v) && v.length === 0))) as T;

// ── Quiz ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

const TYPES: readonly QuizQuestionType[] = ['single', 'multi', 'true_false', 'short', 'number', 'order', 'match'];

const readChoices = (v: unknown, from: string): QuizChoice[] => {
  const used = new Set<string>();
  return list(v).slice(0, 12).flatMap((raw, i) => {
    const text = str(typeof raw === 'string' ? raw : rec(raw).text, 300);
    if (!text) return [];
    const wanted = str(rec(raw).id, 40);
    const id = wanted && !used.has(wanted) ? wanted : `${from}${i + 1}`;
    used.add(id);
    return [{ id, text }];
  });
};

/** One question, or why it cannot be asked. */
export const readQuestion = (raw: unknown, i: number): QuizQuestion | string => {
  const q = rec(raw);
  const prompt = str(q.prompt, 1200);
  if (!prompt) return `question ${i + 1} has no words`;
  const type = TYPES.includes(q.type as QuizQuestionType) ? (q.type as QuizQuestionType) : 'single';
  const correct = strings(q.correct, 300, 12);
  if (!correct.length) return `question ${i + 1} has no right answer`;
  const source = str(rec(q.source).title, 160);
  const base = {
    id: str(q.id, 60) ?? `q${i + 1}`, type, prompt,
    explanation: str(q.explanation, 1200), hint: str(q.hint, 400), topic: str(q.topic, 60),
    source: source ? given({ title: source, url: web(rec(q.source).url) }) : undefined
  };
  if (type === 'short') return given({ ...base, correct });
  if (type === 'number') {
    const [value, tolerance] = [Number(correct[0].replace(/[,\s]/g, '')), Number(q.tolerance)];
    if (!Number.isFinite(value)) return `the right answer of question ${i + 1} is not a number`;
    return given({ ...base, correct: [String(value)], tolerance: tolerance > 0 && Number.isFinite(tolerance) ? tolerance : undefined, unit: str(q.unit, 20) });
  }
  let choices = readChoices(q.choices, 'c');
  if (type === 'true_false' && choices.length !== 2) choices = [{ id: 'true', text: 'True' }, { id: 'false', text: 'False' }];
  if (choices.length < 2) return `question ${i + 1} has fewer than two choices`;
  // A right answer may be named by its id or by its words.
  const idOf = (x: string, from: readonly QuizChoice[]): string | undefined => (from.find((c) => c.id === x) ?? from.find((c) => c.text.toLowerCase() === x.toLowerCase()))?.id;
  if (type === 'match') {
    const matches = readChoices(q.matches, 'm');
    const pairs = correct.flatMap((pair) => {
      const at = pair.indexOf(':');
      const [a, b] = at < 0 ? [undefined, undefined] : [idOf(pair.slice(0, at).trim(), choices), idOf(pair.slice(at + 1).trim(), matches)];
      return a && b ? [`${a}:${b}`] : [];
    });
    if (new Set(pairs.map((p) => p.split(':')[0])).size !== choices.length) return `question ${i + 1} does not say the partner of each one`;
    return given({ ...base, choices, matches, correct: choices.map((c) => pairs.find((p) => p.startsWith(`${c.id}:`))!) });
  }
  const right = [...new Set(correct.map((x) => idOf(x, choices)).filter((x): x is string => !!x))];
  if (!right.length) return `the right answer of question ${i + 1} is not among its choices`;
  if (type === 'order') return right.length === choices.length ? given({ ...base, choices, correct: right }) : `question ${i + 1} does not give the whole order`;
  // Several right answers cannot be asked as one.
  return given({ ...base, type: type === 'single' && right.length > 1 ? 'multi' : type, choices, correct: right });
};

export const readQuiz = (args: Record<string, unknown>): { data: QuizArtifact | null; left: string[] } => {
  const read = list(args.questions).slice(0, MOST_QUESTIONS).map(readQuestion);
  const used = new Set<string>();
  const questions = read.filter((q): q is QuizQuestion => typeof q !== 'string').map((q, i) => {
    const id = used.has(q.id) ? `${q.id}-${i + 1}` : q.id;
    used.add(id);
    return { ...q, id };
  });
  return {
    left: read.filter((q): q is string => typeof q === 'string'),
    data: questions.length ? given({ title: str(args.title, 160) ?? 'Quiz', topic: str(args.topic, 80), description: str(args.description, 300), questions, density: density(args.density) }) : null
  };
};
const leftWords = (left: readonly string[]): string => (left.length ? ` Left out: ${left.slice(0, 5).join('; ')}.` : '');

export const quizTool: ChatTool = {
  name: 'generate_quiz',
  description:
    'Generate an interactive quiz that marks itself, to help the user learn or test a topic. Use it whenever the user is studying and would benefit from practice ("quiz me", "test me", "practice questions"), or PROACTIVELY right after explaining a concept. Mix the kinds of question: "single" (one right choice), "multi" (several), "true_false", "short" (a typed word; list every accepted answer in `correct`), "number" (a typed number, with `tolerance` and `unit` when they matter), "order" (put `choices` in order; `correct` = every choice id in the right order) and "match" (`choices` on the left, `matches` on the right; `correct` = "choiceId:matchId" pairs). Say why in `explanation`, and give each question a `topic` of one to three words as it would stand inside a sentence ("the light reactions"): the result tells the user which topics to look at again and practises exactly those. Give `source` only when you really have it from a search or a page you read. The user answers one at a time or all together, can retry what they missed, and their tries are kept. Keep prose brief.',
  parameters: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      topic: { type: 'string', description: 'Subject area, e.g. "Biology" or "SQL joins".' },
      description: { type: 'string' },
      questions: {
        type: 'array',
        description: 'The questions (aim for 3 to 8, of several kinds, easier ones first).',
        items: {
          type: 'object',
          properties: {
            type: { type: 'string', enum: [...TYPES] },
            prompt: { type: 'string', description: 'The question. `code` in backticks is drawn as code.' },
            topic: { type: 'string', description: 'What it is about, 1 to 3 words, the same words for questions on the same thing.' },
            choices: { type: 'array', description: 'For single, multi, true_false, order and match.', items: { type: 'object', properties: { id: { type: 'string' }, text: { type: 'string' } }, required: ['id', 'text'] } },
            matches: { type: 'array', description: 'The right side of a "match" question.', items: { type: 'object', properties: { id: { type: 'string' }, text: { type: 'string' } }, required: ['id', 'text'] } },
            correct: { type: 'array', items: { type: 'string' }, description: 'Choice id(s); accepted words for "short"; the number for "number"; every id in order for "order"; "choiceId:matchId" pairs for "match".' },
            tolerance: { type: 'number', description: 'For "number": how far off still counts.' },
            unit: { type: 'string', description: 'For "number": what it is counted in.' },
            explanation: { type: 'string', description: 'Why the answer is right, and why the tempting wrong one is not.' },
            hint: { type: 'string' },
            source: { type: 'object', properties: { title: { type: 'string' }, url: { type: 'string' } }, description: 'Where the answer can be checked. Only a page you have read.' }
          },
          required: ['type', 'prompt', 'correct']
        }
      },
      density: DENSITY
    },
    required: ['title', 'questions']
  },
  execute: async (args) => {
    const { data, left } = readQuiz(rec(args));
    if (!data) return { content: `No usable quiz questions were provided (each needs a prompt and at least one correct answer).${leftWords(left)}` };
    return {
      content: `Created a ${data.questions.length}-question quiz${data.topic ? ` on ${data.topic}` : ''}. An interactive quiz that marks itself is shown to the user.${leftWords(left)}`,
      artifacts: [{ type: 'quiz', data }]
    };
  }
};

// ── Flashcards ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** A language tag a voice can be found for ("es", "en-GB"). */
const lang = (v: unknown): string | undefined => (typeof v === 'string' && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}$/.test(v.trim()) ? v.trim() : undefined);

export const readDeck = (args: Record<string, unknown>): FlashcardsArtifact | null => {
  const seen = new Set<string>();
  const cards = list(args.cards).slice(0, MOST_CARDS).flatMap((raw): Flashcard[] => {
    const c = rec(raw);
    const [front, back] = [str(c.front, 600), str(c.back, 1200)];
    if (!front || !back || seen.has(`${front}\n${back}`)) return [];
    seen.add(`${front}\n${back}`);
    return [given({ front, back, note: str(c.note, 400), also: strings(c.also, 120, 6) })];
  });
  return cards.length ? given({ title: str(args.title, 160) ?? 'Flashcards', topic: str(args.topic, 80), cards, frontLang: lang(args.frontLang), backLang: lang(args.backLang), density: density(args.density) }) : null;
};

export const flashcardsTool: ChatTool = {
  name: 'generate_flashcards',
  description:
    'Create a deck of flashcards to help the user memorize words, definitions, formulas or facts. Use it when the user wants to MEMORIZE or DRILL something ("flashcards", "help me memorize", "vocab", "study cards"), or proactively beside material heavy on definitions. Each card has a `front` (a word or a question) and a `back` (the answer); put one thing on a card and keep the back short enough to type. Add a `note` with an example sentence where it helps, and `also` for other answers that count. For a language deck give `frontLang` and `backLang` ("es", "en"): the card can then be read aloud. The deck brings each card back when it is due (minutes, days, then weeks), asks in either direction, takes typed answers and remembers progress over the days.',
  parameters: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      topic: { type: 'string' },
      cards: {
        type: 'array',
        description: 'The cards (aim for 8 to 20).',
        items: {
          type: 'object',
          properties: {
            front: { type: 'string' },
            back: { type: 'string' },
            note: { type: 'string', description: 'An example sentence, or a line that helps it stick.' },
            also: { type: 'array', items: { type: 'string' }, description: 'Other answers that count when the answer is typed.' }
          },
          required: ['front', 'back']
        }
      },
      frontLang: { type: 'string', description: 'Language of the fronts, as a tag ("es"). Only for a language deck.' },
      backLang: { type: 'string', description: 'Language of the backs, as a tag ("en"). Only for a language deck.' },
      density: DENSITY
    },
    required: ['cards']
  },
  execute: async (args) => {
    const data = readDeck(rec(args));
    if (!data) return { content: 'No usable flashcards were provided (each needs a front and back).' };
    return { content: `Created a ${data.cards.length}-card flashcard deck${data.topic ? ` on ${data.topic}` : ''}. An interactive deck that brings cards back when they are due is shown to the user.`, artifacts: [{ type: 'flashcards', data }] };
  }
};

// ── SQL exercise ─────────────────────────────────────────────────────────────────────────────────────────────────────

const HINTS = { type: 'array', items: { type: 'string' }, description: 'Two or three hints, the gentlest first. They are shown one at a time and must not give the whole answer.' };

export const sqlExerciseTool: ChatTool = {
  name: 'sql_exercise',
  description:
    'Create an interactive SQL exercise where the user writes and RUNS real SQL against a throwaway in-memory SQLite database (real results, real errors). Use this whenever the user is learning or practising SQL or databases ("teach me SQL", "practice joins", "give me a SQL exercise"). Provide `schema` = the SQL that sets up the practice tables (CREATE TABLE plus a few INSERT rows of realistic made-up data), a clear `task`, and `solution` = one query that answers it: the rows of each try are compared with its rows, and it is shown to the user only after a try. Set `ordered` when the order of the rows is part of the task. Add `hints`, and an optional `starterSql` with a gap to fill (never the answer). Keep prose brief.',
  parameters: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      instructions: { type: 'string', description: 'What the user is learning, in a sentence.' },
      schema: { type: 'string', description: 'SQLite SQL that creates the practice tables AND inserts a few rows.' },
      task: { type: 'string', description: 'What to query for. Name the columns and the order you expect.' },
      starterSql: { type: 'string', description: 'Optional start for the editor.' },
      solution: { type: 'string', description: 'One query that answers the task.' },
      ordered: { type: 'boolean', description: 'True when the rows must come in a certain order.' },
      hints: HINTS,
      density: DENSITY
    },
    required: ['schema', 'task']
  },
  execute: async (args) => {
    const a = rec(args);
    const [schema, task] = [code(a.schema, 20_000), str(a.task, 1200)];
    if (!schema || !task) return { content: 'A SQL exercise needs a schema (CREATE + seed) and a task.' };
    let solution = code(a.solution, 4_000);
    let note = '';
    // Tried once here, so nobody is given tables that do not load or an answer that does not run.
    const tryOut = async (query: string): Promise<SqlRunResult | null> => runSql(schema, query).catch(() => null);
    const tables = await tryOut('SELECT 1');
    if (tables?.error) return { content: `The practice tables do not load in SQLite: ${tables.error} Fix the schema and call this again.` };
    if (solution) {
      const answer = await tryOut(solution);
      if (answer?.error) {
        note = ` The solution does not run (${answer.error}), so it was left out and tries are not compared with it.`;
        solution = undefined;
      } else if (answer && !answer.rows.length) note = ' The solution returns no rows, so a try with a mistake may look right. Check the practice data.';
    }
    const data: SqlExerciseArtifact = given({
      title: str(a.title, 160) ?? 'SQL practice', instructions: str(a.instructions, 600), schema, task, starterSql: code(a.starterSql, 4_000),
      hints: strings(a.hints, 400, 5), solution, ordered: a.ordered === true ? true : undefined, density: density(a.density)
    });
    return { content: `Created an interactive SQL exercise ("${data.title}"). The user can write and run queries on it.${note}`, artifacts: [{ type: 'sql_exercise', data }] };
  }
};

// ── Code exercise ────────────────────────────────────────────────────────────────────────────────────────────────────

const LANGUAGES: Record<string, string> = { js: 'javascript', node: 'javascript', javascript: 'javascript', py: 'python', python3: 'python', python: 'python' };

export const readChecks = (v: unknown): CodeExerciseTest[] =>
  list(v).slice(0, MOST_CHECKS).flatMap((raw): CodeExerciseTest[] => {
    const t = rec(raw);
    const [say, expr, prints] = [str(t.say, 200), str(t.expr, 600), str(t.prints, 400)];
    // One line, one expression: it is read after the code has run, never run as code of its own.
    if (!say || (!expr && !prints) || expr?.includes('\n')) return [];
    return [given({ say, expr, equals: expr && 'equals' in t ? t.equals : undefined, prints: expr ? undefined : prints })];
  });

export const codeExerciseTool: ChatTool = {
  name: 'code_exercise',
  description:
    'Create an interactive coding exercise where the user writes and RUNS real code in their browser (real output, real errors). JavaScript and Python run (set `language` to "javascript" or "python"). Use this whenever the user is learning or practising JS, Python or programming ("teach me Python", "practice array methods", "give me a coding exercise", "let me try it"). Provide a clear `task` and `starterCode` with the part to write left open, never already solved. Add `tests`: each says in plain words what should be true, with an `expr` read after the code has run and what it `equals` (as JSON), or words the code `prints`. Tell the user in the task which names the tests look for. Add `hints` (the gentlest first) and a `solution`, which is shown only after a try. Keep prose brief. (For SQL use sql_exercise.)',
  parameters: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      instructions: { type: 'string', description: 'What the user is learning, in a sentence.' },
      task: { type: 'string', description: 'What to write, with the names to use.' },
      language: { type: 'string', description: '"javascript" or "python". Default "javascript".' },
      starterCode: { type: 'string', description: 'What the editor starts with.' },
      tests: {
        type: 'array',
        description: 'Up to 8 checks.',
        items: {
          type: 'object',
          properties: {
            say: { type: 'string', description: 'In words: "Two users are left".' },
            expr: { type: 'string', description: 'One expression in the same language, e.g. "adults.length" or "len(adults)".' },
            equals: { description: 'What it should be, as JSON. Leave it out when it should simply be true.' },
            prints: { type: 'string', description: 'Instead of expr: words the code should print.' }
          },
          required: ['say']
        }
      },
      hints: HINTS,
      solution: { type: 'string', description: 'One way to do it.' },
      density: DENSITY
    },
    required: ['task']
  },
  execute: async (args) => {
    const a = rec(args);
    const task = str(a.task, 1200);
    if (!task) return { content: 'A code exercise needs a task.' };
    const wanted = (str(a.language, 30) ?? 'javascript').toLowerCase();
    const data: CodeExerciseArtifact = given({
      title: str(a.title, 160) ?? 'Code practice', instructions: str(a.instructions, 600), task, language: LANGUAGES[wanted] ?? wanted, starterCode: code(a.starterCode, 8_000),
      tests: readChecks(a.tests), hints: strings(a.hints, 400, 5), solution: code(a.solution, 8_000), density: density(a.density)
    });
    const runs = data.language === 'python' || data.language === 'javascript';
    return {
      content: `Created an interactive code exercise ("${data.title}"). ${runs ? `The user can write and run ${data.language === 'python' ? 'Python' : 'JavaScript'} in it.` : `It shows ${data.language} code but cannot run it: only JavaScript and Python run.`}${runs && !data.tests ? ' It has no tests, so the user cannot see whether it is right.' : ''}`,
      artifacts: [{ type: 'code_exercise', data }]
    };
  }
};
