// The labelled lines a New comic idea ends with ("Format: 8-page manga."), taken apart and put back together
// (startLines.ts reads what they mean). A file of its own with no imports: App.tsx tidies the saved idea on every page's
// first load, and must not bring the comic engine with it (tests/config/platformChunks.test.ts). Pure: no I/O.

export type StartLineKey = 'format' | 'feel' | 'look' | 'art' | 'layout' | 'shape' | 'design';
/** Each line exactly as it is written ("Art direction: …"), so the Library's own lines come back unchanged. */
export type StartLines = Partial<Record<StartLineKey, string>>;

const LABELS: Readonly<Record<string, StartLineKey>> = {
  format: 'format',
  feel: 'feel',
  look: 'look',
  'art direction': 'art',
  layout: 'layout',
  'page shape': 'shape',
  design: 'design'
};
const ORDER: readonly StartLineKey[] = ['format', 'feel', 'look', 'art', 'layout', 'shape', 'design'];
/** Lines a story never has by accident: a block with one of these is the start's own wherever it sits. */
const SURE: ReadonlySet<StartLineKey> = new Set(['format', 'art', 'layout', 'shape', 'design']);
const LINE_RE = /^[ \t]*(format|feel|look|art direction|layout|page shape|design|cast):[ \t]+(\S.*?)[ \t]*$/i;

const keyOf = (line: string): StartLineKey | 'cast' | undefined => {
  const label = LINE_RE.exec(line)?.[1].toLowerCase();
  return label === 'cast' ? 'cast' : label ? LABELS[label] : undefined;
};
export const valueOf = (line: string | undefined): string => (line ? (LINE_RE.exec(line)?.[2] ?? '') : '').replace(/\s+/g, ' ').trim();

/**
 * An idea as its words and its lines. Only a whole paragraph of labelled lines counts, and one with nothing but "Feel:"
 * or "Look:" only at the end, so a script that happens to say "Look: she runs" keeps its words. The last line of a kind
 * wins. A chat's "Cast:" line is part of the story: it stays with the words.
 */
export const splitIdea = (idea: string): { words: string; lines: StartLines } => {
  const text = idea || '';
  if (!/(?:^|\n)[ \t]*(?:format|feel|look|art direction|layout|page shape|design):[ \t]/i.test(text)) return { words: text.trim(), lines: {} };
  const blocks = text.replace(/\r\n?/g, '\n').split(/\n[ \t]*\n+/);
  const lines: StartLines = {};
  const words: string[] = [];
  const lastFilled = blocks.reduce((at, b, i) => (b.trim() ? i : at), -1);
  blocks.forEach((block, i) => {
    const rows = block.split('\n').filter((r) => r.trim());
    const keys = rows.map(keyOf);
    const labelled = rows.length > 0 && keys.every(Boolean) && keys.some((k) => k !== 'cast');
    const ours = labelled && (i === lastFilled || rows.length > 1 || keys.some((k) => k && k !== 'cast' && SURE.has(k)));
    if (!ours) {
      if (block.trim()) words.push(block);
      return;
    }
    const cast: string[] = [];
    rows.forEach((row, r) => {
      const key = keys[r];
      if (key === 'cast') cast.push(row.trim());
      else if (key) lines[key] = row.trim();
    });
    if (cast.length) words.push(cast.join('\n'));
  });
  // A look by name and an art direction are the same choice: the Library's own words win.
  if (lines.art && lines.look) delete lines.look;
  return { words: words.join('\n\n').trim(), lines };
};

export const joinIdea = (words: string, lines: StartLines): string => {
  const block = ORDER.flatMap((k) => (lines[k] ? [lines[k]!] : [])).join('\n');
  const said = words.trim();
  return said && block ? `${said}\n\n${block}` : said || block;
};
