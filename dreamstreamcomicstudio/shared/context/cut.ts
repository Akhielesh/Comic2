// Making text fit, without losing its beginning or its end. Shared by the page and the server.

/** The line that stands where a text was cut. */
export const CUT_LINE = /^\[… [\d,]{1,20} characters [^\n]{1,60} …\]$/;

/** Text cut in the middle to `max` characters, with a line that says how much is missing. */
export const cutMiddle = (text: string, max: number, why = 'left out'): string => {
  if (text.length <= max) return text;
  const note = (n: number) => `\n[… ${n.toLocaleString('en-US')} characters ${why} …]\n`;
  const room = Math.max(0, max - note(text.length).length);
  const head = Math.ceil(room * 0.65);
  const tail = room - head;
  return `${text.slice(0, head)}${note(text.length - head - tail)}${tail ? text.slice(-tail) : ''}`;
};

/** The same messages in at most `max` characters: every message keeps its share, and long ones are cut in the middle. */
export const condense = <T extends { text: string }>(messages: readonly T[], max: number): T[] => {
  if (messages.reduce((n, m) => n + m.text.length, 0) <= max) return [...messages];
  // The cap at which the short messages stay whole and the long ones share what is left.
  let left = max;
  let cap = 0;
  const sizes = messages.map((m) => m.text.length).sort((a, b) => a - b);
  for (let i = 0; i < sizes.length; i += 1) {
    cap = Math.floor(left / (sizes.length - i));
    if (sizes[i] > cap) break;
    left -= sizes[i];
  }
  return messages.map((m) => ({ ...m, text: cap < 120 ? m.text.slice(0, Math.max(0, cap)) : cutMiddle(m.text, cap) }));
};
