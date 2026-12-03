// A creator explicitly requested one private first draft. The action handler owns the
// durable reservation and takeover state. The creator approves a single itemized drawing run after the plan is ready.
import { pageSpecHash, planInputHashOf, type ComicDoc, type Format } from '../../../shared/comic/doc.js';
import { DOC_LIMITS } from '../../../shared/comic/limits.js';
import type { DocOp } from '../../../shared/comic/ops.js';
import { offerDirectorDraftBook, pickDefaultPreset, planPages, presetStylePatch } from './jobs.js';
import { HIDDEN_MESSAGE_TEXT } from './safety/contentPolicy.js';
import { StudioError, type StudioContext } from './types.js';

const guidance = 'Adapt the supplied idea or script into the first editable comic draft. Choose coherent defaults for unspecified details, introduce only the cast the story needs, and give each page a clear beat and drawable panel descriptions. Keep stated characters, constraints, and ending.';

const DIRECTIVE = /^(?:(?:please|ok(?:ay)?)[, ]+)*(?:(?:you|u) (?:decide|choose|pick)(?: (?:the rest|everything|for me|what works best))?|(?:make|create|finish|draw) (?:the |my |this )?(?:whole |entire )?comic for me|take (?:the lead|it from here)|do (?:it all|the whole thing) for me)[.!\s]*$/i;
const DIRECTIVE_SPLIT = /[.!\n]\s*|[,;]\s+(?=(?:you|u) (?:decide|choose|pick)\b)/i;

/** Match a direction to the studio, including a brief preceding a final “you decide”. */
export function delegatesComic(text: string): boolean {
  return text.trim().split(DIRECTIVE_SPLIT).some((part, i, parts) =>
    (i === 0 || parts.slice(i + 1).every(p => !p.trim())) && DIRECTIVE.test(part.trim()));
}

/** The longest idea a chat offer carries (the newest story text is kept). The source script is never copied into it. */
export const DRAFT_OFFER_IDEA_LIMIT = 8_000;

/** "you decide" with nothing else to go on: the Director invents the story (the creator still presses the button). */
export const FROM_SCRATCH_IDEA = 'An original story: the Director chooses the premise, the cast and the look.';
/** "you decide" when the saved source script is all there is: the writer adapts it (it reads the script itself). */
export const ADAPT_SOURCE_IDEA = 'Adapt the saved source script.';
/** The studio's own words for an offer: a direction to the writer, never the comic's premise. */
const STUDIO_IDEAS: ReadonlySet<string> = new Set([FROM_SCRATCH_IDEA, ADAPT_SOURCE_IDEA]);

// The studio's own notes in a user message. A long paste: its first 400 characters and '…', then this note (the source
// holds the whole text), so everything up to the note is the paste. A long attached file saved as the source: the note
// goes, the creator's own words before it stay.
const PASTE_NOTE = /\[Pasted [\d,]+ words — saved as the source script\.[^\]]*\]/;
const ATTACHED_SOURCE_NOTE = /\[Attached “[^”]*” — [\d,]+ words, saved as the source script\.[^\]]*\]/g;
const escapeRe = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// A line that is only a studio note: a short attached file's name, photo assignments, removed images, a hidden message.
const STUDIO_NOTE = new RegExp('^(?:' + escapeRe(HIDDEN_MESSAGE_TEXT) +
  '|\\[(?:Pasted [\\d,]+ words|Attached “[^”]*”(?: — [^\\]]*)?|Photos assigned:[^\\]]*|(?:One image was|\\d+ images were) removed[^\\]]*)\\])$');
// Greetings, thanks and acknowledgements, alone in a sentence.
const SMALL_TALK = /^(?:(?:hi|hey|hello|hiya|yo|thanks|thank you|thx|ty|ok(?:ay)?|cool|great|nice|sure|yes|yeah|yep|yup|no|nope|sounds good|perfect|awesome|lovely|lol|hmm+|wow)(?:[\s,]+(?:there|again|so much|please|then|everyone))*)$/i;
// A request's lead-in ("Can you make me a comic about …"): the rest of the sentence is the story.
const REQUEST_LEAD = /^(?:can|could|would|will)\s+(?:you|u)\s+(?:please\s+)?(?:help\s+me\s+(?:to\s+)?)?(?:make|create|write|draw|draft|do|plan|give)\s+(?:me\s+|us\s+)?(?=(?:a|an|the|my|our|some|one)\s)/i;
// Words that say nothing about the story: a question made only of these ("Can you help me make a comic?", "What can you
// do?", "How does this work?") is about the studio. One with a story in it is the creator's idea ("Can you make a comic
// about a dragon who is afraid of fire?").
const NO_STORY = new Set([
  'what', 'how', 'why', 'when', 'where', 'which', 'who', 'can', 'could', 'would', 'will', 'should', 'shall', 'may', 'might',
  'must', 'do', 'does', 'did', 'doing', 'done', 'are', 'is', 'am', 'was', 'were', 'be', 'been', 'have', 'has', 'had',
  'you', 'u', 'your', 'yours', 'i', "i'm", 'im', 'me', 'my', 'we', 'us', 'our', 'it', 'its', "it's", 'this', 'that',
  'these', 'those', 'there', 'here', 'they', 'them', 'a', 'an', 'the', 'some', 'any', 'something', 'anything', 'one',
  'help', 'make', 'made', 'create', 'write', 'draw', 'draft', 'plan', 'start', 'begin', 'work', 'works', 'get', 'go',
  'use', 'try', 'know', 'think', 'tell', 'show', 'give', 'see', 'read', 'hear', 'understand', 'remember', 'need', 'want',
  'like', 'please', 'for', 'with', 'to', 'of', 'about', 'in', 'on', 'at', 'by', 'from', 'and', 'or', 'but', 'if', 'so',
  'then', 'now', 'just', 'really', 'also', 'too', 'again', 'still', 'not', "don't", 'dont', "can't", 'cant', 'yet',
  'more', 'else', 'much', 'many', 'well', 'good', 'great', 'cool', 'fun', 'new', 'nice', 'ok', 'okay', 'hi', 'hey',
  'hello', 'comic', 'comics', 'story', 'stories', 'book', 'books', 'manga', 'strip', 'page', 'pages', 'panel', 'panels',
  'idea', 'ideas', 'thing', 'things', 'photo', 'photos', 'picture', 'pictures', 'image', 'images', 'file', 'files',
  'upload', 'script'
]);
const carriesStory = (sentence: string): boolean =>
  (sentence.toLowerCase().replace(/[’‘]/g, "'").match(/[\p{L}\p{N}']+/gu) || []).some(w => !NO_STORY.has(w) && (w.length > 1 || /\d/.test(w)));

/** One sentence as story, or null: the delegation, small talk and questions about the studio itself are not story. */
const storySentence = (sentence: string): string | null => {
  const s = sentence.trim();
  const bare = s.replace(/[.!?…]+$/, '').trim();
  if (!bare) return null;
  if (SMALL_TALK.test(bare.replace(/[,!]+/g, ' ').replace(/\s+/g, ' ').trim())) return null;
  // The delegation itself ("You decide the rest.", "Take it from here!").
  if (DIRECTIVE.test(bare)) return null;
  if (!/\?$/.test(s)) return s;
  if (!carriesStory(bare)) return null;
  // "Can you make a comic about a dragon?" is "A comic about a dragon." Other questions stay as asked.
  const lead = REQUEST_LEAD.exec(bare);
  if (!lead) return s;
  const rest = bare.slice(lead[0].length).trim();
  return rest.charAt(0).toUpperCase() + rest.slice(1) + '.';
};

/** One message's story: the delegation, small talk, questions about the studio and the studio's own notes removed. */
const storyOf = (message: string): string => {
  const pasted = PASTE_NOTE.exec(message);
  const text = (pasted ? message.slice(pasted.index + pasted[0].length) : message).replace(ATTACHED_SOURCE_NOTE, '');
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(line => line && !STUDIO_NOTE.test(line));
  const kept: string[] = [];
  for (const line of lines) {
    // A look line from a gallery Original stays whole (runDirectorDraft reads it).
    if (/^(?:format|art direction):/i.test(line)) { kept.push(line); continue; }
    const sentences = line.match(/[^.!?]+(?:[.!?]+|$)/g) || [];
    let joined = sentences.map(storySentence).filter((s): s is string => !!s).join(' ').trim();
    // "A space cat comic, you decide the rest." keeps "A space cat comic".
    joined = joined.replace(/[,;]\s+(?:(?:please|ok(?:ay)?)[, ]+)*(?:you|u) (?:decide|choose|pick)(?: (?:the rest|everything|for me|what works best))?[.!\s]*$/i, '.').trim();
    if (joined) kept.push(joined);
  }
  return kept.join('\n').trim();
};

// A typed yes to the chat's draft offer ("yes please", "go ahead", "sure, draft it"): short, with nothing else in it.
const YES = "(?:yes|yeah|yep|yup|ya|y|sure(?: thing)?|ok(?:ay)?|alright|all right|absolutely|definitely|of course|please(?: do)?|go(?: ahead| for it)?|do it|draft(?: it| the whole comic)?|start(?: it)?|let'?s (?:go|do it|do this)|sounds (?:good|great)|perfect|great)";
const ACCEPTS_OFFER = new RegExp('^(?:' + YES + '(?:[\\s,.!]+|$)){1,4}$', 'i');

/** A short typed yes ("yes please", "go ahead"): an answer to a draft offer, never a story or a direction. */
export function acceptsDraftOffer(text: string): boolean {
  const t = text.replace(/[’‘]/g, "'").trim();
  return !!t && t.length <= 40 && ACCEPTS_OFFER.test(t);
}

/**
 * What a chat "you decide" drafts from: the brief's premise and logline first, then the story the creator wrote in the
 * last 12 messages and in this one, cleaned (storyOf). Never the source script (the writer reads it) and never the
 * delegating words. At most DRAFT_OFFER_IDEA_LIMIT characters, newest kept; '' when there is nothing to go on.
 */
export function delegatedIdea(doc: ComicDoc, text: string): string {
  const parts: string[] = [];
  const seen = new Set<string>();
  const add = (value: string | undefined) => {
    const v = (value || '').trim();
    const key = v.toLowerCase().replace(/\s+/g, ' ');
    if (!v || seen.has(key)) return;
    seen.add(key);
    parts.push(v);
  };
  add(doc.brief.premise);
  add(doc.brief.logline);
  const said = [...doc.conversation.filter(m => m.role === 'user' && m.text.trim()).slice(-12).map(m => m.text), text];
  for (const message of said) add(storyOf(message));
  let idea = '';
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    const next = idea ? parts[i] + '\n\n' + idea : parts[i];
    if (next.length > DRAFT_OFFER_IDEA_LIMIT) {
      if (!idea) idea = parts[i].slice(-DRAFT_OFFER_IDEA_LIMIT);
      break;
    }
    idea = next;
  }
  return idea;
}

/**
 * The book's words are the story: the draft is the verbatim storyboard at the book's own length, then the drawing offer.
 * `signal` is the draft's (Stop, its deadline and a shutdown): the storyboard stops between and inside its parts and is
 * put back as it was, so no part is bought or kept after the draft ended.
 */
async function draftHandmadeBook(ctx: StudioContext, assertActive: () => void, signal: AbortSignal): Promise<{ pageId?: string }> {
  const session = ctx.session;
  // The storyboard checks nothing a writer plan would (no source, brief or look of the idea is saved): the draft is live.
  const result = await planPages(ctx, { mode: 'verbatim' }, { origin: 'director', draft: { assertActive, assertPlanUnchanged: assertActive, signal } });
  if (result.status === 'blocked' && result.code === 'BILLING_DENIED' && session.doc.directorDraft?.status === 'planning') {
    session.commit([{ op: 'director_draft', draft: { idea: session.doc.directorDraft.idea, status: 'interrupted' } }], { origin: 'job' });
    return {};
  }
  assertActive();
  if (result.status !== 'done') throw new StudioError(result.status === 'blocked' && result.code ? result.code : 'CONFLICT', result.message);
  const page = [...session.doc.pages].sort((a, b) => a.n - b.n)[0];
  if (!page) throw new StudioError('PROVIDER_ERROR', 'The storyboard came back with no pages. The book is unchanged.');
  const planSignature = () => JSON.stringify(session.doc.pages.map(p => [p.id, p.n, p.render.status, pageSpecHash(session.doc, p)]));
  const savedPlan = planSignature();
  await offerDirectorDraftBook(ctx, () => {
    assertActive();
    if (planSignature() !== savedPlan) throw new StudioError('CONFLICT', 'Your storyboard changed. Open it for a fresh drawing estimate.', { status: 409 });
  });
  return { pageId: page.id };
}

/** Use an explicit format request when present; leave ordinary narrative numbers alone. A handmade book never gets
 *  here: its length comes from its words (draftHandmadeBook). */
function pagesForBrief(idea: string, current: number, maximum: number): number {
  const units = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
  const words = [...units, 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
    'twenty', ...units.map(unit => 'twenty ' + unit), 'thirty', ...units.map(unit => 'thirty ' + unit), 'forty'];
  const count = '(\\d{1,3}|' + [...words].reverse().join('|') + ')';
  const book = '(?:comic(?: book)?|manga|storybook|story|strip|graphic novel|issue|webtoon)';
  const requirements = [
    count + ' pages? ' + book,
    book + ' (?:in|of|with|across) ' + count + ' pages?',
    '(?:in|make it|keep it to|length of|page count of|aim for) ' + count + ' pages?',
    '(?:create|write|draw|draft|plan|give me) (?:an? )?' + count + ' pages?'
  ];
  const normalized = idea.toLowerCase().replace(/[-‐‑–—]/g, ' ').replace(/[^\S\n]+/g, ' ');
  // The last stated length wins ("a 4 page comic … actually make it 8 pages" plans 8), as the last look line does.
  let format: RegExpMatchArray | undefined;
  for (const match of normalized.matchAll(new RegExp('\\b(?:' + requirements.join('|') + ')\\b', 'g'))) format = match;
  const token = format?.slice(1).find(Boolean);
  const requested = token ? (/^\d/.test(token) ? Number(token) : words.indexOf(token) + 1) : current;
  return Math.min(maximum, Math.max(1, requested));
}

/** The last line of a kind wins: picking a second Original's look after a first one drafts the second look. */
const lastLine = (idea: string, re: RegExp): RegExpMatchArray | undefined => {
  let last: RegExpMatchArray | undefined;
  for (const match of idea.matchAll(re)) last = match;
  return last;
};
const LAYOUT_LINE = /^format:[ \t]*[0-9]{1,3}[- ]pages? (comic|manga),[ \t]*(portrait|landscape),[ \t]*(left to right|right to left)\.?[ \t]*$/gim;
const ART_LINE = /^art direction:[ \t]*(\S[^\r\n]*)/gim;

/** The page count a draft of `idea` plans: its (last) format line, else a stated length, else the comic's own. */
export function draftPageCount(doc: ComicDoc, idea: string, maximum: number): number {
  const layout = lastLine(idea, LAYOUT_LINE);
  return pagesForBrief(layout?.[0] ?? idea, doc.format.pageCount, maximum);
}

/** No real title yet: the writer's title may name the comic. */
const untitled = (title: string | undefined): boolean => !title?.trim() || /^untitled(?: comic)?$/i.test(title.trim());

/**
 * `fromChat`: the idea came from a "you decide" in the conversation (the offer card). It is the writer's input, never
 * the comic's source script.
 */
export async function runDirectorDraft(ctx: StudioContext, idea: string, screenNote?: string, opts: { fromChat?: boolean } = {}): Promise<{ pageId?: string }> {
  const session = ctx.session;
  const signal = session.abort.signal;
  // The writer stops on Stop (the session) and on the draft's deadline (the turn): a queued writer call leaves the
  // text queue at once instead of waiting for a slot it no longer needs.
  const writerSignal = AbortSignal.any([ctx.signal, signal]);
  const assertActive = () => {
    if (signal.aborted || ctx.signal.aborted || session.doc.directorDraft?.status !== 'planning') {
      throw new StudioError('CANCELLED', 'AI-led drafting stopped.', { status: 409 });
    }
    if (session.doc.gate?.status === 'open') {
      throw new StudioError('CONFLICT', 'Review the existing approval before starting a draft.', { status: 409 });
    }
  };
  assertActive();
  const before = session.doc;
  if (before.pages.length || before.planStatus !== 'none') {
    throw new StudioError('CONFLICT', 'This project already has a page plan. Open it to continue editing.', { status: 409 });
  }
  if (!idea.trim()) throw new StudioError('BAD_REQUEST', 'Enter an idea or script to start a draft.');
  // Handmade Books: once the family confirmed the book's words, the draft arranges them (every word, in order, each scene
  // a new page) and never rewrites them: no new source, premise, title, page count from the idea, or look. A book whose
  // words aren't confirmed yet never reaches the writer either: the storyboard refuses it in words (the claim already
  // does, routes/comic.ts draftStartBlock).
  if (before.handmade) return draftHandmadeBook(ctx, assertActive, writerSignal);
  const ops: DocOp[] = [];
  // The Library offers these as visible, editable lines. A draft uses the text actually submitted; when the creator
  // picked more than one Original, the last look they picked is the one drafted.
  const layout = lastLine(idea, LAYOUT_LINE);
  const pageCount = draftPageCount(before, idea, ctx.caps?.maxPages ?? DOC_LIMITS.pages);
  const format: Partial<Format> = {};
  if (pageCount !== before.format.pageCount) format.pageCount = pageCount;
  if (layout) {
    format.kind = layout[1].toLowerCase() === 'manga' ? 'manga' : 'comic';
    format.pageAspect = layout[2].toLowerCase() === 'landscape' ? '3:2' : '2:3';
    format.readingDirection = layout[3].toLowerCase() === 'right to left' ? 'rtl' : 'ltr';
  }
  const artDirection = lastLine(idea, ART_LINE)?.[1].trim().slice(0, 1200);
  if (artDirection && /\bblack[- ]and[- ]white\b/i.test(artDirection)) format.colorMode = 'bw';
  if (Object.keys(format).length) ops.push({ op: 'format', patch: format });
  const storyText = idea.split(/\r?\n/).filter(line => !/^(?:format|art direction):/i.test(line)).join(' ').trim();
  const shortIdea = (storyText || idea.trim()).replace(/\s+/g, ' ');
  // A typed idea or script fills an empty source; words from the chat, and the studio's own directions, never become it.
  const savesIdea = !opts.fromChat && !STUDIO_IDEAS.has(idea.trim()) && !before.source.script?.trim();
  if (savesIdea) ops.push({ op: 'source', patch: { script: idea, updatedAt: Date.now() } });
  // The title comes from the writer's plan (below), never from the idea's first words.
  if (!before.brief.premise && storyText && !STUDIO_IDEAS.has(storyText)) ops.push({ op: 'brief', patch: { premise: shortIdea.slice(0, 720) } });
  if (ops.length) session.commit(ops, { origin: 'director', label: 'Capture the draft idea' });
  const style = session.doc.style;
  if (style.status === 'empty' && !style.spec && !style.name && !style.refs.length && !style.options.length) {
    if (artDirection) {
      const name = artDirection.split(/[.!?]/, 1)[0].trim().slice(0, 100);
      session.commit([{ op: 'style', patch: { status: 'drafted', name, spec: artDirection } }], { origin: 'director', label: 'Apply the requested art direction' });
    } else {
      const preset = pickDefaultPreset(session.doc);
      const patch = presetStylePatch(preset, 'drafted');
      patch.avoid = [...new Set([...(style.avoid || []), ...preset.avoid])];
      session.commit([{ op: 'style', patch }], { origin: 'director', label: 'Choose a comic look' });
    }
  }

  // Check the actual source, brief, format, cast, and visual decisions after each await.
  // Unrelated billing/activity events may advance the document revision while the writer runs.
  const inputHash = planInputHashOf(session.doc);
  const originalStyle = JSON.stringify(session.doc.style);
  const assertPlanUnchanged = () => {
    assertActive();
    if (session.doc.pages.length || session.doc.planStatus !== 'none' || planInputHashOf(session.doc) !== inputHash || JSON.stringify(session.doc.style) !== originalStyle) {
      throw new StudioError('CONFLICT', 'The project changed while the draft was being prepared. Your edits were kept.', { status: 409 });
    }
  };
  // Existing source is never replaced. The full added idea remains in directorDraft;
  // writePagePlan applies its usual long-source context policy to this combined input.
  const script = session.doc.source.script?.trim() ? session.doc.source.script : '';
  // Not saved as the source (a chat idea, a studio direction): the writer reads it as its input.
  const writerSource = script && script !== idea ? script + '\n\n' + idea : !script ? idea : undefined;
  const instructions = [guidance, screenNote?.trim()].filter(Boolean).join('\n\n');
  // An untitled comic asks the writer for a title (the brief cannot change while it writes: assertPlanUnchanged). A
  // titled one asks for none, so the writer is never paid for a title nobody uses.
  let writerTitle = '';
  const written = untitled(session.doc.brief.title)
    ? (plan: { title?: string }) => {
      writerTitle = typeof plan.title === 'string' ? plan.title.trim().slice(0, 100) : '';
    }
    : undefined;
  const result = await planPages(ctx, { instructions }, { origin: 'director', draft: { assertActive, assertPlanUnchanged, writerSource, signal: writerSignal, ...(written ? { written } : {}) } });
  // Not enough credit to plan (credit-safety.md §2): the "Not enough credit" card is already in the chat and nothing
  // was written or charged. The draft stops there, with the idea kept, so it can start again after a top-up.
  if (result.status === 'blocked' && result.code === 'BILLING_DENIED' && session.doc.directorDraft?.status === 'planning') {
    session.commit([{ op: 'director_draft', draft: { idea, status: 'interrupted', ...(opts.fromChat ? { fromChat: true as const } : {}) } }], { origin: 'job' });
    return {};
  }
  assertActive();
  if (result.status !== 'done') throw new StudioError(result.status === 'blocked' && result.code ? result.code : 'CONFLICT', result.message);
  const page = [...session.doc.pages].sort((a, b) => a.n - b.n)[0];
  if (!page) throw new StudioError('PROVIDER_ERROR', 'The writer returned no pages. Your idea was saved.');
  // An untitled comic takes the title the writer gave its plan (the creator's own title always stays). The plan's input
  // fingerprint is restamped so an unchanged re-plan stays free (the writer chose this title itself).
  if (writerTitle && untitled(session.doc.brief.title)) {
    session.commit([{ op: 'brief', patch: { title: writerTitle } }], { origin: 'director', label: 'Name the comic' });
    session.commit([{ op: 'plan_input_hash', hash: planInputHashOf(session.doc) }], { origin: 'job' });
  }
  const planSignature = () => JSON.stringify(session.doc.pages.map(p => [p.id, p.n, p.render.status, pageSpecHash(session.doc, p)]));
  const savedPlan = planSignature();
  await offerDirectorDraftBook(ctx, () => {
    assertActive();
    if (planSignature() !== savedPlan) {
      throw new StudioError('CONFLICT', 'Your page plan changed. Open the saved plan for a fresh drawing estimate.', { status: 409 });
    }
  });
  return { pageId: page.id };
}
