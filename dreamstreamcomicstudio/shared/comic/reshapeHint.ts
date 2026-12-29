// Words that ask for another format or another length for the whole comic: "make it a webtoon", "turn this into a
// manga", "make it longer", "add 4 more pages", "cut it to 6 pages", "read right to left". One page, one panel or one line
// getting longer is not this.

const FORMAT = String.raw`webtoons?|manhwa|vertical scroll|scroll(?:ing)? comic|manga|comic ?book|picture ?book|story ?book|comic strip|strip comic|graphic novel`;
const LONGER = String.raw`longer|shorter|twice as long|half as long|half the (?:length|pages)|double the (?:length|pages)`;

export const RESHAPE_HINT_RE = new RegExp(
  [
    String.raw`\b(?:make|turn|change|convert|switch|redo|rework|reformat|put)\b[^.?!\n]{0,40}\b(?:${FORMAT})\b`,
    String.raw`\b(?:as|into) an? (?:\w+ )?(?:${FORMAT})\b`,
    String.raw`\b(?:right[- ]to[- ]left|left[- ]to[- ]right|rtl)\b`,
    String.raw`\b(?:it|this|book|comic|story|whole thing)\b[^.?!\n]{0,24}\b(?:${LONGER})\b`,
    String.raw`\b(?:extend|lengthen|shorten|condense|trim down)\b(?![^.?!\n]{0,24}\b(?:line|balloon|bubble|caption|panel|title)s?\b)`,
    String.raw`\b(?:\d+|two|three|four|five|six|seven|eight|nine|ten|a few|some|several) (?:more|extra|fewer|less|new) pages\b`,
    String.raw`\b(?:add|more|fewer|less)\b[^.?!\n]{0,12}\bpages\b`,
    String.raw`\b(?:cut|bring|get|take|trim|grow|stretch|expand|make)\b[^.?!\n]{0,24}\b(?:to|into|be|it)\b[^.?!\n]{0,12}\b(?:\d+|two|three|four|five|six|seven|eight|nine|ten|twelve|twenty) pages\b`
  ].join('|'),
  'i'
);
