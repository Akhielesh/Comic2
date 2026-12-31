import type { LearningModule, LearningStep, LearningStepKind } from '../../../../apiTypes';
import type { IconName } from '../../../icons';

// Where someone is in a study plan, what is left and when it is done at so many minutes a day.

/** Step id to when it was ticked off (0 when that was not kept). */
export type DoneSteps = Record<string, number>;

const PROGRESS_KEY = 'ds.learning.progress.v1';
const PACE_KEY = 'ds.learning.pace.v1';
const readMap = (key: string): Record<string, unknown> => {
  try {
    const map = JSON.parse(window.localStorage.getItem(key) ?? '{}') as unknown;
    return map && typeof map === 'object' && !Array.isArray(map) ? (map as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};
const writeMap = (key: string, id: string, value: unknown): void => {
  try {
    window.localStorage.setItem(key, JSON.stringify({ ...readMap(key), [id]: value }));
  } catch {
    // Private mode: it is kept only as long as the page.
  }
};
/** Older plans kept a list of ids, without when. */
export const loadDone = (pathId: string): DoneSteps => {
  const entry = readMap(PROGRESS_KEY)[pathId];
  if (Array.isArray(entry)) return Object.fromEntries(entry.filter((v): v is string => typeof v === 'string').map((id) => [id, 0]));
  return entry && typeof entry === 'object' ? Object.fromEntries(Object.entries(entry).map(([id, at]) => [id, typeof at === 'number' ? at : 0])) : {};
};
export const saveDone = (pathId: string, done: DoneSteps): void => writeMap(PROGRESS_KEY, pathId, done);
export const loadPace = (pathId: string): number => {
  const v = readMap(PACE_KEY)[pathId];
  return typeof v === 'number' && v >= 5 && v <= 120 ? v : 30;
};
export const savePace = (pathId: string, minutes: number): void => writeMap(PACE_KEY, pathId, minutes);

export const KIND: Record<LearningStepKind, { icon: IconName; say: string; go: string }> = {
  read: { icon: 'book', say: 'Lesson', go: 'Read it' },
  practice: { icon: 'pencil', say: 'Practice', go: 'Practise in the chat' },
  quiz: { icon: 'quiz', say: 'Quiz', go: 'Start the quiz' },
  flashcards: { icon: 'flashcards', say: 'Flashcards', go: 'Get the cards' },
  project: { icon: 'wand', say: 'Project', go: 'Start it in the chat' },
  checkpoint: { icon: 'flag', say: 'Checkpoint', go: 'Try it in the chat' },
  resource: { icon: 'link', say: 'To read elsewhere', go: 'Open it' }
};

export interface PathStep extends LearningStep {
  module: LearningModule;
  /** Its minutes, or its share of what the part is said to take. Null when nobody said. */
  minutes: number | null;
}
/** Every step in order, with the minutes known for it. */
export const stepsOf = (modules: readonly LearningModule[]): PathStep[] =>
  modules.flatMap((m) => {
    const known = m.steps.reduce((n, s) => n + (s.estMinutes ?? 0), 0);
    const open = m.steps.filter((s) => !s.estMinutes).length;
    const share = open && m.estMinutes && m.estMinutes > known ? Math.round((m.estMinutes - known) / open) : null;
    return m.steps.map((s) => ({ ...s, module: m, minutes: s.estMinutes ?? share }));
  });

/** "45 min", "2 h", "2 h 15 min". */
export const minutesText = (min: number): string => {
  const [h, m] = [Math.floor(min / 60), Math.round(min % 60)];
  return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
};

export interface PathState {
  steps: PathStep[];
  next: PathStep | null;
  doneCount: number;
  /** What is left to do, or null when some step has no time. */
  minutesLeft: number | null;
}
export const pathState = (modules: readonly LearningModule[], done: DoneSteps): PathState => {
  const steps = stepsOf(modules);
  const left = steps.filter((s) => !(s.id in done));
  return {
    steps,
    next: left[0] ?? null,
    doneCount: steps.length - left.length,
    minutesLeft: left.some((s) => s.minutes === null) ? null : left.reduce((n, s) => n + (s.minutes ?? 0), 0)
  };
};

/** How many days of study are left, today included, and the last of them. */
export const finishDay = (minutesLeft: number, perDay: number, now: number): { days: number; at: string } => {
  const days = Math.max(1, Math.ceil(minutesLeft / perDay));
  const d = new Date(now);
  const last = new Date(d.getFullYear(), d.getMonth(), d.getDate() + days - 1);
  return { days, at: `${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, '0')}-${String(last.getDate()).padStart(2, '0')}` };
};

/** Why this one is next: its own reason, or its place in the plan. */
export const whyNext = (s: PathStep, state: PathState): string => {
  if (s.why) return s.why;
  const at = s.module.steps.findIndex((x) => x.id === s.id);
  if (state.doneCount === 0 && at === 0) return `It opens the first part, “${s.module.title}”.`;
  if (at === 0) return `It opens the next part, “${s.module.title}”.`;
  if (at === s.module.steps.length - 1) return `It is the last step of “${s.module.title}”.`;
  return `It follows “${s.module.steps[at - 1].title}”.`;
};
