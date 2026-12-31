// What people say about their food in other languages, word for word in English, so that diet.ts reads one language.
//
// Only words that mean one thing here are listed: a word that is not stays as it is, and what stays is never taken as
// checked. The person's own words are what the board shows; this is only for reading them.

/** English on the left, then the words for it: "a|b". A star stands for any ending. */
const WORDS: [string, string][] = [
  // rules by name
  ['jain', 'जैन|जैनी|ジャイナ教徒|ジャイナ教|耆那教'],
  ['vegetarian', 'शाकाहारी|शाकाहार|вегетариан*|نباتي|نباتية|نباتيين|گیاهخوار|ベジタリアン|菜食|素食*|吃素|채식*|มังสวิรัติ|vejetaryen*|ăn chay|vegetarisch*|vegetarier*|vegetarian[oa]s?|végétari*|wegetaria*|vegetaris'],
  ['vegan', 'वीगन|विगन|веган*|نباتي صرف|ヴィーガン|ビーガン|纯素|純素|비건|วีแกน|vegan[oa]s?|végétalien*|vegane*|vegani'],
  ['halal', 'हलाल|халял*|حلال|ハラール|ハラル|清真|할랄|ฮาลาล|helal'],
  ['kosher', 'कोषेर|कोशर|कोशेर|кошер*|كوشر|コーシャ|犹太洁食|猶太潔食|코셔|koscher*|casher|kasher'],
  // food that makes a rule
  ['nuts', 'मेवे|मेवा|नट्स|बादाम|काजू|अखरोट|पिस्ता|орех*|مكسرات|آجیل|ナッツ|坚果|堅果|견과*|ถั่ว|kuruyemiş*|fındık*|fıstık*|các loại hạt|nüsse*|nuss|nueces|nuez|frutos secos|noix|fruits à coque|noisettes?|nozes|noci|frutta secca|noccio*|orzech*|noten|kacang'],
  ['peanuts', 'मूंगफली|मूँगफली|арахис*|فول سوداني|الفول السوداني|بادام زمینی|ピーナッツ|落花生|花生|땅콩|ถั่วลิสง|yer fıstığı|đậu phộng|erdnuss|erdnüsse*|cacahuetes?|cacahuates?|maní|cacahuètes?|arachides?|amendoim|amendoins|arachidi|pinda*|orzeszki ziemne'],
  ['gluten', 'ग्लूटेन|глютен*|غلوتين|گلوتن|グルテン|麸质|麩質|글루텐|กลูเตน|glúten|glutine'],
  ['wheat', 'गेहूं|गेहूँ|пшениц*|قمح|小麦|小麥|밀가루|buğday|weizen|trigo|blé|frumento|grano|pszenic*'],
  ['milk', 'दूध|молок*|молоч*|حليب|لبن|شیر|牛乳|牛奶|우유|นม|süt|sữa|milch|milchprodukte*|leche|lácteos?|lait|laitiers?|leite|laticínios?|latticini|mleko|mleka|nabiał*|melk|susu'],
  ['dairy', 'डेयरी|डेरी|乳製品|乳制品|奶制品|유제품'],
  ['lactose', 'लैक्टोज|лактоз*|لاكتوز|laktose|laktoz|lactosa|lattosio|乳糖'],
  ['eggs', 'अंडा|अंडे|अंडों|अण्डा|अण्डे|яйц*|яиц*|بيض|البيض|بيضة|تخم مرغ|卵|たまご|タマゴ|鸡蛋|雞蛋|蛋|계란|달걀|ไข่|yumurta*|trứng|eier|huevos?|œufs?|oeufs?|ovos?|uova|uovo|jajk*|jajek|telur'],
  // food a known rule already speaks for
  ['onion', 'प्याज|प्याज़|कांदा|лук|лука|بصل|پیاز|玉ねぎ|玉葱|たまねぎ|洋葱|洋蔥|양파|หัวหอม|soğan*|hành|zwiebeln?|cebollas?|oignons?|cebolas?|cipoll[ae]|cebul*'],
  ['garlic', 'लहसुन|чеснок*|ثوم|سیر|ニンニク|にんにく|大蒜|蒜|마늘|กระเทียม|sarımsak*|tỏi|knoblauch|ajos?|ail|alho|aglio|czosn*|bawang putih'],
  ['potato', 'आलू|картоф*|картошк*|بطاطس|じゃがいも|土豆|감자|patates|kartoffeln?|patatas?|papas|pommes de terre|batatas?|patate'],
  ['root vegetables', 'जड़ वाली सब्जियां|जड़ वाली सब्ज़ियाँ|कंदमूल|根菜'],
  ['meat', 'मांस|मांसाहार|मीट|мясо|мяса|لحم|لحوم|گوشت|肉|お肉|고기|เนื้อสัตว์|et ürünleri|thịt|fleisch|carnes?|viandes?|mięs*|vlees|daging'],
  ['pork', 'सूअर|सुअर|पोर्क|свинин*|خنزير|لحم الخنزير|گوشت خوک|豚肉|猪肉|豬肉|돼지고기|หมู|domuz*|thịt heo|thịt lợn|schweinefleisch|cerdo|porc|porco|maiale|wieprzowin*|babi'],
  ['beef', 'गोमांस|बीफ|говядин*|لحم بقر|牛肉|소고기|쇠고기|เนื้อวัว|rindfleisch|bœuf|manzo|wołowin*'],
  ['chicken', 'चिकन|मुर्गा|курин*|куриц*|دجاج|鶏肉|鸡肉|雞肉|닭고기|ไก่|tavuk|hähnchen|pollo|poulet|frango'],
  ['fish', 'मछली|рыб*|سمك|ماهی|魚|鱼|생선|ปลา|balık*|cá|fisch|pescados?|poissons?|peixes?|pesce|ryb*|ikan'],
  ['shellfish', 'झींगा|морепродукт*|مأكولات بحرية|محار|甲殻類|貝類|海鲜|海鮮|贝类|貝|조개|갑각류|해산물|อาหารทะเล|deniz ürünleri|hải sản|meeresfrüchte*|mariscos?|fruits de mer|crustac*|frutos do mar|frutti di mare|crostacei|owoce morza'],
  ['alcohol', 'शराब|алкогол*|كحول|アルコール|お酒|酒精|알코올|แอลกอฮอล์|alkol*|alkohol*|alcool*'],
  // yes and no
  ['no allergies', 'アレルギーなし|アレルギーはありません|アレルギーはない|没有过敏|沒有過敏|无过敏|알레르기 없음|알레르기가 없*'],
  ['allergy', 'एलर्जी|अलर्जी|एलर्जिक|аллерг*|алерг*|حساسية|حساسیت|حساسيه|アレルギー|过敏|過敏|알레르기|알러지|แพ้|alerji*|dị ứng|allergi*|alergi*|alérgi*|uczulen*|uczulon*'],
  ['severe', 'गंभीर|сильн*|тяжел*|شديدة|شدید|重度|ひどい|심한|ciddi|şiddetli|schwere?|starke?|graves?|sévères?|grave|forte'],
  ['cannot eat', '食べられません|食べられない|食べれない|食べません|食べない|不能吃|不吃|못 먹*|안 먹*|กินไม่ได้|ไม่กิน|yiyemiyor*|yemiyor*|yemiyoruz|tidak makan|tidak bisa makan|không ăn'],
  ['no', 'नहीं|नही|ना|मत|न|нет|не|нельзя|ни|لا|بدون|ليس|من غير|بدونِ|نه|抜き|なし|ダメ|だめ|不要|没有|沒有|不能|不|없이|없는|ไม่|ไม่มี|hayır|yok|değil|không|nein|nicht|keine?n?|sin|pas|non|não|sem|senza|nie|zonder|geen|tanpa|tidak'],
  ['without', 'बिना|बगैर|без|بلا|ohne|sans|bez|olmadan'],
  ['only', 'सिर्फ|सिर्फ़|केवल|только|فقط|だけ|のみ|只|만|เท่านั้น|sadece|nur|solo|sólo|seulement|uniquement|somente|só|solamente|tylko|alleen|hanya'],
  ['eat', 'खाते|खाती|खाता|खाना|खाने|खा|едим|ем|ест|есть|ест*|كل|نأكل|آكل|يأكل|食べる|食べます|吃|먹*|กิน|yerim|yeriz|yiyor*|ăn|essen|esse|isst|come|como|comemos|comen|comer|mange|mangeons|mangent|manger|mangia|mangio|mangiamo|mangiano|mangiare|jem|jemy|eten|makan'],
  ['food', 'भोजन|आहार|еда|еду|пищ*|طعام|الطعام|أكل|غذا|料理|食事|食物|餐|음식|อาหาร|yemek*|đồ ăn|speisen?|comidas?|nourriture|repas|cibo|jedzeni*|eten|makanan'],
  ['allowed', 'ठीक|चलेगा|можно|нормально|مسموح|大丈夫|可以|괜찮*|ได้|tamam|erlaubt|permitido|permis|permesso'],
  // who, how and the small words between
  ['i', 'मैं|हम|हमें|मुझे|हमको|मुझको|हमारे|हमारी|मेरे|मेरी|मेरा|हमारा|я|мы|нам|мне|нас|меня|у|моя|мой|моей|моего|نحن|أنا|انا|لدي|لدينا|عندي|عندنا|ابني|ابنتي|زوجتي|من|ما|私|私たち|我|我们|我們|저|저희|우리|제|ผม|ฉัน|เรา|ben|biz|bizim|benim|tôi|chúng tôi|ich|wir|mein|meine|unser|unsere|habe|haben|hat|yo|nosotros|mi|mis|tengo|tenemos|tiene|soy|somos|es|je|j\'ai|nous|avons|mon|ma|mes|suis|sommes|eu|nós|meu|minha|tenho|temos|tem|sou|io|noi|mio|mia|abbiamo|ho|ha|sono|siamo|mam|mamy|jestem|jesteśmy|saya|kami|anak'],
  ['son', 'बेटा|बेटे|बेटी|पत्नी|पति|बच्चा|बच्चे|बच्चों|दोनों|сын|сына|дочь|дочери|жена|муж|ребенок|ребёнок|ребенка|息子|娘|妻|夫|子供|子ども|儿子|女儿|孩子|太太|先生|아들|딸|아내|남편|아이|oğlum*|kızım*|eşim*|sohn|tochter|frau|mann|kind|kinder|hijo|hija|esposa|marido|fils|fille|femme|mari|enfants?|filho|filha|mulher|figlio|figlia|moglie|marito|syn|córka|żona|mąż'],
  ['is', 'है|हैं|हूं|हूँ|हो|चाहिए|चाहते|चाहती|से|को|का|की|के|में|पर|भी|कोई|कुछ|वाला|वाली|वाले|बहुत|это|для|от|на|в|с|к|очень|في|من|إلى|على|هو|هي|من|جدا|の|は|が|を|に|で|も|です|ます|があります|あります|があり|的|了|是|对|對|有|很|은|는|이|가|을|를|에|있어요|있습니다|이에요|예요|입니다|için|var|çok|der|die|das|den|dem|des|auf|gegen|sehr|bitte|ist|sind|el|la|los|las|al|del|de|a|muy|por favor|le|les|du|des|au|aux|à|l|d|très|s\'il vous plaît|o|os|as|da|do|dos|das|ao|muito|il|lo|gli|i|di|dei|delle|degli|alle|ai|agli|allo|alla|molto|na|jest|są|bardzo|tak']
];
const AND = /\s+(?:और|तथा|एवं|व|या|и|или|و|أو|او|ve|veya|và|hoặc|und|oder|sowie|noch|y|e|ni|et|ou|nem|né|oraz|lub|ani|i|dan|atau|en|of)\s+/iu;

const NO_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u;
const EDGE = '[\\p{L}\\p{M}\\p{N}]';
const READ = new Map<string, string>();
const whole: string[] = [];
const open: string[] = [];
const ENDINGS: [RegExp, string][] = [];
for (const [english, list] of WORDS) {
  for (const word of list.split('|')) {
    if (/[*?[\]]/.test(word) && !NO_SPACES.test(word)) ENDINGS.push([new RegExp(`(?<!${EDGE})${word.replace(/\*/g, `${EDGE}*`)}(?!${EDGE})`, 'giu'), english]);
    else {
      const bare = word.replace(/\*$/, '').normalize('NFC').toLowerCase();
      if (!READ.has(bare)) READ.set(bare, english);
      (NO_SPACES.test(bare) ? open : whole).push(bare.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    }
  }
}
const longest = (a: string, b: string) => b.length - a.length;
/** Written without spaces: found anywhere, the longest word first. One letter alone only ever joins others. */
const OPEN = new RegExp(open.sort(longest).join('|'), 'gu');
const WHOLE = new RegExp(`(?<!${EDGE})(?:${whole.sort(longest).join('|')})(?!${EDGE})`, 'giu');
/** Words only an English note has: none of them means something in another language listed here. */
const ENGLISH = /\b(?:the|and|are|can't|cannot|can|not|allergic|allergy|allergies|without|my|our|eats?|eating|free|only|foods?|any|with|for|to|low|high|some|nothing|anything|everything|except|but|never|avoids?|veg|meat|nuts?|peanuts?|eggs?|milk|pork|fish|daughter|wife|husband|i'm|i am|he|she|they|does|doesn't|don't|have)\b/gi;
const FOREIGN_LETTERS = /[^\p{Script=Latin}\p{N}\p{P}\p{Z}\p{S}\p{Cc}]/u;

/** Does this note need reading in another language? An English one is never touched: "no" and "the" are what they are. */
export const isEnglishNote = (note: string): boolean =>
  !FOREIGN_LETTERS.test(note) && (note.match(ENGLISH)?.length ?? 0) >= (note.match(WHOLE)?.length ?? 0) + ENDINGS.reduce((n, [re]) => n + (note.match(re)?.length ?? 0), 0);

/** The words of one remark that are known here, in English and in their place; the rest as they were. */
export const inEnglish = (remark: string): string => {
  const said = ENDINGS.reduce((t, [re, english]) => t.replace(re, ` ${english} `), remark.normalize('NFC').replace(OPEN, (w) => ` ${READ.get(w.toLowerCase()) ?? w} `).replace(WHOLE, (w) => ` ${READ.get(w.toLowerCase()) ?? w} `));
  // "कोई एलर्जी नहीं" says "allergy no" and means none.
  return said.replace(/\s+/g, ' ').trim().replace(/^(?:is )*allergy (?:is )*no(?: is)*$/, 'no allergies');
};
export const splitAnd = (part: string): string[] => part.split(AND);
