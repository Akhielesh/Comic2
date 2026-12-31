import type { WidgetDensity } from './density';

// Each card remembers its own size and view. The key is the card's type plus what it shows (the call that made it, or
// its title), so resizing one stock card leaves every other stock card alone, and the same card in a later answer
// opens the way it was left. The older stores were keyed by type alone; they are read as a starting point and never
// written again.

export interface WidgetPrefs {
  density?: WidgetDensity;
  /** Dragged height in px. */
  height?: number;
}

const STORE = 'ds.widget.prefs.v2';
const OLD_DENSITY = 'ds.widget.density.v1';
const OLD_HEIGHT = 'ds.widget.height.v1';
/** Most recently used cards kept. */
const MAX_KEPT = 200;

type Stored = WidgetPrefs & { at?: number };

const read = <T>(key: string): Record<string, T> => {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, T>) : {};
  } catch {
    return {};
  }
};

const isDensity = (v: unknown): v is WidgetDensity => v === 'compact' || v === 'detailed';

/** What this card was left at, else what its type was left at in the older stores. */
export const readWidgetPrefs = (key: string, type: string): WidgetPrefs => {
  const own = read<Stored>(STORE)[key];
  if (own) return { density: isDensity(own.density) ? own.density : undefined, height: typeof own.height === 'number' ? own.height : undefined };
  const density = read<unknown>(OLD_DENSITY)[type];
  const height = read<unknown>(OLD_HEIGHT)[type];
  return { density: isDensity(density) ? density : undefined, height: typeof height === 'number' ? height : undefined };
};

export const writeWidgetPrefs = (key: string, prefs: WidgetPrefs): void => {
  try {
    const all = read<Stored>(STORE);
    all[key] = { ...prefs, at: Date.now() };
    const keys = Object.keys(all);
    if (keys.length > MAX_KEPT) {
      keys
        .sort((a, b) => (all[a].at ?? 0) - (all[b].at ?? 0))
        .slice(0, keys.length - MAX_KEPT)
        .forEach((k) => delete all[k]);
    }
    localStorage.setItem(STORE, JSON.stringify(all));
  } catch {
    /* storage unavailable (private mode): sizes just don't persist */
  }
};

/** A short, stable, order-independent text of a call's arguments. */
const stable = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${k}:${stable(o[k])}`).join(',')}}`;
  }
  return String(value);
};

const hash = (text: string): string => {
  let h = 5381;
  for (let i = 0; i < text.length; i += 1) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
};

const words = (type: string): string => {
  const t = type.replace(/_/g, ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** The card's own name when it has one, else its type in plain words ("learning_path" gives "Learning path"). */
export const widgetTitle = (artifact: { type: string; data: unknown }): string => {
  const d = artifact.data as Record<string, unknown> | null | undefined;
  // A researched trip carries its name in its brief.
  const brief = d?.brief as { title?: unknown } | null | undefined;
  // Files a script made are named by the first of them.
  const made = artifact.type === 'files' ? (d?.files as { name?: unknown }[] | undefined)?.[0]?.name : undefined;
  const own = [d?.title, d?.name, d?.symbol, d?.destination, brief?.title, made].find((v) => typeof v === 'string' && v.trim());
  return typeof own === 'string' ? own.trim().slice(0, 80) : words(artifact.type);
};

/**
 * Cards known by their title, not by the call that made them: a 3D design is changed by a new call in every answer,
 * and each version should open at the size and view the one before it was left at.
 */
const KEYED_BY_TITLE: ReadonlySet<string> = new Set(['design_3d']);

export const widgetInstanceKey = (artifact: { type: string; data: unknown; origin?: { tool: string; args: Record<string, unknown> } }): string =>
  `${artifact.type}:${hash(artifact.origin && !KEYED_BY_TITLE.has(artifact.type) ? `${artifact.origin.tool}${stable(artifact.origin.args)}` : widgetTitle(artifact))}`;
