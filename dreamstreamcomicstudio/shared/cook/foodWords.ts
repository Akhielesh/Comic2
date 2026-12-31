// What a food holds, as far as its name says. A name cannot show what is inside a packet, so there are two answers
// besides silence: it holds this ("yes"), or things of this kind often do ("maybe": then the packet has to be read).
// Nothing here says that a food is safe for an allergy.

export type Allergen = 'milk' | 'egg' | 'gluten' | 'nuts' | 'peanuts' | 'sesame' | 'soy' | 'fish' | 'shellfish';
/** What each is called in a line: "Has nuts". */
export const ALLERGENS: Record<Allergen, string> = { milk: 'milk', egg: 'egg', gluten: 'gluten', nuts: 'nuts', peanuts: 'peanuts', sesame: 'sesame', soy: 'soy', fish: 'fish', shellfish: 'shellfish' };
export type Holds = 'yes' | 'maybe' | null;

interface Words { yes: RegExp; maybe?: RegExp; /** Names that only sound like it: taken out before looking. */ not?: RegExp }
/** Bought ready made: what is in them differs from one maker to the next. */
const FROM_PLANTS = 'plant[- ]based|vegan|margarine|dairy[- ]free|meatless|meat[- ]free|veggie|vegetarian';
const BAKED = 'pastry|cakes?|cookies?|biscuits?|muffins?|brioche|croissants?|pancakes?|waffles?|batter|pizza|gnocchi|naan|scones?|doughnuts?|crackers?';

const WORDS: Record<Allergen, Words> = {
  milk: {
    yes: /\b(?:butter|milk|cream|cheeses?|cheddar|parmesan|parmigiano|pecorino|grana padano|mozzarella|burrata|feta|ricotta|mascarpone|gruy[e\u00e8]re|halloumi|paneer|brie|camembert|gouda|emmental|gorgonzola|roquefort|stilton|manchego|provolone|monterey jack|quark|skyr|labneh|kefir|yogh?urt|tzatziki|raita|buttermilk|ghee|cr[e\u00e8]me fra[i\u00ee]che|custard|half and half|whey|casein|dulce de leche|b[e\u00e9]chamel|alfredo|butterscotch|croissants?)\b/i,
    not: /\b(?:coconut|almond|oat|soya?|cashew|rice|hazelnut|hemp|pea|plant[- ]based|vegan|dairy[- ]free)\b(?:(?! and | or )[^,]){0,40}\b(?:milk|cream|yogh?urt|butter|cheese)\b|\b(?:peanut|almond|cashew|nut|cocoa|shea|apple) butter\b|\bbutter(?:nut\b| beans?\b| lettuce\b)|\bcream of tartar\b|\bcream crackers?\b|\bdairy[- ]free\b/gi,
    maybe: new RegExp(`\\b(?:pesto|chocolate|caramel|toffee|fudge|nougat|ranch|caesar|dressing|mashed potatoe?s?|creamy|bread|buns?|${BAKED}|margarine)\\b`, 'i')
  },
  egg: {
    yes: /\b(?:eggs?|yolks?|mayonnaise|mayo|aioli|hollandaise|b[e\u00e9]arnaise|meringues?|brioche|custard|carbonara)\b/i,
    not: /\b(?:vegan|egg[- ]free) (?:mayonnaise|mayo|aioli|meringues?|eggs?)\b/gi,
    maybe: new RegExp(`\\b(?:fresh pasta|(?<!(?:rice|glass|udon|soba) )noodles|tartare sauce|caesar|marshmallows?|nougat|quorn|breaded|meatballs?|${BAKED})\\b`, 'i')
  },
  gluten: {
    yes: /\b(?:flour|(?<!without )wheat(?![- ]free)|wheat ?(?:berries|germ|bran)|bread|bread ?crumbs?|panko|croutons?|sourdough|ciabatta|focaccia|brioche|baguettes?|bagels?|buns?|rolls|croissants?|pita|pitta|naan|roti|chapatis?|tortillas?|wraps?|dough|pizza|pasta|spaghetti|linguine|penne|fusilli|tagliatelle|macaroni|lasagn[ae]|rigatoni|fettuccine|farfalle|orecchiette|ravioli|tortellini|orzo|gnocchi|noodles|ramen|udon|couscous|bulg[ua]r|freekeh|semolina|barley|rye|seitan|malt|malted|beer|ale|stout|lager|soy sauce|hoisin|teriyaki|crackers?|pastry|filo|phyllo|farro|spelt|einkorn|kamut|matzo[h]?|biscuits?|cookies?|cakes?|muffins?|scones?|wafers?|pretzels?|graham|breaded|battered|tempura|doughnuts?|donuts?)\b/i,
    not: /\b(?:gluten|wheat)[- ]free\b[^,]*|\b(?:rice|corn|almond|coconut|buckwheat|chickpea|gram|tapioca|potato|cassava|glass|sweet potato|kelp|shirataki|konjac)\b(?:(?! and | or )[^,]){0,40}\b(?:flour|noodles|tortillas?|crackers?|pasta|cakes?)\b|\bpasta made of (?:corn|rice|lentils)\b|\b(?:rice|corn) (?:wraps?|paper)\b|\bginger (?:ale|beer)\b|\broot beer\b/gi,
    maybe: /\b(?:oats?|oatmeal|granola|muesli|soba|vermicelli|wrappers?|sausages?|meatballs?|burgers?|patties|stock|broth|bouillon|gravy|worcestershire|miso|curry paste|dressing|(?<!(?:apple|cranberry|tomato|fish|hot) )sauce|cornbread|quorn|surimi|crab ?sticks|cornflakes)\b/i
  },
  nuts: {
    yes: /\b(?:almonds?|walnuts?|cashews?|pecans?|hazelnuts?|pistachios?|macadamias?|pine ?nuts?|chestnuts?|nuts?|praline|marzipan|frangipane|nutella|amaretti|dukkah|romesco|baklava|nougat)\b/i,
    not: /\bwater chestnuts?\b|\bnut[- ]free\b|\bchestnut mushrooms?\b/gi,
    maybe: new RegExp(`\\b(?:pesto|granola|muesli|trail mix|chocolate|mole|cereal|cookies?|cakes?|${FROM_PLANTS})\\b`, 'i')
  },
  peanuts: { yes: /\b(?:peanuts?|groundnuts?|monkey nuts?|satay)\b/i, not: /\bpeanut[- ]free\b/gi, maybe: /\b(?:nuts|nut butter|granola|trail mix|mole|chocolate|cereal|arachis)\b/i },
  sesame: { yes: /\b(?:sesame|tahini|hummus|houmous|halv?ah?|za'?atar|gomasio|furikake|dukkah|benne)\b/i, maybe: /\b(?:burger buns?|buns|bagels?|falafel|crackers?|hoisin|breadsticks|bread ?crumbs?)\b/i },
  soy: { yes: /\b(?:soy|soya|soy ?beans?|tofu|tempeh|edamame|miso|tamari|natto|teriyaki|hoisin|ponzu|yuba)\b/i, not: /\bsoya?[- ]free\b/gi, maybe: new RegExp(`\\b(?:worcestershire|oyster sauce|bouillon|stock cubes?|chocolate|ramen|quorn|${FROM_PLANTS})\\b`, 'i') },
  fish: {
    yes: /\b(?:fish|salmon|tuna|cod|trout|haddock|halibut|tilapia|sea ?bass|snapper|mackerel|sardines?|herrings?|pollock|hake|sole|plaice|catfish|monkfish|swordfish|eel|anchov(?:y|ies)|worcestershire|caviar|roe|surimi|crab ?sticks|bonito|dashi)\b/i,
    not: /\b(?:vegan|vegetarian|plant[- ]based) (?:fish|tuna|salmon|worcestershire)(?: sauce)?\b/gi,
    maybe: /\b(?:caesar|kimchi|curry paste|tapenade|puttanesca|oyster sauce|xo sauce)\b/i
  },
  shellfish: {
    yes: /\b(?:shrimps?|prawns?|crabs?|crabmeat|lobsters?|langoustines?|crayfish|crawfish|scampi|scallops?|mussels?|clams?|oysters?|cockles?|squid|calamari|octopus)\b/i,
    not: /\b(?:oyster|king oyster) mushrooms?\b|\bcrab ?apples?\b|\bcrab ?sticks\b/gi,
    maybe: /\b(?:curry paste|kimchi|xo sauce|surimi|crab ?sticks|seafood)\b/i
  }
};

/** Whether a food holds something, by its name. */
export const holds = (named: string, what: Allergen): Holds => {
  // Cake flour is flour, and a rice cake is rice.
  const food = named.replace(/\b(?:cake|bread|pastry|pizza|pancake) (?=flour\b)/gi, '').replace(/\b(rice|corn|crab|fish) ?cakes?\b/gi, '$1');
  const w = WORDS[what];
  const left = w.not ? food.replace(w.not, ' ') : food;
  return w.yes.test(left) ? 'yes' : w.maybe?.test(food) ? 'maybe' : null;
};
const listed = (all: readonly Allergen[]): string => all.map((a) => ALLERGENS[a]).join(all.length > 2 ? ', ' : ' and ');
/** "Has nuts", "Has soy, may have gluten". Empty when the name says nothing. */
export const holdsWords = (food: string): string => {
  const of = (h: Holds) => (Object.keys(ALLERGENS) as Allergen[]).filter((a) => holds(food, a) === h);
  const [yes, maybe] = [of('yes'), of('maybe')];
  const text = [yes.length ? `has ${listed(yes)}` : '', maybe.length ? `may have ${listed(maybe)}` : ''].filter(Boolean).join(', ');
  return text && `${text[0].toUpperCase()}${text.slice(1)}`;
};

const MEAT = /\b(?:chicken|beef|pork|lamb|mutton|turkey|duck|goose|quail|rabbit|venison|veal|bison|goat(?!'?s? (?:cheese|milk|yogh?urt))|bacon|sausages?|sausagemeat|chorizo|salami|pepperoni|nduja|ham|(?:ham)?burgers?|pancetta|guanciale|prosciutto|lardons?|speck|bresaola|mortadella|pastrami|frankfurters?|hot ?dogs?|bratwurst|black pudding|mince|minced meat|steaks?|meatballs?|livers?|kidneys?(?! beans?)|tripe|tongue|jerky|lard|dripping|suet|gelatine?|marshmallows?|bone broth)\b/i;
/** Named after an animal, or made to stand in for one. */
const NOT_MEAT = /\b(?:vegan|vegetarian|veggie|plant[- ]based|meatless|meat[- ]free|quorn|soya|tofu|mushroom|lentil|(?:black )?bean|cauliflower)\b[^,]*|\bbeef(?:steak)? tomato(?:es)?\b|\bchicken[- ]of[- ]the[- ]woods\b|\bhen[- ]of[- ]the[- ]woods\b|\b(?:duck|goose|quail) eggs?\b|\b(?:ham)?burger (?:buns?|rolls?|sauce)\b|\bhot ?dog (?:buns?|rolls?)\b|\bmince pies?\b/gi;
/** Whether a food is an animal or made from one, by its name. */
export const isMeat = (food: string): Holds => {
  if (MEAT.test(food.replace(NOT_MEAT, ' ')) || holds(food, 'fish') === 'yes' || holds(food, 'shellfish') === 'yes') return 'yes';
  // Parmesan and its kind are made with calf rennet; a stock that does not say of what may be of meat.
  if (/\b(?:pesto|refried beans)\b/i.test(food) || (/\b(?:stock|broth|bouillon|gravy)\b/i.test(food) && !/\b(?:vegetable|veggie|mushroom)\b/i.test(food))) return 'maybe';
  return holds(food, 'fish') ?? holds(food, 'shellfish');
};
