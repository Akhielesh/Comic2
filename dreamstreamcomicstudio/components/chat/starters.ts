// Starters: the things people come to Chat for, each a sentence with parts to fill in. Choosing one puts its sentence in
// the box with the first part selected; nothing is ever sent from here, so no tap spends anything on a question about
// "a topic".
//
// Parts are written in brackets, "[place]", in the sentence itself. Only the brackets listed in STARTERS count as parts,
// so a person's own brackets (a link, a list) are left alone.

import type { ToolCategory } from '../../toolCatalog';

export type StarterId = 'trip' | 'spending' | 'cook' | 'study' | 'email' | 'code' | 'comic';

export interface Starter {
  id: StarterId;
  /** On the button. */
  label: string;
  /** The sentence that goes in the box. */
  template: string;
  /** What comes back, or what it needs: one short line. */
  hint: string;
  /** The tools this one needs switched on in a chat with a pinned model (Auto picks its own per message). */
  toolCategory?: ToolCategory;
}

export const STARTERS: readonly Starter[] = [
  {
    id: 'trip',
    label: 'Plan a trip',
    template: 'Plan a trip to [place] for [number] days. I like [what you enjoy].',
    hint: 'A day by day plan with a map, weather and budget'
  },
  {
    id: 'spending',
    label: 'Look at my spending',
    template: 'Here is what I spent: [paste it, or attach a file]. Group it by category, chart it, and show me where I could cut back.',
    hint: 'Paste it in, or attach a CSV or PDF'
  },
  {
    id: 'cook',
    label: 'Cook tonight',
    template: 'Give me a recipe for tonight with [what you have], for [how many] people, ready in [minutes] minutes.',
    hint: 'A recipe from what is in your kitchen'
  },
  {
    id: 'study',
    label: 'Study something',
    template: 'Teach me [topic] in about [minutes] minutes, then quiz me on it.',
    hint: 'A short lesson, then a quiz'
  },
  {
    id: 'email',
    label: 'Catch up on email',
    template: 'Go through my unread email from the last [number] days. Tell me what needs a reply and what can wait.',
    hint: 'Needs your Gmail connected',
    toolCategory: 'productivity'
  },
  {
    id: 'code',
    label: 'Build an app on GitHub',
    template: 'Build [what the app does] in a new GitHub repository called [a name for it]. Write tests, run them, and fix what fails.',
    hint: 'Real code in your own repository, run on GitHub',
    toolCategory: 'dev'
  },
  {
    id: 'comic',
    label: 'Make a comic',
    template: 'Help me start a comic about [who or what]. It should feel [funny, tense, gentle] and be for [who will read it].',
    hint: 'An idea you can open in Comic Studio'
  }
];

const BLANK = /\[[^[\]\n]+\]/g;
const KNOWN: ReadonlySet<string> = new Set(STARTERS.flatMap((s) => s.template.match(BLANK) ?? []));

export interface Blank {
  start: number;
  end: number;
  /** The words inside the brackets: "place". */
  name: string;
}

/** The parts still to fill in, in reading order. */
export const blanksIn = (text: string): Blank[] => {
  const out: Blank[] = [];
  for (const m of text.matchAll(BLANK)) {
    if (KNOWN.has(m[0])) out.push({ start: m.index, end: m.index + m[0].length, name: m[0].slice(1, -1) });
  }
  return out;
};

/** The next part after the caret, else the first one before it; null when every part is filled in. */
export const nextBlank = (text: string, from = 0): Blank | null => {
  const all = blanksIn(text);
  return all.find((b) => b.start >= from) ?? all[0] ?? null;
};
