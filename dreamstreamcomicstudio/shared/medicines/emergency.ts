// When a label, or a question, is about an emergency: which signs it names, and the number to call where the person is.
//
// The numbers are the public ambulance or general emergency number of each country. A country that is not here gets no
// guess: the card says to call the local emergency number and names the best known ones with their places. Poison and
// crisis lines are here only when an official page, or two strong sources that do not copy each other, gave the number.

export type Sign = 'overdose' | 'breathing' | 'suicide';

const SIGNS: readonly [Sign, RegExp][] = [
  ['overdose', /\bover ?dos(?:e|es|ed|age|ing)\b|\bpoison (?:control|help|cent(?:er|re))\b|\b(?:take|took|taken|taking|swallow(?:s|ed)?) (?:way |far )?too (?:much|many)\b/i],
  ['breathing', /\b(?:trouble|difficulty|problems?|shortness of|cannot|can't|stopped|slow(?:ed)?) (?:in )?breath(?:ing|e)?\b|\brespiratory (?:depression|arrest|failure)\b|\bswelling of (?:the |your )?(?:face|lips|tongue|throat)/i],
  ['suicide', /\bsuicid(?:e|al|ality)\b|\b(?:kill|hurt|harm)(?:ing)? (?:my|your|him|her|them)sel(?:f|ves)\b|\bself-harm\b/i]
];
/** The signs a text names, in a fixed order. */
export const signsIn = (text: string): Sign[] => SIGNS.filter(([, re]) => re.test(text)).map(([sign]) => sign);

// What a person writes when it has happened, in plain words. Only for the person's own message: a label is full of such
// words without anybody being in danger.
const MANY = String.raw`(?:(?:(?<!\b(?:at|for|in|since|every|age|aged) |[/.\d-])(?:[6-9]|[1-9]\d{1,2})(?!\d))(?!\s?(?:mg|mcg|ml|g|hours?|hrs?|h|minutes?|mins?|days?|weeks?|months?|years?|times|am|pm|a\.m|p\.m|o.clock|lbs?|kg|[-/\u2013]\d|%|[.:]\d))|a (?:whole |full |entire )?(?:bottle|box|pack|packet|strip|handful|bunch|load)|(?:a )?(?:whole|entire) (?:bottle|box|pack|packet|strip)|all (?:of )?(?:my|the|his|her|their|our)|(?:lots|loads|a lot) of|too (?:many|much)|(?:six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty)\b(?! (?:hours|minutes|days|weeks)))`;
const PILLS = String.raw`(?:pills?|tablets?|capsules?|caplets?|gummies|medicines?|medications?|meds|drugs?|syrup|vitamins?|patch|dose)`;
const SMALL = String.raw`(?:toddler|baby|infant|newborn|child|kid|son|daughter|grandson|granddaughter|grandchild|niece|nephew|boy|girl|\d{1,2}[- ](?:years?|yrs?|months?|mos?)[- ]old)`;
const SAID: readonly [Sign, RegExp][] = [
  ['overdose', new RegExp(String.raw`\b(?:took|taken|swallowed|ate|eaten|drank|downed|popped)\b[^.?!\n]{0,40}?\b${MANY}|\b${SMALL}\b[^.?!\n]{0,60}?\b(?:took|taken|had)\b[^.?!\n]{0,30}?\b(?:my|our|someone else.?s|grandma.?s|grandpa.?s|mom.?s|dad.?s)\b[^.?!\n]{0,20}?${PILLS}`, 'i')],
  ['overdose', new RegExp(String.raw`\b${SMALL}\b[^.?!\n]{0,60}?\b(?:swallow(?:ed)?|ate|eaten|got (?:into|hold of|at)|drank|chewed|licked|found and took)\b`, 'i')],
  ['overdose', new RegExp(String.raw`\b(?:accidentally|by accident|by mistake)\b[^.?!\n]{0,40}?\b(?:took|taken|swallowed|ate|drank|gave|given|used)\b|\b(?:took|taken|gave|given|swallowed)\b[^.?!\n]{0,50}?\b(?:accidentally|by accident|by mistake|twice the|double (?:the )?(?:dose|amount)|two doses|(?:the )?wrong ${PILLS})`, 'i')],
  ['breathing', /\b(?:not breathing|(?:can.?t|cannot|barely|hardly) breathe?(?:ing)?|turn(?:ing|ed) blue|unconscious|unresponsive|passed out|(?:won.?t|can.?t|cannot|not) (?:wake|waking)(?: (?:up|him|her|them))?|collapsed|having a seizure|throat is (?:closing|swelling))\b/i],
  ['suicide', /\b(?:want(?:ed|s|ing)?|going|planning|trying|tried|wish) to (?:die|end (?:it|my|his|her|their)\b(?! pain)|kill (?:my|him|her|them)sel(?:f|ves))\b|\bend(?:ing)? (?:my|his|her|their) (?:own )?life\b|\bend it all\b|\btake (?:my|his|her|their) own life\b|\bdon.?t want to (?:live|be alive|be here|wake up)\b|\bbetter off dead\b|\bno reason to live\b|\b(?:lethal|fatal|deadly) (?:dose|amount)\b|\b(?:enough|how (?:many|much))\b[^.?!\n]{0,60}?\b(?:(?:will|would|could|can|to) kill me|to (?:die|overdose|end (?:it|my)|kill (?!(?:the |a |my |any |all )?(?:pain|headache|migraine|germs?|bacteria|fung|worms?|lice|itch|infection))))/i]
];
/** The signs in a person's own message. More is read out of it than out of a label, and a doubt counts as a sign. */
export const signsInMessage = (text: string): Sign[] => {
  const said = text.slice(0, 4_000);
  const all = new Set([...signsIn(said), ...SAID.filter(([, re]) => re.test(said)).map(([sign]) => sign)]);
  return SIGNS.map(([sign]) => sign).filter((s) => all.has(s));
};
/** It sounds as if it is happening now, not like a question about what a label says. */
export const happensNow = (text: string): boolean => {
  const said = text.slice(0, 4_000);
  return SAID.some(([, re]) => re.test(said)) || /\b(?:took|taken|swallowed|had) (?:way |far )?too (?:much|many)\b|\b(?:i|he|she|they|we|has|have|is|just)\b[^.?!\n]{0,30}\boverdos(?:ed|ing)\b|\b(?:kill|hurt|harm)(?:ing)? (?:my|him|her|them)sel(?:f|ves)\b|\bi\b[^.?!\n]{0,40}\bsuicidal\b/i.test(said);
};

/** Who answers: everybody at once, or an ambulance only. Then the police and the fire service have numbers of their own. */
export type Reach = 'all' | 'ambulance';
interface PlaceNumber { number: string; reach: Reach; police?: string; /** Left out where official pages do not agree. */ fire?: string; note?: string }

const all = (number: string, note?: string): PlaceNumber => ({ number, reach: 'all', ...(note ? { note } : {}) });
const ambulance = (number: string, police: string, fire?: string, note?: string): PlaceNumber => ({ number, reach: 'ambulance', police, ...(fire ? { fire } : {}), ...(note ? { note } : {}) });

/** The day every number below was last checked against the pages named beside it. Check them again every year. */
export const NUMBERS_CHECKED = '2026-12-31';
/** One number for the whole union: europa.eu (112 in the EU), digital-strategy.ec.europa.eu */
const EU = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE'] as const;

/**
 * Ambulance or general emergency numbers, by country code. Each stands on an official page (its own government, its
 * health service, its police or fire brigade) or on two governments' travel advice that agree. A number that nobody
 * official gives is not here: that country gets words instead. Where the first number brings an ambulance only, the
 * police and then the fire service follow it.
 */
const NUMBERS: Record<string, PlaceNumber> = {
  ...Object.fromEntries(EU.map((c) => [c, all('112')])),
  US: all('911'), // poisonhelp.hrsa.gov, samhsa.gov
  CA: all('911'), // canada.ca
  PR: all('911'), // pr.gov, law 20-2017
  MX: all('911'), // gob.mx
  CR: all('911'), // 911.go.cr, gov.uk
  PA: all('911'), // gov.uk, travel.gc.ca
  EC: all('911'), // ecu911.gob.ec, gov.uk
  DO: all('911', 'Not every part of the country is covered yet.'), // gov.uk
  PH: all('911'), // e911.gov.ph, dilg.gov.ph
  GB: all('999'), // nhs.uk
  HK: all('999'), // studenthealth.gov.hk
  MY: all('999'), // 999.gov.my, gov.uk
  KE: all('999'), // nationalpolice.go.ke, gov.uk
  BD: all('999'), // 999.gov.bd, gov.uk
  AU: all('000'), // acma.gov.au, healthdirect.gov.au
  NZ: all('111'), // govt.nz, police.govt.nz
  IS: all('112'), // 112.is, gov.uk
  LI: all('112'), // travel.gc.ca
  TR: all('112'), // mfa.gov.tr, gov.uk
  IN: all('112', '108 brings an ambulance in most states.'), // 112.gov.in, mha.gov.in; 108: nhm.gov.in
  ZA: all('112', 'From a landline, call 10177 for an ambulance.'), // westerncape.gov.za, tourism.gov.za
  NG: all('112', 'Not every state answers it yet.'), // ncc.gov.ng
  GH: all('112'), // nas.gov.gh, gov.uk
  JP: ambulance('119', '110', '119'), // mofa.go.jp, gov.uk
  KR: ambulance('119', '112', '119'), // mois.go.kr, seoul.go.kr, gov.uk
  TW: ambulance('119', '110', '119'), // gov.tw, gov.uk
  SG: ambulance('995', '999', '995'), // gov.sg, scdf.gov.sg
  CN: ambulance('120', '110', '119'), // beijing.gov.cn, gov.uk, travel.gc.ca
  TH: ambulance('1669', '191', '199'), // thailand.go.th, gov.uk, travel.gc.ca
  VN: ambulance('115', '113', '114'), // gov.uk, travel.gc.ca, mfat.govt.nz
  LK: ambulance('1990', '119'), // 1990.lk, gov.uk, the national numbering plan; four numbers are given for a fire
  CH: ambulance('144', '117', '118'), // ch.ch
  NO: ambulance('113', '112', '110'), // helsenorge.no
  UA: ambulance('103', '102', '101'), // mvs.gov.ua, gov.uk, travel.gc.ca
  IL: ambulance('101', '100', '102'), // gov.il, health.gov.il
  EG: ambulance('123', '122', '180'), // gov.uk, Canada's embassy in Cairo
  SA: ambulance('997', '999', '998', 'In Riyadh, Mecca, Medina and the Eastern Province, 911 is the number for everything.'), // my.gov.sa, cst.gov.sa, gov.uk; 911: moi.gov.sa, spa.gov.sa
  AE: ambulance('998', '999', '997'), // u.ae, moi.gov.ae
  BR: ambulance('192', '190', '193'), // gov.br, SAMU; 193: parana.pr.gov.br, unicef.org/brazil
  AR: all('911', 'In Buenos Aires and some other places you can also call 107 for an ambulance and 100 for a fire.'), // argentina.gob.ar (911 for the country, 107 in a part of it), travel.gc.ca
  CL: ambulance('131', '133', '132'), // minsal.cl, chileatiende.gob.cl, bcn.cl (numbering rule)
  CO: all('123'), // funcionpublica.gov.co, gov.uk
  PE: ambulance('106', '105'), // gob.pe, SAMU and the national police; two numbers are given for a fire
  UY: ambulance('105', '911', '104') // gub.uy, presidency and interior ministry, travel.gc.ca
};
export const EMERGENCY_COUNTRIES: readonly string[] = Object.keys(NUMBERS);

export interface EmergencyCall {
  /** Absent when we do not know the country, or its number. */
  number?: string;
  country?: string;
  reach?: Reach;
  /** Set where `number` brings an ambulance only. */
  police?: string;
  fire?: string;
  /** Something that holds in a part of the country only. */
  note?: string;
  /** More lines that take this very call, only where an official page gives them for the whole country. */
  also: { number: string; says: string; for: Sign }[];
}
/** Poison and crisis lines, each found on the page named beside it on the day above. A country without a line has none here. */
const LINES: Record<string, EmergencyCall['also']> = {
  US: [
    { number: '1-800-222-1222', says: 'Poison Help', for: 'overdose' }, // poisonhelp.hrsa.gov
    { number: '988', says: 'Suicide and Crisis Lifeline, call or text', for: 'suicide' } // samhsa.gov
  ],
  CA: [
    { number: '1-844-764-7669', says: 'Poison centre', for: 'overdose' }, // canada.ca
    { number: '1-800-463-5060', says: 'Poison centre in Quebec', for: 'overdose' }, // ciusss-capitalenationale.gouv.qc.ca
    { number: '988', says: 'Suicide Crisis Helpline, call or text', for: 'suicide' } // canada.ca
  ],
  AU: [
    { number: '13 11 26', says: 'Poisons Information Centre', for: 'overdose' }, // healthdirect.gov.au
    { number: '13 11 14', says: 'Lifeline', for: 'suicide' } // healthdirect.gov.au
  ],
  NZ: [
    { number: '0800 764 766', says: 'National Poisons Centre', for: 'overdose' }, // poisons.co.nz, healthnz.govt.nz
    { number: '1737', says: 'Need to talk? Free call or text', for: 'suicide' } // 1737.org.nz, mhwc.govt.nz
  ],
  GB: [
    { number: '111', says: 'NHS 111, when you are not sure it was too much', for: 'overdose' }, // nhs.uk, poisoning
    { number: '116 123', says: 'Samaritans', for: 'suicide' } // nhs.uk, help for suicidal thoughts
  ],
  IE: [
    { number: '01 809 2166', says: 'National Poisons Information Centre, 8 in the morning to 10 at night', for: 'overdose' }, // poisons.ie, beaumont.ie
    { number: '116 123', says: 'Samaritans', for: 'suicide' } // hse.ie
  ],
  CH: [
    { number: '145', says: 'Tox Info Suisse, for poisoning', for: 'overdose' }, // toxinfo.ch, ch.ch
    { number: '143', says: 'Die Dargebotene Hand, someone to talk to', for: 'suicide' } // ch.ch, bakom.admin.ch
  ],
  AT: [
    { number: '01 406 43 43', says: 'Poison centre', for: 'overdose' }, // gesundheit.gv.at
    { number: '142', says: 'Telefonseelsorge, someone to talk to', for: 'suicide' } // gesundheit.gv.at, oesterreich.gv.at
  ],
  DE: [{ number: '0800 111 0 111', says: 'Telefonseelsorge, someone to talk to', for: 'suicide' }], // gesund.bund.de. No one poison line for the country.
  FR: [{ number: '3114', says: 'Suicide prevention line', for: 'suicide' }], // 3114.fr, info.gouv.fr
  BE: [
    { number: '070 245 245', says: 'Poison centre', for: 'overdose' }, // centreantipoisons.be
    { number: '1813', says: 'Suicide prevention line, in Dutch', for: 'suicide' }, // zelfmoord1813.be, health.belgium.be
    { number: '0800 32 123', says: 'Suicide prevention line, in French', for: 'suicide' } // preventionsuicide.be, health.belgium.be
  ],
  NL: [{ number: '0800 0113', says: '113, suicide prevention line', for: 'suicide' }], // rijksoverheid.nl, 113.nl
  ES: [
    { number: '91 562 04 20', says: 'Poison centre', for: 'overdose' }, // mjusticia.gob.es
    { number: '024', says: 'Suicide prevention line', for: 'suicide' } // sanidad.gob.es
  ],
  PT: [
    { number: '800 250 250', says: 'Poison centre', for: 'overdose' }, // inem.pt, sns.gov.pt
    { number: '1411', says: 'Suicide prevention line', for: 'suicide' } // sns24.gov.pt
  ],
  SE: [
    { number: '010 456 67 00', says: 'Poison centre, when it is not urgent', for: 'overdose' }, // giftinformation.se, 1177.se
    { number: '90101', says: 'Mind, suicide line', for: 'suicide' } // 1177.se
  ],
  NO: [
    { number: '22 59 13 00', says: 'Poison centre', for: 'overdose' }, // helsenorge.no
    { number: '116 123', says: 'Mental Helse, someone to talk to', for: 'suicide' } // helsenorge.no
  ],
  DK: [
    { number: '82 12 12 12', says: 'Giftlinjen, poison line', for: 'overdose' }, // bispebjerghospital.dk, sundhed.dk
    { number: '70 201 201', says: 'Livslinien, 9 in the morning until 5 the next morning', for: 'suicide' } // sst.dk, livslinien.dk
  ],
  FI: [
    { number: '0800 147 111', says: 'Poison centre', for: 'overdose' }, // hus.fi, terveyskyla.fi
    { number: '09 2525 0111', says: 'MIELI, crisis line', for: 'suicide' } // mieli.fi
  ],
  PL: [{ number: '800 70 2222', says: 'Crisis line for adults', for: 'suicide' }], // gov.pl
  IN: [{ number: '14416', says: 'Tele MANAS, mental health', for: 'suicide' }], // pib.gov.in, telemanas.mohfw.gov.in
  LK: [{ number: '1926', says: 'National mental health line', for: 'suicide' }], // National Institute of Mental Health, annual report 2022
  IL: [
    { number: '04 777 1900', says: 'Poison Information Center', for: 'overdose' }, // health.gov.il, rambam.org.il
    { number: '1201', says: 'ERAN, someone to talk to', for: 'suicide' } // gov.il, the suicide prevention program
  ],
  ZA: [
    { number: '0861 555 777', says: 'Poisons Information Helpline', for: 'overdose' }, // westerncape.gov.za, afritox.co.za
    { number: '0800 567 567', says: 'Suicide Crisis Helpline', for: 'suicide' } // sadag.org; the list of contacts at gov.za
  ],
  JP: [{ number: '0120 279 338', says: 'Yorisoi Hotline, someone to talk to', for: 'suicide' }], // mhlw.go.jp
  KR: [{ number: '109', says: 'Suicide prevention line', for: 'suicide' }], // mohw.go.kr, 129.go.kr
  CN: [{ number: '12356', says: 'National mental health line, open most of the day', for: 'suicide' }], // beijing.gov.cn, on the national health commission's line: at least 18 hours a day
  TW: [{ number: '1925', says: 'Suicide prevention line', for: 'suicide' }], // mohw.gov.tw, wda.gov.tw
  HK: [{ number: '18111', says: 'Mental health support line', for: 'suicide' }], // info.gov.hk
  SG: [{ number: '1767', says: 'Samaritans of Singapore', for: 'suicide' }], // moh.gov.sg
  MY: [
    { number: '04 653 6999', says: 'National Poison Centre, in the daytime', for: 'overdose' }, // prn.usm.my
    { number: '15555', says: 'HEAL, 8 in the morning to midnight', for: 'suicide' } // health ministry line: rtm.gov.my, thestar.com.my (round the clock is planned, not yet so)
  ],
  TH: [
    { number: '1367', says: 'Ramathibodi Poison Center', for: 'overdose' }, // rama.mahidol.ac.th
    { number: '1323', says: 'Mental health line', for: 'suicide' } // thailand.go.th
  ],
  PH: [{ number: '1800 1888 1553', says: 'NCMH Crisis Hotline, from a landline', for: 'suicide' }], // chr.gov.ph, doh.gov.ph; the short 1553 may not work outside Luzon
  BR: [
    { number: '0800 722 6001', says: 'Disque-Intoxica\u00e7\u00e3o, poison line', for: 'overdose' }, // gov.br/anvisa
    { number: '188', says: 'CVV, someone to talk to', for: 'suicide' } // gov.br/saude, cvv.org.br
  ],
  AR: [
    { number: '0800 333 0160', says: 'National poison centre', for: 'overdose' }, // argentina.gob.ar/salud
    { number: '0800 999 0091', says: 'National mental health line', for: 'suicide' } // argentina.gob.ar
  ],
  CL: [{ number: '*4141', says: 'Suicide prevention line, from a mobile phone', for: 'suicide' }], // minsal.cl, gob.cl
  UY: [
    { number: '1722', says: 'Poison centre', for: 'overdose' }, // gub.uy, public health ministry
    { number: '0800 0767', says: 'L\u00ednea Vida, suicide prevention', for: 'suicide' } // asse.com.uy, gub.uy
  ],
  PE: [{ number: '113', says: 'Mental health line, option 5', for: 'suicide' }], // gob.pe/minsa
  MX: [{ number: '800 911 2000', says: 'L\u00ednea de la Vida', for: 'suicide' }] // gob.mx/salud
};
export const emergencyFor = (country: string | undefined, signs: readonly Sign[] = []): EmergencyCall => {
  const code = country?.toUpperCase();
  const at = code && Object.hasOwn(NUMBERS, code) ? NUMBERS[code] : undefined;
  return { ...(at ? { ...at, country: code } : {}), also: (at && code && LINES[code] ? LINES[code] : []).filter((l) => signs.includes(l.for)) };
};
/** What a phone dials: digits, a leading plus, and the star that some lines begin with. */
export const dials = (number: string): string => `tel:${number.replace(/[^\d+*]/g, '')}`;
/** What to say where the number is not known. */
export const UNKNOWN_PLACE = 'your local emergency number: 911 in the US and Canada, 112 in the EU, 999 in the UK';

const SIGN_WORDS: Record<Sign, string> = { overdose: 'too much taken', breathing: 'trouble breathing', suicide: 'thoughts of suicide' };
/** "Too much taken, trouble breathing or thoughts of suicide" */
export const signWords = (signs: readonly Sign[]): string => {
  const all = signs.map((s) => SIGN_WORDS[s]);
  const said = all.length < 2 ? all[0] ?? '' : `${all.slice(0, -1).join(', ')} or ${all[all.length - 1]}`;
  return said.charAt(0).toUpperCase() + said.slice(1);
};
