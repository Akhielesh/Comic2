import { numberMarks } from '../../../../shared/citations.js';

// A written brief as its card shows it: the answer first, then the sections with the numbers of the sources each one
// cites. Read from the brief's own Markdown, so the card can never say something the brief does not.

export interface BriefSection {
  heading: string;
  /** Markdown, with the [n] marks left in. */
  text: string;
  /** The sources it cites, most cited first. */
  cites: number[];
}
export interface BriefOutline {
  answer?: string;
  sections: BriefSection[];
}

const MAX_SECTIONS = 20;
const MAX_TEXT = 6000;
const ANSWER = /^(?:the )?(?:bottom line|short answer|answer|summary|executive summary|in short|key takeaways?|tl;?dr)$/i;
const SOURCES = /^(?:sources?|references|bibliography|works cited)$/i;

const bare = (s: string): string => s.replace(/[*_`#]/g, '').replace(/^\s*\d+[.)]\s+/, '').replace(/[:.\s]+$/, '').trim();
const clip = (s: string): string => {
  const t = s.trim();
  if (t.length <= MAX_TEXT) return t;
  const cut = t.slice(0, MAX_TEXT);
  return `${cut.slice(0, Math.max(cut.lastIndexOf('\n'), cut.lastIndexOf('. ') + 1, MAX_TEXT - 400))}\n\n…`;
};
const citesOf = (text: string, known: number): number[] => {
  const times = new Map<number, number>();
  for (const mark of numberMarks(text)) for (const n of mark.numbers) if (n >= 1 && n <= known) times.set(n, (times.get(n) ?? 0) + 1);
  return [...times].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([n]) => n);
};

export const outlineOf = (brief: string, sourceCount: number): BriefOutline => {
  const parts: { heading: string; lines: string[] }[] = [{ heading: '', lines: [] }];
  let fenced = false;
  for (const line of brief.replace(/\r/g, '').split('\n')) {
    if (/^\s*(?:```|~~~)/.test(line)) fenced = !fenced;
    const heading = fenced ? null : /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/.exec(line) ?? /^\s{0,3}\*\*([^*]{2,100})\*\*:?\s*$/.exec(line);
    // "**Bottom line:** It works." names a part and starts it on one line.
    const label = fenced || heading ? null : /^\s{0,3}\*\*([^*]{2,40}?):?\*\*:?\s+(.+)$/.exec(line);
    if (heading) parts.push({ heading: bare(heading[1]), lines: [] });
    else if (label && (ANSWER.test(bare(label[1])) || SOURCES.test(bare(label[1])))) parts.push({ heading: bare(label[1]), lines: [label[2]] });
    else parts[parts.length - 1].lines.push(line);
  }
  const written = parts.map((p) => ({ heading: p.heading, text: p.lines.join('\n').replace(/^\s*(?:---|\*\*\*)\s*$/gm, '').trim() })).filter((p) => p.text && !SOURCES.test(p.heading));
  const at = written.findIndex((p) => ANSWER.test(p.heading));
  // Without a part that is named so, the words before the first heading are the answer.
  const answer = written[at >= 0 ? at : written[0]?.heading === '' ? 0 : -1];
  return {
    ...(answer ? { answer: clip(answer.text) } : {}),
    sections: written.filter((p) => p !== answer && p.heading).slice(0, MAX_SECTIONS).map((p) => ({ heading: p.heading, text: clip(p.text), cites: citesOf(p.text, sourceCount) }))
  };
};
