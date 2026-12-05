/**
 * Add-ins: things worked into a dough after the first turn, such as olives or toasted seeds, from the book's variations
 * on its Basic Country Bread. Added at Michael's request on November 22, 2026; since decision 16 they go into Preuss
 * House's dough. Amounts are kept in the
 * book's own measures (cups, teaspoons, lemons): weighing olives or seeds by the cup would be a guess.
 */

/**
 * One add-in, as the book lists it for the recipe's default batch: `before` the amount, the amount with its unit, and
 * `what` after it, as in "3 cups pitted olives, coarsely chopped" or "Grated zest of 1 lemon". `name` labels its
 * tick-off at the add-in step, beside the amount, such as "Grated lemon zest" beside "1 lemon".
 */
export type MeasuredAddIn = {
  name: string;
  before?: string;
  amount: number;
  unit: [one: string, many: string];
  what?: string;
  optional?: boolean;
};
/**
 * An add-in the book weighs, as a baker's percentage of the flour, such as Oat Porridge's 50% cooked porridge (decision
 * 27): it reads "500 g cooked oat porridge, cooled", counts in the dough's weight, and is ticked off by `name` at the
 * add-in step.
 */
export type WeighedAddIn = { name: string; percent: number; what: string; optional?: boolean };
export type AddIn = MeasuredAddIn | WeighedAddIn;
export const isWeighed = (item: AddIn): item is WeighedAddIn => 'percent' in item;

/**
 * Cooking the add-ins need before they go in, such as toasting seeds or cooking porridge: a step with id `toast` (kept
 * for every recipe, as Sesame's saved checklists use it) and kind `prep` that starts `minutesBefore` minutes (more than
 * 0) ahead of the add-in step, so they are ready and cool by then. Added for Sesame on November 22, 2026. `items` are
 * ticked off at the step, each weighed as a share of the dough's flour, so Oat Porridge's oats and water scale with
 * the batch. In the note, `{g:25}` becomes the grams of 25% of the dough's flour.
 */
export type Prep = {
  title: string;
  note: string;
  minutesBefore: number;
  items?: { name: string; percent: number; optional?: boolean }[];
};

/**
 * A recipe's add-ins and the step that works them in, right after Turn `afterTurn` (Turn 1 when not given), with any
 * `prep` they need first. `note` is the step's note; `{list}` in it becomes the scaled amounts.
 */
export type AddIns = { title: string; note: string; items: AddIn[]; afterTurn?: number; prep?: Prep };

const FRACTIONS: Record<number, string> = { 0: '', 1: '¼', 2: '½', 3: '¾' };

/** An amount to the nearest quarter, as a cook writes it: ¼, 1½, 3. Never less than ¼. */
export function quarters(n: number) {
  const q = Math.max(1, Math.round(n * 4)),
    whole = Math.floor(q / 4);
  return `${whole || ''}${FRACTIONS[q % 4]}`;
}

/** Grams as the screen writes them everywhere: grouped, with at most one decimal (decision 46). */
const grams = (n: number) => `${n.toLocaleString(undefined, { maximumFractionDigits: 1 })} g`;

/** A measured add-in's amount with its unit at `scale` times the book's batch, as in "3 cups" or "1½ lemons". */
export function measureOf(item: MeasuredAddIn, scale: number) {
  const n = item.amount * scale;
  return `${quarters(n)} ${Math.max(1, Math.round(n * 4)) <= 4 ? item.unit[0] : item.unit[1]}`;
}

/** One add-in's line at `scale` times the book's batch, or for a weighed one, for `flour` grams of flour. */
export function addInLine(item: AddIn, scale: number, flour = 0) {
  const line = isWeighed(item)
    ? `${grams((flour * item.percent) / 100)} ${item.what}`
    : [item.before, measureOf(item, scale), item.what].filter(Boolean).join(' ');
  return item.optional ? `${line} (optional)` : line;
}

/**
 * Every add-in's line, scaled by the dough's flour against the book's batch: twice the flour, twice the olives. So a
 * wetter or drier dough keeps the same add-ins (decision 30). A weighed add-in is its share of the dough's `flour`.
 */
export function addInLines(
  addIns: AddIns,
  dough: { count: number; loafFlour: number },
  book: { count: number; loafFlour: number },
  flour = 0,
) {
  return addIns.items.map((item) => addInLine(item, addInScale(dough, book), flour));
}

/** How many times the book's batch of add-ins the dough takes: its flour against the book batch's (decision 30). */
const addInScale = (dough: { count: number; loafFlour: number }, book: { count: number; loafFlour: number }) =>
  (dough.count * dough.loafFlour) / (book.count * book.loafFlour);

/** A tick-off's id within its step, from its name: "Oat porridge" is `oat-porridge`. */
export const tickKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const maybe = (name: string, optional?: boolean) => (optional ? `${name} (optional)` : name);

/**
 * The add-in step's tick-offs, scaled as `addInLines` scales them: a weighed add-in by its grams, a measured one by the
 * book's measure. Michael's request on November 28, 2026: the add-ins are ticked off like the final mix. The id comes
 * from the name without "(optional)", so the porridge keeps the id it was saved under.
 */
export function addInTicks(
  addIns: AddIns,
  dough: { count: number; loafFlour: number },
  book: { count: number; loafFlour: number },
  flour: number,
) {
  return addIns.items.map((item) => ({
    id: `addins:${tickKey(item.name)}`,
    name: maybe(item.name, item.optional),
    ...(isWeighed(item)
      ? { grams: (flour * item.percent) / 100 }
      : { measure: measureOf(item, addInScale(dough, book)) }),
  }));
}

/** The prep step's tick-offs, each its share of the dough's `flour`. */
export function prepTicks(prep: Prep, flour: number) {
  return (prep.items ?? []).map((item) => ({
    id: `toast:${tickKey(item.name)}`,
    name: maybe(item.name, item.optional),
    grams: (flour * item.percent) / 100,
  }));
}

/** The prep step's note, with each `{g:percent}` as the grams of that share of the dough's `flour`. */
export function prepNote(prep: Prep, flour: number) {
  return prep.note.replace(/\{g:(\d+(?:\.\d+)?)\}/g, (_, percent: string) => grams((flour * Number(percent)) / 100));
}

/** The add-in step's note, with its list filled in. */
export function addInNote(addIns: AddIns, lines: string[]) {
  const first = (line: string) => line.charAt(0).toLowerCase() + line.slice(1);
  return addIns.note.replace('{list}', lines.map(first).join('; '));
}
