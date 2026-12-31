// Is a message about a trip, in whatever language it is written, mixed languages and typing slips included?
//
// tripTurn.ts reads English closely. This reads the rest in two steps. `saysTrip` is the plain case: a word for a
// journey, a ticket or a bed together with a wish, a place or a time; such a turn gets the planner, its guidance and
// the stronger model. `mayBeTrip` is the wider net: the message names a place, some days or one word of travel, or is
// written in a language this file has no words for. Then the planner is only laid on the table and the model decides.
//
// The words are folded (languages.ts) before they are compared: no accents, one letter for each Arabic variant.
// A star stands for any ending. Country and month names are not listed here: they come from Intl.

import { findCity } from '../../lib/geo/cities.js';
import { fold, namesACountry, namesATime } from './languages.js';

const LETTER = '[\\p{L}\\p{M}]';
/** Written without spaces between words: these are looked for anywhere. */
const NO_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u;
/**
 * "a|b*|c d" as one pattern over folded text; [ab] and ? mean what they do in a pattern. Arabic words may carry "and",
 * "to", "in" and "the" in front.
 */
const anyOf = (...lists: string[]): RegExp => {
  const open: string[] = [];
  const whole: string[] = [];
  const arabic: string[] = [];
  for (const raw of lists.join('|').split('|')) {
    const word = fold(raw).trim();
    if (!word) continue;
    const pattern = word.replace(/[.+^$]/g, '\\$&').replace(/\s+/g, '\\s+').replace(/\*/g, `${LETTER}*`);
    (NO_SPACES.test(word) ? open : /\p{Script=Arabic}/u.test(word) ? arabic : whole).push(pattern);
  }
  const parts = [
    whole.length ? `(?<!${LETTER})(?:${whole.join('|')})(?!${LETTER})` : '',
    arabic.length ? `(?<!${LETTER})(?:و|ف)?(?:بال|لل|ال|ل|ب)?(?:${arabic.join('|')})(?!${LETTER})` : '',
    open.join('|')
  ].filter(Boolean);
  return new RegExp(parts.join('|'), 'u');
};

/** A journey for its own sake. */
const JOURNEY = anyOf(
  // Where to, in so many words, and nights away as they are counted in Japan and Korea.
  'adonde ir|a donde ir|donde viajar|onde viajar|ou partir|wohin|wo hinfahren|dove andare|nereye gid*|куда поехать|куда слетать|куда съездить|куда полететь|ke mana|kemana|kahan ghumne|कहाँ जाएं|कहां जाएं|وين اسافر|وين نروح|どこに行|どこへ行|旅先|去哪|어디로 갈|어디 갈|[0-9]泊|[0-9]박',
  'viajecito*|viajazo*|escapadita*|viagenzinha|jalan2|traveling|reischen',
  'trip|trips|roadtrip|road trip|itinerary|vacation|vacations|honeymoon|getaway|city trip|city break|backpacking|interrail',
  // Spanish, French, German
  'viaje|viajes|viage|viages|viajar|viajamos|viajando|vacaciones|itinerario*|escapada*|luna de miel|excursion*|mochilear|mochilero*|turistear|ruta en coche',
  'voyage|voyages|voyager|vacances|itineraire*|sejour*|escapade*|lune de miel|week-end a|week-end en|week end a|road-trip',
  'reise|reisen|rundreise*|urlaub*|ferienreise*|stadtetrip*|stadtereise*|kurztrip*|wochenendtrip*|flitterwochen|hochzeitsreise*|reiseplan*|reiseroute*|reiseziel*|tagesausflug*|weltreise*',
  // Portuguese, Italian, Dutch
  'viagem|viagens|viajem|viajar|viajando|roteiro*|passeio|passeios|lua de mel|mochilao|ferias',
  'viaggio|viaggi|viaggiare|vacanza|vacanze|gita|gite|luna di miele|viaggetto',
  'vakantie*|stedentrip*|rondreis*|huwelijksreis*|reisschema|reisplan|reis naar|op reis',
  // Turkish, Russian, Ukrainian, Polish, Indonesian and Malay
  'gezi*|seyahat*|tatil*|balayi*|yolculuk*|turu|kacamak',
  'поездк*|путешеств*|отпуск*|каникул*|маршрут*|медовый месяц|медового месяца|тур в|тур по|съездить|слетать|подорож*|відпустк*',
  'podroz*|wakacj*|wycieczk*|urlop*|zwiedz*',
  'liburan*|perjalanan|berlibur|jalan-jalan|jalan jalan|wisata|bulan madu|bercuti|percutian|melancong|honeymoon ke',
  // Hindi in its own letters and in Latin ones, Arabic, Persian
  'यात्रा|ट्रिप|घूमने|घूमना|घुमने|सैर|हनीमून|सफर|छुट्टी|छुट्टियां|छुट्टियाँ|छुट्टियों|ghumne|ghoomne|ghumna|ghumane|yatra|chutti|chuttiyan|chhuttiyan|chhutti|safar',
  'رحلة|رحلات|رحلتي|رحلتنا|سفر|سفرة|اسافر|نسافر|مسافر|يسافر|اجازة|اجازتي|عطلة|عطلتي|شهر العسل|سياحة|سياحي|سياحية|تعطيلات',
  // Japanese, Chinese, Korean, Thai, Vietnamese
  '旅行|旅程|新婚旅|ハネムーン|一人旅|家族旅|女子旅|旅プラン|日帰り|弾丸|バックパッ',
  '旅游|旅遊|行程|自由行|蜜月|自驾|自駕|度假|跟团|跟團|日游|日遊|出游|出遊|游玩|遊玩|玩几天|玩幾天',
  '여행|관광|휴가|신혼여행|배낭|호캉스|나들이',
  'เที่ยว|ทริป|ฮันนีมูน|du lich|chuyen di|ky nghi|lich trinh|trang mat'
);

/** Getting there, sleeping there, seeing it. Also used for much else, so a place must stand beside it. */
const TICKET = anyOf(
  'rent a car|car rental|alquiler de coche*|alquilar un coche|alquilar coche|location de voiture|louer une voiture|autonoleggio|noleggio auto|aluguel de carro|alugar carro|arac kirala*|araba kirala*|прокат авто|аренд* авто|арендовать машину|rental mobil|sewa mobil|レンタカー|租车|租車|렌터카|렌트카|تاجير سيارة',
  'que llevo|que llevar|que empacar|que ropa|qu\'emporter|quoi emporter|was einpacken|was packen|cosa portare|o que levar|ne giymeli|что взять|что надеть|何を着|服装|带什么|帶什麼|穿什么|穿什麼|뭐 입|옷차림',
  'visado*|visto|visum|einreise|viza|визу|виза|визы|visa*|vize*|وفيزا|査証',
  'vale la pena|vale a pena|vaut le coup|vaut la peine|lohnt sich|lohnt es sich|ne vale la pena|стоит ли|deger mi|worth visiting|何月が|いつがいい|ベストシーズン|几月|幾月|什么时候去|什麼時候去|언제 가|몇 월',
  'flight|flights|hotel|hotels|hostel*|airbnb*|resort*|visa|sightseeing',
  'vuelo|vuelos|vuelta|hoteles|hostal*|alojamiento*|hospedaje|billete|billetes|boleto|boletos|pasaje|pasajes|tren|trenes|aeropuerto|autobus|autobuses|donde dormir|donde alojar*|donde quedar*|que ver|que hacer|que visitar|donde comer|mejor epoca|mejor momento|lugares para visitar',
  'vol|vols|auberge*|hebergement*|logement*|billet|billets|train|trains|aeroport|avion|ou dormir|ou loger|que voir|quoi voir|que faire|quoi faire|que visiter|ou manger|meilleure periode|meilleur moment',
  'flug|fluge|flugen|unterkunft*|ferienwohnung*|zugticket*|bahnticket*|zug|flughafen|sehenswurdigkeit*|reisezeit|ubernacht*|was kann man|was sollte man|fahre|mietwagen',
  'voo|voos|hoteis|pousada*|hospedagem|hospedar|passagem|passagens|trem|comboio|aeroporto|onde ficar|o que fazer|o que ver|o que visitar|onde comer|melhor epoca',
  'volo|voli|albergo|alberghi|alloggio|alloggi|ostello|ostelli|biglietto|biglietti|treno|treni|traghetto|dove dormire|dove alloggiare|dove mangiare|cosa vedere|cosa fare|cosa visitare|periodo migliore|quando andare',
  'vlucht|vluchten|overnacht*|vliegticket*|treinticket*|bezienswaardig*',
  'ucus*|ucak bilet*|bilet*|otel*|konaklama*|konakla*|pansiyon*|gezilecek|nerede kal*|nerede ye*|neler yap*|ne yapilir|havaalan*|havaliman*|feribot*',
  'авиабилет*|билет*|рейс|рейсы|рейсов|перелет*|отель*|отели*|отел*|гостиниц*|хостел*|жилье|поезд|поезда|поездом|поездов|аэропорт*|что посмотреть|куда сходить|что делать в|где остановиться|где поесть|достопримечательн*',
  'nocleg*|loty|lotow|lot do|bilet*|co zobaczyc',
  'tiket*|penerbangan|pesawat|penginapan|menginap|kereta|bandara|tempat wisata|tempat makan|tempat nginap',
  'फ्लाइट*|उड़ान*|होटल*|टिकट*|ठहरने|रुकने|ट्रेन|हवाई अड्डा|हवाई अड्डे|एयरपोर्ट|घूमने की जगह*|वीजा|वीज़ा|hotels|ticket|tickets|rukne|ghumne ki jagah',
  'طيران|طيارة|طائرة|فندق|فنادق|تذكرة|تذاكر|حجز|قطار|مطار|تاشيرة|فيزا|اماكن|پرواز|هتل|بلیط',
  '航空券|飛行機|フライト|ホテル|旅館|宿泊|宿|民泊|温泉|新幹線|空港|見どころ|スポット|観光|ツアー|ビザ|特急',
  '机票|機票|航班|酒店|飯店|饭店|民宿|宾馆|賓館|旅馆|旅館|火车|火車|高铁|高鐵|机场|機場|景点|景點|签证|簽證|住哪|玩什么|玩什麼|好玩',
  '항공권|비행기|호텔|숙소|펜션|게스트하우스|기차|ktx|공항|맛집|가볼만한|가볼 만한|볼거리|비자|티켓',
  'ตั๋ว|โรงแรม|ที่พัก|ve may bay|khach san|chuyen bay|ma xe'
);

/** Wanting it, asking for it, asking for it cheap. */
const WISH = anyOf(
  // Where, and what it costs.
  'cuanto cuesta*|cuanto sale|presupuesto|combien coute*|combien ca coute|quel budget|was kostet|wie viel kostet|quanto custa*|quanto costa*|quanto viene|orcamento|ne kadar|kac para|сколько стоит|бюджет*|цены|berapa biaya|berapa harga|anggaran|कितना खर्च|कितने का|kitna kharcha|كم تكلفة|كم سعر|بكم|いくら|予算|費用|多少钱|多少錢|预算|預算|费用|費用|얼마|예산|비용',
  'donde|wo|dove|onde|nerede|nereye|куда|где|di mana|dimana|कहाँ|कहां|kahan|اين|وين|どこ|哪里|哪裡|哪儿|哪兒|어디',
  'plan|planning|plans|planing|want|need|help|book|cheap|cheapest|best|find|suggest|ideas',
  'planea*|planific*|organiza*|quiero|queremos|queria|quisiera|quisieramos|ayuda*|necesito|necesitamos|busca*|busco|buscamos|encuentra*|reserva*|barato*|barata*|economic*|mejores|mejor|hazme|haz|arma|armame|armar|recomiend*|recomendac*|ideas|propon*|me gustaria|nos gustaria',
  'planifi*|organis*|prevoi*|prepare*|veux|voulons|voudrai*|voudrions|aimerai*|aimerions|aide|aidez|aider|cherch*|reserv*|pas cher|pas chers|pas chere|trouve*|propose*|recommand*|besoin|idees|conseil*|envie de|fais-moi|fais moi',
  'plane|planen|plant|planst|organisier*|mochte*|will|wollen|suche*|suchen|finde|finden|buche|buchen|gunstig*|billig*|brauche*|hilf|helfen|empfiehl*|empfehl*|vorschlag*|vorschlage|erstelle*|mach mir',
  'planej*|planeia*|planear|organize|organizar|quero|queremos|queria|gostaria|gostariamos|ajud*|procuro|procur*|encontr*|barat*|precis*|monte|montar|monta|sugir*|sugest*|recomend*|me ajuda',
  'pianific*|organizza*|voglio|vorrei|vogliamo|vorremmo|aiutami|aiutaci|aiuto|cerco|cerca|cerchiamo|trova*|trovami|prenot*|consigli*|suggeri*|creami|preparami',
  'planla*|plani|planini|planlar*|istiyor*|isteri*|yardim*|ucuz*|bulur*|bul|bana bul|oner*|ariyor*|hazirla*|lazim|rezervasyon*|gitmek ist*|yapar misin',
  'план*|спланир*|организ*|хочу|хотим|хочется|хотел*|помог*|найд*|подбер*|дешев*|недорог*|составь*|посовет*|забронир*|нужен|нужн*|ищу|ищем|собираемся|собираюсь|допомож*',
  'zaplanuj*|zaplanowac|chce|chcemy|szukam|tani*|pomoz|pomocy',
  'rencana*|merencanakan|buatkan|buatin|bikinin|bikin|mau|ingin|pengen|pengin|pingin|bantu*|cari|cariin|carikan|murah*|rekomendasi*|susunkan|pesan|tolong|rancang*|nak pergi',
  'प्लान|योजना|चाहता|चाहती|चाहते|चाहिए|मदद|बनाओ|बनाइए|बनाना|बनाएं|बना दो|सस्ता|सस्ती|सस्ते|ढूंढ*|ढूँढ*|बुक|सुझा*|बताओ|बताइए|बताएं|banao|bana do|banado|bana de|banana hai|chahiye|chahta|chahti|chahte|karna hai|sasta|saste|sasti|dhundo|dhund do|batao|bta do|btao',
  'خطط|خططي|خطة|تخطيط|برنامج|اريد|نريد|ابغي|ابغا|ابي|عايز|عاوز|عايزين|بدي|بدنا|حابب|ساعدني|ساعدوني|مساعدة|احجز|ابحث|ارخص|رخيص|رخيصة|اقترح|رتب|رتبلي|نظم|جهز|افضل|احسن|می خواهم|میخوام',
  '計画|プラン|立てて|考えて|行きたい|したい|教えて|探し|安い|格安|おすすめ|お勧め|予約|作って|提案|組んで|知りたい|過ごしたい',
  '计划|計劃|规划|規劃|安排|帮我|幫我|帮忙|幫忙|推荐|推薦|找|便宜|预订|預訂|订|訂|制定|打算|想去|想要|想带|想帶|设计|怎么玩|怎麼玩|怎么去|怎麼去',
  '계획|짜줘|짜 줘|짜주세요|세워|싶어|싶은|싶습니다|추천|찾아|저렴|싼|예약|알려|도와|가려고|잡아줘|만들어',
  'วางแผน|อยาก|ช่วย|แนะนำ|ราคาถูก|ke hoach|muon|giup|goi y|gia re'
);

/** Setting off for somewhere. */
const GOING = anyOf(
  'go to|going to|visit|visiting|heading to|travel to|traveling to|travelling to|fly to',
  'ir a|ir al|irme a|irnos a|visitar|conocer|voy a|vamos a|iremos a|ida a|viajo a|volar a|como llegar|como ir',
  'on part|je pars|nous partons|aller a|aller au|aller aux|aller en|partir a|partir au|partir en|partons|visiter|decouvrir|je vais|nous allons|on va|comment aller|rejoindre',
  'nach|fahren|fliegen|besuchen|besichtigen|verreisen|wegfahren|komme ich',
  'ir para|ir pra|ir a|ir ao|visitar|conhecer|vamos para|vamos pra|vou para|vou pra|como chegar|como ir',
  'andare a|andare in|andare al|andiamo|visitare|partire per|parto per|come arrivare|come andare',
  'naar',
  'gitmek*|gidiyor*|gidece*|gidelim|gidebilir*|ziyaret*|nasil gid*|gezmek*',
  'поехать|полететь|лететь|едем|еду|ехать|летим|лечу|посетить|отправиться|добраться|доехать|съездить|поїхати',
  'jechac|pojechac|leciec|poleciec|odwiedzic',
  'ke|pergi|kunjungi|berkunjung|berangkat|naik apa',
  'जाना|जाने|जा रहे|जा रहा|जा रही|घूम|कैसे जाएं|jana|jaana|jaane|jane|ja rahe|ja raha|kaise jaye|kaise jaaye',
  'الذهاب|اذهب|نذهب|زيارة|ازور|نزور|اروح|نروح|رايح|رايحين|السفر الي',
  'に行|へ行|に行き|で行く|行ける|訪れ|まで行|への行き方|巡り|周遊|めぐり',
  '去|飞往|飛往|前往|到.*玩',
  '가고|가려|갈건데|갈 건데|갈거|가자|놀러|방문|가는 법|가는법',
  'ไป|di choi|di den'
);

/** How to get from one place to another. */
const ROUTE = anyOf(
  'como llegar|como llego|como ir|como voy|comment aller|comment se rendre|comment rejoindre|wie komme ich|wie kommen wir|wie kommt man|come arrivare|come si arriva|come andare|como chegar|como chego|como ir|hoe kom ik|nasil gid*|nasil gecerim|как добраться|как доехать|как проехать|naik apa|cara ke|kaise jaye|kaise jaaye|kaise jau|कैसे जाएं|कैसे जाएँ|कैसे पहुंच*|كيف اروح|كيف اوصل|كيف اصل|كيف نروح|行き方|アクセス方法|怎么去|怎麼去|怎么走|怎麼走|怎么到|가는 법|가는법|어떻게 가'
);

/** Days, nights and weeks with a figure or a small number before them. */
const LENGTH = new RegExp(
  `(?<![\\d.,])(?:\\d{1,2}|(?<!${LETTER})(?:${fold(
    'one|two|three|four|five|six|seven|ten|un|una|dos|tres|cuatro|cinco|seis|siete|diez|quince|deux|trois|quatre|cinq|sept|dix|quinze|zwei|drei|vier|funf|sechs|sieben|zehn|eine|dois|duas|quatro|sete|dez|due|tre|quattro|cinque|sei|sette|dieci|iki|uc|dort|bes|alti|yedi|on|два|две|три|четыре|пять|шесть|семь|десять|dua|tiga|empat|lima|enam|tujuh|sepuluh|दो|तीन|चार|पांच|पाँच|छह|सात|दस|do|teen|char|paanch|panch|saat|das|ثلاثة|ثلاث|اربعة|اربع|خمسة|خمس|ستة|سبعة|سبع|عشرة|عشر'
  )})\\s)\\s*[- ]?(?:${fold(
    'days?|nights?|weeks?|dias?|noches?|semanas?|jours?|nuits?|semaines?|tage?n?|tagige[nrs]?|nachte?n?|wochen?|noites?|giorni|giorno|notti|notte|settimane|settimana|dagen|dag|nachten|weken|gunluk|gun|gunu|gece|gecelik|hafta|haftalik|дней|дня|день|дни|ночей|ночи|ночь|недел[иьюя]?|dni|noce|nocy|tygodnie|tydzien|hari|malam|minggu|दिन|दिनों|रात|रातें|रातों|हफ्ते|हफ्ता|सप्ताह|din|dino|raat|raaten|hafte|hafta|يوم|ايام|ليال|ليالي|ليله|اسبوع|اسابيع|روز|شب|ngay|dem|tuan'
  )})(?!${LETTER})|\\d{1,2}\\s*(?:日間|泊|天|晚|个?星期|個?星期|周|週|박|일|주|วัน|คืน|สัปดาห์)|[一二两兩三四五六七八九十]\\s*(?:泊|日間|天|晚|周|週|个?星期|個?星期)|(?:하루|이틀|사흘|나흘|일주일|一周|一週|周末|週末|주말)|(?<!${LETTER})(?:${fold('يومين|اسبوعين|ليلتين|weekend|week-end|wochenende|fin de semana|finde|fim de semana|haftasonu|hafta sonu|выходные|akhir pekan|वीकेंड|الويكند|نهاية الاسبوع')})(?!${LETTER})`,
  'u'
);

/** Seasons, holidays and "next week". Months come from Intl. */
const SEASON = anyOf(
  'next week|next year|summer|winter|spring|autumn|christmas|easter|new year',
  'verano|invierno|primavera|otono|navidad*|semana santa|puente de|proxima semana|semana que viene|proximo ano|fin de ano',
  'cet ete|en ete|l\'ete|hiver|printemps|automne|noel|paques|toussaint|la semaine prochaine|semaine prochaine|l\'annee prochaine',
  'sommer|fruhling|fruhjahr|herbst|weihnacht*|ostern|pfingsten|silvester|nachste woche|nachstes jahr|kommenden monat',
  'verao|inverno|outono|natal|carnaval|reveillon|feriado|semana que vem|ano que vem|pascoa',
  'estate|autunno|natale|pasqua|ferragosto|capodanno|settimana prossima|prossima settimana|anno prossimo',
  'yazin|yaz|kisin|bahar*|sonbahar*|bayram*|yilbasi*|haftaya|gelecek hafta|seneye|somestr*|sömestr*',
  'лето|летом|зимой|весной|осенью|новый год|на новый год|майские|на майские|на следующей неделе|в следующем году',
  'minggu depan|tahun depan|lebaran|tahun baru|libur sekolah',
  'गर्मी|गर्मियों|सर्दी|सर्दियों|दिवाली|दीवाली|होली|अगले हफ्ते|अगले सप्ताह|अगले साल|garmi*|sardi*|diwali|holi|agle hafte|agle saal|agle mahine',
  'رمضان|العيد|عيد الفطر|عيد الاضحي|الصيف|الشتاء|الربيع|الخريف|الاسبوع القادم|الاسبوع الجاي|السنة الجاية',
  '夏休み|春休み|冬休み|年末年始|お正月|正月|ゴールデンウィーク|gwに|gwの|来週|再来週|来年|連休|紅葉|桜|夏|秋|冬|春',
  '国庆|國慶|春节|春節|暑假|寒假|五一|中秋|元旦|下周|下週|下星期|明年|夏天|冬天|秋天|春天',
  '추석|설날|연휴|여름|겨울|가을|봄에|다음 주|다음주|내년|방학'
);

/** What a trip is changed by, once there is one. */
const CHANGES = anyOf(
  'mas barato|mas barata|mas corto|mas largo|mas tranquilo|agrega*|anade*|anadir|quita*|elimina*|cambia*|cambiar|en vez de|en lugar de|otro|otra|presupuesto|personas|adultos|ninos|vegetarian*|vegan*|comida|restaurante*|clima|equipaje|llevar',
  'moins cher|moins chere|plus long|plus court|plus calme|ajoute*|enleve*|supprime*|change*|plutot|a la place|autre|budget|personnes|adultes|enfants|vegetarien*|resto*|meteo|bagage*',
  'billiger|gunstiger|langer|kurzer|ruhiger|hinzu|fuge*|entfern*|streich*|ander*|tausch*|stattdessen|lieber|budget|personen|erwachsene|kinder|vegetarisch*|essen|wetter|gepack|einpacken',
  'mais barato|mais barata|mais longo|mais curto|adiciona*|acrescenta*|inclu*|tira|tirar|remove*|muda*|mudar|troca*|em vez de|outro|outra|orcamento|pessoas|adultos|criancas|vegetarian*|comida|clima|bagagem',
  'piu economico|piu economica|piu lungo|piu corto|piu tranquillo|aggiungi*|togli*|rimuovi*|cambia*|invece|altro|altra|persone|adulti|bambini|vegetarian*|ristorant*|meteo|bagagli*',
  'daha ucuz|daha uzun|daha kisa|daha sakin|ekle*|cikar*|kaldir*|degistir*|yerine|baska|butce*|kisi|yetiskin|cocuk*|vejetaryen|yemek|hava durumu|restoran*',
  'дешевле|подешевле|подольше|короче|добав*|убер*|удал*|измен*|поменя*|замен*|вместо|другой|другую|бюджет*|человек|взросл*|дет*|вегетариан*|ресторан*|погод*',
  'lebih murah|lebih lama|lebih pendek|lebih santai|tambah*|hapus*|kurangi*|ubah*|ganti*|sebaliknya|lain|anggaran|orang|dewasa|anak*|vegetarian|makanan|cuaca|restoran',
  'और सस्ता|और सस्ते|जोड़*|हटा*|बदल*|की जगह|दूसरा|बजट|लोग|बच्चे|बड़े|शाकाहारी|खाना|मौसम|jod*|hata*|badal*|ki jagah|dusra|budget|log|bacche|shakahari|khana|mausam',
  'ارخص|اطول|اقصر|اضف|ضيف|احذف|شيل|غير|بدل|بدلا|ميزانية|اشخاص|بالغين|اطفال|نباتي|اكل|مطاعم|الطقس|حلال',
  '安く|安い|長く|短く|ゆっくり|追加|増や|減ら|削除|やめ|変更|変え|代わり|別の|予算|人で|大人|子供|子ども|ベジタリアン|食事|レストラン|天気|持ち物',
  '便宜一点|便宜点|便宜|多加|加上|添加|增加|減少|减少|去掉|删|刪|改成|改到|换成|換成|换|換|另一个|预算|預算|个人|個人|大人|孩子|小孩|素食|清真|餐厅|餐廳|天气|天氣|行李',
  '더 싸게|싸게|싼|길게|짧게|여유|추가|늘려|줄여|빼줘|빼 줘|바꿔|변경|대신|다른|예산|명|성인|아이|채식|음식|식당|날씨|짐'
);

/** Writing, building, selling: something that is not a trip, however much it sounds like one. */
const OTHER_WORK = anyOf(
  'essay|poem|story|email|code|function|script|lyrics|translate',
  'ensayo*|correo*|poema*|cuento*|carta|codigo|funcion|programa en|aplicacion|pagina web|sitio web|cancion*|guion|novela*|redaccion|redacta*|traduc*|resumen de|resume|examen|deberes|chiste*',
  'poeme*|lettre de|mail|courriel|histoire*|redaction|dissertation|redige*|code|fonction|application|site web|site internet|chanson*|roman|tradui*|resume*|blague*|exam*',
  'gedicht*|brief|e-mail|geschicht*|aufsatz*|code|funktion*|webseite*|website*|lied|liedtext|roman|bewerbung*|ubersetz*|zusammenfass*|witz*|klausur|hausaufgabe*',
  'redacao|conto|codigo|funcao|aplicativo|musica|historia*|traduz*|traducao|resuma*|resumo|piada*|prova',
  'poesia|poesie|racconto|storia|lettera|codice|funzione|sito web|canzone|traduci*|riassum*|barzellett*|tema su|compito',
  'siir*|hikaye*|mektup*|e-posta|kompozisyon*|kod*|fonksiyon*|web sitesi|sarki*|makale*|cevir*|ozet*|fikra*|tarihi|sinav*',
  'стих*|рассказ*|письм*|сочинени*|эссе|код|функци*|приложени*|сайт*|песн*|роман|перевед*|перевод*|резюме|анекдот*|истори*|экзамен*',
  'puisi*|cerita*|cerpen|surat*|esai|kode|fungsi|aplikasi|situs web|lagu|artikel|terjemah*|ringkas*|sejarah|ujian|lelucon',
  'कविता*|कहानी*|पत्र|ईमेल|निबंध|कोड|फंक्शन|ऐप|वेबसाइट|गाना|अनुवाद|इतिहास|परीक्षा|चुटकुल*|kavita|kahani|nibandh|anuvad|itihas|gana|shayari',
  'قصيدة|قصة|رسالة|ايميل|بريد|مقال|مقالة|كود|دالة|تطبيق|موقع|اغنية|ترجم|ترجمي|ترجمة|لخص|تلخيص|تاريخ|امتحان|نكتة',
  '作文|詩|小説|物語|メール|手紙|コード|関数|アプリ|サイト|歌詞|エッセイ|記事|翻訳|訳して|要約|歴史|試験|俳句|短歌|曲名|歌',
  '作文|诗|詩|小说|小說|故事|邮件|郵件|写信|寫信|代码|代碼|函数|函數|应用程序|网站|網站|歌词|歌詞|文章|翻译|翻譯|总结|總結|历史|歷史|考试|考試|笑话|笑話|论文|論文',
  '시를|시 한|소설|이야기를|메일|편지|코드|함수|웹사이트|가사|에세이|작문|글을|번역|요약|역사|시험|농담|독후감'
);
const CODE_OR_MARKETS = /```|\b(?:python|javascript|typescript|java|sql|html|css|react|api|json|excel|docker|github|regex|stock|bitcoin|etf|nasdaq)\b|(?<!\p{L})(?:accion de|acciones de|en bolsa|bourse|aktien?|azioni|hisse|акци[ияйю]|saham|शेयर|سهم|اسهم|株価|株|股票|股价|股價|주가|주식)(?!\p{L})/u;

/** Only sounds like travel: expenses, time machines, the sales person, the fault in the wiring. */
const NOT_A_TRIP = anyOf(
  'aves|pajaros|oiseaux|vogel|vogeln|uccelli|passaros|kuslar*|птиц*|burung|पक्षी|طيور|鳥が|鳥の|鸟|鳥類|새들',
  'expense report*|expenses report*',
  'gastos de viaje|informe de gastos|reembolso|viaticos|viaj* en el tiempo|viaje astral|agencia de viajes|ano sabatico',
  'note* de frais|frais de deplacement|remboursement*|voyage* dans le temps|agence de voyage*|voyageur de commerce|vol a l\'etalage|vol a main armee',
  'reisekosten*|spesenabrechnung*|spesen|reisekostenabrechnung|zeitreise*|reiseburo*|urlaubsantrag*|urlaubsanspruch*|resturlaub|urlaubstage|urlaubsgeld|flugsimulator*',
  'despesas de viagem|relatorio de despesas|prestacao de contas|viagem no tempo|viagens no tempo|agencia de viagens|ferias vencidas|ferias proporcionais|abono',
  'nota spese|note spese|rimborso*|viaggio nel tempo|viaggi nel tempo|agenzia di viaggi|ferie residue',
  'masraf*|harcirah*|zaman yolculug*|seyahat acent*|yillik izin*|is gezisi rapor*',
  'командировочн*|авансов* отчет*|отчет*|расходы на командировку|путешеств* во времени|отпускные|заявление на отпуск|сколько дней отпуска|неиспользованн*',
  'perjalanan dinas|laporan*|reimburse*|perjalanan waktu|mesin waktu|perjalanan hidup|agen perjalanan',
  'खर्च रिपोर्ट|खर्चे की रिपोर्ट|रिपोर्ट|समय यात्रा|टाइम ट्रैवल|जीवन यात्रा|छुट्टी की अर्जी|आवेदन|kharcha report|kharche ki report|time travel|chutti ki application|chutti ke liye application|application',
  'تقرير|مصاريف السفر|رحلة عمل|عبر الزمن|طلب اجازة|رصيد الاجازات',
  '出張|経費|精算|タイムトラベル|時間旅行|有給|休暇申請|旅行会社の|旅行代理店',
  '出差|报销|報銷|时间旅行|時間旅行|时空|時空|穿越|请假|請假|年假|旅行社|行程问题|旅行商',
  '출장|경비|보고서|시간 여행|시간여행|타임머신|연차|휴가 신청|휴가신청|여행사 취업'
);

/** A flat, a job, a diet, a course: the same words of wishing, places and days, for something that is not a trip. */
const EVERYDAY_LIFE = anyOf(
  'recipe|recipes|diet|workout|job|jobs|homework',
  'trabajo|empleo|piso|curriculum|estudi*|dieta|adelgazar|bajar de peso|perder peso|entrenamiento|aprender|receta|duele|dolor|universidad',
  'travail|emploi|appartement|colocation|etudi*|regime|maigrir|perdre du poids|entrainement|apprendre|recette|j\'ai mal|douleur*|universite',
  'arbeit|job|jobs|wohnung|wg-zimmer|studium|studier*|diat|abnehmen|training*|lernen|rezept*|schmerz*|kopfschmerz*|steuer*|verspatung',
  'emprego|apartamento|estudar|emagrecer|treino|receita|dor de|dores|faculdade|lavoro|affitto|appartamento|studiare|dimagrire|allenamento|imparare|ricetta|mal di|universita',
  'is ilan*|is ariyor*|kiralik|diyet*|kilo ver*|antrenman*|ogren*|tarif*|agri*|ders*|работ*|ваканс*|квартир*|диет*|похуд*|трениров*|выучить|учить|рецепт*|болит',
  'kerja|lowongan|kos|kosan|diet|menurunkan|latihan|belajar|resep|sakit|kuliah|नौकरी|वजन|डाइट|पढ़ाई|सीखना|सीखें|रेसिपी|दर्द|naukri|job|wajan|vajan|padhai|seekhna|dard',
  'وظيفة|وظائف|شقة للايجار|رجيم|حمية|تمارين|اتعلم|تعلم|وصفة|الم|仕事|求人|転職|就職|賃貸|ダイエット|筋トレ|勉強|レシピ|頭痛|痛い|天気|天气|天氣|工作|招聘|租房|减肥|減肥|健身|学习|學習|食谱|食譜|头痛|頭痛|일자리|취업|원룸|다이어트|식단|운동|공부|레시피|두통'
);

/** Asking what something means, who won, how it works: an answer, not a journey. */
const KNOWLEDGE = anyOf(
  'capital de|que significa|que es|quien es|quien gano|como funciona|por que|signification|qui est|qui a gagne|comment fonctionne|c\'est quoi|capitale de|hauptstadt|was bedeutet|was ist|wer ist|wer hat|wie funktioniert|warum',
  'o que e|o que significa|quem e|quem ganhou|como funciona|por que|che cosa e|cosa significa|chi e|chi ha vinto|come funziona|perche|baskenti|ne demek|nedir|kim kazandi|nasil calisir|neden',
  'столиц*|что такое|что значит|кто такой|кто выиграл|как работает|почему|ibu kota|ibukota|apa itu|apa arti|siapa|bagaimana cara kerja|mengapa|kenapa',
  'राजधानी|क्या है|मतलब|कौन है|कौन जीता|कैसे काम|क्यों|rajdhani|kya hota|matlab|kaun hai|kaise kaam|kyun|عاصمة|ما هو|ما هي|ما معني|من هو|كيف يعمل|لماذا|ليش',
  '首都|とは|意味|誰|どうして|なぜ|仕組み|什么意思|什麼意思|是什么|是什麼|为什么|為什麼|谁|誰|怎么工作|수도|무슨 뜻|뜻이|누구|왜|원리|뭐야'
);

/** Words of the languages above that no English message has. With them, or in their script, the lists can judge. */
const KNOWN_LANGUAGE = anyOf(
  'el|la|los|las|un|una|que|para|con|por|como|mi|mis|del|de|en|quiero|queremos|necesito|hay|je|nous|les|des|une|pour|avec|est|dans|du|au|aux|sur|veux|ich|wir|und|der|die|das|ein|eine|einen|einem|fur|mit|nicht|ist|nach|kann|machen|wie|im|zu|von',
  'eu|nao|uma|com|voce|isso|em|ao|quero|il|lo|gli|che|per|non|sono|di|voglio|vorrei|bir|ve|icin|ile|bu|nasil|ne|istiyor*|saya|aku|yang|untuk|dengan|dan|dari|ke|ini|apa|mau|mujhe|mera|mere|meri|hai|hain|kya|nahi|main|hum|ka|ki|ko|ke|jana|karna|naar|het|een|voor|do portugal*|w|dla|na|jak'
);
const KNOWN_SCRIPT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Arabic}\p{Script=Devanagari}\p{Script=Cyrillic}]/u;
const FOREIGN = new RegExp(KNOWN_LANGUAGE.source, 'gu');
const ENGLISH = /(?<![\p{L}'])(?:the|and|is|are|was|what|how|my|you|your|please|for|with|of|to|it|this|that|can|i|i'm|we|does|do|did|from|make|write|give|show|tell|when|where|who|why)(?!\p{L})/u;

const ENGLISH_ALL = new RegExp(ENGLISH.source, 'gu');
/** More English than anything else. "Mujhe goa jana hai with family" is not. */
export const readsAsEnglish = (message: string): boolean => {
  const folded = fold(message);
  return !KNOWN_SCRIPT.test(folded) && (folded.match(ENGLISH_ALL)?.length ?? 0) > (folded.match(FOREIGN)?.length ?? 0);
};

// ------------------------------------------------------------- places ------

/** Cities people travel to that are written in another script; the list of cities itself is in Latin letters. */
const CITIES = anyOf(
  '東京|京都|大阪|札幌|北海道|沖縄|福岡|金沢|奈良|箱根|広島|名古屋|ソウル|釜山|台北|香港|上海|北京|バンコク|シンガポール|ハワイ|バリ島|パリ|ロンドン|ローマ|バルセロナ|ニューヨーク|ハノイ|ホーチミン|グアム|セブ',
  '东京|东京都|首尔|巴厘岛|曼谷|清迈|普吉|新加坡|巴黎|伦敦|倫敦|罗马|羅馬|纽约|紐約|三亚|云南|雲南|西藏|成都|西安|重庆|杭州|厦门|桂林|丽江|大理|新疆|冲绳|沖繩|台南|花蓮|墾丁|澎湖',
  '도쿄|오사카|교토|후쿠오카|삿포로|오키나와|제주|부산|강릉|경주|여수|타이베이|방콕|다낭|파리|런던|로마|뉴욕|발리|세부|괌|하와이|싱가포르|홍콩|상하이|하노이',
  'грузи*|инди[яюи]|кита[йяюе]|куб[аыеу]|иран*|москв*|петербург*|питер*|сочи|казан*|калининград*|байкал*|алтай*|крым*|париж*|лондон*|рим|риме|барселон*|стамбул*|токио|пекин*|бали|пхукет*|дубай*|дубае|праг*|вен[аеу]|берлин*|тбилиси|ереван*|баку|нью-йорк*',
  'दिल्ली|मुंबई|गोवा|जयपुर|उदयपुर|आगरा|वाराणसी|मनाली|शिमला|केरल|कश्मीर|लद्दाख|लेह|ऋषिकेश|दार्जिलिंग|पेरिस|लंदन|दुबई|बाली|बैंकॉक|टोक्यो|न्यूयॉर्क|दार्जीलिंग|ऊटी|राजस्थान',
  'دبي|القاهرة|مكة|المدينة المنورة|اسطنبول|باريس|لندن|روما|مراكش|الرياض|جدة|بيروت|طوكيو|بالي|كوالالمبور|نيويورك|برشلونة|شرم الشيخ|انطاليا|طرابزون|تهران|اصفهان',
  // Names in other languages, and places people type without a capital letter.
  'kerala|kashmir|manali|ladakh|leh|bali|goa|jaipur|shimla|udaipur|kapadokya*|cappadocia|ege|karadeniz|toscana|tuscany|toskana|sicilia|sicily|sicile|sizilien|sardinia|sardegna|andalucia|provence|bretagne|corse|corsica|algarve|madeira|azores|acores|patagonia|yucatan|bayern|mallorca|ibiza|tenerife|menorca|lombok|raja ampat|jogja|labuan bajo|cinque terre|machu pic+h?u|grand canyon|santorini|mykonos|crete|creta|kreta|hawaii|maui|phuket|krabi|koh samui|chiang mai|hoi an|da nang|ha long|siem reap|luang prabang|boracay|palawan|cebu|zanzibar|serengeti|petra|luxor|hurghada|sharm el sheikh|bora bora|maldivas|malediven',
  'tokio|kioto|kyoto|osaka|lisboa|lisbona|lissabon|lisbonne|lisbon|porto|sintra|florenca|firenze|florencia|florenz|florence|parigi|paris|wien|viena|vienne|vienna|londres|londra|london|nueva york|nova york|nova iorque|new york|nyc|mailand|milano|milan|milao|venecia|venise|venezia|veneza|venedig|venice|roma|rom|rome|neapel|napoles|napoli|naples|seul|seoul|praga|prag|prague|varsovia|warschau|kopenhagen|copenhague|copenhagen|atenas|athen|athenes|atene|athens|pekin|genf|ginevra|munich|munchen|marrakech|marrakesch|marraquexe|kairo|estambul|istambul|istanbul|edimburgo|edinburgh|bruselas|bruxelles|brussel|brussels|brugge|bruges|sevilla|seville|siviglia|sevilha|granada|cordoba|bilbao|nizza|niza|torino|genova|bologna|cracovia|krakau|krakow|budapeste|budapest|estocolmo|stoccolma|dublino|berlino|barcelona|barcellona|barcelone|madrid|amsterdam|reykjavik|dubrovnik|split croatia|oaxaca|cancun|tulum|cartagena|medellin|cusco|cuzco|bariloche|ushuaia|mendoza|iguazu|iguacu|florianopolis|salvador de bahia|gramado|havana|la habana|punta cana|dubai|doha|bangkok|hanoi|singapur|singapura|singapore|hong kong|taipei|atina|selanik|viyana|londra|majorque|mallorca|baleares|canarias|canaries',
  'europa|europe|sudeste asiatico|asie du sud-est|skandinavien|scandinavie|balkanlar|европ*|यूरोप|اوروبا|ヨーロッパ|欧州|东南亚|東南亞|東南アジア|欧洲|歐洲|유럽|동남아|海外|해외'
);

/** Capital letters after the first word of a sentence, in a script that has them: "à Marrakech", "nach Rom". */
const CAPITAL = /(?<=\p{Ll}[\p{L}'’]*,?\s)\p{Lu}\p{Ll}{2,}/u;

/** "go to italy in september", typed without a capital: a place the map knows, a way of going there and a time. */
export const goesSomewhere = (message: string): boolean => {
  const folded = fold(message);
  if (/(?<!\p{L})(?:did|why|who|war|army|president|history|happened|stocks?)(?!\p{L})/u.test(folded)) return false;
  const to = /(?<!\p{L})(?:(?:go|going|goin|heading|head|get|fly|travel|trip|off)\s+to|see|visit|visiting)\s+(?:the\s+)?([\p{L}'’]+(?:\s+[\p{L}'’]+)?)/iu.exec(message);
  return !!to && namesAPlace(to[1], fold(to[1])) && (LENGTH.test(folded) || SEASON.test(folded) || namesATime(folded));
};

/** A place the map knows and a time or a length, in one message: the where and the when of a trip. */
export const namesWhereAndWhen = (message: string): boolean => {
  const folded = fold(message);
  return (LENGTH.test(folded) || SEASON.test(folded) || namesATime(folded)) && namesAPlace(message, folded);
};

/** One or two words that are a listed city, spelled as people type them. */
const namesACity = (text: string): boolean => {
  const tokens = text.split(/[^\p{L}\p{M}'’.-]+/u).filter((t) => t.length > 2);
  // Typed without a capital, only a large city counts: "tete" is a head in French before it is a town in Mozambique.
  const city = (name: string): boolean => {
    const people = findCity(name)?.city.people ?? 0;
    return people > (/^\p{Lu}/u.test(name) ? 0 : 900);
  };
  return tokens.some((t, i) => {
    const one = t.replace(/['’].*$/, '');
    if (one.length > 3 && !EVERYDAY_CITY.test(fold(one)) && city(one)) return true;
    // "istanbuldan romaya": Turkish endings without the apostrophe.
    const bare = /^(\p{L}{4,}?)(?:[dt][ae]n?|[yn]?[aeıiuü])$/u.exec(one)?.[1];
    if (bare && one.length > 5 && (CITIES.test(fold(bare)) || (bare.length > 4 && city(bare)))) return true;
    const next = tokens[i + 1];
    return !!next && one.length + next.length > 6 && city(`${one} ${next}`);
  });
};
/** Names in the list that are everyday words somewhere: Nice, Bath, Of, Mary, Man. */
const EVERYDAY_CITY = /^(?:natal|bursa|ordu|batman|van|bolu|izmit|nice|bath|reading|mobile|most|split|tours|angers|cork|tula|best|salt|gera|male|same|buy|ruse|sale|sari|bari|bello|soledad|victoria|santiago|rosario|merida|trujillo|esperanza|paz|leon|toledo|para|para|como|casa|vera|sousa|maria|carolina|orange|independence|concord|providence|surprise|hope|liberty|enterprise|plus|aurora|central|union|mission|corona|date|kota|bandar|bose|bengal|sale|lens|essen|halle|hagen|hamm|singen|marl|bochum|moers|siegen|worms|celle|minden|hilden|herne|lingen|gladbeck|unna|page|patos|serra|santos|carmen|libertad|bay|media|salto|colon|general|allen|tyler|garland|irving|warren|gary|paterson|clinton|madison|jackson|columbia|augusta|sterling|laval|moncton|burnaby|bern|chur|temple|normal|bend|waco|grand|vista|temecula|murrieta|roseville|clovis|elgin|peoria|naga|imus|lucena|ormoc|roxas|pasto|neiva|cucuta|bata|oral|osh|kerch|orel|tver|perm|omsk|ufa|namp|poza|lamar|sakai|date|kure|oita|tsu|kochi|kobe|gaya|purnia|puri|bhind|jind|sasaram)$/;

/** Is a country or a well-known city named, in any language? A capital letter alone is not enough here. */
const namesAPlace = (raw: string, folded: string): boolean => CITIES.test(folded) || namesACountry(folded) || namesACity(raw);

// -------------------------------------------------------------- deciding ------

interface Clues {
  journey: boolean;
  ticket: boolean;
  wish: boolean;
  going: boolean;
  length: boolean;
  time: boolean;
  place: boolean;
  route: boolean;
  /** Something with a capital after the first word: likely a name, not surely a place. */
  name: boolean;
}

/** Long words for a journey, that also count with a slip or two in them: "vacasiones", "itineraire", "liburann". */
const LONG_JOURNEYS = ['vacaciones', 'itinerario', 'vacances', 'voyage', 'itineraire', 'urlaub', 'viagem', 'viajar', 'viaggio', 'vacanza', 'vacanze', 'seyahat', 'liburan', 'perjalanan', 'wakacje', 'vakantie', 'путешествие', 'поездка'];
const namesAJourney = (folded: string): boolean => JOURNEY.test(folded) || folded.split(/[^\p{L}]+/u).some((t) => t.length > 5 && LONG_JOURNEYS.some((w) => w[0] === t[0] && within(t, w)));

const ruledOut = (folded: string): boolean => CODE_OR_MARKETS.test(folded) || OTHER_WORK.test(folded) || NOT_A_TRIP.test(folded);
const cluesOf = (raw: string, folded: string): Clues => {
  const length = LENGTH.test(folded);
  return {
    journey: namesAJourney(folded),
    ticket: TICKET.test(folded),
    wish: WISH.test(folded),
    going: GOING.test(folded),
    length,
    time: length || SEASON.test(folded) || namesATime(folded),
    place: namesAPlace(raw, folded),
    route: ROUTE.test(folded),
    name: CAPITAL.test(raw)
  };
};

/** Enough of it is said to plan a trip. Never for a message that asks for something to be written or explained. */
export const saysTrip = (message: string): boolean => {
  const folded = fold(message);
  if (ruledOut(folded)) return false;
  const c = cluesOf(message, folded);
  const somewhere = c.place || c.name;
  if (c.journey) return c.wish || somewhere || c.time || c.going || c.ticket;
  if (KNOWLEDGE.test(folded) || EVERYDAY_LIFE.test(folded)) return false;
  if (c.route) return somewhere;
  if (c.ticket) return c.place || (c.name && (c.wish || c.going || c.time)) || ((c.wish || c.going) && c.time);
  if (c.length && somewhere) return c.place || c.wish || c.going;
  return c.place && (c.going ? c.wish || c.time : c.wish && c.time);
};

/** With a trip on the board: this message changes it or asks about it, in a language tripTurn.ts does not read. */
export const changesTripWords = (message: string): boolean => {
  const folded = fold(message);
  if (message.length > 400 || ruledOut(folded)) return false;
  // Before the words of a diet or of pain: "tiene dolor si come gluten" is about the trip too.
  if (saysANeed(message)) return true;
  if (KNOWLEDGE.test(folded) || EVERYDAY_LIFE.test(folded)) return false;
  const c = cluesOf(message, folded);
  return c.journey || c.ticket || c.time || c.place || CHANGES.test(folded);
};

/** An allergy, an illness, a body that needs something: with a trip on the board this is about the trip, in any language. */
const NEEDS = anyOf(
  '*allerg*|anaphyla*|epipen*|epi-pen*|celiac*|coeliac*|intoleran*|diabet*|wheelchair*|mobility scooter|walking frame|zimmer frame|crutches|pacemaker|pregnan*|autis*|epilep*|asthma*|disabled|disabilit*',
  'alerg*|alergi*|alerji*|anafila*|celiaqu*|celiach*|zoliaki*|colyak*|glutenunvertraglich*|laktoseintoleran*|unvertraglichkeit*',
  'silla de ruedas|fauteuil roulant|rollstuhl*|gehbehindert*|cadeira de rodas|cadeirante*|sedia a rotelle|carrozzina|rolstoel*|tekerlekli sandalye*|wozk* inwalidzk*|kursi roda|xe lan|movilidad reducida|mobilite reduite|muletas|bequilles|krucken',
  'embarazada*|enceinte*|schwanger*|gravida*|incinta*|zwanger*|hamile*|hamil|mang thai',
  'no puedo comer|no puede comer|no podemos comer|no pueden comer|no como|no come|no comemos|ne peux pas manger|ne peut pas manger|ne pouvons pas manger|ne mange pas|ne mangent pas|nao posso comer|nao pode comer|nao podemos comer|nao como|non posso mangiare|non puo mangiare|non possiamo mangiare|non mangio|vertrage kein*|vertragt kein*|darf kein*|kann kein* essen|yiyemiyor*|yiyemem|yemiyor*|tidak bisa makan|tidak boleh makan|tidak makan|di ung',
  'аллерги*|алерги*|целиаки*|непереносим*|диабет*|инвалидн*|беременн*|вагитн*|нельзя есть|нельзя кушать|не ем|не ест|не едим',
  'एलर्जी|अलर्जी|व्हीलचेयर|गर्भवती|डायबिटीज|मधुमेह|नहीं खा*|nahi kha*|nahin kha*',
  'حساسية|حساسيه|كرسي متحرك|حامل|سكري|داء السكري|لا اكل|لا ياكل|لا ناكل|ما اكل|ما ياكل|آلرژی|ویلچر|باردار',
  'アレルギー|車椅子|車いす|車イス|妊娠|妊婦|糖尿|食べられ|食べれ|过敏|過敏|轮椅|輪椅|怀孕|懷孕|孕妇|孕婦|糖尿病|不能吃|不吃|알레르기|알러지|휠체어|임신|당뇨|못 먹|안 먹|แพ้|รถเข็น|ตั้งครรภ์'
);
/** What a person says of themselves or theirs that a plan must keep to: an allergy, a wheelchair, a baby on the way. */
export const saysANeed = (message: string): boolean => {
  const folded = fold(message).replace(/[\u2018\u2019]/g, "'");
  // "¿Qué es la alergia?" is a question; "olvidé decir que es alérgica" is about somebody who travels.
  if (KNOWLEDGE.test(folded) && /^\s*¿|[?？؟]\s*$/.test(message)) return false;
  return NEEDS.test(folded) || /(?<!\p{L})(?:(?:can(?:'?t| ?not)|do(?:es)?(?:n'?t| not)|won'?t|must(?:n'?t| not)|never|not allowed to|unable to)\s+(?:eat|digest|tolerate|walk|climb|manage|use (?:the )?stairs)|(?:can(?:'?t| ?not)|not allowed to)\s+have\s+(?:any\s+)?\p{L}+)(?!\p{L})/u.test(folded);
};

/**
 * With a trip on the board, a plain statement in another language may be about it, though none of its words are known
 * here. The planner is then laid on the table and the model decides.
 */
export const mayBeOfTheTrip = (message: string): boolean => {
  const folded = fold(message);
  const text = message.trim();
  if (text.length < 6 || text.length > 400 || /[?？؟]\s*$/.test(text) || readsAsEnglish(message)) return false;
  if (!KNOWN_SCRIPT.test(folded) && !KNOWN_LANGUAGE.test(folded) && (ENGLISH.test(folded) || text.length < 12)) return false;
  return !ruledOut(folded) && !KNOWLEDGE.test(folded) && !EVERYDAY_LIFE.test(folded) && !THANKS.test(folded);
};

const YES = anyOf('si|sim|oui|ja|evet|tamam|ok|okay|da|iya|ya|haan|theek hai|va bene|d\'accord|de acuerdo|vale|claro|gerne|genau|certo|bien sur|dale|por supuesto|olur|boleh|acha|accha');
const THANKS = anyOf(
  'gracias|merci|danke|dankeschon|obrigad[oa]|valeu|grazie|dank je|bedankt|tesekkurler|tesekkur*|sag ol*|спасибо|благодарю|dziekuje|terima kasih|makasih|धन्यवाद|शुक्रिया|dhanyavad|shukriya|شكرا|مرسي|mercy|ありがと*|谢谢|謝謝|多谢|감사*|고마워*|고맙*|ขอบคุณ|cam on|salamat',
  'hola|bonjour|salut|hallo|ola|ciao|merhaba|привет|здравствуй*|halo|नमस्ते|namaste|مرحبا|السلام عليكم|こんにちは|你好|안녕*'
);
/** A bare answer in another language ("sí", "desde Madrid", "2人です"), right after something about the trip was asked. */
export const answersShortly = (message: string): boolean => {
  const folded = fold(message);
  if (message.length > 60 || /[?？؟]\s*$/.test(message) || readsAsEnglish(message) || ruledOut(folded) || KNOWLEDGE.test(folded) || EVERYDAY_LIFE.test(folded) || THANKS.test(folded)) return false;
  return KNOWN_SCRIPT.test(folded) || KNOWN_LANGUAGE.test(folded) || YES.test(folded);
};

/**
 * May the message be about a trip? Then plan_trip is laid on the table and the model decides. A place, some days, a word
 * of travel, or a language this file cannot read that names something or counts something.
 */
export const mayBeTrip = (message: string): boolean => {
  if (message.trim().length < 4) return false;
  const folded = fold(message);
  if (ruledOut(folded)) return false;
  const c = cluesOf(message, folded);
  if ((KNOWLEDGE.test(folded) || EVERYDAY_LIFE.test(folded)) && !(c.journey && c.wish)) return false;
  // "What happened in Portugal in 1974": an English question with no word of going there or staying there.
  if (readsAsEnglish(message) && /^\s*(?:what|who|why|when|did|is|are|was|were|how|explain|tell)\b/iu.test(message) && !c.journey && !c.ticket && !c.going) return false;
  if (c.journey || c.place || c.length) return true;
  if (c.route || (c.time && (c.going || c.ticket || c.wish))) return true;
  if (c.ticket && (c.wish || c.going || c.name)) return true;
  const unread = !KNOWN_SCRIPT.test(folded) && !KNOWN_LANGUAGE.test(folded) && !ENGLISH.test(folded);
  return unread && message.trim().length >= 12 && (/\d/.test(folded) || c.name || /[^\u0000-\u024f\u1e00-\u1eff\u2000-\u206f]/.test(folded));
};

// ------------------------------------------------------------ typing slips ------

/** The English words a trip is asked for with, that people type too fast. */
const OFTEN = [
  'trip', 'plan', 'travel', 'flight', 'flights', 'hotel', 'hotels', 'vacation', 'holiday', 'holidays', 'itinerary', 'weekend', 'honeymoon', 'journey', 'visit', 'visiting', 'planning', 'traveling', 'travelling',
  'january', 'february', 'august', 'september', 'october', 'november', 'december', 'train', 'trains', 'ticket', 'tickets', 'cheap', 'cheapest', 'days', 'nights', 'weeks', 'family', 'people', 'places', 'hostel', 'airport'
];
/** Short forms, and slips too far from the word to be guessed by letters. */
const SHORT: Record<string, string> = {
  trp: 'trip', chep: 'cheap', tripp: 'trip', pln: 'plan', plz: 'please', pls: 'please', ppl: 'people', flite: 'flight', flght: 'flight', flt: 'flight', flts: 'flights', htl: 'hotel', htls: 'hotels', wknd: 'weekend', wkend: 'weekend', wkd: 'weekend',
  vacay: 'vacation', vaca: 'vacation', hols: 'holidays', itin: 'itinerary', iten: 'itinerary', rt: 'round trip', dys: 'days', dayz: 'days', nites: 'nights', nite: 'night', nyt: 'night', wk: 'week', wks: 'weeks', tix: 'tickets', tkt: 'ticket', tkts: 'tickets',
  tripto: 'trip to', tripin: 'trip in', plana: 'plan a', planatrip: 'plan a trip', atrip: 'a trip', flightto: 'flight to', flightsto: 'flights to', hotelin: 'hotel in', hotelsin: 'hotels in', daysin: 'days in', dayin: 'day in', wnat: 'want', vist: 'visit', vsit: 'visit', wana: 'want to', wanna: 'want to', gona: 'going to', gonna: 'going to'
};
/** Real words one slip away from those above: left alone. */
const REAL = new Set(
  ('tip strip trap trim grip drip rip tripe trips trio triply plane plain plans plant play clan pan elan plank planet plot travels gravel ravel trave traveler traveller fight light slight flights plight flighty freight bright eight weight height sight ' +
    'hostel hovel motel hote hotly vocation vacations location vacating holidays honeymoons visitor visits visit visited vista visual visa cheaper planner planners planned travelled traveled travellers travelers itineraries trainee tripod triple journeys journal train trail brain drain grain strain trains trails brains trained trainer thicket wicket cricket ticked ticker tickets ' +
    'cheat chea cheep heap chap cheaply dais day dats data dabs dams dads dyes nights knights lights rights sights weights heights eights night weeks weed weeds seeks reeks geeks leeks week families familiar familial purple peoples places place paces plates laces palaces plazas pleases ' +
    'planning planing planting playing visiting vesting airports weekends weekend tins ways bays lays pays rays says hays days').split(' ')
);
/** One letter wrong, missing, doubled or swapped with its neighbour. */
const oneSlip = (a: string, b: string): boolean => {
  if (Math.abs(a.length - b.length) > 1 || a === b) return a === b;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
};
const within = (typed: string, word: string): boolean => {
  if (oneSlip(typed, word)) return true;
  // A long word may carry two slips: "itenerery", "itenary".
  if (word.length < 8 || typed.length < 6) return false;
  for (let i = 0; i <= typed.length; i += 1) if (oneSlip(typed.slice(0, i) + typed.slice(i + 1), word) || (i < typed.length && oneSlip(typed.slice(0, i) + word[i] + typed.slice(i + 1), word)) || oneSlip(typed.slice(0, i) + (word[i] ?? '') + typed.slice(i), word)) return true;
  return false;
};
const mended = new Map<string, string>();
const mendWord = (typed: string): string => {
  const known = mended.get(typed);
  if (known !== undefined) return known;
  let out = SHORT[typed] ?? typed;
  if (out === typed && typed.length >= 4 && !REAL.has(typed) && !OFTEN.includes(typed)) {
    // Four letters are few: there only swapped neighbours count ("tirp", "paln"), and only with the same letters.
    const same = (w: string) => [...w].sort().join('') === [...typed].sort().join('');
    out = OFTEN.find((w) => (typed.length === 4 ? w.length === 4 && same(w) && oneSlip(typed, w) : w[0] === typed[0] && within(typed, w))) ?? typed;
  }
  if (mended.size > 5_000) mended.clear();
  mended.set(typed, out);
  return out;
};
/** The message with the usual slips in travel words put right: "pln a trp to portgal" reads "plan a trip to portgal". */
export const mendSlips = (message: string): string => message.replace(/(?<![\p{L}\p{M}'’@./#-])[a-z]{2,13}(?![\p{L}\p{M}'’@/#]|[-.][a-z])/giu, (w) => {
  const out = mendWord(w.toLowerCase());
  return out === w.toLowerCase() ? w : out;
});
