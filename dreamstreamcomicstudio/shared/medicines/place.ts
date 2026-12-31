// The country a person is probably in, from two things the browser already has: the time zone and the language. It picks
// the emergency number shown first, so a wrong guess is worse than none: a zone that is not listed here, or no zone and
// only a language that says nothing, gives no country and the card uses words. The card always names the country it used
// and lets the person change it. Pure, and nothing is asked of a server. From the public time zone database, 2026.

/** Every zone under these names lies in that one country. */
const WHOLE: readonly [string, string][] = [
  ['America/Argentina/', 'AR'], ['America/Indiana/', 'US'], ['America/Kentucky/', 'US'], ['America/North_Dakota/', 'US'],
  ['Australia/', 'AU'], ['Brazil/', 'BR'], ['Canada/', 'CA'], ['Chile/', 'CL'], ['Mexico/', 'MX']
];
/** Cities by country, the old spellings included: a browser may still give them. */
const CITIES: Record<string, Record<string, string>> = {
  Africa: { EG: 'Cairo', ES: 'Ceuta', GH: 'Accra', KE: 'Nairobi', NG: 'Lagos', ZA: 'Johannesburg' },
  America: {
    AR: 'Buenos_Aires Catamarca Cordoba Jujuy Mendoza Rosario',
    BR: 'Araguaina Bahia Belem Boa_Vista Campo_Grande Cuiaba Eirunepe Fortaleza Maceio Manaus Noronha Porto_Acre Porto_Velho Recife Rio_Branco Santarem Sao_Paulo',
    CA: 'Atikokan Blanc-Sablon Cambridge_Bay Coral_Harbour Creston Dawson Dawson_Creek Edmonton Fort_Nelson Glace_Bay Goose_Bay Halifax Inuvik Iqaluit Moncton Montreal Nipigon Pangnirtung Rainy_River Rankin_Inlet Regina Resolute St_Johns Swift_Current Thunder_Bay Toronto Vancouver Whitehorse Winnipeg Yellowknife',
    CL: 'Coyhaique Punta_Arenas Santiago',
    CO: 'Bogota',
    CR: 'Costa_Rica',
    DO: 'Santo_Domingo',
    EC: 'Guayaquil',
    MX: 'Bahia_Banderas Cancun Chihuahua Ciudad_Juarez Ensenada Hermosillo Matamoros Mazatlan Merida Mexico_City Monterrey Ojinaga Santa_Isabel Tijuana',
    PA: 'Panama',
    PE: 'Lima',
    PR: 'Puerto_Rico',
    US: 'Adak Anchorage Atka Boise Chicago Denver Detroit Fort_Wayne Indianapolis Juneau Knox_IN Los_Angeles Louisville Menominee Metlakatla New_York Nome Phoenix Shiprock Sitka Yakutat',
    UY: 'Montevideo'
  },
  Asia: {
    AE: 'Dubai', BD: 'Dacca Dhaka', CN: 'Chongqing Chungking Harbin Kashgar Shanghai Urumqi', CY: 'Nicosia', HK: 'Hong_Kong', IL: 'Jerusalem Tel_Aviv', IN: 'Calcutta Kolkata', JP: 'Tokyo',
    KR: 'Seoul', LK: 'Colombo', MY: 'Kuala_Lumpur Kuching', PH: 'Manila', SA: 'Riyadh', SG: 'Singapore', TH: 'Bangkok', TR: 'Istanbul', TW: 'Taipei', VN: 'Ho_Chi_Minh Saigon'
  },
  Atlantic: { ES: 'Canary', IS: 'Reykjavik', PT: 'Azores Madeira' },
  Europe: {
    AT: 'Vienna', BE: 'Brussels', BG: 'Sofia', CH: 'Zurich', CY: 'Nicosia', CZ: 'Prague', DE: 'Berlin Busingen', DK: 'Copenhagen', EE: 'Tallinn', ES: 'Madrid', FI: 'Helsinki', FR: 'Paris',
    GB: 'Belfast London', GR: 'Athens', HR: 'Zagreb', HU: 'Budapest', IE: 'Dublin', IT: 'Rome', LI: 'Vaduz', LT: 'Vilnius', LU: 'Luxembourg', LV: 'Riga', MT: 'Malta', NL: 'Amsterdam', NO: 'Oslo',
    PL: 'Warsaw', PT: 'Lisbon', RO: 'Bucharest', SE: 'Stockholm', SI: 'Ljubljana', SK: 'Bratislava', TR: 'Istanbul', UA: 'Kiev Kyiv Uzhgorod Zaporozhye'
  },
  Pacific: { CL: 'Easter', EC: 'Galapagos', NZ: 'Auckland Chatham', US: 'Honolulu' },
  US: { US: 'Alaska Aleutian Arizona Central East-Indiana Eastern Hawaii Indiana-Starke Michigan Mountain Pacific' }
};
const BY_ZONE: ReadonlyMap<string, string> = new Map(
  Object.entries(CITIES).flatMap(([area, countries]) => Object.entries(countries).flatMap(([country, cities]) => cities.split(' ').map((city) => [`${area}/${city}`, country] as const)))
);

/** No zone, or one that says only "world time": browsers that hide where they are give this. */
const NOWHERE = /^(?:|utc|uct|gmt[+-]?0?|zulu|universal|greenwich|etc\/.*|factory)$/i;

/** The region in "en-GB" or "zh-Hant-TW". Not that of en-US: half the world's browsers say it, wherever they are. */
const regionOf = (language: string): string | undefined => {
  if (/^en[-_]us\b/i.test(language)) return undefined;
  return language.match(/^[a-z]{2,3}(?:[-_][a-z]{4})?[-_]([a-z]{2})\b/i)?.[1]?.toUpperCase();
};

export const countryHere = ({ timeZone, languages }: { timeZone?: string; languages?: readonly string[] }): string | undefined => {
  const zone = (timeZone ?? '').trim();
  if (!NOWHERE.test(zone)) return BY_ZONE.get(zone) ?? WHOLE.find(([start]) => zone.startsWith(start))?.[1];
  for (const language of languages ?? []) {
    const region = regionOf(language);
    if (region) return region;
  }
  return undefined;
};
