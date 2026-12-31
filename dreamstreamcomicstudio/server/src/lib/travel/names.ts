// Is this the same place? Names are compared word by word, so "Cathedral" alone never matches some other cathedral and
// "Machu Picchu Mountain" is not "Machu Picchu". Pure.

const FILLER = new Set(
  'the a an of and at in on to de del da do dos das di du des la las le les el los il lo y e et und der die das am im zu von near with for from'.split(' ')
);
/** Words people put around a name that do not make it another place. */
const SOFT = new Set('site ruins ruin archaeological archeological citadel complex visit official tour trip day sunrise sunset historic old main hike hiking trek trekking climb'.split(' '));
/** Kinds of place: on their own they name nothing. */
const GENERIC = new Set(
  ('museum museo musee gallery galleria church iglesia chiesa igreja eglise cathedral catedral duomo basilica temple templo tempio shrine mosque synagogue monastery convent chapel abbey ' +
    'park parque parc garden gardens jardin jardim square plaza piazza praca place market mercado mercato marche bazaar tower torre tour bridge ponte puente pont palace palacio palazzo palais castle castillo castello ' +
    'chateau fort fortress beach playa praia spiaggia lake lago lac river rio mountain mount monte hill peak valley waterfall waterfalls falls island isla town city village street calle rua via road house casa national ' +
    'viewpoint mirador lookout center centre station theatre theater library zoo aquarium cemetery monument statue fountain gate wall walls district quarter neighborhood neighbourhood area bay port harbour harbor').split(' ')
);

export const nameWords = (s: string): string[] =>
  s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter((w) => w && !FILLER.has(w));

/**
 * Kinds a name may gain or lose and still be the same place ("Uffizi", "Uffizi Gallery"). A mountain, a museum or a
 * street that carries a sight's name is somewhere else.
 */
const SAME_KIND = new Set(
  ('gallery galleria church iglesia chiesa cathedral catedral duomo basilica temple templo shrine mosque synagogue monastery convent chapel abbey park parque national sanctuary santuario ' +
    'square plaza piazza market mercado tower torre bridge palace palacio palazzo castle castillo castello fort fortress').split(' ')
);

/** Words that could only mean this place, not a kind of place. */
const own = (list: string[]): string[] => list.filter((w) => !GENERIC.has(w) && !SOFT.has(w));

/**
 * Do two names mean the same place? Every word that differs has to be the town, the country or a word that changes
 * nothing. `around` holds those town and country names.
 */
export const sameName = (a: string, b: string, around: string[] = []): boolean => {
  const [wa, wb] = [nameWords(a), nameWords(b)];
  if (!wa.length || !wb.length) return false;
  const town = new Set(around.flatMap(nameWords));
  const [sa, sb] = [new Set(wa), new Set(wb)];
  const extra = (list: string[], other: Set<string>) => list.filter((w) => !other.has(w) && !town.has(w) && !SOFT.has(w));
  const [inA, inB] = [extra(wa, sb), extra(wb, sa)];
  if (!inA.length && !inB.length) return wa.some((w) => sb.has(w));
  // One side may add what kind of place it is, when they share a word of their own.
  const shared = own(wa).some((w) => sb.has(w) && !town.has(w));
  return shared && (!inA.length || !inB.length) && [...inA, ...inB].every((w) => SAME_KIND.has(w));
};

/** Does one line of words (a title, a category) hold every word of the name? */
export const lineHolds = (line: string, name: string): boolean => {
  const wanted = nameWords(name).filter((w) => !SOFT.has(w));
  if (!wanted.length) return false;
  const has = new Set(nameWords(line));
  return wanted.every((w) => has.has(w));
};

/** "machu-picchu" for keys. */
export const slug = (s: string): string => nameWords(s).join('-').slice(0, 48) || 'place';
