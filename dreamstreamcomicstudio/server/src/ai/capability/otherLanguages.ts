// The same wishes as intents.ts, in Spanish, French, German, Portuguese and Hindi: enough of the words people use for a
// tool to be on the menu. What is not found here is still a call of open_toolbox away, asked for in English. Every gap has
// a longest length, so a long message costs nothing.

import { DOSING_ABROAD, DOSING_HINDI, NAMES_ABROAD, NAMES_HINDI, WORDS_ABROAD, WORDS_HINDI } from '../../../../shared/medicines/known.js';

/** Without accents and without the dot under a Hindi letter: people leave both out. */
const plain = (text: string): string => text.normalize('NFD').replace(/[\u0300-\u036f\u093c]/g, '').normalize('NFC');
const fold = (text: string): string => plain(text.slice(0, 600)).toLowerCase().replace(/[’`]/g, "'");
const NEAR = '[^.?!\\n]{0,60}';
const any = (...parts: string[]): RegExp => new RegExp(plain(parts.join('|')));
/** Both, in either order, within a sentence. */
const both = (a: string, b: string): string => `\\b(?:${a})\\b${NEAR}\\b(?:${b})\\b|\\b(?:${b})\\b${NEAR}\\b(?:${a})\\b`;
/** `\b` does not know the letters of Hindi. A word may go on ("दवाई"), unless END follows it: "कारण" is no car. */
const START = '(?<![\\u0900-\\u097f])';
const END = '(?![\\u0900-\\u097f])';
const bothHindi = (a: string, b: string): string => `${START}(?:${a})${NEAR}${START}(?:${b})|${START}(?:${b})${NEAR}${START}(?:${a})`;
const HINDI_CAR = `(?:कार|कारें|कारों|गाड़ी|गाड़ियां)${END}`;

/**
 * Two of these and the message is English, which intents.ts reads: many names (aspirin, laptop, eclipse) are the same.
 * Not "a", "is", "for" or "to": those are words in Portuguese, French or Hindi too.
 */
const ENGLISH = /\b(?:the|and|with|what|which|how|when|my|can|should|does|best|of|this|that|about|you|write)\b/g;
const isEnglish = (t: string): boolean => new Set(t.match(ENGLISH)).size > 1;

/** Something to write or draw, not to look up. */
const MAKING = any('\\b(?:escrib\\w*|dibuj\\w*|poemas?|cuento|cancion|ecri[st]\\w*|redige\\w*|dessine\\w*|poemes?|histoire|chanson|schreib\\w*|zeichne\\w*|gedicht\\w*|geschichte|escrev\\w*|desenh\\w*|conto|traduc\\w*|traduz\\w*|ubersetz\\w*|tradui\\w*)\\b|कविता|कहानी|गाना|चित्र बना|निबंध');
const SHARES = any('\\b(?:acciones|bolsa|actions en bourse|en bourse|aktien?|borse|acoes|na bolsa)\\b|शेयर');
const VEHICLE = 'coches?|carros?|autos?|voitures?|wagen|gebrauchtwagen|elektroauto|fahrzeuge?|camionetas?|furgonetas?|bicis?|bicicletas?|velos?|fahrrad|mietwagen|moto';

const RENTING = 'alquil\\w+|rentar|arrendar|alugar|aluguel|arrendamento|louer|locataire|mieten?|zur miete';
const BUYING = 'compra\\w*|acheter|achat|kaufen|kauf|adquirir';
const MORTGAGE = 'hipotec\\w*|financiamento (?:imobiliario|da casa|do apartamento|de imovel)|credito (?:habitacao|imobiliario|hipotecario)|(?:pret|emprunt|credit) immobilier|hypothek\\w*|baufinanzierung|immobilienkredit|baukredit|home loan';
const LOAN_SUMS = 'cuotas?|mes|mensual\\w*|paga\\w*|interes\\w*|amortiza\\w*|parcelas?|prestacao|mensalidade|juros|mensualites?|rembours\\w*|interets|taux|monatsrate|rate|monatlich\\w*|zins\\w*|tilgung|sondertilgung|emi|calcul\\w*|rechn\\w*|berechn\\w*|anos|ans|jahren?|\\d{5,}|\\d{2,3}[. ]\\d{3}';
const HOME = 'casas?|pisos?|departamento|apartamentos?|viviendas?|imove(?:l|is)|maisons?|appartements?|logement|haus|wohnung|eigenheim|immobilie|flat|ghar|makan';
const HOMES = any(
  both(RENTING, BUYING),
  both(MORTGAGE, LOAN_SUMS),
  '\\bmonatsrate\\b[^?!\\n]{0,60}\\b(?:kredit|darlehen)\\b|\\b(?:kredit|darlehen)\\b[^?!\\n]{0,60}\\bmonatsrate\\b',
  `\\b(?:que|cuanta|quelle|que tipo de|wie viel|welches|welche)\\b[^.?!\\n]{0,20}\\b(?:${HOME})\\b[^.?!\\n]{0,20}\\b(?:puedo|podemos|puis-je|je peux|posso|kann ich|konnen wir)\\b|\\bcombien (?:puis-je|je peux|peut-on) emprunter\\b|\\bquanto posso financiar\\b`,
  '\\bghar\\b[^.?!\\n]{0,40}\\bkharid\\w*|\\bkharid\\w*\\b[^.?!\\n]{0,40}\\b(?:rent|kiraye?)\\b',
  bothHindi('किराय|किराए', 'खरीद'),
  bothHindi('होम लोन|गृह ऋण', 'किस्त|ब्याज|ईएमआई|emi|\\d')
);
/** What a landlord may do, and things that are hired for a day. */
const NOT_HOMES = any(`\\b(?:${VEHICLE}|casero|arrendador|proprietaire|vermieter|senhorio|traje|smoking|costume|anzug)\\b|मकान मालिक|${START}${HINDI_CAR}`);

const TONIGHT = 'esta noche|hoy|de noche|a simple vista|ce soir|cette nuit|visibles?|a l\'oeil nu|heute|nachts?|abend|sichtbar|sieht man|esta noite|hoje|a noite|visive(?:l|is)|se ven?|ver';
const SKY = any(
  both('planetas?|planetes?|planeten?|jupiter|saturno?|saturne|venus|marte', TONIGHT),
  '\\bcielo (?:nocturno|estrellado|esta noche|de esta noche)\\b|\\bceu (?:noturno|estrelado|esta noite|hoje)\\b|\\bciel (?:nocturne|etoile|ce soir|cette nuit)\\b|\\bnachthimmel\\b|\\bsternenhimmel\\b',
  both('en el cielo|no ceu|dans le ciel|am himmel', 'ver|veo|brill\\w*|brilh\\w*|luz|voir|voit|lumiere|etoiles?|sehe|sieht|hell\\w*|licht|estrellas?|estrelas?|stern\\w*'),
  '\\beclipses? (?:de|en|em|a|au|solar(?:es)?|lunar(?:es)?|solaire|lunaire|total(?:e)?|parcial|visible|visivel)\\b|\\b(?:proxim[oa]|prochaine?|el|l\'|o|un|uma?|une) ?eclipse\\b|\\b(?:sonnen|mond)finsternis\\w*',
  '\\blluvia de (?:estrellas|meteoros)\\b|\\bchuva de (?:estrelas|meteoros)\\b|\\bpluie (?:d\'etoiles|de meteores)\\b|\\b(?:etoiles filantes|estrellas? fugaces|estrellas? fugaz|estrelas? cadentes?|sternschnuppen?|meteorschauer|perseidas|geminidas|perseides|geminides|perseiden|geminiden)\\b',
  '\\bauroras? boreal(?:es|is)?\\b|\\baurores? boreales?\\b|\\b(?:polar|nord)licht\\w*',
  '\\b(?:luna llena|lua cheia|pleine lune|vollmond|neumond|luna nueva|lua nova|nouvelle lune)\\b|\\bfases? (?:de la luna|lunar(?:es)?|da lua)\\b|\\bphases? (?:de la lune|lunaires?)\\b|\\bmondphasen?\\b',
  both('estacion espacial|estacao espacial|station spatiale|raumstation', 'ver|pasa\\w*|passa\\w*|voir|sehen|uberflug|uberfliegt|cuando|quando|quand|wann|visible|quelle heure|que horas?'),
  both('estrella|estrela|etoile|stern', 'brillante|brilhante|brillante|heller?|lua|luna|lune|mond'),
  'आसमान में|आकाश में|(?:चंद्र|सूर्य|चन्द्र) ?ग्रहण|ग्रहण कब|पूर्णिमा|उल्का|\\b(?:chandra|surya) grahan\\b|\\b(?:aasman|asman|aasmaan) (?:me|mein)\\b'
);
const NOT_SKY = any('\\b(?:horoscop\\w*|zodia\\w*|signos?|sternzeichen|astrolog\\w*|films?|pelicula|filme|saga|musique|musica|lyrics|letra|java|ide|plugin|instal\\w*|windows)\\b|राशि|फिल्म');

const GOODS =
  'lavavajillas|lavaplatos|lavadoras?|secadoras?|neveras?|refrigerador|frigorifico|portatil(?:es)?|ordenador(?:es)?|computadoras?|movil(?:es)?|celular(?:es)?|auriculares|audifonos|televisor(?:es)?|aspirador(?:as?)?|cafeteras?|freidoras?|microondas|colchon(?:es)?|zapatillas|tenis|mochilas?|maletas?|bicicletas?|camaras?|teclados?|altavo(?:z|ces)|cochecito|' +
  'lave[- ]vaisselle|lave[- ]linge|seche[- ]linge|refrigerateur|frigo|ordinateur|pc portable|telephone|casque|ecouteurs|televiseur|aspirateur|cafetiere|machine a cafe|friteuse|micro[- ]ondes|matelas|baskets|chaussures|sac a dos|valise|velo|appareil photo|clavier|enceinte|tablette|poussette|' +
  'geschirrspuler|spulmaschine|waschmaschine|trockner|kuhlschrank|laptops?|notebooks?|handys?|smartphones?|kopfhorer|fernseher|staubsauger|kaffeemaschine|fritteuse|heissluftfritteuse|mikrowelle|matratze|burostuhl|laufschuhe|schuhe|rucksack|koffer|fahrrad|kamera|tastatur|lautsprecher|tablets?|kinderwagen|' +
  'lava[- ]loucas|maquina de lavar|geladeira|telemovel|fones?(?: de ouvido)?|televisao|cafeteira|fritadeira|air ?fryer|micro[- ]ondas|colchao|mala|cameras?|caixa de som|carrinho de bebe|monitor(?:es)?';
const CHOICE =
  'mejor(?:es)?|recomiend\\w*|recomendac\\w*|recomend\\w*|cual|barat\\w+|menos de|comprar|vale la pena|meilleure?s?|recommand\\w*|conseill\\w*|quel(?:le)?s?|pas cher|moins de|acheter|comparatif|beste[rsn]?|empfehl\\w*|empfiehl\\w*|welche[rsn]?|gunstig\\w*|kaufen|lohnt|melhor(?:es)?|qual|vale a pena|silencios\\w*|leise\\w*';
const PRODUCTS = any(both(GOODS, CHOICE), bothHindi('फ्रिज|वॉशिंग मशीन|लैपटॉप|मोबाइल|फोन|हेडफोन|टीवी|जूते|मिक्सर|कूलर', 'सबसे अच्छ|कौन सा|कौनसा|सस्त|खरीद|से कम'));
const NOT_PRODUCTS = any('\\b(?:no funciona|roto|rota|arreglar|reparar|ne marche|en panne|reparer|kaputt|repari\\w*|nao funciona|quebrad\\w*|consertar|numero de telephone|alquilar|louer|mieten|alugar)\\b|खराब|ठीक कर');

const CARS = any(
  both(
    VEHICLE.replace('|bicis?|bicicletas?|velos?|fahrrad|mietwagen|moto', ''),
    'mejor|cual|fiables?|gastan?|consum\\w*|barat\\w+|comprar|usados?|segunda mano|electricos?|hibridos?|quelle|occasion|consomm\\w*|electriques?|hybrides?|acheter|welche[rs]?|gunstig\\w*|verbrauch\\w*|unterhalt|zuverlassig\\w*|kaufen|hybrid|melhor|qual|economicos?|consomem?|seguros?'
  ),
  bothHindi(HINDI_CAR, 'कौन सी|कौनसी|माइलेज|खरीद|सबसे अच्छ')
);
const NOT_CARS = any(`\\b(?:${RENTING}|mietwagen|location|seguro de|versicherung|assurance|reparar|repari\\w*|juguete|spielzeug|jouet|brinquedo|retirad\\w*|rappel\\w*|ruckruf\\w*|hipotec\\w*)\\b|किराए`);

const MEDICINES = any(both(`${NAMES_ABROAD}|${WORDS_ABROAD}`, DOSING_ABROAD), bothHindi(`${NAMES_HINDI}|${WORDS_HINDI}`, DOSING_HINDI));

const RECALLS = any(
  '\\bretirad[oa]s? del mercado\\b|\\bretirado del mercado\\b|\\bretirada (?:de|del) (?:productos?|mercado|lotes?)\\b|\\bretir\\w+ del mercado\\b|\\balerta alimentaria\\b',
  '\\brappel (?:de )?(?:produits?|conso\\w*|lots?)\\b|\\b(?:ete|est|sont|fait l\'objet d\'un) rappele?e?s?\\b|\\brappel conso\\b',
  '\\bruckruf\\w*|\\bzuruckgerufen\\b|\\bproduktruckruf\\w*',
  both('rappels?', 'voiture|siege auto|jouet|aliment|poussette|lit bebe'),
  '\\brecolhid[oa]s? do mercado\\b|\\brecolhimento (?:de|do) (?:produtos?|lotes?)\\b|\\bfoi (?:recolhid[oa]|chamad[oa] para recall)\\b',
  'वापस मंगा|रिकॉल'
);
/** The German word for it is also a call back on the telephone. */
const NOT_RECALLS = any('\\b(?:vereinbar\\w*|bitten? um|telefon\\w*|anruf\\w*)\\b');
const CLAIMS = any(
  '\\bes (?:verdad|cierto) que\\b|\\bmito o (?:realidad|verdad)\\b|\\bes un mito\\b',
  '\\best[- ]ce vrai\\b|\\bc\'est vrai que\\b|\\best-il vrai\\b|\\bmythe ou\\b|\\bvrai ou faux\\b',
  '\\bstimmt es,? dass\\b|\\bist es wahr\\b|\\bstimmt das,? dass\\b|\\bmythos oder\\b|\\bist es ein mythos\\b',
  '\\be verdade que\\b|\\be mito (?:que|ou)\\b|\\bmito ou verdade\\b',
  'क्या (?:यह|ये) सच|सच है कि|\\bkya (?:ye|yeh|yah) sach\\b'
);
const BOOKS = any(
  both('libros?|novelas?', 'recomiend\\w*|recomendac\\w*|leer|parecid\\w*|similar(?:es)?|corta'),
  both('livres?|romans?', 'lire|recommand\\w*|conseill\\w*|ressembl\\w*'),
  both('bucher|buch|romane?', 'lesen|empfehl\\w*|empfiehl\\w*|ahnlich\\w*|lekture'),
  both('livros?|romances?', 'ler|recomend\\w*|parecid\\w*|suger\\w*|indica\\w*'),
  bothHindi('किताब|उपन्यास', 'पढ़|सुझा|सबसे अच्छ')
);
const GAMES = any(
  both(
    'steam|gog|epic games|videojuegos?|juegos? (?:de|para) (?:el )?(?:pc|ordenador|computadora)|jeux? (?:video|pc|sur pc)|(?:pc-?|computer|video)spiele?|jogos? (?:de|para|no) (?:o )?(?:pc|computador)|videogames?',
    'ofertas?|rebajas?|rebajad\\w*|descuentos?|barat\\w+|soldes?|promos?|promotions?|reductions?|pas chers?|angebote?|rabatt\\w*|reduziert|gunstige?|billige?|promoc\\w*|descontos?'
  )
);
/** For a console the source has no prices. */
const NOT_GAMES = /\b(?:playstation|ps[45]|xbox|nintendo|switch|consolas?|konsolen?)\b/;
const RECIPES = any(
  '\\brecetas?\\b|\\bque (?:puedo|podemos|podria) (?:cocinar|hacer de (?:cenar|comer))\\b|\\bcomo (?:se )?(?:cocina\\w*|prepar\\w*|hace\\w*|hago) (?:un |una |el |la |los |las )?(?:sopa|paella|tortilla|arroz|pollo|pan|guiso|salsa|lentejas|pasta|gazpacho|tacos?|torta|tarta|flan)\\b',
  '\\brecettes?\\b|\\bque (?:puis-je|peut-on|je peux) cuisiner\\b|\\bcomment (?:faire|preparer|cuisiner|cuire) (?:un |une |le |la |les |du |des |de la )?(?:soupe|gateau|poulet|riz|pain|crepes?|quiche|ratatouille|sauce|tarte|pates|omelette)\\b',
  '\\brezepte?\\b|\\bwas (?:kann|soll|konnte) ich\\b[^.?!\\n]{0,40}\\bkochen\\b|\\bwie (?:koche|backe|mache|macht) (?:ich |man )?(?:eine?n? )?\\w*(?:suppe|kuchen|brot|reis|sosse|hahnchen|auflauf|nudeln|knodel|gulasch)\\b',
  '\\breceitas?\\b|\\bo que (?:posso|da para|podemos) (?:cozinhar|fazer (?:para|de) (?:jantar|almoco))\\b|\\bcomo (?:fazer|preparar|cozinhar) (?:um |uma |o |a )?(?:sopa|bolo|arroz|feijoada|feijao|frango|pao|moqueca|farofa)\\b',
  'रेसिपी|बनाने की विधि|\\bkaise (?:banaye|banate|banaen)\\b|क्या (?:पकाऊ|बनाऊ|पका)'
);
/** A doctor's paper and a firm's income go by the same word. */
const NOT_RECIPES = /\b(?:receta medica|receta del medico|(?:sin|con) receta|despesas|depenses|arzt|apotheke|receita (?:federal|medica|liquida|bruta|da empresa|total|tributaria)|auf rezept|ohne rezept|recettes? (?:fiscales?|publiques?|de l'etat))\b/;
const DRINKS = any(both('coctel(?:es)?|cocktails?|coquete(?:l|is)|caipirinha|mojito', 'recetas?|recettes?|rezepte?|receitas?|como|comment|wie'));

const WEATHER = any(
  '\\bque tiempo (?:hace|hara|va a hacer|hay)\\b|\\b(?:va a llover|llovera|pronostico del tiempo|previsao do tempo|vai chover|como esta o tempo|previsions? meteo|meteo|va-t-il pleuvoir|quel temps (?:fait|fera)|wetter\\w*|regnet es|mausam)\\b',
  'मौसम|बारिश होगी'
);

const WISHES: readonly [tools: string[], wants: RegExp, not?: RegExp][] = [
  [['read_medicine_label'], MEDICINES],
  [['check_recalls'], RECALLS, NOT_RECALLS],
  [['rent_or_buy'], HOMES, NOT_HOMES],
  [['sky_tonight'], SKY, NOT_SKY],
  [['compare_cars'], CARS, NOT_CARS],
  [['find_game_deals'], GAMES, NOT_GAMES],
  [['find_products'], PRODUCTS, NOT_PRODUCTS],
  [['search_books'], BOOKS],
  [['check_claim'], CLAIMS],
  [['get_weather'], WEATHER],
  [['find_cocktail'], DRINKS],
  [['find_recipe', 'cook_along'], RECIPES, NOT_RECIPES]
];

/** The tools a message asks for in one of these languages. */
export const otherLanguageTools = (text: string): string[] => {
  const t = fold(text || '');
  if (isEnglish(t) || MAKING.test(t) || SHARES.test(t)) return [];
  return WISHES.flatMap(([tools, wants, not]) => (wants.test(t) && !not?.test(t) ? tools : []));
};
