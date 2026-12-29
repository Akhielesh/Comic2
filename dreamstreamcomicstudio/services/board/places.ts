// Which currency a city or country uses, so a board that moves from Lisbon to Tokyo can move its exchange
// rate too. Only places people commonly plan around; an unknown place gives null and the rate is left alone.
const BY_CURRENCY: Record<string, string> = {
  EUR: 'portugal lisbon porto faro spain madrid barcelona seville valencia malaga bilbao granada france paris nice lyon marseille bordeaux italy rome milan venice florence naples bologna turin sicily germany berlin munich hamburg cologne frankfurt netherlands amsterdam rotterdam belgium brussels bruges ghent austria vienna salzburg ireland dublin galway cork greece athens santorini crete mykonos finland helsinki croatia zagreb split dubrovnik slovenia ljubljana slovakia bratislava estonia tallinn latvia riga lithuania vilnius malta valletta cyprus luxembourg montenegro',
  GBP: 'uk,united kingdom,england,scotland,wales,london,manchester,edinburgh,glasgow,bristol,oxford,cambridge,liverpool,bath,york,cardiff,belfast',
  USD: 'usa,united states,new york,nyc,los angeles,san francisco,chicago,boston,seattle,miami,austin,washington,washington dc,las vegas,san diego,new orleans,denver,portland,nashville,honolulu,hawaii,philadelphia,atlanta,dallas,houston,orlando,puerto rico,ecuador,quito',
  JPY: 'japan tokyo osaka kyoto hokkaido sapporo fukuoka nara hiroshima okinawa nagoya yokohama',
  INR: 'india,delhi,new delhi,mumbai,bangalore,bengaluru,chennai,hyderabad,kolkata,goa,jaipur,kerala,kochi,udaipur,agra,pune',
  CAD: 'canada toronto vancouver montreal quebec ottawa calgary banff whistler halifax',
  AUD: 'australia,sydney,melbourne,brisbane,perth,adelaide,cairns,gold coast,tasmania,hobart',
  NZD: 'new zealand,auckland,wellington,queenstown,christchurch',
  CHF: 'switzerland zurich geneva basel bern lucerne zermatt interlaken',
  CNY: 'china beijing shanghai shenzhen guangzhou chengdu xian hangzhou',
  HKD: 'hong kong',
  SGD: 'singapore',
  KRW: 'south korea,korea,seoul,busan,jeju',
  THB: 'thailand,bangkok,phuket,chiang mai,krabi,koh samui',
  IDR: 'indonesia bali jakarta ubud lombok',
  MYR: 'malaysia,kuala lumpur,penang,langkawi',
  PHP: 'philippines manila cebu palawan boracay',
  TWD: 'taiwan taipei',
  AED: 'uae,united arab emirates,dubai,abu dhabi',
  SAR: 'saudi arabia,riyadh,jeddah',
  ILS: 'israel,tel aviv,jerusalem',
  TRY: 'turkey turkiye istanbul cappadocia antalya izmir ankara bodrum',
  MXN: 'mexico,mexico city,cancun,tulum,oaxaca,guadalajara,puerto vallarta,playa del carmen',
  BRL: 'brazil,rio,rio de janeiro,sao paulo,salvador,florianopolis',
  ZAR: 'south africa,cape town,johannesburg,durban,kruger',
  SEK: 'sweden stockholm gothenburg malmo',
  NOK: 'norway oslo bergen tromso stavanger lofoten',
  DKK: 'denmark copenhagen aarhus',
  PLN: 'poland warsaw krakow gdansk wroclaw',
  CZK: 'czechia,czech republic,prague,brno',
  HUF: 'hungary budapest'
};

const CURRENCY_OF: Record<string, string> = Object.fromEntries(
  Object.entries(BY_CURRENCY).flatMap(([code, names]) => names.split(names.includes(',') ? ',' : ' ').map((n) => [n.trim(), code]))
);
CURRENCY_OF['hong kong'] = 'HKD';

const key = (place: string) =>
  place
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z, ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** "Lisbon" or "Lisbon, Portugal": EUR. Null when the place is not known. */
export const currencyOfPlace = (place: string): string | null => {
  const k = key(place);
  if (!k) return null;
  const parts = k.split(',').map((p) => p.trim()).filter(Boolean);
  return CURRENCY_OF[k] ?? parts.map((p) => CURRENCY_OF[p]).find(Boolean) ?? null;
};

export const isKnownPlace = (place: string): boolean => currencyOfPlace(place) !== null;
