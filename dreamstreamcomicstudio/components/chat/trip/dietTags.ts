// A map says what a kitchen can cook in its own code. People read it in words.

const TAG = '(?:diet:[\\w-]+\\s*=\\s*(?:only|yes|limited|no)\\b|cuisine\\s*=\\s*[\\w-]+)';
/** One tag, or several in a row. */
const TAGS = new RegExp(`${TAG}(?:\\s*[,;]\\s*${TAG})*`, 'i');
const SERVES: Record<string, (diet: string) => string> = {
  only: (d) => `lists it as ${d} only`, yes: (d) => `lists ${d} dishes`, limited: (d) => `lists a few ${d} dishes`, no: (d) => `says it has no ${d} dishes`
};
const tagWords = (tag: string): string => {
  const [key, value] = tag.split('=').map((p) => p.trim().replace(/[_-]/g, ' '));
  const diet = /^diet:(.+)$/i.exec(key);
  return diet ? SERVES[value.toLowerCase()](diet[1]) : `lists the kitchen as ${value}`;
};
/**
 * "OpenStreetMap: diet:vegan=only. Vegan food has no eggs." is a fact in a map's own code with a sentence after it: the
 * code is said in words, wherever it stands and however many of them there are, and the sentence is kept.
 */
export const matchWords = (why: string): string => {
  const m = TAGS.exec(why);
  if (!m) return why.trim();
  const who = why.slice(0, m.index).replace(/[:\s]+$/, '').trim();
  const tags = m[0].split(/[,;]/).map(tagWords);
  // "lists vegetarian dishes and lists vegan dishes" is one thing said twice.
  const kinds = tags.map((t) => /^lists (?!a few)(.+) dishes$/.exec(t)?.[1]);
  const said = kinds.length > 1 && kinds.every(Boolean) ? [`lists ${kinds.slice(0, -1).join(', ')} and ${kinds[kinds.length - 1]} dishes`] : tags;
  const rest = matchWords(why.slice(m.index + m[0].length).replace(/^[\s.,;]+/, ''));
  const text = `${who ? `${who} ` : ''}${said.length < 2 ? said[0] : `${said.slice(0, -1).join(', ')} and ${said[said.length - 1]}`}`;
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}${rest ? `. ${rest}` : ''}`;
};
