// What a cup or a spoon of something weighs. The figures are copied from the USDA National Nutrient Database for Standard
// Reference, release 28 (public domain); `ndb` is the food's number there. They are averages: how full a cup is changes
// them. Nothing is filled in for a food that is not in the list.

export const WEIGHTS_SOURCE = { name: 'U.S. Department of Agriculture', url: 'https://fdc.nal.usda.gov/', note: 'Cup weights are averages' } as const;

export interface Weight {
  /** How the food is said: "flour". */
  name: string;
  ndb: string;
  re: RegExp;
  /** Grams in one US cup, tablespoon or teaspoon, where the table gives it. */
  cup?: number;
  tbsp?: number;
  tsp?: number;
  /** Poured, so a cook measures it in ml and not in grams. */
  liquid?: true;
  /** Grams of one, for things that are counted. */
  each?: number;
}

const W = (ndb: string, name: string, re: RegExp, grams: Omit<Weight, 'ndb' | 'name' | 're'>): Weight => ({ ndb, name, re, ...grams });

// The first match wins, so the narrow names come before the wide ones.
const TABLE: Weight[] = [
  // Liquids that are named after something else.
  W('12118', 'coconut milk', /\bcoconut milk\b/, { cup: 226, tbsp: 15, liquid: true }),
  W('01088', 'buttermilk', /\bbuttermilk\b/, { cup: 245, liquid: true }),
  W('01095', 'condensed milk', /\bcondensed milk\b/, { cup: 306 }),
  W('01096', 'evaporated milk', /\bevaporated milk\b/, { cup: 252, liquid: true }),
  W('06170', 'stock', /\b(?:stock|broth|bouillon)\b(?!.*\bcubes?\b)/, { cup: 240, liquid: true }),
  W('09152', 'lemon juice', /\blemon juice\b|\bjuice of .*lemon/, { cup: 244, liquid: true }),
  W('09160', 'lime juice', /\blime juice\b|\bjuice of .*lime/, { cup: 242, liquid: true }),
  W('02069', 'balsamic vinegar', /\bbalsamic\b/, { cup: 255, tbsp: 16, liquid: true }),
  W('02048', 'vinegar', /\bvinegar\b/, { cup: 239, tbsp: 14.9, liquid: true }),
  W('16123', 'soy sauce', /\bsoy sauce\b|\btamari\b|\bshoyu\b/, { tbsp: 16, tsp: 5.3, liquid: true }),
  W('06179', 'fish sauce', /\bfish sauce\b/, { tbsp: 18, liquid: true }),
  W('06971', 'Worcestershire sauce', /\bworcestershire\b/, { cup: 275, tbsp: 17, liquid: true }),
  W('06175', 'hoisin sauce', /\bhoisin\b/, { tbsp: 16 }),
  W('06176', 'oyster sauce', /\boyster sauce\b/, { tbsp: 18 }),
  W('02050', 'vanilla extract', /\bvanilla (?:extract|essence)\b/, { tbsp: 13, tsp: 4.2, liquid: true }),
  // Nuts, seeds and what is made of them.
  W('16098', 'peanut butter', /\bpeanut butter\b/, { cup: 258 }),
  W('12195', 'almond butter', /\balmond butter\b/, { cup: 250, tbsp: 16 }),
  W('12166', 'tahini', /\btahini\b/, { tbsp: 15 }),
  W('12061', 'sliced almonds', /\b(?:sliced|flaked|slivered) almonds?\b|\balmonds?,? (?:sliced|flaked|slivered)\b/, { cup: 92 }),
  W('12061', 'almonds', /\balmonds\b(?!.*\bground\b)/, { cup: 143 }),
  W('12155', 'ground walnuts', /\bground walnuts?\b/, { cup: 80 }),
  W('12155', 'chopped walnuts', /\bwalnuts?\b/, { cup: 117 }),
  W('12142', 'chopped pecans', /\bpecans?\b/, { cup: 109 }),
  W('12085', 'cashews', /\bcashews?\b/, { cup: 137 }),
  W('12120', 'chopped hazelnuts', /\bhazelnuts?\b(?!.*\bground\b)/, { cup: 115 }),
  W('12147', 'pine nuts', /\bpine nuts?\b/, { cup: 135 }),
  W('12151', 'pistachios', /\bpistachios?\b/, { cup: 123 }),
  W('16087', 'peanuts', /\bpeanuts?\b/, { cup: 146 }),
  W('12023', 'sesame seeds', /\bsesame seeds?\b/, { cup: 144, tbsp: 9 }),
  W('12036', 'sunflower seeds', /\bsunflower seeds?\b/, { cup: 140 }),
  W('12014', 'pumpkin seeds', /\bpumpkin seeds?\b|\bpepitas\b/, { cup: 129 }),
  W('12220', 'flaxseed', /\b(?:flax ?seeds?|linseeds?)\b(?!.*\bground\b)/, { cup: 168, tbsp: 10.3 }),
  // Flours and starches. A flour that is not listed gets no weight.
  W('20061', 'rice flour', /\brice flour\b/, { cup: 158 }),
  W('20011', 'buckwheat flour', /\bbuckwheat flour\b/, { cup: 120 }),
  W('20080', 'whole wheat flour', /\b(?:whole[- ]?(?:wheat|grain|meal)|wholemeal|wholewheat) (?:\w+ )?flour\b/, { cup: 120 }),
  W('20083', 'bread flour', /\b(?:bread|strong(?: white)?(?: bread)?) flour\b/, { cup: 137 }),
  W('20084', 'cake flour', /\bcake flour\b/, { cup: 137 }),
  W('20081', 'flour', /^(?!.*\b(?:almond|coconut|oat|rye|corn|chickpea|gram|potato|tapioca|spelt|semolina|chestnut|masa|teff)\b).*\bflour\b/, { cup: 125 }),
  W('20027', 'cornstarch', /\bcorn ?starch\b|\bcorn ?flour\b/, { cup: 128 }),
  W('20020', 'cornmeal', /\bcornmeal\b|\bpolenta\b/, { cup: 122 }),
  W('20066', 'semolina', /\bsemolina\b/, { cup: 167 }),
  W('18079', 'dry breadcrumbs', /\b(?:dry|dried|fine|plain) bread ?crumbs?\b/, { cup: 108 }),
  // Sugars and syrups.
  W('19334', 'brown sugar, packed', /\b(?:brown|muscovado) sugar\b/, { cup: 220 }),
  W('19336', 'powdered sugar', /\b(?:powdered|icing|confectioners'?|confectioner's) sugar\b/, { cup: 120 }),
  W('19335', 'sugar', /^(?!.*\b(?:palm|coconut|vanilla|cinnamon|snap|date|cubes?|free)\b).*\bsugar\b/, { cup: 200, tsp: 4.2 }),
  W('19296', 'honey', /\bhoney\b(?!.*\bmustard\b)/, { cup: 339, tbsp: 21 }),
  W('19353', 'maple syrup', /\bmaple syrup\b/, { tbsp: 20 }),
  W('19304', 'molasses', /\bmolasses\b/, { cup: 337, tbsp: 20 }),
  W('19350', 'corn syrup', /\bcorn syrup\b/, { cup: 341, tbsp: 22 }),
  W('19912', 'agave syrup', /\bagave\b/, { tsp: 6.9 }),
  W('19297', 'jam', /\b(?:jam|preserves)\b/, { tbsp: 20 }),
  // Dairy and fats.
  W('01145', 'butter', /^(?!.*\b(?:cocoa|shea|apple|beans?|lettuce|squash|nut)\b).*\bbutter\b/, { cup: 227, tbsp: 14.2 }),
  W('04610', 'margarine', /\bmargarine\b/, { cup: 227, tbsp: 14 }),
  W('01003', 'ghee', /\bghee\b/, { cup: 205, tbsp: 12.8 }),
  W('04031', 'shortening', /\bshortening\b|\blard\b/, { cup: 205, tbsp: 12.8 }),
  W('01056', 'sour cream', /\bsour(?:ed)? cream\b/, { cup: 230, tbsp: 12 }),
  W('01017', 'cream cheese', /\bcream cheese\b/, { cup: 232, tbsp: 14.5 }),
  W('01049', 'half and half', /\bhalf[- ](?:and|&)[- ]half\b|\bsingle cream\b/, { tbsp: 15, liquid: true }),
  W('01053', 'heavy cream', /^(?!.*\b(?:ice|tartar|coconut|cookies)\b).*\bcream\b/, { cup: 238, liquid: true }),
  W('01295', 'yogurt', /\byogh?urt\b/, { cup: 245 }),
  W('01077', 'milk', /^(?!.*\b(?:almond|oat|soya?|rice|powder(?:ed)?|dried|dry|chocolate)\b).*\bmilk\b/, { cup: 244, tbsp: 15, liquid: true }),
  W('01032', 'grated parmesan', /\b(?:parmesan|parmigiano|grana padano)\b/, { cup: 100, tbsp: 5 }),
  W('01019', 'crumbled feta', /\bfeta\b/, { cup: 150 }),
  W('01026', 'shredded mozzarella', /\bmozzarella\b/, { cup: 112 }),
  W('01036', 'ricotta', /\bricotta\b/, { cup: 246 }),
  W('04025', 'mayonnaise', /\bmayo(?:nnaise)?\b/, { cup: 220, tbsp: 13.8 }),
  W('04053', 'olive oil', /\bolive oil\b/, { cup: 216, tbsp: 13.5, liquid: true }),
  W('04047', 'coconut oil', /\bcoconut oil\b/, { cup: 218, tbsp: 13.6 }),
  W('04582', 'oil', /^(?!.*\bin oil\b).*\boil\b/, { cup: 218, tbsp: 14, liquid: true }),
  // Raising agents, salt and spices: spoons only.
  W('18372', 'baking soda', /\bbaking soda\b|\bbicarb(?:onate)?\b/, { tsp: 4.6 }),
  W('18369', 'baking powder', /\bbaking powder\b/, { tsp: 4.6 }),
  W('18375', 'dry yeast', /\b(?:dry|dried|instant|active|fast[- ]action)\b.*\byeast\b/, { tsp: 4, tbsp: 12 }),
  W('02047', 'table salt', /^(?!.*\b(?:kosher|flak(?:y|ed)|maldon|coarse|unsalted)\b).*\bsalt\b/, { tsp: 6, tbsp: 18 }),
  W('02010', 'ground cinnamon', /\b(?:ground )?cinnamon\b(?!.*\bsticks?\b)/, { tsp: 2.6, tbsp: 7.9 }),
  W('02009', 'chili powder', /\bchil+i powder\b/, { tsp: 2.7, tbsp: 8 }),
  W('02015', 'curry powder', /\bcurry powder\b/, { tsp: 2, tbsp: 6.3 }),
  W('02020', 'garlic powder', /\bgarlic powder\b/, { tsp: 3.1, tbsp: 9.7 }),
  W('02021', 'ground ginger', /\bground ginger\b|\bginger powder\b/, { tsp: 1.8, tbsp: 5.2 }),
  // Baking things.
  W('19165', 'cocoa', /\bcocoa\b/, { cup: 86, tbsp: 5.4 }),
  W('19701', 'chocolate chips', /\bchocolate chips?\b/, { cup: 170 }),
  W('09298', 'raisins', /\b(?:raisins|sultanas)\b/, { cup: 145 }),
  W('09079', 'dried cranberries', /\bdried cranberries\b/, { cup: 160 }),
  W('09087', 'chopped dates', /\bdates\b/, { cup: 147 }),
  W('09032', 'dried apricots', /\bdried apricots?\b/, { cup: 130 }),
  W('12179', 'shredded coconut', /\b(?:shredded|desiccated|dessicated) coconut\b/, { cup: 93 }),
  W('11424', 'canned pumpkin', /\bpumpkin pur[e\u00e9]e\b|\bcanned pumpkin\b/, { cup: 245 }),
  W('09019', 'applesauce', /\bapple ?sauce\b/, { cup: 244 }),
  // Grains and pulses, dry unless they say otherwise.
  W('08120', 'rolled oats', /\b(?:rolled|quick|porridge|old[- ]fashioned) ?oats\b|^oats$/, { cup: 81 }),
  W('20036', 'brown rice', /\bbrown rice\b(?!.*\bcooked\b)/, { cup: 185 }),
  W('20052', 'short-grain rice', /\b(?:short[- ]grain|sushi) rice\b(?!.*\bcooked\b)/, { cup: 200 }),
  W('20044', 'white rice', /^(?!.*\b(?:cooked|cauliflower|noodles?|paper|wine|krispies|vinegar|wild|arborio|risotto)\b).*\brice\b/, { cup: 185 }),
  W('20035', 'quinoa', /\bquinoa\b(?!.*\bcooked\b)/, { cup: 170 }),
  W('20028', 'couscous', /\bcouscous\b(?!.*\bcooked\b)/, { cup: 173 }),
  W('20012', 'bulgur', /\bbulg[ua]r\b/, { cup: 140 }),
  W('20005', 'pearl barley', /\bbarley\b/, { cup: 200 }),
  W('16069', 'lentils', /\blentils\b(?!.*\b(?:cooked|canned|tinned)\b)/, { cup: 192 }),
  W('16359', 'canned chickpeas, drained', /\b(?:canned|tinned|cooked|drained)\b.*\bchick ?peas\b|\bchick ?peas\b.*\b(?:canned|tinned|cooked|drained)\b/, { cup: 152 }),
  W('16056', 'dry chickpeas', /\bdr(?:y|ied) chick ?peas\b/, { cup: 200 }),
  W('16014', 'dry black beans', /\bdr(?:y|ied) black beans\b/, { cup: 194 }),
  // Vegetables and fruit, cut the way recipes ask for them.
  W('11546', 'tomato paste', /\btomato (?:paste|pur[e\u00e9]e concentrate)\b/, { cup: 262 }),
  W('11549', 'tomato sauce', /\btomato sauce\b/, { cup: 245 }),
  W('11531', 'canned tomatoes', /\b(?:canned|tinned|crushed|diced|chopped plum) tomatoes\b/, { cup: 240 }),
  W('11529', 'cherry tomatoes', /\b(?:cherry|grape) tomatoes\b/, { cup: 149 }),
  W('11529', 'chopped tomato', /^(?!.*\b(?:sun[- ]?dried|ketchup|soup)\b).*\btomato(?:es)?\b/, { cup: 180 }),
  W('11291', 'chopped spring onions', /\b(?:spring|green) onions?\b|\bscallions?\b/, { cup: 100, tbsp: 6 }),
  W('11677', 'chopped shallot', /\bshallots?\b/, { tbsp: 10 }),
  W('11282', 'chopped onion', /\bonions?\b(?!.*\b(?:powder|granules|fried)\b)/, { cup: 160 }),
  W('11124', 'grated carrot', /\b(?:grated|shredded) carrots?\b/, { cup: 110 }),
  W('11124', 'chopped carrot', /\bcarrots?\b/, { cup: 128 }),
  W('11143', 'chopped celery', /\bcelery\b(?!.*\b(?:salt|seeds?)\b)/, { cup: 101 }),
  W('11463', 'frozen spinach', /\bfrozen spinach\b/, { cup: 156 }),
  W('11457', 'spinach leaves', /\bspinach\b/, { cup: 30 }),
  W('11233', 'kale', /\bkale\b/, { cup: 16 }),
  W('11260', 'sliced mushrooms', /\bmushrooms?\b(?!.*\bdried\b)/, { cup: 70 }),
  W('11821', 'chopped pepper', /\b(?:bell|sweet|red|green|yellow|orange) (?:bell )?peppers?\b(?!.*\bflakes\b)/, { cup: 149 }),
  W('11312', 'frozen peas', /\bfrozen peas\b/, { cup: 134 }),
  W('11304', 'peas', /\b(?:green |garden )?peas\b(?!.*\b(?:split|snap|snow)\b)/, { cup: 145 }),
  W('11178', 'frozen corn', /\b(?:frozen corn|corn kernels|sweet ?corn)\b/, { cup: 136 }),
  W('11109', 'shredded cabbage', /\bcabbage\b/, { cup: 70 }),
  W('11090', 'chopped broccoli', /\bbroccoli\b/, { cup: 91 }),
  W('11135', 'chopped cauliflower', /\bcauliflower\b/, { cup: 107 }),
  W('11477', 'chopped zucchini', /\bzucchini\b|\bcourgettes?\b/, { cup: 124 }),
  W('11209', 'cubed eggplant', /\beggplant\b|\baubergines?\b/, { cup: 82 }),
  W('11485', 'cubed butternut squash', /\bbutternut\b/, { cup: 140 }),
  W('11507', 'cubed sweet potato', /\bsweet potato(?:es)?\b/, { cup: 133 }),
  W('11352', 'diced potato', /\bpotato(?:es)?\b(?!.*\b(?:starch|chips|flour|gnocchi)\b)/, { cup: 150 }),
  W('11246', 'sliced leek', /\bleeks?\b/, { cup: 89 }),
  W('11297', 'chopped parsley', /\b(?:fresh |flat[- ]leaf |chopped )*parsley\b(?!.*\bdried\b)/, { cup: 60, tbsp: 3.8 }),
  W('09040', 'mashed banana', /\bmashed (?:ripe )?bananas?\b|\bbananas?,? mashed\b/, { cup: 225 }),
  W('09050', 'blueberries', /\bblueberries\b/, { cup: 148 }),
  W('09316', 'halved strawberries', /\bstrawberries\b/, { cup: 152 }),
  W('09302', 'raspberries', /\braspberries\b/, { cup: 123 }),
  W('09003', 'chopped apple', /\bapples?\b(?!.*\b(?:juice|cider|vinegar)\b)/, { cup: 125 }),
  W('09266', 'pineapple chunks', /\bpineapple\b(?!.*\bjuice\b)/, { cup: 165 }),
  W('09176', 'mango pieces', /\bmangos?\b|\bmangoes\b/, { cup: 165 }),
  W('11935', 'ketchup', /\bketchup\b/, { tbsp: 17 }),
  W('02046', 'mustard', /\b(?:dijon|yellow|prepared|wholegrain|whole[- ]grain|english)? ?mustard\b(?!.*\b(?:seeds?|powder|dry|greens)\b)/, { cup: 249, tsp: 5 }),
  W('16112', 'miso', /\bmiso\b/, { cup: 275, tbsp: 17 }),
  W('02054', 'capers', /\bcapers\b/, { tbsp: 8.6 }),
  // Counted things.
  W('01124', 'egg whites', /\begg whites?\b/, { cup: 243, each: 33 }),
  W('01125', 'egg yolks', /\begg yolks?\b/, { cup: 243, each: 17 }),
  W('01123', 'eggs', /\beggs?\b(?!.*\b(?:noodles?|plant|wash|quail|duck)\b)/, { each: 50 })
];

/** The weight of a food by its name as a recipe says it, or null when the table has none. */
export const weightOf = (item: string): Weight | null => {
  const said = ` ${item.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim()} `.trim();
  return TABLE.find((w) => w.re.test(said)) ?? null;
};
/** Poured, with no weight in the table: a cook measures it in ml all the same. */
const POURED =
  /\bwater\b(?!.*\b(?:chestnuts?|cress|melon)\b)|^(?!.*\b(?:ground|instant)\b).*\bcoffee\b(?!.*\b(?:beans|grounds|granules)\b)|\b(?:red|white|rice|dry|cooking) wine\b|\b(?:beer|stout|ale)\b|\b(?:orange|apple|pineapple|tomato|clam) juice\b|\b(?:almond|oat|soya?|rice) milk\b/;
export const isPoured = (item: string): boolean => weightOf(item)?.liquid ?? POURED.test(item.toLowerCase());
/** Tests only. */
export const weightRows = (): readonly Weight[] => TABLE;
