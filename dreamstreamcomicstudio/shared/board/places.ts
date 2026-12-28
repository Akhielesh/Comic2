// Which money a place uses, for the one question a trip board asks: does this trip need an exchange rate? A place that is
// not here has no answer, and the board then offers nothing rather than guessing.

/** ISO 3166 region to ISO 4217 currency, with the plain name of the money. */
const REGION_CURRENCY: Record<string, string> = {
  US: 'USD', GB: 'GBP', JP: 'JPY', IN: 'INR', CA: 'CAD', AU: 'AUD', NZ: 'NZD', CH: 'CHF', SE: 'SEK', NO: 'NOK', DK: 'DKK', IS: 'ISK',
  CN: 'CNY', HK: 'HKD', SG: 'SGD', KR: 'KRW', TH: 'THB', MY: 'MYR', ID: 'IDR', PH: 'PHP', MX: 'MXN', BR: 'BRL', ZA: 'ZAR', TR: 'TRY',
  PL: 'PLN', CZ: 'CZK', HU: 'HUF', RO: 'RON', IL: 'ILS',
  AT: 'EUR', BE: 'EUR', CY: 'EUR', DE: 'EUR', EE: 'EUR', ES: 'EUR', FI: 'EUR', FR: 'EUR', GR: 'EUR', HR: 'EUR', IE: 'EUR', IT: 'EUR', LT: 'EUR',
  LU: 'EUR', LV: 'EUR', MT: 'EUR', NL: 'EUR', PT: 'EUR', SI: 'EUR', SK: 'EUR'
};

/** Singular, for "the yen is weaker". */
const CURRENCY_NAME: Record<string, string> = {
  USD: 'the dollar', GBP: 'the pound', EUR: 'the euro', JPY: 'the yen', INR: 'the rupee', CAD: 'the Canadian dollar', AUD: 'the Australian dollar',
  NZD: 'the New Zealand dollar', CHF: 'the Swiss franc', SEK: 'the Swedish krona', NOK: 'the Norwegian krone', DKK: 'the Danish krone', ISK: 'the Icelandic krona',
  CNY: 'the yuan', HKD: 'the Hong Kong dollar', SGD: 'the Singapore dollar', KRW: 'the won', THB: 'the baht', MYR: 'the ringgit', IDR: 'the rupiah',
  PHP: 'the Philippine peso', MXN: 'the Mexican peso', BRL: 'the real', ZAR: 'the rand', TRY: 'the lira', PLN: 'the zloty', CZK: 'the koruna',
  HUF: 'the forint', RON: 'the leu', ILS: 'the shekel'
};

export const currencyName = (code: string): string => CURRENCY_NAME[code.toUpperCase()] ?? code.toUpperCase();
export const currencyOfRegion = (region: string | undefined | null): string | null => (region ? REGION_CURRENCY[region.toUpperCase()] ?? null : null);

const PLACES: Record<string, string> = {
  // Countries, as they are written after a city or alone.
  'united states': 'US', usa: 'US', 'united kingdom': 'GB', uk: 'GB', england: 'GB', scotland: 'GB', wales: 'GB', japan: 'JP', india: 'IN', canada: 'CA', australia: 'AU',
  'new zealand': 'NZ', switzerland: 'CH', sweden: 'SE', norway: 'NO', denmark: 'DK', iceland: 'IS', china: 'CN', 'hong kong': 'HK', singapore: 'SG', 'south korea': 'KR',
  korea: 'KR', thailand: 'TH', malaysia: 'MY', indonesia: 'ID', philippines: 'PH', mexico: 'MX', brazil: 'BR', 'south africa': 'ZA', turkey: 'TR', türkiye: 'TR', poland: 'PL',
  czechia: 'CZ', 'czech republic': 'CZ', hungary: 'HU', romania: 'RO', israel: 'IL', austria: 'AT', belgium: 'BE', cyprus: 'CY', germany: 'DE', estonia: 'EE', spain: 'ES',
  finland: 'FI', france: 'FR', greece: 'GR', croatia: 'HR', ireland: 'IE', italy: 'IT', lithuania: 'LT', luxembourg: 'LU', latvia: 'LV', malta: 'MT', netherlands: 'NL',
  portugal: 'PT', slovenia: 'SI', slovakia: 'SK',
  // Cities people travel to, for a board that names only the city.
  tokyo: 'JP', kyoto: 'JP', osaka: 'JP', sapporo: 'JP', fukuoka: 'JP', hiroshima: 'JP', okinawa: 'JP', london: 'GB', edinburgh: 'GB', manchester: 'GB', glasgow: 'GB', bath: 'GB', oxford: 'GB',
  paris: 'FR', nice: 'FR', lyon: 'FR', marseille: 'FR', bordeaux: 'FR', lisbon: 'PT', porto: 'PT', madeira: 'PT', faro: 'PT', madrid: 'ES', barcelona: 'ES', seville: 'ES', valencia: 'ES',
  malaga: 'ES', bilbao: 'ES', mallorca: 'ES', rome: 'IT', milan: 'IT', florence: 'IT', venice: 'IT', naples: 'IT', bologna: 'IT', sicily: 'IT', berlin: 'DE', munich: 'DE', hamburg: 'DE',
  cologne: 'DE', frankfurt: 'DE', vienna: 'AT', salzburg: 'AT', amsterdam: 'NL', rotterdam: 'NL', brussels: 'BE', bruges: 'BE', dublin: 'IE', galway: 'IE', athens: 'GR', santorini: 'GR', crete: 'GR',
  helsinki: 'FI', tallinn: 'EE', riga: 'LV', vilnius: 'LT', dubrovnik: 'HR', split: 'HR', zagreb: 'HR', ljubljana: 'SI', valletta: 'MT', zurich: 'CH', zürich: 'CH', geneva: 'CH', basel: 'CH', lucerne: 'CH',
  stockholm: 'SE', gothenburg: 'SE', oslo: 'NO', bergen: 'NO', copenhagen: 'DK', reykjavik: 'IS', prague: 'CZ', budapest: 'HU', warsaw: 'PL', krakow: 'PL', kraków: 'PL', bucharest: 'RO', istanbul: 'TR',
  cappadocia: 'TR', antalya: 'TR', 'tel aviv': 'IL', jerusalem: 'IL', 'cape town': 'ZA', johannesburg: 'ZA', seoul: 'KR', busan: 'KR', beijing: 'CN', shanghai: 'CN', shenzhen: 'CN', bangkok: 'TH',
  phuket: 'TH', 'chiang mai': 'TH', 'kuala lumpur': 'MY', penang: 'MY', bali: 'ID', jakarta: 'ID', ubud: 'ID', manila: 'PH', cebu: 'PH', delhi: 'IN', 'new delhi': 'IN', mumbai: 'IN', bangalore: 'IN',
  bengaluru: 'IN', goa: 'IN', jaipur: 'IN', chennai: 'IN', hyderabad: 'IN', kolkata: 'IN', sydney: 'AU', melbourne: 'AU', brisbane: 'AU', perth: 'AU', auckland: 'NZ', queenstown: 'NZ', wellington: 'NZ',
  toronto: 'CA', vancouver: 'CA', montreal: 'CA', quebec: 'CA', calgary: 'CA', banff: 'CA', 'mexico city': 'MX', cancun: 'MX', oaxaca: 'MX', tulum: 'MX', 'rio de janeiro': 'BR', 'são paulo': 'BR',
  'sao paulo': 'BR', 'new york': 'US', 'san francisco': 'US', 'los angeles': 'US', chicago: 'US', boston: 'US', seattle: 'US', miami: 'US', austin: 'US', denver: 'US', 'las vegas': 'US', honolulu: 'US',
  hawaii: 'US', 'new orleans': 'US', 'washington dc': 'US', portland: 'US', nashville: 'US', 'san diego': 'US', philadelphia: 'US'
};

const clean = (s: string) => s.toLowerCase().replace(/[.]/g, '').replace(/\s+/g, ' ').trim();

/** The region of "Tokyo", "Kyoto, Japan" or "Portugal"; null when it is not one we know. */
export const regionOfPlace = (place: string | undefined | null): string | null => {
  if (!place) return null;
  const parts = clean(place).split(',').map((p) => p.trim()).filter(Boolean);
  // The country, written last, settles a city name two countries share.
  for (const p of [...parts].reverse()) if (PLACES[p]) return PLACES[p];
  return null;
};

export const currencyOfPlace = (place: string | undefined | null): string | null => currencyOfRegion(regionOfPlace(place));

/** "Kyoto, Japan" is Kyoto to the person reading about it. */
export const cityOf = (place: string): string => place.split(',')[0].trim();
export const samePlace = (a: string | undefined | null, b: string | undefined | null): boolean => !!a && !!b && clean(cityOf(a)) === clean(cityOf(b));

/** A place named in short text ("Tokyo trip", "Week in Lisbon"), as it is written there. */
export const placeInText = (text: string): string | null => {
  const lower = ` ${clean(text).replace(/[^\p{L}\s]/gu, ' ').replace(/\s+/g, ' ')} `;
  const known = Object.keys(PLACES).filter((p) => p.length > 3 && lower.includes(` ${p} `)).sort((a, b) => b.length - a.length)[0];
  if (!known) return null;
  return known.replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase());
};
