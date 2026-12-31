// Plain words to a board change, on the device: free, instant and the same every time. It acts only on a
// sentence it fully understands and a tile it can name. Several matches become a question; anything it cannot
// place is handed back as a miss for the planner. It never turns a sentence it does not know into a board.
import type { Board, BoardOp, BoardTile, NewTile, TileSize, TileSummaries } from '../../shared/board/types';
import { TILE_SIZES } from '../../shared/board/types';
import { applyOps, tileIdentityOf } from '../../shared/board/ops';
import { isPersonalTool, personalKindOf, sizeOf, viewOf } from '../../shared/board/tileKinds';
import { newBoardId } from '../customDashboards';
import { agendaAnswer } from './agenda';
import { cryptoOf } from '../widgetIntent';
import { resolveKnownSymbol } from '../symbolResolve';
import { currencyOfPlace, isKnownPlace } from './places';
import { plain, resolveTiles, tileChoices, tileName } from './resolveTiles';
import { retarget, subjectOf } from './retarget';
import { boardTopic, personalPlan, tripIn, type BoardPlan } from './templates';
import { carriedNounOf, changeTile, makeTile, properCase, type CarriedNoun } from './tileSpecs';

export interface GrammarOption {
  label: string;
  ops?: BoardOp[];
  command?: string;
}
export interface Note {
  label: string;
  reason: string;
}

export type LocalCommand =
  | { kind: 'ops'; ops: BoardOp[]; notes: Note[]; tileIds?: string[] }
  | { kind: 'clarify'; question: string; options: GrammarOption[]; fill?: string }
  | { kind: 'answer'; text: string; tileIds?: string[] }
  | { kind: 'undo' }
  | { kind: 'lock'; locked: boolean }
  /** A new board was asked for in so many words. `plan` when the device can lay it out by itself. */
  | { kind: 'create'; text: string; plan?: BoardPlan }
  /**
   * The words are not understood here. The planner may still place them; if it cannot be reached, `message`
   * says what did not match, and `ops` holds the part that was understood.
   */
  | { kind: 'miss'; message: string; ops?: BoardOp[]; notes?: Note[] };

export interface GrammarContext {
  lastTouchedTileId?: string;
  summaries?: TileSummaries;
  now?: Date;
  newId?: (prefix: string) => string;
  /** Places already used on this device's other boards, offered when a tile needs one. */
  places?: string[];
}

// ------------------------------------------------------------------ words ------

const PHRASES_WITH_AND = /\b(fear and greed|johnson and johnson|food and drink|supply and demand|research and development|barnes and noble|procter and gamble|trinidad and tobago|bosnia and herzegovina|arts and crafts|health and safety|mergers and acquisitions|rock and roll)\b/gi;
const JOIN = '\u0001';
const shield = (s: string) => s.replace(PHRASES_WITH_AND, (m) => m.replace(/ and /i, JOIN));
const unshield = (s: string) => s.replace(new RegExp(JOIN, 'g'), ' and ');

/** "gold, silver and the S&P" to its parts. */
const listOf = (s: string): string[] =>
  shield(s)
    .split(/\s*,\s*(?:and\s+|or\s+|plus\s+)?|\s+(?:and|plus)\s+(?:also\s+)?/i)
    .map((x) => unshield(x).trim())
    .filter(Boolean);

const LEAD = /^(?:(?:hey|hi|hello|ok(?:ay)?|now|so|actually|please|pls|also|just|and|then|yes|no(?=,)|alright|great|cool|thanks|go\s+ahead\s+and)[\s,]+)+/i;
const ASK_LEAD = /^(?:(?:can|could|would|will)\s+(?:you|we|i)\s+(?:please\s+|just\s+)?|let(?:'|’)?s\s+|i(?:(?:'|’)d|\s+would)?\s+(?:want|like|need)\s+(?:(?:you\s+)?to\s+)?|i\s+wanna\s+)/i;
const TAIL = /[\s,]+(?:please|pls|thanks|thank\s+you|for\s+me|right\s+now|as\s+well|too|instead)$/i;

export const cleanCommand = (raw: string): string => {
  let s = raw.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 3; i++) s = s.replace(LEAD, '').replace(ASK_LEAD, '').replace(TAIL, '').trim();
  return s.replace(/[.!]+$/, '').trim();
};

/** Only the polite start taken off; everything after it exactly as typed. */
export const withoutLead = (raw: string): string => {
  let s = raw.trim();
  for (let i = 0; i < 3; i++) s = s.replace(LEAD, '').replace(ASK_LEAD, '');
  return s;
};

const VERBS =
  'remove|delete|hide|drop|clear|add|pin|track|watch|show|put|move|bring|send|make|resize|shrink|enlarge|expand|swap|replace|change|switch|set|rename|call|group|split|sort|refresh|reload|update|get\\s+rid\\s+of|compare|undo|lock|unlock';
const EDIT_START = new RegExp(`^(?:${VERBS}|take|ditch|lose|ungroup|organi[sz]e|tidy|clean|collapse|order|arrange|rearrange|retitle|relabel|name|title|use|include|follow|monitor|keep|nudge|place|shift|maximi[sz]e|minimi[sz]e|widen|turn|point|convert)\\b`, 'i');
const ABOUT_BOARD = /\b(?:this|the|my)\s+(?:board|dashboard|tile|widget|card)\b/i;

/** A sentence that asks to change what is there. Such a sentence never creates a board. */
export const isEditSentence = (raw: string): boolean => {
  const s = cleanCommand(raw);
  return !isCreateSentence(raw) && (EDIT_START.test(s) || ABOUT_BOARD.test(s));
};

const BOARD_WORD = '(?:boards?|dashboards?|spaces?)';
const CREATE = [
  new RegExp(`^(?:build|create|make|start|set\\s+up|design|generate|give|get|open|put\\s+together|plan|add|want|need)\\s+(?:me\\s+|us\\s+)?(?:a|an|another|one\\s+more|some|new)\\s+(?:[\\w&'/-]+\\s+){0,5}?${BOARD_WORD}\\b`, 'i'),
  new RegExp(`^(?:build|create|make|design)\\s+(?:me|us)\\s+(?:[\\w&'/-]+\\s+){0,5}?${BOARD_WORD}\\b`, 'i'),
  new RegExp(`^(?:a|an|another|new)\\s+(?:[\\w&'/-]+\\s+){0,5}?${BOARD_WORD}\\b`, 'i'),
  new RegExp(`^(?:[\\w&'/-]+\\s+){0,4}?${BOARD_WORD}\\s+(?:for|about|on|to\\s+track|with|called|named)\\b`, 'i'),
  /^(?:(?:build|create|make|give)\s+(?:me\s+)?)?(?:a|an|my)\s+(?:[\w&'/-]+\s+){0,3}?(?:briefing|snapshot|sprint)\b/i,
  /^(?:plan|organi[sz]e|help\s+me\s+plan)\s+(?:a|an|my|our|the|this)\s+(?:[\w'-]+\s+){0,4}?(?:trip|holiday|vacation|getaway|weekend|visit)\b/i,
  /^(?:a\s+)?trip\s+(?:planner|to|for)\b/i,
  /^(?:my|our|a)\s+(?:[\w'-]+\s+){1,4}?(?:trip|holiday|vacation|getaway)\b(?!\s+(?:budget|countdown|plan|timeline|itinerary))/i
];
/** Only these words may make a new board. */
export const isCreateSentence = (raw: string): boolean => {
  const s = cleanCommand(raw);
  if (/^(?:make|turn|switch|change|set|call|rename|name)\s+(?:this|it|the|my)\b/i.test(s)) return false;
  if (/^(?:add|pin|show|get)\b/i.test(s) && !new RegExp(`\\bnew\\s+(?:[\\w-]+\\s+){0,3}?${BOARD_WORD}\\b`, 'i').test(s)) return false;
  return CREATE.some((re) => re.test(s));
};

// ------------------------------------------------------------------ state ------

interface State {
  board: Board;
  last?: string;
  now: Date;
  newId: (prefix: string) => string;
  summaries: TileSummaries;
  places: string[];
}

interface Done {
  ops: BoardOp[];
  notes?: Note[];
  touched?: string[];
}
type Out =
  | Done
  | { ask: string; options: GrammarOption[]; fill?: string }
  | { answer: string; tileIds?: string[] }
  | { miss: string; ops?: BoardOp[]; notes?: Note[] }
  | null;

const NOT_HERE = 'not on this board';
const isDone = (out: Out): out is Done => !!out && 'ops' in out && !('miss' in out);
const quote = (s: string) => `“${s}”`;
const byId = (b: Board, id: string) => b.tiles.find((t) => t.id === id)!;

/** A new tile carries its own id, so "add gold and move it to the top" can name it. */
const addOp = (s: State, tile: NewTile, at?: { index?: number; sectionId?: string }): Extract<BoardOp, { op: 'add' }> => ({
  op: 'add',
  tile: { ...tile, id: s.newId('tile'), by: 'you', addedAt: s.now.toISOString() },
  ...(at?.index !== undefined ? { index: at.index } : {}),
  ...(at?.sectionId ? { sectionId: at.sectionId } : {})
});

interface Targets {
  ids: string[];
  notes: Note[];
  ask?: string[];
  miss?: string;
}

const stripTarget = (p: string) => p.replace(/\s+(?:from|on|off|in)\s+(?:this|the|my)\s+(?:board|dashboard|page)$/i, '').replace(/\s+(?:from\s+)?here$/i, '').trim();

/** The tiles a phrase names, trying it whole and then as a list. */
const targetsOf = (raw: string, s: State): Targets => {
  const phrase = stripTarget(raw);
  const but = phrase.match(/^(.+?)\s+(?:except(?:\s+for)?|but(?:\s+not)?|apart\s+from|other\s+than)\s+(.+)$/i);
  if (but) {
    const all = targetsOf(but[1], s);
    const keep = targetsOf(but[2], s);
    if (keep.miss || keep.ask) return keep;
    const ids = (all.ask ?? all.ids).filter((id) => !keep.ids.includes(id));
    return { ids, notes: [], ...(all.miss ? { miss: all.miss } : {}) };
  }
  const whole = resolveTiles(phrase, s.board, s.last);
  if (whole.confidence === 'exact') return { ids: whole.tileIds, notes: [] };
  const parts = listOf(phrase);
  if (whole.confidence === 'several' && parts.length < 2) return { ids: [], notes: [], ask: whole.tileIds };
  if (parts.length < 2) return { ids: [], notes: [], miss: whole.noun ? `There is no ${whole.noun} tile on this board.` : `Nothing on this board matches ${quote(phrase.replace(/^(?:the|my)\s+/i, ''))}.` };
  const tail = parts[parts.length - 1].split(' ').pop()!;
  const ids: string[] = [];
  const notes: Note[] = [];
  for (const part of parts) {
    let r = resolveTiles(part, s.board, s.last);
    // "the Tokyo and Paris weather": the last word belongs to every part.
    if (r.confidence !== 'exact' && carriedNounOf(tail) && part !== parts[parts.length - 1]) {
      const withNoun = resolveTiles(`${part} ${tail}`, s.board, s.last);
      if (withNoun.confidence === 'exact') r = withNoun;
    }
    if (r.confidence === 'several') return { ids: [], notes: [], ask: r.tileIds };
    if (r.confidence === 'none') notes.push({ label: part.replace(/^(?:the|my)\s+/i, ''), reason: NOT_HERE });
    else ids.push(...r.tileIds.filter((id) => !ids.includes(id)));
  }
  if (!ids.length) return { ids, notes: [], miss: `Nothing on this board matches ${quote(phrase)}.` };
  return { ids, notes };
};

/** Run one change over the tiles a phrase names, or ask which one it meant. */
const onTargets = (phrase: string, s: State, ask: string, build: (tiles: BoardTile[]) => BoardOp[], all = true): Out => {
  const t = targetsOf(phrase, s);
  if (t.ask) {
    const choices = tileChoices(s.board, t.ask.slice(0, 8));
    return {
      ask,
      options: [
        ...choices.map((c) => ({ label: c.label, ops: build([byId(s.board, c.id)]) })),
        ...(all && t.ask.length > 1 ? [{ label: t.ask.length === 2 ? 'Both' : `All ${t.ask.length}`, ops: build(t.ask.map((id) => byId(s.board, id))) }] : [])
      ]
    };
  }
  if (t.miss) return { miss: t.miss };
  const tiles = t.ids.map((id) => byId(s.board, id));
  return { ops: build(tiles), notes: t.notes, touched: t.ids };
};

// ------------------------------------------------------------------ remove -----

const REMOVE = /^(?:remove|delete|hide|drop|get\s+rid\s+of|clear(?:\s+out)?|take(?:\s+(?:off|away|out|down))?|ditch|lose|kill|trash)\s+(.+?)(?:\s+(?:away|off|out))?$/i;

// "no more news", "stop showing the news", "I don't need the news anymore".
const UNWANTED = /^(?:no\s+more|stop\s+(?:showing|tracking|watching|following|displaying)(?:\s+me)?|(?:i\s+)?(?:do\s*n'?t|do\s+not|no\s+longer)\s+(?:want|need|show|like)(?:\s+to\s+see)?|un(?:pin|follow|track))\s+(.+?)(?:\s+(?:any\s*more|any\s+longer|now))?$/i;

const removeClause = (text: string, s: State): Out => {
  const m = text.match(UNWANTED) ?? text.match(REMOVE);
  if (!m) return null;
  const what = m[1];
  if (/^(?:this|the|my|that)?\s*(?:whole\s+)?(?:board|dashboard)$/i.test(what)) {
    if (/^clear/i.test(text)) return { ops: s.board.tiles.map((t) => ({ op: 'remove', tileId: t.id })) };
    return { answer: 'A board is deleted from its own menu, not from here. To empty it instead, say “remove everything”.' };
  }
  if (/\b(?:duplicates?|copies|repeats)\b/i.test(what)) {
    const seen = new Set<string>();
    const extra = s.board.tiles.filter((t) => (seen.has(tileIdentityOf(t)) ? true : (seen.add(tileIdentityOf(t)), false)));
    return extra.length ? { ops: extra.map((t) => ({ op: 'remove', tileId: t.id })) } : { answer: 'There are no duplicate tiles on this board.' };
  }
  if (/^(?:all\s+(?:the\s+)?|the\s+)?sections$/i.test(what)) return ungroup(s);
  const sec = sectionNamed(what, s, true);
  if (sec) return { ops: [{ op: 'section_remove', id: sec.id }] };
  return onTargets(what, s, 'Remove which one?', (tiles) => tiles.map((t) => ({ op: 'remove', tileId: t.id })));
};

// ------------------------------------------------------------------ size -------

const SIZE_WORD: Record<string, TileSize | number> = {
  bigger: 1, larger: 1, taller: 1, wider: 1, smaller: -1, narrower: -1, shorter: -1,
  small: 's', tiny: 's', compact: 's', minimal: 's', smallest: 's', medium: 'm', normal: 'm', large: 'l', big: 'l', detailed: 'l',
  huge: 'xl', biggest: 'xl', largest: 'xl', 'full width': 'xl', 'full size': 'xl', 'full-width': 'xl', 'extra large': 'xl', 'as big as possible': 'xl', full: 'xl'
};
const SIZES = Object.keys(SIZE_WORD).sort((a, b) => b.length - a.length).join('|');
const SIZE = [
  new RegExp(`^(?:make|turn|set|resize|change|keep|show)\\s+(.+?)\\s+(?:to\\s+(?:be\\s+)?)?((?:(?:a\\s+)?(?:bit|little|lot|much|way|even|slightly)\\s+)*)(?:the\\s+)?(${SIZES})(?:\\s+(?:size|view|mode))?$`, 'i'),
  new RegExp(`^((?:the\\s+)?[\\w&' ]+?)\\s+()(bigger|larger|smaller|full\\s+width|compact)$`, 'i')
];
const SIZE_VERB: { re: RegExp; to: TileSize | number }[] = [
  { re: /^(?:enlarge|expand|grow|widen|blow\s+up)\s+(.+)$/i, to: 1 },
  { re: /^(?:shrink|reduce)\s+(.+)$/i, to: -1 },
  { re: /^maximi[sz]e\s+(.+)$/i, to: 'xl' },
  { re: /^(?:minimi[sz]e|compact)\s+(.+)$/i, to: 's' }
];

const sized = (t: BoardTile, to: TileSize | number, much: boolean): BoardOp | null => {
  const from = TILE_SIZES.indexOf(sizeOf(t));
  const next = typeof to === 'number' ? TILE_SIZES[Math.max(0, Math.min(3, from + to * (much ? 2 : 1)))] : to;
  if (TILE_SIZES[from] === next && t.size) return null;
  return { op: 'size', tileId: t.id, size: next, density: next === 's' || next === 'm' ? 'compact' : 'detailed' };
};

const sizeClause = (text: string, s: State): Out => {
  let what = '';
  let to: TileSize | number = 1;
  let much = false;
  const m = SIZE.map((re) => text.match(re)).find(Boolean);
  if (m) {
    what = m[1];
    much = /\b(lot|much|way)\b/i.test(m[2]);
    to = SIZE_WORD[m[3].toLowerCase().replace(/\s+/g, ' ')];
  } else {
    const v = SIZE_VERB.map((x) => ({ to: x.to, m: text.match(x.re) })).find((x) => x.m);
    if (!v) return null;
    what = v.m![1];
    to = v.to;
  }
  if (sectionNamed(what, s, true)) return null;
  const word = typeof to === 'number' ? (to > 0 ? 'bigger' : 'smaller') : { s: 'small', m: 'medium', l: 'large', xl: 'full width' }[to];
  const out = onTargets(what, s, `Make which one ${word}?`, (tiles) => tiles.map((t) => sized(t, to, much)).filter((o): o is BoardOp => !!o));
  if (isDone(out) && !out.ops.length && out.touched?.length) {
    const names = out.touched.map((id) => tileName(byId(s.board, id)));
    const limit = to === 1 ? 'as big as it goes' : to === -1 ? 'as small as it goes' : `${word}`;
    return { answer: names.length === 1 ? `${names[0]} is already ${limit}.` : 'They are already that size.', tileIds: out.touched };
  }
  return out;
};

// ------------------------------------------------------------------ move -------

const MOVE_VERB = '(?:move|put|bring|send|place|shift|drag|pin|keep|stick|have|make|show|set)';
const EDGE = new RegExp(
  `^(?:${MOVE_VERB}\\s+)?(.+?)\\s+(?:(?:right|all\\s+the\\s+way|back)\\s+)?(?:(?:to|at|on|in|be|as)\\s+)?(?:the\\s+)?(?:very\\s+)?(top|start|beginning|front|first|bottom|end|last|back)(?:\\s+(?:tile|place|position|spot|one))?(?:\\s+of\\s+(?:the\\s+|this\\s+|my\\s+)?(?:board|page|list|dashboard|everything))?$`,
  'i'
);
const BESIDE = new RegExp(`^${MOVE_VERB}\\s+(.+?)\\s+(before|above|over|in\\s+front\\s+of|ahead\\s+of|(?:to\\s+the\\s+)?left\\s+of|after|below|under(?:neath)?|beneath|behind|next\\s+to|beside|by|(?:to\\s+the\\s+)?right\\s+of)\\s+(.+)$`, 'i');
const STEP = /^(?:move|nudge|shift|push|bump)\s+(.+?)\s+(up|down|left|right|forward|back|earlier|later)(?:\s+(?:by\s+)?(?:(one|two|three|four|\d+)(?:\s+(?:places?|spots?|tiles?|positions?))?|a\s+(?:bit|little|spot|place)))?$/i;
const SLOT = /^(?:move|put|place)\s+(.+?)\s+(?:to|in|at)\s+(?:position|place|slot|spot|number)\s+(\d{1,2})$/i;
const BEFORE = /^(?:before|above|over|in\s+front\s+of|ahead\s+of|(?:to\s+the\s+)?left\s+of)$/i;

/** Moves that put `ids` together, in order, at `index` of the board as it is before any of them move. */
const movesTo = (s: State, ids: string[], index: number, sectionId?: string | null): BoardOp[] => {
  let order = s.board.tiles.map((t) => t.id);
  const before = order.slice(0, index).filter((id) => !ids.includes(id)).length;
  const ops: BoardOp[] = [];
  ids.forEach((id, i) => {
    const to = before + i;
    const same = order.indexOf(id) === to;
    order = order.filter((x) => x !== id);
    order.splice(to, 0, id);
    if (!same || (sectionId !== undefined && (byId(s.board, id).sectionId ?? null) !== sectionId)) ops.push({ op: 'move', tileId: id, toIndex: to, ...(sectionId !== undefined ? { sectionId } : {}) });
  });
  return ops;
};

/** Where "the top" is: before every tile, in whichever group is drawn first. */
const topSection = (s: State): string | null | undefined => {
  if (!s.board.sections?.length) return undefined;
  const loose = s.board.tiles.some((t) => !t.sectionId || !s.board.sections!.some((x) => x.id === t.sectionId));
  return loose ? null : s.board.sections[0].id;
};
const bottomSection = (s: State): string | null | undefined => (s.board.sections?.length ? s.board.sections[s.board.sections.length - 1].id : undefined);

const already = (out: Out, s: State, where: string): Out => {
  if (isDone(out) && !out.ops.length && out.touched?.length) {
    return { answer: `${out.touched.length === 1 ? `${tileName(byId(s.board, out.touched[0]))} is` : 'They are'} already ${where}.`, tileIds: out.touched };
  }
  return out;
};

const moveClause = (text: string, s: State): Out => {
  const slot = text.match(SLOT);
  if (slot) return already(onTargets(slot[1], s, 'Move which one?', (tiles) => movesTo(s, tiles.map((t) => t.id), Number(slot[2]) - 1), false), s, 'there');

  const stepM = text.match(STEP);
  if (stepM) {
    const words: Record<string, number> = { one: 1, two: 2, three: 3, four: 4 };
    const n = stepM[3] ? words[stepM[3].toLowerCase()] ?? Number(stepM[3]) : 1;
    const dir = /up|left|forward|earlier/i.test(stepM[2]) ? -n : n;
    return already(
      onTargets(stepM[1], s, 'Move which one?', (tiles) => tiles.flatMap((t): BoardOp[] => {
        const at = s.board.tiles.indexOf(t);
        const to = Math.max(0, Math.min(s.board.tiles.length - 1, at + dir));
        return to === at ? [] : [{ op: 'move', tileId: t.id, toIndex: to }];
      }), false),
      s,
      dir < 0 ? 'first' : 'last'
    );
  }

  const beside = text.match(BESIDE);
  if (beside) {
    const anchor = targetsOf(beside[3], s);
    if (anchor.miss) return { miss: anchor.miss };
    const anchorId = anchor.ids[0] ?? anchor.ask?.[0];
    const at = s.board.tiles.findIndex((t) => t.id === anchorId);
    const toSection = s.board.sections?.length ? byId(s.board, anchorId).sectionId ?? null : undefined;
    const before = BEFORE.test(beside[2]);
    return already(
      onTargets(beside[1], s, 'Move which one?', (tiles) => movesTo(s, tiles.map((t) => t.id).filter((id) => id !== anchorId), before ? at : at + 1, toSection), false),
      s,
      'there'
    );
  }

  const edge = text.match(EDGE);
  if (edge && !/^(?:the|a|an)$/i.test(edge[1])) {
    const top = /top|start|beginning|front|first/i.test(edge[2]);
    return already(
      onTargets(edge[1], s, 'Move which one?', (tiles) => movesTo(s, tiles.map((t) => t.id), top ? 0 : s.board.tiles.length, top ? topSection(s) : bottomSection(s))),
      s,
      top ? 'at the top' : 'at the bottom'
    );
  }
  const nowhere = text.match(/^move\s+(.+)$/i);
  if (nowhere && resolveTiles(nowhere[1], s.board, s.last).confidence === 'exact') {
    return { ask: 'Move it where?', options: [['To the top', 'to the top'], ['Up one', 'up'], ['Down one', 'down'], ['To the bottom', 'to the bottom']].map(([label, where]) => ({ label, command: `${text} ${where}` })) };
  }
  return null;
};

// ------------------------------------------------------------------ sections ---

const sectionNamed = (raw: string, s: State, needWord = false) => {
  if (needWord && !/\bsection\b/i.test(raw)) return undefined;
  const k = plain(raw).replace(/^(?:the|my) /, '').replace(/ section$/, '');
  return s.board.sections?.find((x) => plain(x.title) === k);
};

const ungroup = (s: State): Out =>
  s.board.sections?.length ? { ops: s.board.sections.map((x) => ({ op: 'section_remove', id: x.id })) } : { answer: 'This board has no sections.' };

const GROUPS: { title: string; tools: RegExp }[] = [
  { title: 'Yours', tools: /^(my_|important_mail|calendar_agenda|email_)/ },
  { title: 'Markets', tools: /^(get_stock|crypto_price|exchange_rate|convert_currency|compare_stocks|get_ticker_tape|get_market_sentiment|get_yield_curve|get_cot_positioning|get_national_debt|build_portfolio|get_predictions|show_macro_tiles|get_funding_rates|get_stablecoins|get_econ_calendar|get_earnings_calendar|get_company_filings)$/ },
  { title: 'Places', tools: /^(get_weather|find_places|show_map|get_directions|get_flight_status|transit_departures|sky_tonight)$/ },
  { title: 'Shopping', tools: /^(find_products|compare_cars|find_game_deals)$/ },
  { title: 'News and video', tools: /^(get_news|video_search|embed|sports_matches|space_launches|search_books)$/ },
  { title: 'More', tools: /./ }
];

const INTO_NEW = /^(?:group|put|move|collect|gather|file|organi[sz]e)\s+(.+?)\s+(?:(?:together\s+)?(?:in|into|under|as|within)\s+)(?:a\s+)?(?:new\s+)?(?:section|group)\s*(?:called|named|titled|for)?\s*:?\s*(.+)$/i;
const INTO = /^(?:group|put|move|file|add)\s+(.+?)\s+(?:together\s+)?(?:in|into|under|to|as)\s+(.+)$/i;

const intoSection = (what: string, titleRaw: string, s: State): Out => {
  const title = properName(titleRaw.replace(/\s+section$/i, ''));
  const existing = sectionNamed(title, s);
  return onTargets(what, s, 'Group which one?', (tiles) =>
    existing
      ? tiles.filter((t) => t.sectionId !== existing.id).map((t) => ({ op: 'move', tileId: t.id, toIndex: s.board.tiles.indexOf(t), sectionId: existing.id }))
      : [{ op: 'section_add', id: s.newId('section'), title, tileIds: tiles.map((t) => t.id) }]
  );
};

const sectionClause = (text: string, s: State): Out => {
  if (/^(?:ungroup|unsection)(?:\s+(?:everything|all|this(?:\s+board)?|the\s+board|it))?$/i.test(text)) return ungroup(s);

  if (
    /^(?:split|group|organi[sz]e|sort|arrange|divide|break)\s+(?:(?:this|the|my|it|everything|all(?:\s+(?:the\s+)?tiles)?)\s*(?:board|dashboard|page|up)?\s*)?(?:up\s+)?(?:into\s+(?:sections|groups|categories)|by\s+(?:type|kind|category|topic|section))$/i.test(text) ||
    /^(?:organi[sz]e|tidy(?:\s+up)?|clean\s+up)(?:\s+(?:this|the|my|it|everything)(?:\s+(?:board|dashboard|page|up))?)?$/i.test(text)
  ) {
    const kept = (s.board.sections ?? []).map((x): BoardOp => ({ op: 'section_remove', id: x.id }));
    const groups = GROUPS.map((g) => ({ title: g.title, ids: [] as string[] }));
    for (const t of s.board.tiles) groups[GROUPS.findIndex((g) => g.tools.test(t.tool))].ids.push(t.id);
    const used = groups.filter((g) => g.ids.length);
    if (used.length < 2) return { answer: used.length ? 'These tiles are all one kind, so there is nothing to split.' : 'There is nothing on this board to group yet.' };
    return { ops: [...kept, ...used.map((g): BoardOp => ({ op: 'section_add', id: s.newId('section'), title: g.title, tileIds: g.ids }))] };
  }

  const named = text.match(/^(?:add|create|make|start)\s+(?:a\s+|another\s+)?(?:new\s+)?(?:section|heading|group)\s+(?:called|named|titled|for)?\s*:?\s*(.+)$/i);
  if (named) {
    const withTiles = named[1].match(/^(.+?)\s+(?:with|for|containing)\s+(.+)$/i);
    if (withTiles && !targetsOf(withTiles[2], s).miss) return intoSection(withTiles[2], withTiles[1], s);
    const title = properName(named[1]);
    return sectionNamed(title, s) ? { answer: `There is already a section called ${title}.` } : { ops: [{ op: 'section_add', id: s.newId('section'), title }] };
  }

  const fold = text.match(/^(collapse|fold|hide|close|expand|open|unfold|show)\s+(?:the\s+)?(.+?)\s+section$/i);
  if (fold) {
    const sec = sectionNamed(fold[2], s);
    if (!sec) return { miss: `There is no section called ${quote(fold[2])}.` };
    return { ops: [{ op: 'section_update', id: sec.id, collapsed: /collapse|fold$|^fold|hide|close/i.test(fold[1]) && !/unfold/i.test(fold[1]) }] };
  }

  const fresh = text.match(INTO_NEW);
  if (fresh) return intoSection(fresh[1], fresh[2], s);

  const into = text.match(INTO);
  if (into) {
    const sec = sectionNamed(into[2], s);
    if (sec || /^group\b/i.test(text) || /\bsection$/i.test(into[2])) return intoSection(into[1], into[2], s);
  }
  const together = text.match(/^(?:group|put|keep)\s+(.+?)\s+together$/i) ?? text.match(/^group\s+(.+)$/i);
  if (together) {
    const t = targetsOf(together[1], s);
    if (t.miss) return { miss: t.miss };
    if (t.ids.length < 2) return null;
    const kinds = new Set(t.ids.map((id) => GROUPS.find((g) => g.tools.test(byId(s.board, id).tool))!.title));
    return { ops: [{ op: 'section_add', id: s.newId('section'), title: kinds.size === 1 ? [...kinds][0] : 'Together', tileIds: t.ids }] };
  }
  return null;
};

// ------------------------------------------------------------------ rename -----

const properName = (raw: string): string => {
  const s = raw.replace(/^["'“]+|["'”]+$/g, '').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const BOARD_REF = /^(?:(?:this|the|my)(?:\s+(?:whole\s+)?(?:board|dashboard|page|one))?|board|dashboard|(?:the\s+)?(?:name|title)(?:\s+of\s+(?:this|the|my)\s+(?:board|dashboard))?)$/i;

const renameTo = (what: string, name: string, s: State): Out => {
  const label = properName(name);
  if (!label) return null;
  if (BOARD_REF.test(what) || (/^it$/i.test(what) && !s.last)) return { ops: [{ op: 'board', name: label }] };
  const sec = sectionNamed(what, s, true);
  if (sec) return { ops: [{ op: 'section_update', id: sec.id, title: label }] };
  return onTargets(what, s, `Rename which one to ${label}?`, (tiles) => tiles.slice(0, 1).map((t) => ({ op: 'update', tileId: t.id, label })), false);
};

const renameClause = (text: string, s: State): Out => {
  const icon = text.match(/^(?:use|set|change|make|give)\b.*?(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)/u);
  if (icon && /\b(icon|emoji|this|it)\b/i.test(text)) return { ops: [{ op: 'board', icon: icon[1] }] };

  const a = text.match(/^(?:rename|retitle|relabel)\s+(.+?)\s+(?:to|as)\s+(.+)$/i) ?? text.match(/^(?:change|set)\s+(?:the\s+)?(?:name|title|label)\s+(?:of\s+(.+?)\s+)?to\s+(.+)$/i);
  if (a) return renameTo(a[1] ?? 'this board', a[2], s);
  const possessive = text.match(/^(?:change|set)\s+(.+?)(?:'s)?\s+(?:name|title|label)\s+to\s+(.+)$/i);
  if (possessive) return renameTo(possessive[1], possessive[2], s);
  if (/^(?:rename|retitle|relabel)(?:\s+(?:this|the|my))?(?:\s+(?:board|dashboard|it))?$/i.test(text)) return { ask: 'What should this board be called?', options: [], fill: 'rename this board to ' };

  const call = text.match(/^(?:call|name|title)\s+(.+)$/i);
  if (call) {
    const quoted = call[1].match(/^(.+?)\s+["'“](.+?)["'”]$/);
    if (quoted) return renameTo(quoted[1], quoted[2], s);
    // The longest opening that names something: "this board Work", "the first one Chips".
    const words = call[1].split(' ');
    for (let i = words.length - 1; i > 0; i--) {
      const left = words.slice(0, i).join(' ');
      if (BOARD_REF.test(left) || /^it$/i.test(left) || resolveTiles(left, s.board, s.last).confidence === 'exact') return renameTo(left, words.slice(i).join(' '), s);
    }
  }
  return null;
};

// ------------------------------------------------------------------ swap -------

const swapTile = (t: BoardTile, to: string, s: State): { ops: BoardOp[]; name: string } | null => {
  const update = changeTile(t, to);
  if (update) return { ops: [update], name: update.label || to };
  const made = listOf(to).map((x, _i, all) => makeTile(x, s.now, all.length > 1 ? carriedNounOf(all[0]) : undefined));
  const whole = makeTile(to, s.now);
  const tiles = whole && 'tile' in whole ? [whole.tile] : made.every((m) => m && 'tile' in m) ? made.map((m) => (m as { tile: NewTile }).tile) : null;
  if (!tiles?.length) return null;
  const index = s.board.tiles.findIndex((x) => x.id === t.id);
  const keep = { ...(t.size && !isPersonalTool(tiles[0].tool) ? { size: t.size, density: t.density } : {}) };
  return {
    ops: [{ op: 'remove', tileId: t.id }, ...tiles.map((n, i) => addOp(s, i === 0 ? { ...n, ...keep } : n, { index: index + i, sectionId: t.sectionId }))],
    name: tiles.map(tileName).join(' and ')
  };
};

const swapFor = (what: string, to: string, s: State, orAdd: boolean): Out => {
  const t = resolveTiles(stripTarget(what), s.board, s.last);
  if (t.tileIds.length === 1) {
    const tile = byId(s.board, t.tileIds[0]);
    const done = swapTile(tile, to, s);
    return done ? { ops: done.ops, touched: t.tileIds } : { miss: `I could not turn ${quote(to)} into a tile.` };
  }
  if (t.tileIds.length > 1) {
    const options = tileChoices(s.board, t.tileIds.slice(0, 8)).flatMap((c): GrammarOption[] => {
      const done = swapTile(byId(s.board, c.id), to, s);
      return done ? [{ label: c.label, ops: done.ops }] : [];
    });
    if (!options.length) return { miss: `I could not turn ${quote(to)} into a tile.` };
    const carry = carriedNounOf(what);
    const made = makeTile(to, s.now, carry);
    const name = made && 'tile' in made ? tileName(made.tile) : properName(to);
    return { ask: `Which one should become ${name}?`, options: [...options, ...(made && 'tile' in made ? [{ label: `Add ${name} instead`, ops: [addOp(s, made.tile)] }] : [])] };
  }
  // "change the weather to Porto" on a board with no weather: the tile they want is clear, so add it.
  const carry = carriedNounOf(what);
  if (orAdd && (carry || t.noun)) {
    const made = makeTile(carry && !carriedNounOf(to) ? `${carry} ${to}` : to, s.now, carry);
    if (made && 'tile' in made) return { ops: [addOp(s, made.tile)], notes: [] };
  }
  return { miss: t.noun ? `There is no ${t.noun} tile on this board.` : `Nothing on this board matches ${quote(what.replace(/^(?:the|my)\s+/i, ''))}.` };
};

const PLACE_WORD = /^(?:the\s+)?(?:city|place|location|destination|subject|topic|company|trip|country)$/i;

const retargetTo = (to: string, s: State): Out => {
  const clean = to.replace(/^(?:a\s+board\s+(?:about|for)\s+|about\s+)/i, '').replace(/\s+(?:board|dashboard)$/i, '').replace(/^an?\s+/i, '').trim();
  const ops = retarget(s.board, clean);
  if (ops) return { ops };
  const subject = subjectOf(s.board);
  if (subject && plain(subject.name) === plain(clean)) return { answer: `This board is already about ${subject.name}.` };
  return { miss: subject ? `This board follows ${subject.name}, and I could not point it at ${quote(clean)} by myself.` : `I could not tell what on this board should change to ${quote(clean)}.` };
};

const swapClause = (text: string, s: State): Out => {
  const about =
    text.match(/^(?:make|turn|switch|change|convert|point)\s+(?:this|it|the\s+(?:whole\s+)?(?:board|dashboard)|(?:this|my)\s+(?:whole\s+)?(?:board|dashboard)|everything)\s+(?:all\s+|entirely\s+)?(?:about|into|for|on|over\s+to|to\s+be\s+about|be\s+about)\s+(.+)$/i) ??
    text.match(/^(?:make|turn|switch|change|convert)\s+(?:the\s+(?:whole\s+)?(?:board|dashboard)|(?:this|my)\s+(?:whole\s+)?(?:board|dashboard)|everything)\s+to\s+(.+)$/i) ??
    text.match(/^(?:do\s+)?(?:the\s+)?same\s+(?:thing\s+|board\s+)?(?:but\s+)?(?:for|about|with)\s+(.+)$/i) ??
    text.match(/^(?:do\s+)?this\s+(?:board\s+)?(?:is\s+|should\s+be\s+)?(?:now\s+)?(?:about|for)\s+(.+)$/i) ??
    text.match(/^(?:change|switch)\s+(?:over\s+)?to\s+(.+)$/i);
  if (about) return retargetTo(about[1], s);

  const instead = text.match(/^(?:use|show|put|have|give\s+me)\s+(.+?)\s+(?:instead\s+of|rather\s+than|in\s+place\s+of)\s+(.+)$/i);
  const flipped = text.match(/^instead\s+of\s+(.+?),?\s+(?:show|use|put|add|have)\s+(.+)$/i);
  const swap = text.match(/^(?:swap|replace|exchange|trade|substitute)\s+(?:out\s+)?(.+?)\s+(?:for|with|by|to)\s+(.+)$/i);
  const pairM = text.match(/^(?:swap|switch|exchange|flip)\s+(.+?)\s+(?:and|with)\s+(.+)$/i);
  if (pairM) {
    const a = resolveTiles(pairM[1], s.board, s.last);
    const b = resolveTiles(pairM[2].replace(/\s+(?:around|over|places|positions)$/i, ''), s.board, s.last);
    if (a.tileIds.length === 1 && b.tileIds.length === 1 && a.tileIds[0] !== b.tileIds[0]) {
      const [x, y] = [byId(s.board, a.tileIds[0]), byId(s.board, b.tileIds[0])].sort((p, q) => s.board.tiles.indexOf(p) - s.board.tiles.indexOf(q));
      const [i, j] = [s.board.tiles.indexOf(x), s.board.tiles.indexOf(y)];
      const apart = (x.sectionId ?? null) !== (y.sectionId ?? null);
      const first: BoardOp = { op: 'move', tileId: y.id, toIndex: i, ...(apart ? { sectionId: x.sectionId ?? null } : {}) };
      // Side by side, moving one already moves the other.
      return { ops: j === i + 1 && !apart ? [first] : [first, { op: 'move', tileId: x.id, toIndex: j, ...(apart ? { sectionId: y.sectionId ?? null } : {}) }] };
    }
  }
  if (instead) return swapOrRetarget(instead[2], instead[1], s);
  if (flipped) return swapOrRetarget(flipped[1], flipped[2], s);
  if (swap) return swapOrRetarget(swap[1], swap[2], s);

  const change = text.match(/^(?:change|switch|set|turn|update|point|make|move)\s+(.+?)\s+(?:over\s+)?(?:to|into|for|about)\s+(.+)$/i);
  if (change) {
    const [, what, to] = change;
    if (PLACE_WORD.test(what)) return retargetTo(to, s);
    if (/^(?:this|it)$/i.test(what)) {
      const last = s.board.tiles.find((t) => t.id === s.last);
      const done = last && swapTile(last, to, s);
      return done ? { ops: done.ops, touched: [last!.id] } : retargetTo(to, s);
    }
    if (/^(?:move|make)\b/i.test(text)) return null;
    return swapOrRetarget(what, to, s, true);
  }
  const open = text.match(/^(?:change|switch|edit)\s+(.+)$/i);
  if (open) {
    const t = resolveTiles(open[1], s.board, s.last);
    if (t.tileIds.length === 1) return { ask: `What should ${tileName(byId(s.board, t.tileIds[0]))} change to?`, options: [], fill: `change ${open[1]} to ` };
  }
  return null;
};

/** "swap Lisbon for Porto" names the subject of the whole board, not one tile. */
const swapOrRetarget = (what: string, to: string, s: State, orAdd = false): Out => {
  const subject = subjectOf(s.board);
  if (subject && plain(subject.name) === plain(what) && resolveTiles(what, s.board, s.last).tileIds.length !== 1) {
    const ops = retarget(s.board, to);
    if (ops) return { ops };
  }
  return swapFor(what, to, s, orAdd);
};

// ------------------------------------------------------------------ add --------

const ADD = /^(?:add|pin|track|watch|follow|monitor|include|find|show(?:\s+me)?|see|display|give\s+me|get(?:\s+me)?|put(?:\s+in)?|throw\s+in|stick(?:\s+in)?|bring\s+in|keep\s+(?:an\s+)?eye\s+on|(?:create|make|start|build|set\s+up)(?:\s+me)?(?=\s+(?:a|an|another|some)\s)|plan|keep\s+track\s+of|want|need)\s+(?:also\s+|in\s+)?(.+)$/i;
const SURE_ADD = /^(?:add|pin|track|watch|follow|monitor|include|keep)\b/i;
export const COIN_SYMBOL: Record<string, string> = { bitcoin: 'BTC-USD', ethereum: 'ETH-USD', solana: 'SOL-USD', cardano: 'ADA-USD', dogecoin: 'DOGE-USD', ripple: 'XRP-USD', litecoin: 'LTC-USD', polkadot: 'DOT-USD', chainlink: 'LINK-USD', binancecoin: 'BNB-USD' };

const placeOf = (s: State): string | null => {
  const subject = subjectOf(s.board);
  return subject?.kind === 'place' ? subject.name : null;
};

/** "the weather", "a map", "the exchange rate" on a Lisbon board mean Lisbon's. */
const forThisBoard = (phrase: string, s: State): NewTile | null => {
  const place = placeOf(s);
  if (!place) return null;
  const p = plain(phrase).replace(/^(?:the|a|an|some|my) /, '');
  const make = (words: string) => {
    const m = makeTile(words, s.now);
    return m && 'tile' in m ? m.tile : null;
  };
  if (/^(?:local )?(?:weather|forecast)(?: forecast)?(?: tile)?$/.test(p)) return make(`weather ${place}`);
  if (/^map$/.test(p)) return make(`map of ${place}`);
  if (/^(?:local )?(?:restaurants?|food|places to eat|things to do|things to see|sights|cafes?|bars?)$/.test(p)) return make(`${p === 'food' || p === 'places to eat' ? 'restaurants' : p} in ${place}`);
  if (/^local news$/.test(p)) return make(`news about ${place}`);
  if (/^(?:the )?(?:local )?(?:currency|exchange rate|fx|fx rate)$/.test(p)) {
    const code = currencyOfPlace(place);
    return code && code !== 'USD' ? make(`USD to ${code}`) : null;
  }
  const own = personalKindOf(phrase);
  return own?.tool === 'my_trip' && !/\b(?:for|to|in)\s+\S/i.test(phrase) ? make(`${phrase} for ${place}`) : null;
};

interface Added {
  tiles: NewTile[];
  unknown: string[];
  needs?: { needs: 'place' | 'topic' | 'flight' | 'route'; noun: CarriedNoun | 'directions' };
}

// A bare phrase adds a tile only when it reads as a thing. "What should I watch" and "translate the news" do not.
const NOT_A_THING = /\b(?:i|you|we|he|she|they|me|us|what'?s?|who'?s?|why|how'?s?|when|where|which|is|are|was|were|am|do|does|did|do\s*n'?t|can'?t|won'?t|not|stop|no|should|would|could|can|will|need|want|like|explain|translate|tell|send|email|write|remind|help|any\s*more)\b/i;
const SOME_STOCKS = /^(?:(?:some|more|a\s+few|another|other|new|a|an|the|\d+)\s+)*(?:stocks?|shares?|compan(?:y|ies)|tickers?)$/i;

/** A place on its own could mean several tiles, so ask. */
const aboutPlace = (phrase: string, s: State): Out => {
  const place = phrase.replace(/^the\s+/i, '').trim();
  if (!isKnownPlace(place)) return null;
  const name = properCase(place);
  const options = [`weather in ${name}`, `map of ${name}`, `things to see in ${name}`, `news about ${name}`].flatMap((words, i): GrammarOption[] => {
    const m = makeTile(words, s.now);
    return m && 'tile' in m ? [{ label: ['Weather', 'Map', 'Things to see', 'News'][i], ops: [addOp(s, m.tile)] }] : [];
  });
  return { ask: `What about ${name}?`, options };
};

/** "My salary against my spending" is about two things, and none of their own tiles shows two. "Than last month" is one. */
const comparesTwo = (phrase: string): boolean => /\b(?:compare|comparing|comparison|versus|vs)\b/i.test(phrase) && !/\b(?:last|previous)\s+month\b/i.test(phrase) && !!personalKindOf(phrase);

const itemsOf = (raw: string, s: State): Added => {
  const phrase = raw.replace(/\s+(?:to|on|onto|in)\s+(?:this|the|my)\s+(?:board|dashboard|page)$/i, '').replace(/\s+(?:on\s+)?here$/i, (m) => (/\b(?:weather|near|around)\s+here$/i.test(raw) ? m : '')).trim();
  if (comparesTwo(phrase)) return { tiles: [], unknown: [phrase.replace(/^(?:the|a|an|my)\s+/i, '')] };
  // A question to search for keeps its own "and": "news about cats and dogs", "a map of Rome and Florence".
  const swallow = phrase.match(/^(?:(?:a|an|the|some)\s+)?(?:(?:latest\s+)?(?:news|headlines|videos?|tutorials?)\s+(?:about|on|for|of)|maps?\s+(?:of|with)|notes?\s*(?::|to|saying|that\s+says))\s+/i);
  let parts = listOf(phrase);
  if (swallow) {
    const own = parts.findIndex((p, i) => i > 0 && (carriedNounOf(p) || personalKindOf(p)));
    parts = own > 0 ? [parts.slice(0, own).join(' and '), ...parts.slice(own)] : [phrase];
  }
  const out: Added = { tiles: [], unknown: [] };
  const first = carriedNounOf(parts[0]);
  const lastNoun = parts.length > 1 ? carriedNounOf(parts[parts.length - 1]) : undefined;
  let carry: CarriedNoun | undefined = first;
  parts.forEach((part, i) => {
    const said = carriedNounOf(part);
    if (said) carry = said;
    // "gold" after "weather tokyo" is still gold; "paris" is another city.
    const scoped = parts.length === 1 || !said || said === 'weather' || said === 'map' ? forThisBoard(part, s) : null;
    const direct = scoped ? { tile: scoped } : makeTile(part, s.now);
    let r = direct ?? (carry && !said ? makeTile(part, s.now, carry) : null);
    // "tokyo and paris weather": the last word names them all.
    if (!r && !said && lastNoun && i < parts.length - 1) r = makeTile(part, s.now, lastNoun);
    if (r && 'tile' in r) out.tiles.push(r.tile);
    else if (r && 'needs' in r) out.needs = r;
    else out.unknown.push(part.replace(/^(?:the|a|an|my)\s+/i, ''));
  });
  return out;
};

const NEEDS: Record<NonNullable<Added['needs']>['needs'], (noun: string) => { ask: string; fill: string }> = {
  place: (noun) => (noun === 'map' ? { ask: 'A map of where?', fill: 'add a map of ' } : { ask: 'Weather for which place?', fill: 'add weather in ' }),
  topic: () => ({ ask: 'Videos about what?', fill: 'add videos about ' }),
  flight: () => ({ ask: 'Which flight? Type its number, like UA2402.', fill: 'add flight ' }),
  route: () => ({ ask: 'From where to where?', fill: 'add directions from ' })
};

const needsAnswer = (needs: NonNullable<Added['needs']>, s: State, before: BoardOp[]): Out => {
  const q = NEEDS[needs.needs](needs.noun);
  const options = needs.needs === 'place' ? s.places.slice(0, 4).flatMap((p): GrammarOption[] => {
    const m = makeTile(`${needs.noun === 'map' ? 'map of' : 'weather'} ${p}`, s.now);
    return m && 'tile' in m ? [{ label: properCase(p), ops: [...before, addOp(s, m.tile)] }] : [];
  }) : [];
  return { ask: q.ask, options, fill: q.fill };
};

const addClause = (text: string, s: State): Out => {
  const cmp = text.match(/^(?:compare|(?:add\s+)?(?:a\s+)?comparison\s+of)\s+(.+)$/i);
  if (cmp) {
    const syms = shield(cmp[1]).split(/\s*,\s*(?:and\s+)?|\s+(?:and|with|to|against|vs\.?|versus)\s+/i).map(unshield).map((x) => {
      const coin = cryptoOf(x);
      return coin ? { symbol: COIN_SYMBOL[coin.coin] ?? '', name: coin.name } : resolveKnownSymbol(x);
    });
    if (syms.length < 2 || !syms.every((x) => x?.symbol)) return { miss: `I need two or more companies, coins or indexes to compare.` };
    return { ops: [addOp(s, { tool: 'compare_stocks', args: { symbols: syms.map((x) => x!.symbol) }, label: syms.map((x) => x!.name).join(' vs ').slice(0, 60), density: 'detailed' })] };
  }

  const m = text.match(ADD);
  const bare = !m;
  // "remove the calendar" on a board without one must never end up adding it.
  if (bare && (/\?$/.test(text) || EDIT_START.test(text) || NOT_A_THING.test(text))) return null;
  let phrase = m ? m[1] : text;
  const sure = !!m && SURE_ADD.test(text);

  // Where it goes: "add gold next to silver", "add the weather at the top", "add NVDA to the Markets section".
  let at: { index?: number; sectionId?: string } = {};
  const top = phrase.match(/^(.+?)\s+(?:at|to|on)\s+(?:the\s+)?(?:very\s+)?(top|start|beginning|front|bottom|end)$/i);
  const next = phrase.match(/^(.+?)\s+(next\s+to|beside|after|below|under|before|above)\s+(.+)$/i);
  const inSection = phrase.match(/^(.+?)\s+(?:to|in|into|under)\s+(?:the\s+)?(.+?)(?:\s+section)?$/i);
  if (top) {
    phrase = top[1];
    if (!/bottom|end/i.test(top[2])) at = { index: 0, sectionId: topSection(s) ?? undefined };
  } else if (next && resolveTiles(next[3], s.board, s.last).tileIds.length) {
    const anchor = byId(s.board, resolveTiles(next[3], s.board, s.last).tileIds[0]);
    phrase = next[1];
    at = { index: s.board.tiles.indexOf(anchor) + (/before|above/i.test(next[2]) ? 0 : 1), sectionId: anchor.sectionId };
  } else if (inSection && sectionNamed(inSection[2], s)) {
    phrase = inSection[1];
    at = { sectionId: sectionNamed(inSection[2], s)!.id };
  }

  if (/^(?:what|how|why|when|where|who)\b/i.test(phrase)) return null;
  if (SOME_STOCKS.test(phrase)) return { ask: 'Which one? Type a name or a ticker.', options: [], fill: 'add ' };
  const place = aboutPlace(phrase, s);
  if (place) return place;

  const items = itemsOf(phrase, s);
  const fresh = items.tiles.map((t, i) => addOp(s, t, at.index === undefined ? at : { ...at, index: at.index + i }));
  const here = (t: NewTile) => s.board.tiles.find((x) => tileIdentityOf(x) === tileIdentityOf({ ...t, args: t.args }) || (t.view && x.tool === t.tool && viewOf(x) === t.view && !Object.keys(t.args).length));

  if (items.needs) {
    // "weather" alone, with weather on the board: they are pointing at it.
    const match = !sure ? resolveTiles(phrase, s.board, s.last) : null;
    if (match?.tileIds.length === 1) return tileAnswer(byId(s.board, match.tileIds[0]), s);
    return needsAnswer(items.needs, s, fresh);
  }
  if (!items.tiles.length || (items.unknown.length && !sure)) {
    if (!bare && !sure) {
      // "show the weather", "show me gold": already here.
      const match = resolveTiles(phrase, s.board, s.last);
      if (match.tileIds.length === 1 && /^(?:show|see|display|find)/i.test(text)) return tileAnswer(byId(s.board, match.tileIds[0]), s);
    }
    return sure ? { miss: `I could not turn ${quote(items.unknown.join(' and ') || phrase)} into a tile by myself.` } : null;
  }
  if (items.tiles.length === 1 && here(items.tiles[0])) return tileAnswer(here(items.tiles[0])!, s, true);
  if (items.unknown.length) return { miss: `I could not turn ${quote(items.unknown.join(' and '))} into a tile by myself.`, ops: fresh, notes: items.unknown.map((label) => ({ label, reason: 'not something I know how to add' })) };
  return { ops: fresh };
};

// ------------------------------------------------------------------ refresh, sort ---

const refreshClause = (text: string, s: State): Out => {
  const m = text.match(/^(?:refresh|reload|update|re-?load|sync|check)(?:\s+(.+?))?(?:\s+again)?$/i);
  if (!m || / to /i.test(text)) return null;
  const what = m[1] ?? 'everything';
  if (/^(?:data|prices|numbers|this|it|this\s+board|the\s+(?:data|numbers))$/i.test(what) && !s.last) return { ops: [{ op: 'refresh', tileIds: s.board.tiles.map((t) => t.id) }] };
  return onTargets(what, s, 'Refresh which one?', (tiles) => [{ op: 'refresh', tileIds: tiles.map((t) => t.id) }]);
};

const sortClause = (text: string, s: State): Out => {
  const m = text.match(/^(?:sort|order|arrange|rank)(?:\s+(?:(?:this|the|my)\s+)?(?:board|dashboard|everything|them|it|tiles|all|stocks))?(?:\s+(?:by|in\s+order\s+of)\s+(.+))?$/i);
  if (!m) return null;
  const by = (m[1] ?? '').toLowerCase();
  if (!by) return { ask: 'Sort by what?', options: ['name', 'change', 'price', 'date'].map((x) => ({ label: x.charAt(0).toUpperCase() + x.slice(1), command: `sort by ${x}` })) };
  const tiles = s.board.tiles;
  const sum = (t: BoardTile) => s.summaries[t.id];
  const soonest = (t: BoardTile) => sum(t)?.dates?.map((d) => d.at).sort()[0];
  let key: (t: BoardTile) => string | number | undefined;
  let missing = '';
  if (/name|alphabet|label|title|a\s*-?\s*z/.test(by)) key = (t) => plain(tileName(t));
  else if (/chang|mover|gain|perform|percent|up/.test(by)) [key, missing] = [(t) => (sum(t)?.changePct === undefined ? undefined : -sum(t)!.changePct!), 'a change to sort by'];
  else if (/loser|down|worst|fall/.test(by)) [key, missing] = [(t) => sum(t)?.changePct, 'a change to sort by'];
  else if (/price|value|expensive|amount/.test(by)) [key, missing] = [(t) => (sum(t)?.value === undefined ? undefined : -sum(t)!.value!), 'a price to sort by'];
  else if (/cheap/.test(by)) [key, missing] = [(t) => sum(t)?.value, 'a price to sort by'];
  else if (/date|soon|time|due|next/.test(by)) [key, missing] = [soonest, 'a date to sort by'];
  else if (/type|kind|category/.test(by)) key = (t) => GROUPS.findIndex((g) => g.tools.test(t.tool));
  else return { miss: `I can sort by name, change, price or date.` };
  if (!tiles.some((t) => key(t) !== undefined)) return { answer: `No tile here has ${missing} yet. Refresh the board and try again.` };
  const order = tiles
    .map((t, i) => ({ id: t.id, i, k: key(t) }))
    .sort((a, b) => (a.k === undefined ? (b.k === undefined ? a.i - b.i : 1) : b.k === undefined ? -1 : a.k < b.k ? -1 : a.k > b.k ? 1 : a.i - b.i))
    .map((x) => x.id);
  const ops = movesTo(s, order, 0);
  return ops.length ? { ops } : { answer: 'The tiles are already in that order.' };
};

// ------------------------------------------------------------------ questions --

const day = (iso?: string): string => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString(undefined, { day: 'numeric', month: 'long' }) : '';
};

const tileAnswer = (t: BoardTile, s: State, dup = false): Out => {
  const sum = s.summaries[t.id];
  const name = tileName(t);
  const says = sum && sum.state !== 'empty' && sum.state !== 'error' && sum.headline && sum.headline !== t.label ? sum.headline : '';
  return { answer: dup ? `${name} is already on this board.${says ? ` ${says}.` : ''}` : says ? `${name}: ${says}.` : `${name} is on this board.`, tileIds: [t.id] };
};

const whyHere = (t: BoardTile): string => {
  const name = tileName(t);
  const when = day(t.addedAt);
  const who = t.by === 'you' ? 'You added' : t.by === 'ai' ? 'The AI added' : t.by === 'suggestion' ? 'You accepted a suggestion to add' : '';
  const first = who ? `${who} ${name}${when ? ` on ${when}` : ''}.` : when ? `${name} was added on ${when}.` : '';
  if (t.why) return `${first ? `${first} ` : `${name}: `}${t.why.replace(/[.\s]*$/, '')}.`;
  return first || `${name} was added before boards kept a note of why.`;
};

export const HELP = 'Say it in your own words. For example: “remove gold”, “make the weather bigger”, “move news to the top”, “swap Apple for NVIDIA”, “rename this to Work”, “group news and weather into Morning”, “make this about Lisbon”, or “undo”.';

const questionClause = (text: string, s: State): Out => {
  if (/^(?:help|commands|what\s+can\s+(?:you|i|this)\s+(?:do|say|type|ask)(?:\s+here)?|how\s+does\s+this\s+work)\??$/i.test(text)) return { answer: HELP };

  const due = agendaAnswer(text, s.board, s.summaries, s.now);
  if (due) return due;

  const why = text.match(/^why\s+(?:is|are|do\s+i\s+have|did\s+(?:you|i)\s+add|have\s+i\s+got|was|were)\s+(.+?)(?:\s+(?:added|here|on\s+(?:here|(?:this|the|my)\s+(?:board|dashboard))))*\??$/i);
  if (why) {
    if (/^(?:this|it)$/i.test(why[1]) && !s.last && s.board.tiles.length > 1) return { ask: 'Which tile do you mean?', options: tileChoices(s.board, s.board.tiles.slice(0, 8).map((t) => t.id)).map((c) => ({ label: c.label, command: `why is ${c.label} here` })) };
    const t = resolveTiles(why[1], s.board, s.last);
    if (!t.tileIds.length) return { miss: `Nothing on this board matches ${quote(why[1])}.` };
    return { answer: t.tileIds.slice(0, 3).map((id) => whyHere(byId(s.board, id))).join(' '), tileIds: t.tileIds.slice(0, 3) };
  }

  if (/^what(?:'s|\s+is|\s+are)\s+(?:this|the|my)\s+(?:board|dashboard)\s*(?:for|about|showing|supposed\s+to\s+do)?\??$/i.test(text) || /^what(?:'s|\s+is)\s+this(?:\s+(?:for|about))?\??$/i.test(text)) {
    const subject = subjectOf(s.board);
    const about = s.board.reason?.replace(/[.\s]*$/, '.') ?? (subject ? `It follows ${subject.name}.` : 'Nobody has said what it is for yet. Say “make this about” and a subject to set one.');
    return { answer: `${quote(s.board.name)} has ${s.board.tiles.length} ${s.board.tiles.length === 1 ? 'tile' : 'tiles'}. ${about}` };
  }
  if (/^what(?:'s|\s+is|\s+do\s+i\s+have)\s+on\s+(?:here|(?:this|the|my)\s+(?:board|dashboard))\??$/i.test(text)) {
    const names = s.board.tiles.map(tileName);
    return { answer: names.length ? `${names.slice(0, 12).join(', ')}${names.length > 12 ? ` and ${names.length - 12} more` : ''}.` : 'This board is empty.' };
  }

  const how = text.match(/^(?:how(?:'s|\s+is|\s+are|\s+did)|what(?:'?s|\s+is|\s+are)|where\s+is)\s+(?:the\s+)?(?:price\s+of\s+)?(.+?)(?:\s+(?:doing|do|today|now|right\s+now|at|trading|trading\s+at|looking|like|worth))*\??$/i);
  if (how) {
    const t = resolveTiles(how[1], s.board, s.last);
    if (t.tileIds.length === 1) {
      const tile = byId(s.board, t.tileIds[0]);
      const sum = s.summaries[tile.id];
      if (sum && (sum.state === 'ok' || sum.state === 'stale') && sum.headline && sum.headline !== tile.label) return tileAnswer(tile, s);
    }
  }
  return null;
};

// ------------------------------------------------------------------ clauses ----

const RULES: ((text: string, s: State) => Out)[] = [questionClause, sectionClause, removeClause, sortClause, renameClause, sizeClause, moveClause, swapClause, refreshClause, addClause];

const parseClause = (text: string, s: State): Out => {
  let miss: Out = null;
  for (const rule of RULES) {
    const out = rule(text, s);
    if (!out) continue;
    // "move X to Y" may be an unknown place for one rule and a section for the next: keep looking after a miss.
    if ('miss' in out) {
      miss ??= out;
      continue;
    }
    return out;
  }
  return miss;
};

/** Split into clauses: "remove gold, make the weather bigger and then undo". The verb must start the clause. */
const clausesOf = (text: string): string[] => {
  const parts = shield(text)
    .split(new RegExp(`\\s*;\\s*|\\s*,?\\s+(?:and\\s+)?then\\s+|(?:\\s*,\\s*|\\.\\s+|\\s+)(?:and\\s+)(?:also\\s+)?(?=(?:${VERBS})\\b)|(?:\\s*,\\s*|\\.\\s+)(?=(?:${VERBS})\\b)`, 'i'))
    .map((p) => cleanCommand(unshield(p)))
    .filter(Boolean);
  // "make the weather bigger and the news smaller": the second half borrows the first half's verb.
  return parts.flatMap((p) => {
    const verb = p.match(/^(make|move|put|swap|replace|change|switch|set)\s/i)?.[1];
    if (!verb) return [p];
    const bits = shield(p).split(/\s*,\s*(?:and\s+)?|\s+and\s+/i).map(unshield);
    if (bits.length < 2) return [p];
    const full = bits.map((b, i) => (i === 0 ? b : `${verb} ${b}`));
    const shape =
      /^make$/i.test(verb) ? SIZE[0] : /^(?:move|put)$/i.test(verb) ? new RegExp(`^(?:move|put)\\s+.+\\s(?:top|bottom|first|last|before|after|above|below|front|end)\\b`, 'i') : /^(?:swap|replace)$/i.test(verb) ? /^\w+\s+.+\s(?:for|with)\s+.+$/i : /^\w+\s+.+\sto\s+.+$/i;
    return full.every((f) => shape.test(f)) ? full : [p];
  });
};

/** A plan from tiles the person listed: "new board called Chips with NVDA, AMD and chip news". */
const listedPlan = (text: string, s: State): BoardPlan | null => {
  const called = text.match(/\b(?:called|named|titled)\s+["'“]?(.+?)["'”]?(?=\s+(?:with|containing|showing|and\s+add)\b|\s*:|$)/i);
  const list = text.match(/(?:\bwith\b|\bcontaining\b|\bshowing\b|:)\s*(.+)$/i);
  if (!list) return called ? { name: properName(called[1]), tiles: [] } : null;
  const items = itemsOf(list[1], { ...s, board: { ...s.board, tiles: [], purpose: undefined } });
  if (!items.tiles.length || items.unknown.length || items.needs) return null;
  const title = called ? called[1] : text.slice(0, list.index).replace(CREATE_WORDS, '').trim() || boardTopic(text.slice(0, list.index));
  return title ? { name: properName(title), tiles: items.tiles } : null;
};
const CREATE_WORDS = /^(?:build|create|make|start|set\s+up|design|generate|give|open|plan|add)?\s*(?:me\s+|us\s+)?(?:a|an|another|new|my)?\s*(?:new\s+)?(?:board|dashboard|space)?\s*(?:for|about|on)?\s*/i;

const EMPTY_BOARD = (now: string): Board => ({ id: '', name: '', tiles: [], createdAt: now });

const createCommand = (text: string, s: State): LocalCommand => {
  if (/^(?:(?:build|create|make|start|open|add|want|need)\s+(?:me\s+)?)?(?:a|an|another)?\s*(?:new\s+|blank\s+|empty\s+)*(?:board|dashboard|space)$/i.test(text)) {
    return {
      kind: 'clarify',
      question: 'What is the new board for?',
      options: [
        { label: 'My day', command: 'a board for my day' },
        { label: 'My spending', command: 'a board for my spending' },
        { label: 'Studying', command: 'a board for my studying' },
        { label: 'The markets', command: 'a board for the markets' }
      ],
      fill: 'a board for '
    };
  }
  if (/^(?:plan|organi[sz]e)\b.*\b(?:trip|holiday|vacation|getaway)$/i.test(text) && !tripIn(text, s.now)) return { kind: 'clarify', question: 'Where are you going?', options: [], fill: 'plan a trip to ' };
  const listed = listedPlan(text, s);
  if (listed?.tiles.length) return { kind: 'create', text, plan: listed };
  const trip = tripIn(text, s.now);
  const own = trip ? null : personalPlan(boardTopic(text) || text);
  return { kind: 'create', text, ...(own ? { plan: own } : listed ? { plan: listed } : {}) };
};

/** Parse one command against the open board. Pure: no storage, no network. */
export const parseLocal = (raw: string, board: Board | null, ctx: GrammarContext = {}): LocalCommand => {
  const now = ctx.now ?? new Date();
  const text = cleanCommand(raw);
  const s: State = {
    board: board ?? EMPTY_BOARD(now.toISOString()),
    last: ctx.lastTouchedTileId,
    now,
    newId: ctx.newId ?? newBoardId,
    summaries: ctx.summaries ?? {},
    places: ctx.places ?? []
  };
  if (!text) return { kind: 'miss', message: 'Tell me what to add or change.' };

  if (/^(?:undo|revert|go\s+back|take\s+(?:that|it)\s+back|put\s+(?:it|that)\s+back|undo\s+(?:that|it|the\s+last(?:\s+(?:change|one|thing))?|last(?:\s+change)?|my\s+last\s+change))$/i.test(text)) return { kind: 'undo' };
  if (/^redo\b/i.test(text)) return { kind: 'answer', text: 'There is no redo. Type the change again and it will run.' };
  const lock = text.match(/^(un)?lock(?:\s+(?:this|the|my|it))?(?:\s+(?:board|dashboard))?$/i);
  if (lock) return { kind: 'lock', locked: !lock[1] };

  if (isCreateSentence(raw)) return createCommand(text, s);

  const clauses = clausesOf(text);
  const ops: BoardOp[] = [];
  const notes: Note[] = [];
  const answers: { answer: string; tileIds?: string[] }[] = [];
  for (let i = 0; i < clauses.length; i++) {
    const out = parseClause(clauses[i], s);
    const rest = clauses.slice(i + 1).join('; ');
    if (!out) return { kind: 'miss', message: '', ...(ops.length ? { ops, notes: [{ label: clauses[i], reason: 'not something I could do by myself' }] } : {}) };
    if ('miss' in out) return { kind: 'miss', message: out.miss, ops: [...ops, ...(out.ops ?? [])], notes: [...notes, ...(out.notes ?? (ops.length ? [{ label: clauses[i], reason: 'not done' }] : []))] };
    if ('ask' in out) {
      return {
        kind: 'clarify',
        question: out.ask,
        options: out.options.map((o) => ({ ...o, ...(o.ops ? { ops: [...ops, ...o.ops] } : {}), ...(rest ? { command: rest } : {}) })),
        ...(out.fill ? { fill: out.fill } : {})
      };
    }
    if ('answer' in out) {
      answers.push(out);
      continue;
    }
    ops.push(...out.ops);
    notes.push(...(out.notes ?? []));
    // The next clause sees the board as this one leaves it, and "it" means what this one touched.
    if (i < clauses.length - 1) {
      s.board = applyOps({ ...s.board, locked: undefined }, out.ops, { now: now.toISOString(), newId: s.newId }).board;
      const added = out.ops.filter((o): o is Extract<BoardOp, { op: 'add' }> => o.op === 'add').pop();
      s.last = added?.tile.id ?? out.touched?.[out.touched.length - 1] ?? s.last;
    }
  }
  if (!ops.length && answers.length) return { kind: 'answer', text: answers.map((a) => a.answer).join(' '), tileIds: answers.flatMap((a) => a.tileIds ?? []) };
  return { kind: 'ops', ops, notes };
};
