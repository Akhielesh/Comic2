// What a cooking card is made of: one recipe to cook, or a few real ones to choose from.
import type { Ingredient } from '../board/data/types.js';
import type { Allergen } from './foodWords.js';

export type Diet = 'vegetarian' | 'vegan' | 'no_dairy' | 'no_gluten';

export interface CookIngredient extends Ingredient {
  /** The part of the dish it belongs to: "For the sauce". */
  part?: string;
  /** To serve, to taste or optional: the dish works without it. */
  optional?: true;
}

export interface CookStep {
  text: string;
  part?: string;
}

export interface CookRecipe {
  id: string;
  title: string;
  /** Written for the person in this chat, read from a page, or one of the person's own (known in the browser only). */
  from: 'chat' | 'page' | 'mine';
  url?: string;
  /** The site it was read from, as a name: "example.com". */
  site?: string;
  author?: string;
  /** What the amounts make, and of what when it is not people: 12 and "cookies". */
  servings?: number;
  makes?: string;
  /** Minutes, as the page or the writer gives them. */
  minutes?: number;
  prepMinutes?: number;
  cookMinutes?: number;
  ingredients: CookIngredient[];
  /** Empty for a page's recipe until its method was said again in other words: the page has it. */
  steps: CookStep[];
  /** When the page was read. */
  readAt?: string;
}

/** A photo of the dish that may be used. It is of the dish, never of this very recipe. */
export interface CookPhoto {
  url: string;
  thumbnail?: string;
  alt: string;
  pageUrl?: string;
  author?: string;
  license?: string;
  licenseUrl?: string;
  source?: string;
}

export interface CookAlongArtifact {
  /** What the person's ticks and servings are kept under. */
  id: string;
  title: string;
  recipe?: CookRecipe;
  /** Several to choose from, best first for `have`. */
  ideas?: CookRecipe[];
  /** What the person said is in the kitchen. */
  have?: string[];
  photo?: CookPhoto;
  /** The way amounts are first shown. */
  units?: 'metric' | 'us';
  /** The diet the person asked for: marks what does not fit it by name. */
  diet?: Diet;
  /** What the person said they cannot have: marked where a name gives it away, and never offered as a swap. */
  avoid?: Allergen[];
  /** Recipes left out because an ingredient names something the person avoids. */
  leftOut?: number;
  /** Sites that were asked and did not answer, by name. */
  missed?: string[];
  density?: 'compact' | 'detailed';
}
