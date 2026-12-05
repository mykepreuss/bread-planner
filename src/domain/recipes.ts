import type { AddIns } from './addins.ts';
import { HOUSE, TARTINE } from './methods.ts';

/**
 * The recipes, as data. Each default is written as the sum it came from in the source spreadsheet or the book, so it
 * equals the value the app has always started with. White & Whole Wheat, Red Spring & Rye, Five-Flour and Four-Flour
 * Sourdough were removed at Michael's request on November 22, 2026, with the flours only they used; they are in git
 * history. The same day he asked for four more from Tartine Bread: Tartine Olive, Tartine Sesame, Tartine Whole Wheat
 * and Tartine Country Rye. Then he asked for Olive and Sesame to follow Preuss House where logical, and renamed the
 * recipes: Preuss Country Bread (Preuss House), Tartine Country Bread (Original Tartine), Olive Bread and Sesame Bread
 * (decision 17). Ids are unchanged, and code comments still use the shorter names.
 */

/**
 * The flours the recipes use. Anita's all-purpose flour is the white flour of every recipe: the Tartine recipes'
 * white-bread flour and all-purpose flour since decision 42, when Michael found it is bread-flour strength (at least
 * 12.5% protein, from Canadian hard red spring wheat). The books' high-extraction wheat flour is half Anita's
 * all-purpose and half whole wheat, sifted if he likes.
 */
export type FlourKey = 'anita' | 'wheat' | 'rye' | 'emmer';
export const FLOUR_NAMES: Record<FlourKey, string> = {
  anita: "Anita's all-purpose flour",
  wheat: 'Whole-wheat flour',
  rye: 'Rye flour',
  emmer: 'Emmer or einkorn flour',
};

/** A flour name as it reads mid-sentence: lowercase, except a name that starts with a proper noun. */
export function inSentence(name: string) {
  return /^Anita's/.test(name) ? name : name.charAt(0).toLowerCase() + name.slice(1).toLowerCase();
}

/**
 * What a baker sets for a recipe. `loafFlour` is the added flour in each loaf, in grams: the recipe scales from it, so
 * a change of hydration, leaven or salt changes only that ingredient, and the dough's weight follows (decision 30).
 * Percentages are of added flour, `held` included: the water held back for the final mix. `hydration` is added water;
 * the screen shows total hydration (see `totalHydration`). The leaven build is in grams per 1,000 g of added flour. `autolyse` is in whole minutes, from `MIN_AUTOLYSE` to the
 * recipe's `maxAutolyse`: the autolyse, which ends as the leaven is ready, or for a recipe with the leaven in its initial
 * mix, the rest after that mix, which every later step follows (decisions 22 and 23).
 */
export type Settings = {
  count: number;
  loafFlour: number;
  hydration: number;
  leaven: number;
  salt: number;
  held: number;
  flours: Partial<Record<FlourKey, number>>;
  build: { starter: number; flour: number; wheat: number; water: number };
  autolyse: number;
};
/**
 * The shortest autolyse or rest, 15 minutes, for every recipe (decision 23): at 0 the step still told the baker to rest
 * the flour while the leaven finished.
 */
export const MIN_AUTOLYSE = 15;
/**
 * The most loaves in a batch, loaves in one mix, and minutes to reheat between oven batches. Far past any home bake,
 * they keep a typo such as 9,999,999 loaves from freezing the page (decision 46).
 */
export const MAX_LOAVES = 100,
  MAX_REHEAT = 240;
/**
 * The longest autolyse for mostly white flour, 2 hours: the guides Michael reviewed give about an hour, and SourdoughGuru
 * 20 minutes to 2 hours (decisions 15 and 23). Preuss Country Bread, Olive Bread and Sesame Bread share it.
 */
const PREUSS_MAX_AUTOLYSE = 120;

/**
 * `method` is how the dough is mixed and timed (see methods.ts). `late` flours go into the final mix. `buildFlour`
 * is the flour in the leaven build besides whole wheat. `addIns` are worked in after the first turn, with either
 * method (see addins.ts). `initialMix`, for Tartine recipes only, replaces the note of the Basic Country Bread's
 * initial mix. `autolyse`, for Tartine recipes only, replaces the initial mix and rest instead, with the note given:
 * the flour and first water rest on their own, ending as the leaven is ready, and the leaven then goes in with the salt
 * and reserved water. How long either rests is the setting `autolyse`. `coldProof`, for Tartine recipes only, is the
 * refrigerated final proof in minutes, in place of the book's 12 hours. `maxAutolyse` is the longest `autolyse` the
 * baker can set, in minutes: what the recipe's book pages or the autolyse guides give (decision 23). `extras` are dry
 * ingredients that are not flour, such as wheat germ, as a percentage of the flour: they go into the first mix with
 * the flour and count in the dough's weight, but not in its hydration. `finalShape`, for Tartine recipes only, is
 * added to the final shape step's note. `bake`, for Tartine recipes only, replaces the book's 20-minute uncovered bake
 * and adds its note to the "Remove lid" step (decision 29).
 */
export type Recipe = {
  id: string;
  name: string;
  description: string;
  method: 'house' | 'tartine';
  flours: FlourKey[];
  late: FlourKey[];
  buildFlour: FlourKey;
  addIns?: AddIns;
  initialMix?: { note: string };
  autolyse?: { note: string };
  coldProof?: number;
  maxAutolyse: number;
  extras?: { name: string; percent: number }[];
  finalShape?: string;
  bake?: { uncovered: number; note: string };
  defaults: Settings;
};

/** A part as a percentage of a whole, in the order the source formulas divide. */
const share = (part: number, whole: number) => (part / whole) * 100;
/**
 * The House leaven build, per 1,000 g of added flour. Michael's change on November 28, 2026: 120 g flour and 120 g
 * water rather than the record's 142 g of each, with the starter at the same share of the flour (28 g of 142 g, so
 * about 24 g), so it rises on the same timing. It makes 264 g; the dough uses 200 g and 64 g is kept.
 */
const houseBuild = { starter: 24, flour: 60, wheat: 60, water: 120 };
/** The House leaven build before decision 32. A saved build still at it is updated once, as it loads (see load.ts). */
export const PREVIOUS_HOUSE_BUILD = Object.freeze({ starter: 28, flour: 71, wheat: 71, water: 142 });
/**
 * Preuss House's defaults, for two loaves: 800 g Anita's, 100 g whole wheat, 100 g rye; 780 g water with 100 g held
 * back; 200 g leaven; 20 g salt; 2,000 g of dough. Olive and Sesame use them too (decision 16).
 */
const preussDefaults = (): Settings => ({
  count: 2,
  loafFlour: 1000 / 2,
  hydration: 78,
  leaven: 20,
  salt: 2,
  held: share(100, 1000),
  flours: { anita: 80, wheat: 10, rye: 10 },
  build: { ...houseBuild },
  autolyse: HOUSE.autolyse,
});

/** The initial mix of Tartine Book No. 3's Emmer/Einkorn; Oat Porridge's rests longer (decision 29). */
const BOOK_3_MIX = {
  note: "For a flour closer to the book's high-extraction wheat flour, sift the whole-wheat flour first, if you like, and weigh it after sifting; the coarse bran it leaves can coat the loaves. Disperse the leaven used in the initial water, about 80°F / 27°C. Add the flours and the wheat germ; mix until no dry flour remains. Cover and rest; the book gives 25 to 40 minutes.",
};

export const RECIPES: Recipe[] = [
  {
    id: 'house',
    name: 'Preuss Country Bread',
    description: 'Feed the starter the evening before, mix in the afternoon, and bake the next morning.',
    method: 'house',
    flours: ['anita', 'wheat', 'rye'],
    late: ['rye'],
    buildFlour: 'anita',
    maxAutolyse: PREUSS_MAX_AUTOLYSE,
    defaults: preussDefaults(),
  },
  {
    id: 'tartine',
    name: 'Tartine Country Bread',
    description: 'Start the leaven in the evening. With the cold proof, it bakes two mornings later.',
    method: 'tartine',
    flours: ['anita', 'wheat'],
    late: [],
    buildFlour: 'anita',
    // Michael's choice on November 23, 2026 (decision 21), so a cold-proofed bake keeps out of quiet hours: the loaves
    // proof 18 hours in the fridge, not 12, so a leaven from 9:00 to 10:30 PM keeps every step out of them. The book's
    // 30-minute rest with the leaven in stays, so the fridge is the only change from the book; Preuss Country Bread is
    // the version of this dough with an autolyse.
    coldProof: 1080,
    // The book gives 25 to 40 minutes for the rest with the leaven in (decision 23).
    maxAutolyse: 40,
    // 900 g white (Anita's all-purpose since decision 42), 100 g whole wheat; 750 g water with 50 g held back; 200 g leaven; 20 g salt; 1 tbsp (15 g) starter;
    // 1,970 g of dough.
    defaults: {
      count: 2,
      loafFlour: 1000 / 2,
      hydration: 75,
      leaven: 20,
      salt: 2,
      held: share(50, 1000),
      flours: { anita: 90, wheat: 10 },
      build: { starter: 15, flour: 100, wheat: 100, water: 200 },
      autolyse: TARTINE.rest,
    },
  },
  {
    // The olive mixture from Tartine Bread, page 88, added at Michael's request on November 22, 2026. The same day he
    // asked for it to follow Preuss House where that is logical (decision 16): its dough, leaven, 1½-hour autolyse,
    // turns, overnight cold proof and oven, with the olive mixture worked in after the first turn, as the book does.
    // The book's optional 2 cups of toasted walnuts or hazelnuts were taken out at Michael's request (decision 37).
    id: 'olive',
    name: 'Olive Bread',
    description:
      'Preuss Country Bread with olives, herbes de Provence and lemon zest worked in after Turn 1. Pit and chop the olives before you mix; green and oil-cured black together work well.',
    method: 'house',
    flours: ['anita', 'wheat', 'rye'],
    late: ['rye'],
    buildFlour: 'anita',
    addIns: {
      title: 'Add the olive mixture',
      note: 'In a bowl, stir these together. Scatter the mixture over the dough, add a splash of water, and work it in by hand, cutting through and folding the dough until it is evenly spread. Then carry on with bulk as planned.',
      items: [
        {
          name: 'Pitted olives, chopped',
          amount: 3,
          unit: ['cup', 'cups'],
          what: 'pitted olives, coarsely chopped',
        },
        {
          name: 'Herbes de Provence',
          amount: 2,
          unit: ['teaspoon', 'teaspoons'],
          what: 'dried herbes de Provence',
        },
        { name: 'Grated lemon zest', before: 'Grated zest of', amount: 1, unit: ['lemon', 'lemons'] },
      ],
    },
    // Preuss House's defaults. The add-ins are the book's for its two loaves, scaled by the flour against these.
    maxAutolyse: PREUSS_MAX_AUTOLYSE,
    defaults: preussDefaults(),
  },
  {
    // Tartine Bread page 90, "Sesame": 1 cup of seeds for the book's two loaves. Like Olive, it follows Preuss House
    // where that is logical (decision 16): the seeds go into Preuss House's dough after the first turn.
    id: 'sesame',
    name: 'Sesame Bread',
    description:
      'Preuss Country Bread with toasted sesame seeds worked in after Turn 1. Toasting and cooling the seeds uses the oven for the hour before.',
    method: 'house',
    flours: ['anita', 'wheat', 'rye'],
    late: ['rye'],
    buildFlour: 'anita',
    addIns: {
      title: 'Add the toasted sesame seeds',
      note: 'Scatter the cooled seeds over the dough. Wet them with a splash of water, then work them in by hand, pinching the dough through your fingers and slicing through it with the side of your hand until the seeds are evenly spread. Bulk then carries on as planned.',
      items: [
        {
          name: 'Toasted sesame seeds',
          amount: 1,
          unit: ['cup', 'cups'],
          what: 'unhulled sesame seeds, toasted and cooled',
        },
      ],
      // About 15 minutes to heat the oven, 10 minutes, a stir, 10 to 15 minutes more, then 20 minutes to cool: an hour,
      // so the seeds are cool by Turn 1. From a 9:00 AM leaven that is 1:45 PM, as the autolyse finishes.
      prep: {
        title: 'Toast the sesame seeds',
        note: 'Heat the oven to 400°F / 204°C. Give the seeds 10 minutes on a rimmed baking sheet in a single layer, then stir them so the darker ones at the edges move to the middle. Return them for another 10 to 15 minutes, until thoroughly toasted, and let them cool for 20 minutes. They go into the dough at Turn 1.',
        minutesBefore: 60,
      },
    },
    maxAutolyse: PREUSS_MAX_AUTOLYSE,
    defaults: preussDefaults(),
  },
  {
    id: 'whole-wheat',
    name: 'Tartine Whole Wheat',
    description:
      'Start the leaven in the evening. With the cold proof, it bakes two mornings later. Whole wheat ferments fast: if the dough runs lively, lower the leaven toward 15%.',
    method: 'tartine',
    flours: ['wheat', 'anita'],
    late: [],
    buildFlour: 'anita',
    // Michael's choices on November 22, 2026 (decision 16), so a cold-proofed bake keeps out of quiet hours. The book
    // rests this dough 40 to 60 minutes with the leaven in. Instead the flour and water rest 2 hours on their own, as
    // the leaven finishes: SourdoughGuru's autolyse guide gives 1 to 2 hours at room temperature for dough that is
    // mostly whole wheat, and The Perfect Loaf's keeps the levain out. The loaves then proof 18½ hours in the fridge,
    // not 12, so a leaven from 9:00 to 10:30 PM keeps every step out of quiet hours and bakes two mornings later.
    autolyse: {
      note: "Mix the whole-wheat flour and Anita's all-purpose flour with the initial water, about 75°F / 24°C, by hand until no dry flour is left. Cover and rest while the leaven finishes, so the bran softens before the leaven goes in.",
    },
    coldProof: 1110,
    // SourdoughGuru gives 1 to 2 hours at room temperature for dough that is half whole wheat or more (decision 23).
    maxAutolyse: 120,
    // Tartine Bread, page 114: 700 g whole wheat, 300 g all-purpose (Anita's since decision 42); 800 g water; 200 g leaven, built as for Original
    // Tartine; 20 g salt. The page doesn't say how much water waits for the salt; 50 g is assumed, as for the Basic
    // Country Bread.
    defaults: {
      count: 2,
      loafFlour: 1000 / 2,
      hydration: 80,
      leaven: 20,
      salt: 2,
      held: share(50, 1000),
      flours: { wheat: 70, anita: 30 },
      build: { starter: 15, flour: 100, wheat: 100, water: 200 },
      autolyse: 120,
    },
  },
  {
    id: 'country-rye',
    name: 'Tartine Country Rye',
    description:
      'A mild, barely sour rye. Use medium-fine whole rye. Start the leaven in the evening. With the cold proof, it bakes two mornings later.',
    method: 'tartine',
    flours: ['rye', 'anita'],
    late: [],
    buildFlour: 'anita',
    initialMix: {
      note: "Stir the leaven used into the initial water, about 75°F / 24°C, until it disperses. Add the rye and Anita's all-purpose flour and mix by hand until no dry flour is left. Cover and rest; the book gives 40 to 60 minutes.",
    },
    // Michael's choice on November 22, 2026 (decision 20), so a cold-proofed bake keeps out of quiet hours: the loaves
    // proof 17½ hours in the fridge, not 12, so a leaven from 9:00 to 10:30 PM keeps every step out of them. The book's
    // rest with the leaven in stays: both autolyse guides he reviewed warn that rye is high in enzymes, and
    // SourdoughGuru gives a blend with under 30% rye only a 20- to 30-minute autolyse.
    coldProof: 1050,
    // The book gives 40 to 60 minutes for the rest with the leaven in (decision 23).
    maxAutolyse: 60,
    // Tartine Bread, page 118: 170 g medium-fine whole rye, 830 g white bread flour; 800 g water; 200 g leaven, built
    // as for Original Tartine; 20 g salt, added after the rest. As for Tartine Whole Wheat, 50 g of the water is
    // assumed to wait for the salt, as in the Basic Country Bread. Added at Michael's request on November 22, 2026.
    defaults: {
      count: 2,
      loafFlour: 1000 / 2,
      hydration: 80,
      leaven: 20,
      salt: 2,
      held: share(50, 1000),
      flours: { rye: 17, anita: 83 },
      build: { starter: 15, flour: 100, wheat: 100, water: 200 },
      // The book's 50-minute rest with the leaven in, the middle of its 40 to 60.
      autolyse: 50,
    },
  },
  {
    // Tartine Book No. 3, page 72, "Emmer/Einkorn", added at Michael's request on November 23, 2026 (decision 24). The
    // book makes it by its master method, which Michael confirmed is Tartine Bread's Basic Country Bread, so it is
    // mixed and timed as Tartine Country Bread is, with its 18-hour fridge (decision 21).
    id: 'emmer',
    name: 'Tartine Emmer/Einkorn',
    description:
      "You'll need emmer or einkorn flour and wheat germ. Start the leaven in the evening. With the cold proof, it bakes two mornings later.",
    method: 'tartine',
    // Medium-strong wheat flour is Anita's all-purpose, and the high-extraction wheat flour half Anita's all-purpose and
    // half whole wheat (decision 42; the white-bread flour and a flour of its own until then).
    flours: ['anita', 'emmer', 'wheat'],
    late: [],
    buildFlour: 'anita',
    initialMix: BOOK_3_MIX,
    extras: [{ name: 'Wheat germ', percent: 7 }],
    finalShape: 'For a bran crust, roll the round in coarse bran before it goes into the basket, bran side down.',
    coldProof: 1080,
    // The Basic Country Bread's 25 to 40 minutes for the rest with the leaven in (decision 23).
    maxAutolyse: 40,
    // Page 72: 400 g medium-strong wheat flour, 300 g whole-grain emmer or einkorn flour, 300 g high-extraction wheat
    // flour; 70 g wheat germ (7%); 850 g water (85%); 150 g leaven (15%), built as for Tartine Country Bread; 25 g fine
    // sea salt (2.5%); 2,095 g of dough for two loaves. As for Whole Wheat and Country Rye, 50 g of the water is assumed to
    // wait for the salt, as in the Basic Country Bread.
    defaults: {
      count: 2,
      loafFlour: 1000 / 2,
      hydration: 85,
      leaven: 15,
      salt: 2.5,
      held: share(50, 1000),
      flours: { anita: 55, emmer: 30, wheat: 15 },
      build: { starter: 15, flour: 100, wheat: 100, water: 200 },
      autolyse: TARTINE.rest,
    },
  },
  {
    // Tartine Book No. 3, page 178, "Oat Porridge", added at Michael's request on November 23, 2026 (decision 27). Made
    // by the book's master method, the Basic Country Bread (decision 24), as Emmer/Einkorn is: Tartine Country Bread's
    // plan, rest and 18-hour fridge. After the first two series of turns, about an hour into bulk, the cooked, cooled
    // porridge goes in; the book's optional almonds and almond oil were taken out at Michael's request (decision 36).
    // The porridge is page 168's: 2 parts water to 1 part
    // rolled oats, cooked until creamy, about 15 minutes, seasoned with salt and spread thin to cool. The book's option
    // of fermenting the oats overnight before cooking them is left out.
    id: 'oat-porridge',
    name: 'Tartine Oat Porridge',
    description:
      'Cook oat porridge the morning you mix. It goes in after Turn 2. Start the leaven in the evening. With the cold proof, it bakes two mornings later.',
    method: 'tartine',
    // As for Emmer/Einkorn, medium-strong wheat flour is Anita's all-purpose, and the high-extraction wheat flour half
    // Anita's all-purpose and half whole wheat (decision 42).
    flours: ['anita', 'wheat'],
    late: [],
    buildFlour: 'anita',
    // The book's mix, resting an hour rather than its 25 to 40 minutes (decision 29).
    initialMix: {
      note: "For a flour closer to the book's high-extraction wheat flour, sift the whole-wheat flour first, if you like, and weigh it after sifting. Disperse the leaven used in the initial water, about 80°F / 27°C. Add the flours and the wheat germ; mix until no dry flour remains. Cover and rest about an hour: longer than the book’s 25 to 40 minutes, so the dough stretches to take the porridge.",
    },
    extras: [{ name: 'Wheat germ', percent: 7 }],
    addIns: {
      title: 'Add the oat porridge',
      // The Perfect Loaf's lessons (decision 29): no extra water, and clumps pinched apart at every later turn.
      note: "Add the cooled porridge. Work it in gently by hand, folding and pinching, until it is evenly spread through the dough. Don't add extra water: the porridge releases water during bulk. At each turn after this, pinch apart any clumps of porridge. Then carry on with bulk as planned.",
      // The book's baker's percentage: 500 g porridge to 1,000 g flour. Its optional 200 g almonds and 50 g almond
      // oil are left out (decision 36).
      items: [{ name: 'Oat porridge', percent: 50, what: 'cooked oat porridge, cooled' }],
      afterTurn: 2,
      // Page 168 makes about 500 g of porridge from 250 g oats and 500 g water. The Perfect Loaf's Oat Porridge
      // Sourdough, made from this page, found the book's medium heat dries it stiff: covered, at the low end of
      // medium-low for about 16 minutes, it stays creamy and folds in (decision 29). Started 2½ hours before Turn 2,
      // half an hour before the initial mix with the default 1-hour rest, it has cooked by the mix and cools for 2 hours.
      prep: {
        title: 'Cook the oat porridge',
        note: 'In a saucepan, stir the oats and a pinch of salt into the water. Cover and cook at the low end of medium-low, stirring now and then, until the oats are soft, creamy and still slightly loose, about 16 minutes. Spread the porridge thinly on a baking sheet and cover it with foil to cool to room temperature without drying out; it goes into the dough after Turn 2. Porridge made up to a week ahead and kept covered in the fridge works too: take it out now to warm up.',
        minutesBefore: 150,
        items: [
          { name: 'Rolled oats', percent: 25 },
          { name: 'Water', percent: 50 },
        ],
      },
    },
    // Page 178 rolls the dough in chopped oat flakes; Michael chose The Perfect Loaf's whole rolled oats, for their
    // crunch (decision 29).
    finalShape: 'For an oat crust, roll the round in whole rolled oats before it goes into the basket, oat side down.',
    // The Perfect Loaf needed about 35 minutes uncovered, not 20, for the wet crumb to bake through and the crust to
    // colour (decision 29).
    bake: {
      uncovered: 35,
      note: 'The porridge keeps the crumb wet, so this loaf bakes longer uncovered. If the crust darkens too fast, lower the oven toward 425°F / 218°C for the last 10 minutes.',
    },
    coldProof: 1080,
    // The Perfect Loaf found the book's 40 minutes left the dough too tight to take the porridge, and 1 hour fixed it
    // (decision 29). With the fridge at 18 hours, a leaven from 8:30 to 10:30 PM keeps every step out of quiet hours.
    maxAutolyse: 60,
    // Page 178: 500 g high-extraction wheat flour, 500 g medium-strong wheat flour; 70 g wheat germ (7%); 750 g water
    // (75%); 150 g leaven (15%), built as for Tartine Country Bread; 25 g fine sea salt (2.5%); 500 g porridge (50%),
    // and the optional 200 g almonds (20%) and 50 g almond oil (5%), left out here (decision 36); 2,745 g of dough for
    // two loaves with them, 2,495 g without. As for Emmer/Einkorn, 50 g of the water
    // is assumed to wait for the salt, as in the Basic Country Bread.
    defaults: {
      count: 2,
      loafFlour: 1000 / 2,
      hydration: 75,
      leaven: 15,
      salt: 2.5,
      held: share(50, 1000),
      flours: { anita: 75, wheat: 25 },
      build: { starter: 15, flour: 100, wheat: 100, water: 200 },
      autolyse: 60,
    },
  },
];

/** Freezes the recipes and everything in them, so code that uses a recipe or its defaults cannot change them. */
function freeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const v of Object.values(value)) freeze(v);
    Object.freeze(value);
  }
  return value;
}
freeze(RECIPES);

const byId = new Map(RECIPES.map((r) => [r.id, r]));
/**
 * The recipe with this id, or undefined for any other id, such as one a corrupt save holds or the retired
 * `manual-rye`. A Map, so an id like `constructor` finds nothing rather than a built-in.
 */
export const recipeById = (id: string): Recipe | undefined => byId.get(id);
/** A recipe's default settings as a fresh copy, to start a plan from or restore, and change. */
export const defaultSettings = (recipe: Recipe): Settings => structuredClone(recipe.defaults);
