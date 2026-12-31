import { describe, expect, it } from 'vitest';
import { askedTools } from './intents.js';
import { otherLanguageTools } from './otherLanguages.js';
import { toolsForNeed } from './toolbox.js';
import { composeToolset } from './toolset.js';
import type { CapabilityState } from './abilities.js';

const menu = (text: string): string[] => composeToolset({ text, max: 13, linked: [], linkedTools: [], savesBoards: true });

const ASKED: Record<string, string[]> = {
  rent_or_buy: [
    '¿Me conviene alquilar o comprar un piso de 400 mil euros en Madrid?', '¿Cuánto pagaría al mes por una hipoteca de 200.000 € al 3%?', '¿Qué casa puedo comprar si gano 3.000 al mes?',
    'Vaut-il mieux louer ou acheter un appartement à 300 000 € à Lyon ?', 'Quelles mensualités pour un prêt immobilier de 250 000 € sur 25 ans ?', 'Combien puis-je emprunter avec 3 500 € par mois ?',
    'Mieten oder kaufen? Die Wohnung kostet 450.000 € in München', 'Wie hoch ist die Monatsrate für 300.000 Euro Kredit zu 3,8 %?', 'Lohnt sich eine Sondertilgung bei meiner Hypothek?',
    'Alugar ou comprar um apartamento de 500 mil reais em São Paulo?', 'Qual a parcela de um financiamento imobiliário de 300 mil em 30 anos?', 'Se for alugar a casa ou comprar, o que compensa mais?',
    'घर खरीदूं या किराए पर रहूं? फ्लैट 50 लाख का है', '50 लाख के होम लोन की किस्त कितनी होगी?', 'Ghar kharidna chahiye ya rent pe rehna? 50 lakh ka flat hai', 'Is ghar ko kharidna chahiye to kist kitni hogi?'
  ],
  sky_tonight: [
    '¿Qué planetas se ven esta noche?', '¿Cuándo es el próximo eclipse en Madrid?', '¿Cuándo es la lluvia de estrellas?', 'Que peut-on voir dans le ciel ce soir ?', 'À quelle heure passe la Station spatiale internationale ?', 'Quand est la pleine lune ?',
    'Welche Planeten sieht man heute Nacht?', 'Wann ist die nächste Sonnenfinsternis in Berlin?', 'Kann man heute Polarlichter sehen?', 'Que estrela brilhante é essa perto da lua?', 'Quando é a próxima lua cheia?',
    'आज रात आसमान में क्या दिखेगा?', 'अगला चंद्र ग्रहण कब है?'
  ],
  find_products: ['¿Cuál es el mejor lavavajillas silencioso por menos de 700 euros?', 'Quel lave-vaisselle silencieux à moins de 700 euros ?', 'Welche Kopfhörer unter 100 Euro sind gut?', 'Qual a melhor geladeira até 3 mil reais?', 'सबसे अच्छा फ्रिज कौन सा है 30000 से कम में?'],
  compare_cars: ['¿Qué coche de segunda mano gasta menos, un Golf o un Corolla?', 'Quelle voiture hybride d’occasion acheter ?', 'Welches Auto ist günstiger im Unterhalt, Golf oder Corolla?', 'Qual carro usado é mais econômico?', 'कौन सी कार का माइलेज सबसे अच्छा है?', 'नई गाड़ी कौन सी खरीदूं?'],
  read_medicine_label: ['¿Puedo tomar ibuprofeno con warfarina?', 'Puis-je prendre du paracétamol avec de l’alcool ?', 'Darf man Ibuprofen und Aspirin zusammen nehmen?', 'Posso tomar ibuprofeno com álcool?', 'क्या पैरासिटामोल शराब के साथ ले सकते हैं?'],
  check_recalls: ['¿Han retirado del mercado esta cuna?', 'Est-ce que ce lait a été rappelé ?', 'Gibt es einen Rückruf für diesen Kindersitz?', 'Este leite foi recolhido do mercado?'],
  check_claim: ['¿Es verdad que el café frena el crecimiento?', 'Est-ce vrai que le café empêche de grandir ?', 'Stimmt es, dass Kaffee das Wachstum hemmt?', 'É verdade que café atrapalha o crescimento?', 'क्या यह सच है कि कॉफी से लंबाई रुकती है?'],
  search_books: ['Recomiéndame una novela corta y divertida', 'Un roman court et drôle à lire ce week-end', 'Welches Buch soll ich als Nächstes lesen?', 'Me recomende um livro curto', 'कोई अच्छी किताब सुझाओ'],
  find_game_deals: ['¿Qué ofertas hay en Steam esta semana?', 'Des jeux vidéo pas chers sur Steam ?', 'Gibt es gute Angebote auf Steam?', 'Quais jogos de PC estão em promoção?'],
  find_recipe: ['¿Qué puedo cocinar con pollo y arroz?', 'Une recette de soupe aux lentilles', 'Was kann ich mit Hähnchen und Reis kochen?', 'Receita de feijoada', 'दाल की रेसिपी बताओ'],
  get_weather: ['¿Qué tiempo hace en Sevilla?', 'Quel temps fera-t-il demain à Lyon ?', 'Wie wird das Wetter morgen in Berlin?', 'Vai chover amanhã em Lisboa?', 'कल दिल्ली का मौसम कैसा रहेगा?']
};

describe('people ask in their own language', () => {
  it.each(Object.entries(ASKED).flatMap(([tool, asked]) => asked.map((text) => [tool, text])))('%s is on the menu for “%s”', (tool, text) => expect(menu(text)).toContain(tool));

  it.each([
    'Escribe un poema sobre la luna llena', 'Alquilar un coche en Roma o comprar un pase', 'Mi casero quiere subir el alquiler, ¿qué puedo decir?', 'Necesito una receta médica', 'Instalar Eclipse en Windows',
    'Écris une histoire sur les étoiles filantes', 'Louer une voiture à Nice ou acheter un billet de train', 'Les recettes et dépenses de l’État', 'Mon lave-vaisselle ne marche pas, quel filtre nettoyer ?',
    'Schreib ein Gedicht über den Vollmond', 'Auto mieten oder kaufen?', 'Brauche ich dafür ein Rezept vom Arzt?', 'Bitte um Rückruf unter dieser Nummer', 'Soll ich Aktien kaufen oder mieten?',
    'Escreva um conto sobre a lua cheia', 'Alugar carro em Lisboa ou comprar bilhete de trem?', 'As receitas e despesas da empresa', 'चांद पर एक कविता लिखो', 'सरकार ने क्या फैसला लिया?', 'भारत सरकार की सबसे अच्छी योजना कौन सी है?', 'मेरा मकान मालिक किराया बढ़ाना चाहता है'
  ])('nothing for “%s”', (text) => expect(otherLanguageTools(text)).toEqual([]));

  it('leaves English to the English words', () => {
    for (const text of ['Write a story about aspirin and alcohol', 'What is the best way to install Eclipse?', 'The hotel ensemble cast and a paracetamol joke']) expect(otherLanguageTools(text), text).toEqual([]);
  });
});

describe('open_toolbox finds the same tools', () => {
  const state: CapabilityState = { signedIn: true, withheld: false, linked: [], connectable: [], picture: 'offer', readsAccounts: true, boards: true, drafts: false, design3d: true };
  it.each([
    ['rent_or_buy', 'rent or buy a home'], ['rent_or_buy', 'monthly payment on a home loan'], ['sky_tonight', 'which planets are visible tonight'], ['read_medicine_label', 'medicine leaflet for ibuprofen'], ['check_recalls', 'product recall for a crib'],
    ['check_claim', 'check whether a claim is true'], ['search_books', 'find a book to read'], ['compare_cars', 'compare two cars'], ['find_game_deals', 'PC game prices'], ['find_recipe', 'a recipe for lentil soup'], ['cook_along', 'cook step by step with timers'], ['find_products', 'compare dishwashers to buy'],
    ['sky_tonight', '¿Qué planetas se ven esta noche?'], ['rent_or_buy', 'Mieten oder kaufen?']
  ])('%s for “%s”', (tool, need) => expect(toolsForNeed(need, state).slice(0, 4)).toContain(tool));
});

describe('the home and kitchen words in English', () => {
  it.each(['What would my monthly payment be on a 400k loan at 6.5% for 30 years?', 'We pay 1,800 in rent. Would it be smarter to own?', 'My mortgage is 350,000 at 6%. When does PMI end?'])('%s', (text) => expect(menu(text)).toContain('rent_or_buy'));
  it.each(['How do I make lentil soup?', 'how do you roast a chicken', 'What should I cook with chicken and rice?', 'how to make sourdough bread'])('%s', (text) => expect(menu(text)).toContain('find_recipe'));
  it.each(['What is the payment on a student loan over 20 years?', 'How do I make a website?', 'How do I make a pie chart in Excel?', 'China manufacturing PMI today', 'how do I make money online', 'how do I pay a parking ticket'])('nothing at home for “%s”', (text) =>
    expect(askedTools(text).filter((n) => ['rent_or_buy', 'find_recipe', 'cook_along'].includes(n))).toEqual([])
  );
});

it('reads a very long message in no time', () => {
  const long = `${'alquilar una casa con el cielo y los planetas '.repeat(3_000)} ${'lave vaisselle '.repeat(3_000)}`;
  const from = performance.now();
  for (let i = 0; i < 20; i++) askedTools(long);
  expect((performance.now() - from) / 20).toBeLessThan(150);
});
