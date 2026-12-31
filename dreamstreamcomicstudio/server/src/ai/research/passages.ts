// The part of a page that answers a question. A long page has room for only a few lines in the evidence, and its first
// lines are often a preamble. Pure text work, no network.

const SMALL = new Set(
  'the and for are was were with that this from what which who whom whose when where why how does did has have had its their about into over than then there these those will would can could should may might not but any all more most between latest'.split(' ')
);

/** The words of a question that say what it is about, shortened so "prices" and "pricing" meet. */
const subjectWords = (text: string): string[] => [
  ...new Set((text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => (w.length > 2 || /\d/.test(w)) && !SMALL.has(w)).map((w) => (w.length > 5 ? w.slice(0, 5) : w)))
];

const PIECE = 420;
/** Lines, with a very long one cut at its sentences. */
const piecesOf = (text: string): string[] =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .flatMap((line) => {
      if (line.length <= PIECE) return [line];
      const out: string[] = [];
      let piece = '';
      for (const sentence of line.split(/(?<=[.!?。！？])\s+/)) {
        if (piece && piece.length + sentence.length > PIECE) {
          out.push(piece);
          piece = '';
        }
        piece = piece ? `${piece} ${sentence}` : sentence;
      }
      return piece ? [...out, piece] : out;
    });

/** Up to `max` characters of a page: the pieces closest to the question, in the page's own order. Its start when none is. */
export const relevantPassage = (text: string, question: string, max = 900): string => {
  if (text.length <= max) return text;
  const words = subjectWords(question);
  const pieces = piecesOf(text);
  const scored = pieces
    .map((piece, at) => {
      const low = piece.toLowerCase();
      const hits = words.filter((w) => low.includes(w)).length;
      // A line of a few words is a heading or a menu; a figure next to the subject is what a brief needs.
      return { at, piece, score: hits ? hits + (/\d/.test(piece) ? 0.5 : 0) - (piece.length < 40 ? 1 : 0) : 0 };
    })
    .filter((p) => p.score > 0)
    .sort((a, b) => b.score - a.score || a.at - b.at);
  const kept: typeof scored = [];
  let room = max;
  for (const p of scored) {
    if (p.piece.length + 3 > room) continue;
    kept.push(p);
    room -= p.piece.length + 3;
  }
  if (!kept.length) return text.slice(0, max);
  kept.sort((a, b) => a.at - b.at);
  return kept.map((p, i) => (i === 0 ? '' : p.at === kept[i - 1].at + 1 ? ' ' : ' … ') + p.piece).join('');
};
