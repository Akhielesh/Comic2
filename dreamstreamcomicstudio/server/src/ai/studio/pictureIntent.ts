// "Generate an image of a red car": does the message itself ask for a picture to be drawn? The picture tool is off until
// it is ticked, so a plain request used to be answered with "I can't make images" by an app that can. Asking for one is
// the go-ahead for that one message; finding a photo, or changing one that is attached, is another tool's work.

import { fixTypos } from './typos.js';

const COUNT = '(?:an?|some|another|a few|more|new|one|two|three|four|\\d)';
const PICTURE = '(?:images?|pictures?|pics?|illustrations?|logos?|posters?|artworks?|wallpapers?|drawings?|paintings?|portraits?)';
const DRAWN = new RegExp(`\\b(?:generate|create|make|draw|design|paint|render|produce)\\b(?:\\s+(?:me|us))?(?:\\s+${COUNT})?(?:\\s+(?!(?:the|this|that|these|those|my|your|it|its|of|from|to|with|for|and|or|search|web)\\b)[\\p{L}\\p{N}'’-]+){0,3}?\\s+${PICTURE}(?!\\s+(?:search|links?|urls?|gallery|galleries|prompts?|formats?|files?|smaller|bigger|larger|brighter|darker|transparent)\\b)`, 'iu');
const PAINTED = /\b(?:draw|paint|sketch|illustrate)\s+(?:me|us|an?|some)\s+(?!(?:an?\s+)?(?:[\p{L}-]+\s+){0,2}(?:charts?|graphs?|diagrams?|flow ?charts?|tables?|maps?|lines?|conclusions?|comparisons?|timelines?|parallels?|plans?|blank)\b)\p{L}/iu;
const NOT_NOW = /\b(?:how (?:do|does|to|can|could)|why|what|which|can(?:no|')t|don['’]?t|do not|without|stop|never)\b[^.!?\n]*$/i;

export const isPictureIntent = (text: string): boolean => {
  const said = fixTypos(text);
  return [DRAWN, PAINTED].some((p) => {
    const m = p.exec(said);
    return Boolean(m) && !NOT_NOW.test(said.slice(0, m!.index));
  });
};
