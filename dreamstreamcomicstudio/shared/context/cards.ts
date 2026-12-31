// A card in a few words. The model that answers never sees the cards of earlier answers, only their text; a summary
// says which cards were shown and what they said. This reads a card's own data and writes nothing of its own: the
// fields people would name first, their figures as they are.

const FIRST = ['title', 'name', 'symbol', 'headline', 'question', 'label', 'subject', 'summary', 'description', 'location', 'place', 'city', 'address', 'from', 'to', 'origin', 'destination', 'date', 'start', 'end', 'time', 'price', 'value', 'amount', 'rate', 'converted', 'change', 'changePercent', 'temperature', 'temp', 'condition', 'rating', 'currency', 'unit', 'url'];
const SKIP = /^(?:density|id|key|type|kind|icon|color|colour|theme|image|img|thumbnail|poster|photo|spark|series|points|html|code|svg|css|js|raw|stamp|live|w|h|width|height|lat|lng|lon|latitude|longitude|embed|dataUri|dataUrl|mimeType|src|args|query)$/i;
const LISTS = ['items', 'rows', 'results', 'places', 'days', 'events', 'articles', 'tiles', 'stops', 'flights', 'hotels', 'cards', 'questions', 'positions', 'products', 'steps', 'slides', 'tasks', 'entries', 'banks', 'videos', 'files'];

const say = (value: unknown): string => {
  if (typeof value === 'number' && Number.isFinite(value)) return String(Math.round(value * 1e4) / 1e4);
  if (typeof value !== 'string') return '';
  const text = value.replace(/\s+/g, ' ').trim();
  return text && !text.startsWith('data:') && text.length <= 400 ? text.slice(0, 120) : '';
};

const record = (value: unknown): Record<string, unknown> | null => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null);

/** The telling fields of one record: "Hotel Avenida, 4.5 rating, 180 price". */
const fields = (row: Record<string, unknown>, most: number): string => {
  const names = [...FIRST.filter((k) => k in row), ...Object.keys(row).filter((k) => !FIRST.includes(k) && !SKIP.test(k))];
  const out: string[] = [];
  for (const name of names) {
    if (out.length >= most) break;
    const inner = record(row[name]);
    const said = inner ? say(inner.name ?? inner.title ?? inner.city ?? inner.value ?? inner.label) : say(row[name]);
    if (!said || out.some((o) => o.endsWith(said))) continue;
    out.push(FIRST.indexOf(name) >= 0 && FIRST.indexOf(name) <= 9 ? said : `${name.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()} ${said}`);
  }
  return out.join(', ');
};

const KIND: Record<string, string> = { stock: 'Stock price', weather: 'Weather', news: 'News', map: 'Map', itinerary: 'Trip plan', live_board: 'Board' };
const kindOf = (type: string): string => KIND[type] ?? type.replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase());

const MAX_CARD = 380;

/** "[Card shown: Weather: Lisbon, temperature 21, condition Clear]", or null for a card that says nothing. */
export const cardLine = (card: { type?: unknown; data?: unknown }): string | null => {
  const type = typeof card.type === 'string' ? card.type : '';
  const data = record(card.data);
  // The trace of how an answer was made is not something the person was shown to keep.
  if (!type || !data || type === 'agent_activity' || type === 'swarm_trace') return null;
  const parts = [fields(data, 8)];
  for (const name of LISTS) {
    const list = data[name];
    if (!Array.isArray(list) || !list.length) continue;
    const rows = list.slice(0, 6).map((row) => (record(row) ? fields(record(row)!, 4) : say(row))).filter(Boolean);
    if (rows.length) parts.push(`${rows.join('; ')}${list.length > 6 ? `; and ${list.length - 6} more` : ''}`);
    break;
  }
  const words = parts.filter(Boolean).join('. ').replace(/[[\]\s]+/g, ' ').trim();
  return `[Card shown: ${kindOf(type)}${words ? `: ${words.length > MAX_CARD ? `${words.slice(0, MAX_CARD).replace(/\s+\S*$/, '')}…` : words}` : ''}]`;
};

/** "[File attached: brief.pdf]". */
export const fileLine = (file: { name?: unknown; kind?: unknown }): string =>
  `[${file.kind === 'image' ? 'Picture' : 'File'} attached: ${String(file.name || 'without a name').replace(/[[\]\s]+/g, ' ').trim().slice(0, 160)}]`;
