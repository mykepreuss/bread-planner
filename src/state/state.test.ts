import test from 'node:test';
import assert from 'node:assert/strict';
import { MIN_AUTOLYSE, RECIPES, defaultSettings, recipeById, type Settings } from '../domain/recipes.ts';
import { round } from '../domain/text.ts';
import { formula, totalHydration } from '../domain/formula.ts';
import { schedule } from '../domain/schedule.ts';
import { freshState, planOf, selected, tomorrow, type PlannerState } from './schema.ts';
import { loadState, serialize, fromV5, fromV6, STORAGE_V5, STORAGE_V6 } from './load.ts';
import * as act from './actions.ts';
import { inTempRange, toF } from '../domain/bakeday.ts';
import { scheduleView } from '../view/schedule.ts';

// Times here are built and read in the same local zone, so these tests hold in any time zone.
const at = (y: number, m: number, d: number, h: number, min: number, s = 0) =>
  new Date(y, m - 1, d, h, min, s).getTime();
const NOW = at(2026, 11, 21, 15, 20);
const storage = (entries: Record<string, string>) => (key: string) => entries[key] ?? null;

/** Freezes a state all the way down, so an action that changed it in place would throw. */
function frozen<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const v of Object.values(value)) frozen(v);
    Object.freeze(value);
  }
  return value;
}
/** A House plan for the day `NOW` falls on, with the given checks and readings. */
function plan(change: (s: PlannerState) => void = () => {}): PlannerState {
  const s = freshState(NOW);
  s.date = '2026-11-21';
  s.timeChosen = true;
  change(s);
  return frozen(s);
}

test('a fresh planner opens Preuss House tomorrow at 9:00 AM, with every recipe at its own copy of the defaults', () => {
  const s = freshState(NOW);
  assert.equal(s.recipe, 'house');
  assert.deepEqual(
    s.order,
    RECIPES.map((r) => r.id),
  );
  assert.equal(s.date, '2026-11-22');
  assert.equal(s.time, '09:00');
  assert.deepEqual([s.anchor, s.proof, s.ovenCapacity, s.reheat, s.tempUnit], ['leaven', 'cold', 2, 30, 'F']);
  for (const r of RECIPES) {
    assert.deepEqual(s.recipes[r.id].settings, r.defaults, r.id);
    assert.notEqual(s.recipes[r.id].settings, r.defaults, `${r.id} has its own copy`);
    assert.deepEqual(s.recipes[r.id].bake, { done: [], doneAt: {}, doughTemp: null, bulkTemps: [], added: [] });
  }
  assert.equal(tomorrow(at(2026, 12, 31, 23, 59)), '2027-01-01');
});

test('loading prefers version 6, falls back to version 5, and starts fresh from anything else', () => {
  const v5 = {
    version: 5,
    plan: { recipe: 'tartine', order: ['house', 'tartine'], date: '2026-11-13', time: '08:00' },
  };
  const fromFive = loadState(storage({ [STORAGE_V5]: JSON.stringify(v5) }), NOW);
  // A saved menu gains the recipes it doesn't name, after its own (since November 22, 2026).
  assert.deepEqual(
    [fromFive.recipe, fromFive.order, fromFive.date, fromFive.time],
    [
      'tartine',
      ['house', 'tartine', 'olive', 'sesame', 'whole-wheat', 'country-rye', 'emmer', 'oat-porridge'],
      '2026-11-13',
      '08:00',
    ],
  );
  const six = { ...freshState(NOW), recipe: 'tartine', date: '2026-12-01' };
  const both = storage({ [STORAGE_V5]: JSON.stringify(v5), [STORAGE_V6]: serialize(six) });
  assert.deepEqual(loadState(both, NOW), six, 'version 6 wins over version 5');
  for (const broken of [
    '{not json',
    'null',
    '"x"',
    JSON.stringify({ version: 7, plan: six }),
    JSON.stringify({ version: 6 }),
  ])
    assert.equal(
      loadState(storage({ [STORAGE_V5]: JSON.stringify(v5), [STORAGE_V6]: broken }), NOW).recipe,
      'tartine',
      `unusable version 6: ${broken}`,
    );
  const nothings: Record<string, string>[] = [
    {},
    { [STORAGE_V5]: '{not json' },
    { [STORAGE_V5]: JSON.stringify({ version: 4, plan: {} }) },
  ];
  for (const nothing of nothings) assert.deepEqual(loadState(storage(nothing), NOW), freshState(NOW));
});

test('a saved planner loads back exactly, whatever was checked, timed, ticked or measured', () => {
  const s = act.setAdded(
    act.addReading(
      act.setDoughTemp(act.setChecked(act.setChecked(plan(), 'leaven', true, NOW), 'turn9', true, NOW + 3600000), 81.5),
      84,
      NOW + 7200000,
    ),
    'mix:salt',
    true,
  );
  const edited = act.setSetting(act.setSetting(act.selectRecipe(s, 'tartine'), 'flour:wheat', 0), 'build:starter', 40);
  for (const state of [
    freshState(NOW),
    s,
    edited,
    { ...edited, tempUnit: 'C' as const, anchor: 'done' as const, proof: 'warm' as const, ovenCapacity: 1, reheat: 45 },
  ])
    assert.deepEqual(fromV6(JSON.parse(serialize(state)), NOW), state);
});

test('version 6 saves are checked as version 5 ones were', () => {
  const s = JSON.parse(serialize(freshState(NOW)));
  Object.assign(s.plan.recipes.house.settings, { count: 1.5, loafFlour: 0, held: -2, hydration: null, leaven: -3 });
  s.plan.recipes.house.settings.flours.rye = 'x';
  s.plan.recipes.house.bake = {
    done: ['leaven', 3, 'autolyse', 'feed'],
    // Times outside 2000 to 2100 are a damaged save (decision 46): 1970, and far past what a date can show.
    doneAt: { leaven: NOW - 60000, mix: NOW, autolyse: 1, feed: 1e17 },
    doughTemp: 140,
    bulkTemps: [
      { at: NOW + 5, f: 80 },
      { at: NOW + 5, f: 82 },
      { at: 'x', f: 80 },
      { at: 5, f: 80 },
    ],
    added: ['mix:salt', 3, 'mix:salt', null],
  };
  Object.assign(s.plan, {
    order: ['bogus', 'tartine', 'tartine'],
    recipe: 'house',
    ovenCapacity: 3,
    reheat: -1,
    tempUnit: 'K',
    date: '2026-2-1',
  });
  const loaded = fromV6(s, NOW)!,
    house = loaded.recipes.house;
  assert.deepEqual(
    [
      house.settings.count,
      house.settings.loafFlour,
      house.settings.held,
      house.settings.hydration,
      house.settings.leaven,
      house.settings.flours.rye,
    ],
    [2, 500, 10, 78, 20, 10],
  );
  assert.deepEqual(house.bake, {
    done: ['leaven', 'autolyse', 'feed'],
    doneAt: { leaven: NOW - 60000 },
    doughTemp: null,
    bulkTemps: [{ at: NOW + 5, f: 82 }],
    added: ['mix:salt'],
  });
  // The menu keeps Tartine first and gains the rest, so the saved House stays selected. Before November 22, 2026 a
  // menu without House left it out, and Tartine was selected instead.
  assert.deepEqual(
    [loaded.order, loaded.recipe, loaded.ovenCapacity, loaded.reheat, loaded.tempUnit, loaded.date],
    [
      ['tartine', 'house', 'olive', 'sesame', 'whole-wheat', 'country-rye', 'emmer', 'oat-porridge'],
      'house',
      2,
      30,
      'F',
      '2026-11-22',
    ],
  );
  assert.equal(recipeById('manual-rye'), undefined);
});

test('every setting a version 5 or version 6 save holds loads as saved, for every recipe, zeros included', () => {
  // Version 5 saves held a loaf weight and a share of the water instead (see the test of saves from before decision
  // 30); the loader reads either version's settings by these names too.
  const v5 = (recipe: (typeof RECIPES)[number], s: Settings) => ({
    count: s.count,
    loafFlour: s.loafFlour,
    hydration: s.hydration,
    leaven: s.leaven,
    salt: s.salt,
    held: s.held,
    ...Object.fromEntries(recipe.flours.map((k) => [`flour_${k}`, s.flours[k]])),
    buildSeed: s.build.starter,
    buildBread: s.build.flour,
    buildWheat: s.build.wheat,
    buildWater: s.build.water,
  });
  for (const recipe of RECIPES) {
    const d = defaultSettings(recipe);
    // A distinct valid value for every setting, none of them its default.
    const distinct: Settings = {
      count: d.count + 1,
      loafFlour: d.loafFlour + 7,
      hydration: d.hydration + 1.5,
      leaven: d.leaven + 2.5,
      salt: d.salt + 0.25,
      held: d.held + 3,
      flours: Object.fromEntries(recipe.flours.map((k, i) => [k, (d.flours[k] ?? 0) + 11 + i])),
      build: {
        starter: d.build.starter + 3,
        flour: d.build.flour + 5,
        wheat: d.build.wheat + 7,
        water: d.build.water + 9,
      },
      // 10 minutes shorter: Whole Wheat's default is already its longest (decision 23).
      autolyse: d.autolyse - 10,
    };
    // 0 wherever 0 is allowed: everything but the loaf count and flour, and the autolyse, whose least is 15 minutes.
    const zeros: Settings = {
      ...distinct,
      hydration: 0,
      leaven: 0,
      salt: 0,
      held: 0,
      flours: Object.fromEntries(recipe.flours.map((k) => [k, 0])),
      build: { starter: 0, flour: 0, wheat: 0, water: 0 },
      autolyse: MIN_AUTOLYSE,
    };
    for (const [name, want] of [
      ['distinct values', distinct],
      ['zeros', zeros],
    ] as const) {
      const params = v5(recipe, want);
      const five = fromV5({ version: 5, plan: { recipe: recipe.id, recipes: { [recipe.id]: { params } } } }, NOW);
      // Version 5 had no autolyse setting, so it loads at the recipe's default.
      assert.deepEqual(
        five.recipes[recipe.id].settings,
        { ...want, autolyse: d.autolyse },
        `${recipe.id}, ${name}, from version 5`,
      );
      const six = fromV6(
        { version: 6, plan: { recipe: recipe.id, recipes: { [recipe.id]: { settings: want } } } },
        NOW,
      )!;
      assert.deepEqual(six.recipes[recipe.id].settings, want, `${recipe.id}, ${name}, from version 6`);
    }
  }
});

test('a save from before decision 30 reads its loaf weight as flour and its water held back as a share of the flour', () => {
  const load = (id: string, old: Record<string, unknown>, version: 5 | 6 = 6) => {
    const d = defaultSettings(recipeById(id)!);
    const { loafFlour: _flour, held: _held, ...rest } = d;
    if (version === 5) {
      const params = { ...rest, ...old };
      return fromV5({ version: 5, plan: { recipe: id, recipes: { [id]: { params } } } }, NOW).recipes[id].settings;
    }
    const settings = { ...rest, ...old };
    return fromV6({ version: 6, plan: { recipe: id, recipes: { [id]: { settings } } } }, NOW)!.recipes[id].settings;
  };
  const pick = (s: Settings) => [s.loafFlour, s.held, s.hydration];
  // The old defaults take the new ones, whatever the hydration: a plan whose hydration alone was changed gets the whole
  // grams it was missing.
  const house = { weight: 1000, reserve: (100 / 780) * 100 };
  assert.deepEqual(pick(load('house', house)), [500, 10, 78]);
  assert.deepEqual(pick(load('house', { ...house, hydration: 75.8 })), [500, 10, 75.8]);
  assert.deepEqual(pick(load('house', { ...house, hydration: 75.8 }, 5)), [500, 10, 75.8], 'from version 5');
  for (const [id, weight, reserve] of [
    ['tartine', 985, (50 / 750) * 100],
    ['olive', 1000, (100 / 780) * 100],
    ['sesame', 1000, (100 / 780) * 100],
    ['whole-wheat', 1010, (50 / 800) * 100],
    ['country-rye', 1010, (50 / 800) * 100],
    ['emmer', 1047.5, (50 / 850) * 100],
    ['oat-porridge', 1372.5, (50 / 750) * 100],
  ] as const) {
    const s = load(id, { weight, reserve });
    assert.deepEqual([s.loafFlour, s.held], [500, id === 'olive' || id === 'sesame' ? 10 : 5], id);
  }
  // Any other weight is the flour that made the same dough, and any other share is the same grams of water.
  assert.deepEqual(pick(load('house', { ...house, weight: 900 })), [450, 10, 78]);
  assert.deepEqual(pick(load('house', { ...house, weight: 1100 }, 5)), [550, 10, 78], 'from version 5');
  assert.equal(load('emmer', { weight: 1000, reserve: (50 / 850) * 100 }).loafFlour, round(1000 / 2.095, 6));
  assert.deepEqual(pick(load('house', { ...house, reserve: 0 })), [500, 0, 78]);
  assert.deepEqual(pick(load('house', { ...house, reserve: 50 })), [500, 39, 78]);
  assert.deepEqual(pick(load('house', { ...house, reserve: 50, hydration: 80 })), [500, 40, 80]);
  // Emmer/Einkorn's 15% leaven made a typed hydration fractional before: 61% was 58.075% added water, 290.375 g a loaf
  // at 500 g of flour. It loads as the whole grams for the same total shown, 290 g. A save with the new settings keeps
  // its hydration as saved.
  const emmer = load('emmer', { weight: 1047.5, reserve: (50 / 850) * 100, hydration: 58.075 });
  assert.ok(Math.abs((emmer.loafFlour * emmer.hydration) / 100 - 290) < 1e-9, `${emmer.hydration}`);
  assert.equal(Math.round(totalHydration(emmer)), 61);
  assert.equal(load('emmer', { loafFlour: 500, held: 5, hydration: 58.075 }).hydration, 58.075);
  // An invalid old value takes the default; a save that has the new settings keeps them.
  assert.deepEqual(pick(load('house', { weight: 0, reserve: 101 })), [500, 10, 78]);
  assert.deepEqual(pick(load('house', { weight: 900, reserve: 50, loafFlour: 520, held: 12 })), [520, 12, 78]);
});

test('the autolyse is whole minutes from 15 to the recipe’s longest, and a save without one, or with one outside that, gets the recipe default (decisions 22 and 23)', () => {
  const load = (autolyse: unknown, id = 'house') => {
    const settings = { ...defaultSettings(recipeById(id)!), autolyse };
    if (autolyse === undefined) delete (settings as Partial<Settings>).autolyse;
    return fromV6({ version: 6, plan: { recipes: { [id]: { settings } } } }, NOW)!.recipes[id].settings.autolyse;
  };
  // Each recipe's longest is what its book pages or the autolyse guides give.
  assert.deepEqual(Object.fromEntries(RECIPES.map((r) => [r.id, r.maxAutolyse])), {
    house: 120,
    tartine: 40,
    olive: 120,
    sesame: 120,
    'whole-wheat': 120,
    'country-rye': 60,
    emmer: 40,
    'oat-porridge': 60,
  });
  for (const r of RECIPES) {
    const d = defaultSettings(r).autolyse;
    assert.ok(d >= MIN_AUTOLYSE && d <= r.maxAutolyse, `${r.id}: its default ${d} is in its range`);
    for (const kept of [MIN_AUTOLYSE, r.maxAutolyse - 1, r.maxAutolyse])
      assert.equal(load(kept, r.id), kept, `${r.id}: ${kept} is kept`);
    for (const bad of [r.maxAutolyse + 1, MIN_AUTOLYSE - 1, 0])
      assert.equal(load(bad, r.id), d, `${r.id}: ${bad} falls back to ${d}`);
  }
  for (const kept of [15, 60, 90, 119, 120]) assert.equal(load(kept), kept, `${kept} is kept`);
  // A save made between decisions 22 and 23 could hold up to 720 minutes, or 0.
  for (const bad of [undefined, null, -1, 0, 14, 121, 270, 720, 90.5, '90', NaN, Infinity])
    assert.equal(load(bad), 90, `${String(bad)} falls back`);
  assert.equal(load(-5, 'whole-wheat'), 120, 'Whole Wheat falls back to its own default');
  assert.equal(load(undefined, 'country-rye'), 50, 'Country Rye falls back to its own default');
});

test('a saved date must be a real calendar date and a time must be from 00:00 to 23:59, or they fall back', () => {
  // A date falls back to tomorrow (2026-11-22) and a time to 9:00 AM. Kept values use other dates and times.
  const load = (date: unknown, time: unknown) => {
    const s = fromV6({ version: 6, plan: { date, time } }, NOW)!;
    return `${s.date} ${s.time}`;
  };
  for (const [date, time] of [
    ['2026-12-05', '00:00'],
    ['2026-12-05', '23:59'],
    ['2028-02-29', '09:15'],
    ['2000-02-29', '12:00'],
    ['2026-12-31', '06:00'],
    ['0202-11-22', '07:30'],
  ])
    assert.equal(load(date, time), `${date} ${time}`, `${date} ${time} is kept`);
  for (const date of ['2026-02-29', '1900-02-29', '2026-02-30', '2026-04-31', '2026-13-01', '2026-00-10', '2026-11-00'])
    assert.equal(load(date, '07:30'), '2026-11-22 07:30', `${date} falls back`);
  for (const time of ['24:00', '25:00', '23:60', '99:99'])
    assert.equal(load('2026-12-05', time), '2026-12-05 09:00', `${time} falls back`);
  // The last day of every month is kept and the day after falls back, in a common year and a leap year.
  const days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  for (const [year, leap] of [
    [2027, false],
    [2028, true],
  ] as const)
    days.forEach((n, i) => {
      const month = String(i + 1).padStart(2, '0'),
        last = n + (leap && i === 1 ? 1 : 0);
      assert.equal(
        load(`${year}-${month}-${last}`, '07:30'),
        `${year}-${month}-${last} 07:30`,
        `${year}-${month}-${last}`,
      );
      assert.equal(load(`${year}-${month}-${last + 1}`, '07:30'), '2026-11-22 07:30', `${year}-${month}-${last + 1}`);
    });
  // Only the whole value counts: nothing may come before or after it.
  for (const date of ['x2026-12-05', '2026-12-05x', ' 2026-12-05'])
    assert.equal(load(date, '07:30'), '2026-11-22 07:30', `${JSON.stringify(date)} falls back`);
  for (const time of ['07:30:00', 'x07:30', '07:30 '])
    assert.equal(load('2026-12-05', time), '2026-12-05 09:00', `${JSON.stringify(time)} falls back`);
});

test("a House blend saved before Anita's flour keeps its red spring parts, and one with neither gets the default", () => {
  const house = (params: Record<string, number>) =>
    fromV5({ version: 5, plan: { recipes: { house: { params } } } }, NOW).recipes.house.settings.flours;
  assert.deepEqual(house({ flour_red: 60, flour_wheat: 25, flour_rye: 15 }), { anita: 60, wheat: 25, rye: 15 });
  assert.deepEqual(house({ flour_anita: 70, flour_red: 60 }), { anita: 70, wheat: 10, rye: 10 });
  assert.deepEqual(house({}), { anita: 80, wheat: 10, rye: 10 });
  // Only House had red spring flour before Anita's, and the recipes that kept it were removed on November 22, 2026.
  const tartine = fromV5({ version: 5, plan: { recipes: { tartine: { params: { flour_red: 50 } } } } }, NOW).recipes
    .tartine.settings.flours;
  assert.deepEqual(tartine, { anita: 90, wheat: 10 }, "Tartine doesn't take red spring parts");
});

test("flour parts saved before decision 42 carry over: white-bread and all-purpose are Anita's, high-extraction half Anita's and half whole wheat", () => {
  const flours = (recipe: string, saved: Record<string, number>) => {
    const settings = { ...defaultSettings(recipeById(recipe)!), flours: saved };
    const plan = { recipe, recipes: { [recipe]: { settings } } };
    return loadState(storage({ [STORAGE_V6]: JSON.stringify({ version: 6, plan }) }), NOW).recipes[recipe].settings
      .flours;
  };
  // The books' defaults load as the new defaults.
  assert.deepEqual(flours('tartine', { white: 90, wheat: 10 }), { anita: 90, wheat: 10 });
  assert.deepEqual(flours('whole-wheat', { wheat: 70, ap: 30 }), { wheat: 70, anita: 30 });
  assert.deepEqual(flours('country-rye', { rye: 17, white: 83 }), { rye: 17, anita: 83 });
  assert.deepEqual(flours('emmer', { white: 40, emmer: 30, highext: 30 }), { anita: 55, emmer: 30, wheat: 15 });
  assert.deepEqual(flours('oat-porridge', { highext: 50, white: 50 }), { anita: 75, wheat: 25 });
  // Edited parts keep their proportions.
  assert.deepEqual(flours('tartine', { white: 80, wheat: 20 }), { anita: 80, wheat: 20 });
  assert.deepEqual(flours('oat-porridge', { highext: 60, white: 40 }), { anita: 70, wheat: 30 });
  assert.deepEqual(flours('emmer', { white: 50, emmer: 20, highext: 30 }), { anita: 65, emmer: 20, wheat: 15 });
  // An old part of 0 carries over as 0, so its flour isn't given the default.
  assert.deepEqual(flours('oat-porridge', { highext: 0, white: 100 }), { anita: 100, wheat: 0 });
  assert.deepEqual(flours('whole-wheat', { wheat: 100, ap: 0 }), { wheat: 100, anita: 0 });
  assert.deepEqual(flours('tartine', { white: 0, wheat: 100 }), { anita: 0, wheat: 100 });
  assert.deepEqual(flours('emmer', { white: 70, emmer: 30, highext: 0 }), { anita: 70, emmer: 30, wheat: 0 });
  // Only Tartine recipes had these flours: a stray one in a Preuss save is not added in.
  assert.deepEqual(flours('house', { anita: 80, wheat: 10, rye: 10, white: 50 }), { anita: 80, wheat: 10, rye: 10 });
  // A save already in the new names loads as it is; an old part that isn't a number is left out.
  assert.deepEqual(flours('oat-porridge', { anita: 60, wheat: 40 }), { anita: 60, wheat: 40 });
  assert.deepEqual(flours('tartine', { white: 'lots' as unknown as number, wheat: 10 }), { anita: 90, wheat: 10 });
  // Version 5 saves named them flour_white and so on.
  const v5 = fromV5(
    { version: 5, plan: { recipes: { tartine: { params: { flour_white: 85, flour_wheat: 15 } } } } },
    NOW,
  );
  assert.deepEqual(v5.recipes.tartine.settings.flours, { anita: 85, wheat: 15 });
});

test('checking a step records the minute, and unchecking forgets it', () => {
  const checked = act.setChecked(plan(), 'leaven', true, at(2026, 11, 21, 9, 40, 31));
  assert.deepEqual(selected(checked).bake.done, ['leaven']);
  assert.equal(selected(checked).bake.doneAt.leaven, at(2026, 11, 21, 9, 41));
  const again = act.setChecked(act.setChecked(checked, 'feed', true, NOW), 'leaven', true, NOW);
  assert.deepEqual(selected(again).bake.done, ['feed', 'leaven'], 'checking again moves it to the end, as before');
  const unchecked = act.setChecked(again, 'leaven', false, NOW);
  assert.deepEqual([selected(unchecked).bake.done, Object.keys(selected(unchecked).bake.doneAt)], [['feed'], ['feed']]);
});

test('Done at takes an exact date and time, and ignores an incomplete one', () => {
  const s = act.setChecked(plan(), 'leaven', true, NOW);
  assert.equal(
    selected(act.setDoneAt(s, 'leaven', '2026-11-20', '23:50')).bake.doneAt.leaven,
    at(2026, 11, 20, 23, 50),
  );
  for (const [date, time] of [
    ['', '09:00'],
    ['2026-11-20', ''],
    ['2026-02-30', '09:00'],
    ['2026-11-20', '24:00'],
  ])
    assert.equal(act.setDoneAt(s, 'leaven', date, time), s, `${date} ${time}`);
});

test('a new date or time clears the dough temperatures only while nothing is checked', () => {
  const temps = plan((s) => Object.assign(s.recipes.house.bake, { doughTemp: 84, bulkTemps: [{ at: NOW, f: 82 }] }));
  for (const change of [
    (s: PlannerState) => act.setDate(s, '2026-11-23', NOW),
    (s: PlannerState) => act.setTime(s, '10:00', NOW),
  ]) {
    assert.deepEqual([selected(change(temps)).bake.doughTemp, selected(change(temps)).bake.bulkTemps], [null, []]);
    const underway = act.setChecked(temps, 'feed', true, NOW);
    assert.equal(selected(change(underway)).bake.doughTemp, 84);
  }
  assert.equal(act.setDate(temps, '2026-11-23', NOW).date, '2026-11-23');
  assert.equal(act.setTime(temps, '10:00', NOW).time, '10:00');
});

test('Plan the next bake moves the date to tomorrow and starts afresh: no checks, times, ticks or temperatures (decision 1)', () => {
  const s = act.setAdded(
      act.addReading(
        act.setDoughTemp(act.setChecked(act.setChecked(plan(), 'feed', true, NOW), 'leaven', true, NOW), 80),
        82,
        NOW,
      ),
      'mix:salt',
      true,
    ),
    next = act.planNextBake(s, NOW);
  assert.equal(next.date, '2026-11-22');
  assert.deepEqual(selected(next).bake, { done: [], doneAt: {}, doughTemp: null, bulkTemps: [], added: [] });
  // Other recipes' bakes are their own.
  const other = act.setChecked(act.selectRecipe(s, 'tartine'), 'leaven', true, NOW);
  assert.deepEqual(act.planNextBake(other, NOW).recipes.house.bake, s.recipes.house.bake);
});

test('Clear checklist clears the checks, their times, the ticks and the temperatures of the selected recipe only', () => {
  const other = act.setAdded(
    act.setChecked(act.selectRecipe(plan(), 'tartine'), 'leaven', true, NOW),
    'mix:salt',
    true,
  );
  const s = act.setAdded(
    act.addReading(act.setDoughTemp(act.setChecked(act.selectRecipe(other, 'house'), 'mix', true, NOW), 82), 84, NOW),
    'mix:leaven',
    true,
  );
  assert.deepEqual(selected(s).bake.added, ['mix:leaven']);
  const cleared = act.clearChecklist(s);
  assert.deepEqual(selected(cleared).bake, { done: [], doneAt: {}, doughTemp: null, bulkTemps: [], added: [] });
  assert.deepEqual(cleared.recipes.tartine.bake.done, ['leaven']);
  assert.deepEqual(cleared.recipes.tartine.bake.added, ['mix:salt']);
});

test('ticking an addition is kept for the selected recipe, unticking removes it, and neither checks or moves a step', () => {
  const start = act.setChecked(plan(), 'leaven', true, NOW),
    salted = act.setAdded(act.setAdded(start, 'mix:salt', true), 'mix:water', true);
  assert.deepEqual(selected(salted).bake.added, ['mix:salt', 'mix:water']);
  // A second tick of the same addition counts once.
  assert.deepEqual(selected(act.setAdded(salted, 'mix:salt', true)).bake.added, ['mix:water', 'mix:salt']);
  assert.deepEqual(selected(act.setAdded(salted, 'mix:salt', false)).bake.added, ['mix:water']);
  // Unticking one that was never ticked changes nothing.
  assert.deepEqual(selected(act.setAdded(start, 'mix:salt', false)).bake.added, []);
  // The checklist and its times are as they were, and every other recipe has nothing ticked.
  assert.deepEqual(selected(salted).bake.done, ['leaven']);
  assert.deepEqual(selected(salted).bake.doneAt, selected(start).bake.doneAt);
  assert.deepEqual(salted.recipes.tartine.bake.added, []);
  // Restore defaults starts the recipe's bake over, ticks included.
  assert.deepEqual(selected(act.restoreDefaults(salted)).bake.added, []);
});

test('a new date or time clears the final-mix ticks while nothing is checked, as it does the temperatures', () => {
  const ticked = act.setAdded(plan(), 'mix:salt', true);
  assert.deepEqual(selected(act.setDate(ticked, '2026-11-23', NOW)).bake.added, []);
  assert.deepEqual(selected(act.setTime(ticked, '10:00', NOW)).bake.added, []);
  // Once a step is checked it is the same bake, so the ticks stay.
  const underway = act.setAdded(act.setChecked(plan(), 'leaven', true, NOW), 'mix:salt', true);
  assert.deepEqual(selected(act.setDate(underway, '2026-11-23', NOW)).bake.added, ['mix:salt']);
  // Clear checklist clears ticks even when nothing is checked.
  assert.deepEqual(selected(act.clearChecklist(ticked)).bake.added, []);
});

test('the loaves one mix makes is shared by every recipe, saved, and falls back to 2 when missing or not a whole number of 1 or more', () => {
  const s = act.setMixCapacity(plan(), 3);
  assert.equal(s.mixCapacity, 3);
  assert.equal(planOf(act.selectRecipe(s, 'tartine')).mixCapacity, 3);
  assert.equal(fromV6(JSON.parse(serialize(s)), NOW)!.mixCapacity, 3);
  assert.equal(freshState(NOW).mixCapacity, 2);
  const saved = JSON.parse(serialize(s));
  for (const bad of [undefined, 0, -1, 1.5, '3', null, Infinity]) {
    saved.plan.mixCapacity = bad;
    assert.equal(fromV6(saved, NOW)!.mixCapacity, 2, String(bad));
  }
  saved.plan.mixCapacity = 12;
  assert.equal(fromV6(saved, NOW)!.mixCapacity, 12);
  const five = { version: 5, plan: { recipe: 'house', recipes: { house: { params: {} } } } };
  assert.equal(fromV5(five, NOW).mixCapacity, 2);
});

test('a save from before the tick-offs loads with nothing ticked, from version 5 or version 6', () => {
  const six = JSON.parse(serialize(act.setChecked(plan(), 'mix', true, NOW)));
  delete six.plan.recipes.house.bake.added;
  const loaded = fromV6(six, NOW)!;
  assert.deepEqual(loaded.recipes.house.bake.added, []);
  assert.deepEqual(loaded.recipes.house.bake.done, ['mix']);
  const five = { version: 5, plan: { recipe: 'house', recipes: { house: { params: {}, done: ['mix'] } } } };
  assert.deepEqual(fromV5(five, NOW).recipes.house.bake.added, []);
  // Anything that is not a list of ids loads as nothing ticked.
  for (const bad of ['mix:salt', { 'mix:salt': true }, 7, null]) {
    six.plan.recipes.house.bake.added = bad;
    assert.deepEqual(fromV6(six, NOW)!.recipes.house.bake.added, []);
  }
});

test('readings in the same minute replace each other, stay in time order, and can be removed', () => {
  let s = act.addReading(plan(), 84, at(2026, 11, 21, 15, 10));
  s = act.addReading(s, 80, at(2026, 11, 21, 14, 40));
  s = act.addReading(s, 82, at(2026, 11, 21, 15, 10, 20));
  assert.deepEqual(selected(s).bake.bulkTemps, [
    { at: at(2026, 11, 21, 14, 40), f: 80 },
    { at: at(2026, 11, 21, 15, 10), f: 82 },
  ]);
  assert.deepEqual(selected(act.removeReading(s, at(2026, 11, 21, 14, 40))).bake.bulkTemps, [
    { at: at(2026, 11, 21, 15, 10), f: 82 },
  ]);
});

test('a missing or invalid saved date or time falls back to tomorrow at 9:00 AM, as for a new plan (decision 4)', () => {
  // A version 5 save's creation date is no longer used.
  const upgraded = fromV5(
    { version: 5, plan: { date: '', time: '9:00', legacy: { date: '2026-10-20', time: '07:30' } } },
    NOW,
  );
  assert.deepEqual([upgraded.date, upgraded.time], ['2026-11-22', '09:00']);
  // Saved as version 6 with the date field cleared, it reloads on tomorrow's date.
  const six = JSON.parse(serialize(act.setDate(act.setTime(plan(), '06:45', NOW), '', NOW)));
  const reloaded = fromV6(six, NOW)!;
  assert.deepEqual([reloaded.date, reloaded.time], ['2026-11-22', '06:45']);
  // A creation date and time saved by an earlier release are ignored, and no longer saved.
  six.plan.created = { date: '2026-10-20', time: '07:30' };
  six.plan.time = '25:00';
  assert.deepEqual([fromV6(six, NOW)!.date, fromV6(six, NOW)!.time], ['2026-11-22', '09:00']);
  assert.equal('created' in JSON.parse(serialize(fromV6(six, NOW)!)).plan, false);
});

test('typing a total hydration keeps the flour, weighs the water in whole grams a loaf, and shows the total typed', () => {
  for (const id of RECIPES.map((r) => r.id)) {
    const s = act.selectRecipe(plan(), id),
      before = formula(selected(s).recipe, selected(s).settings)!;
    for (const total of [72, 80, 85]) {
      const after = act.setTotalHydration(s, total),
        r = formula(selected(after).recipe, selected(after).settings)!;
      assert.equal(r.flour, before.flour, `${id} flour`);
      assert.deepEqual([r.used, r.salt], [before.used, before.salt], `${id} leaven and salt`);
      assert.ok(Math.abs(r.water / 2 - Math.round(r.water / 2)) < 1e-9, `${id} ${total}% water ${r.water}`);
      assert.equal(Math.round(totalHydration(selected(after).settings)), total, `${id} ${total}%`);
    }
    // A total below what the leaven and starter build already bring stops at no added water.
    assert.equal(selected(act.setTotalHydration(s, 0)).settings.hydration, 0, `${id} at 0%`);
  }
});

test('settings change only the selected recipe, and Restore defaults puts back its settings and clears its bake', () => {
  let s = act.setSetting(plan(), 'count', 4);
  s = act.setSetting(s, 'flour:rye', 0);
  s = act.setSetting(s, 'build:water', 200);
  s = act.setSetting(s, 'autolyse', 45);
  s = act.setChecked(s, 'feed', true, NOW);
  s = act.setChecked(act.selectRecipe(s, 'tartine'), 'leaven', true, NOW);
  s = act.selectRecipe(s, 'house');
  const house = selected(s).settings;
  assert.deepEqual([house.count, house.flours.rye, house.build.water, house.autolyse], [4, 0, 200, 45]);
  assert.deepEqual(s.recipes.tartine.settings, RECIPES[1].defaults);
  const restored = act.restoreDefaults(act.setOvenCapacity(s, 1));
  assert.deepEqual(selected(restored).settings, RECIPES[0].defaults);
  assert.deepEqual(selected(restored).bake.done, []);
  assert.deepEqual(restored.recipes.tartine.bake.done, ['leaven'], 'other recipes keep their bake');
  assert.equal(restored.ovenCapacity, 1, 'shared settings stay');
});

test('planning around the finish, and back, keeps every step where it was', () => {
  for (const id of RECIPES.map((r) => r.id))
    for (const s of [
      act.selectRecipe(plan(), id),
      act.setProof(act.setOvenCapacity(act.selectRecipe(plan(), id), 1), 'warm'),
    ]) {
      const times = (x: PlannerState) => schedule(planOf(x)).map((step) => `${step.id} ${step.at.getTime()}`);
      const done = act.setAnchor(s, 'done');
      assert.equal(done.anchor, 'done');
      assert.deepEqual(times(done), times(s), `${id} to the finish`);
      assert.deepEqual(times(act.setAnchor(done, 'leaven')), times(s), `${id} back`);
    }
});

test('the shared settings and recipe choice change as asked, and only to a recipe on the menu', () => {
  const s = plan();
  assert.equal(act.selectRecipe(s, 'tartine').recipe, 'tartine');
  assert.equal(act.selectRecipe(s, 'red-rye'), s, 'a removed recipe is not on the menu');
  assert.equal(act.selectRecipe(s, 'manual-rye'), s);
  assert.deepEqual(
    [
      act.setOvenCapacity(s, 1).ovenCapacity,
      act.setReheat(s, 0).reheat,
      act.setProof(s, 'warm').proof,
      act.setTempUnit(s, 'C').tempUnit,
    ],
    [1, 0, 'warm', 'C'],
  );
});

test('every temperature the °C field accepts is kept on reload, from 10°C to 37.7°C (decision 5)', () => {
  assert.deepEqual(
    [9.9, 10, 37.7, 37.8, 38].map((c) => inTempRange(c, 'C')),
    [false, true, true, false, false],
  );
  for (const c of [10, 26, 37.7]) {
    const s = act.addReading(act.setDoughTemp(plan(), toF(c, 'C')), toF(c, 'C'), NOW),
      back = fromV6(JSON.parse(serialize(s)), NOW)!.recipes.house.bake;
    assert.equal(back.doughTemp, toF(c, 'C'), `${c}°C after mixing`);
    assert.deepEqual(
      back.bulkTemps.map((r) => r.f),
      [toF(c, 'C')],
      `${c}°C later`,
    );
  }
});

test('a save with one of the four removed recipes selected opens on Preuss House, keeps House and Tartine as saved, and starts the new Tartine recipes at their defaults', () => {
  const six = ['house', 'tartine', 'white-wheat', 'red-rye', 'five-flour', 'four-flour'];
  const checked = { done: ['leaven'], doneAt: { leaven: NOW }, doughTemp: 78, bulkTemps: [], added: [] };
  const recipes = Object.fromEntries(
    six.map((id) => [id, { settings: { count: 3 }, bake: id === 'red-rye' || id === 'tartine' ? checked : {} }]),
  );
  for (const [name, saved] of [
    ['version 6', { [STORAGE_V6]: JSON.stringify({ version: 6, plan: { recipe: 'red-rye', order: six, recipes } }) }],
    [
      'version 5',
      {
        [STORAGE_V5]: JSON.stringify({
          version: 5,
          plan: { recipe: 'five-flour', order: six, recipes: { tartine: { params: { count: 3 }, ...checked } } },
        }),
      },
    ],
  ] as const) {
    const s = loadState(storage(saved), NOW);
    // The saved menu names none of the three Tartine recipes added the same day; the loader adds them after it.
    const all = ['house', 'tartine', 'olive', 'sesame', 'whole-wheat', 'country-rye', 'emmer', 'oat-porridge'];
    assert.deepEqual([s.recipe, s.order, Object.keys(s.recipes)], ['house', all, all], name);
    assert.equal(s.recipes.tartine.settings.count, 3, `${name}: Tartine keeps its settings`);
    assert.deepEqual(s.recipes.tartine.bake.done, ['leaven'], `${name}: and its checklist`);
    assert.deepEqual(
      s.recipes.olive,
      {
        settings: defaultSettings(recipeById('olive')!),
        bake: { done: [], doneAt: {}, doughTemp: null, bulkTemps: [], added: [] },
      },
      `${name}: Olive, which the save doesn't hold, starts at its defaults`,
    );
    assert.deepEqual(
      s.recipes.sesame,
      {
        settings: recipeById('sesame')!.defaults,
        bake: { done: [], doneAt: {}, doughTemp: null, bulkTemps: [], added: [] },
      },
      `${name}: Sesame, which the save doesn't hold, starts at its defaults`,
    );
    // `white-wheat` was White & Whole Wheat, not Tartine Whole Wheat (`whole-wheat`): nothing saved for it carries over.
    assert.deepEqual(
      s.recipes['whole-wheat'],
      {
        settings: defaultSettings(recipeById('whole-wheat')!),
        bake: { done: [], doneAt: {}, doughTemp: null, bulkTemps: [], added: [] },
      },
      `${name}: Tartine Whole Wheat is at its defaults`,
    );
  }
});

test('a saved menu keeps its own order and gains, at the end, every recipe it does not name', () => {
  const load = (order: unknown) =>
    loadState(storage({ [STORAGE_V6]: JSON.stringify({ version: 6, plan: { order } }) }), NOW).order;
  assert.deepEqual(load(['tartine', 'house']), [
    'tartine',
    'house',
    'olive',
    'sesame',
    'whole-wheat',
    'country-rye',
    'emmer',
    'oat-porridge',
  ]);
  assert.deepEqual(load(['sesame', 'red-rye', 'sesame']), [
    'sesame',
    'house',
    'tartine',
    'olive',
    'whole-wheat',
    'country-rye',
    'emmer',
    'oat-porridge',
  ]);
  assert.deepEqual(load(['four-flour']), [
    'house',
    'tartine',
    'olive',
    'sesame',
    'whole-wheat',
    'country-rye',
    'emmer',
    'oat-porridge',
  ]);
  assert.deepEqual(load('house'), [
    'house',
    'tartine',
    'olive',
    'sesame',
    'whole-wheat',
    'country-rye',
    'emmer',
    'oat-porridge',
  ]);
  const s = loadState(
    storage({ [STORAGE_V6]: JSON.stringify({ version: 6, plan: { recipe: 'tartine', order: ['tartine'] } }) }),
    NOW,
  );
  assert.equal(act.selectRecipe(s, 'whole-wheat').recipe, 'whole-wheat', 'a recipe added since the save can be chosen');
});

test('Olive and Sesame saved with Original Tartine’s dough load fresh at Preuss House’s; saved with the new dough, and every other recipe, they load as saved (decision 16)', () => {
  // Before decision 16 they were Tartine variations: white and whole-wheat flour, 75% hydration, a Tartine leaven build.
  const tartineDough = {
    count: 3,
    // A loaf weight and water held back as saves held them before decision 30.
    weight: 985,
    hydration: 75,
    leaven: 20,
    salt: 2,
    reserve: (50 / 750) * 100,
    flours: { white: 90, wheat: 10 },
    build: { starter: 15, flour: 100, wheat: 100, water: 200 },
  };
  const bake = { done: ['leaven', 'autolyse'], doneAt: { leaven: NOW - 3600000, autolyse: NOW }, doughTemp: 78 };
  const edited = { ...defaultSettings(recipeById('olive')!), count: 3, hydration: 76 };
  const plan = {
    recipe: 'olive',
    recipes: {
      olive: { settings: tartineDough, bake },
      sesame: { settings: edited, bake },
      tartine: { settings: tartineDough, bake },
    },
  };
  const s = loadState(storage({ [STORAGE_V6]: JSON.stringify({ version: 6, plan }) }), NOW);
  assert.equal(s.recipe, 'olive');
  assert.deepEqual(
    s.recipes.olive.settings,
    defaultSettings(recipeById('olive')!),
    'the old dough is not carried over',
  );
  assert.deepEqual(s.recipes.olive.bake, { done: [], doneAt: {}, doughTemp: null, bulkTemps: [], added: [] });
  assert.deepEqual(s.recipes.sesame.settings, edited, 'a save in the new dough keeps its edits');
  assert.deepEqual(s.recipes.sesame.bake.done, ['leaven', 'autolyse']);
  // Original Tartine still uses white and whole-wheat flour, so its save loads as it was, with the default rest
  // after mixing, which saves from then didn't hold (decision 22), and its default flour and water held back
  // (decision 30).
  // Its white flour is Anita's all-purpose since decision 42.
  const { weight: _weight, reserve: _reserve, ...ratios } = tartineDough;
  assert.deepEqual(s.recipes.tartine.settings, {
    ...ratios,
    flours: { anita: 90, wheat: 10 },
    loafFlour: 500,
    held: 5,
    autolyse: 30,
  });
  assert.equal(s.recipes.tartine.bake.doughTemp, 78);
  // The rule is for Olive and Sesame only: Preuss House with a flour it doesn't use keeps its settings and checklist.
  const house = { ...defaultSettings(recipeById('house')!), count: 4 },
    stray = { ...house, flours: { ...house.flours, red: 0 } };
  const h = loadState(
    storage({ [STORAGE_V6]: JSON.stringify({ version: 6, plan: { recipes: { house: { settings: stray, bake } } } }) }),
    NOW,
  );
  assert.deepEqual(h.recipes.house.settings, house);
  assert.deepEqual(h.recipes.house.bake.done, ['leaven', 'autolyse']);
});

test('until a start is chosen and while nothing is checked, the planner shows the suggested start (decision 25)', () => {
  const fresh = frozen(freshState(NOW));
  assert.equal(fresh.timeChosen, false);
  // At 3:20 PM, the soonest House plan with no quiet-hour work feeds the starter at 9:15 PM and builds the leaven at
  // 8:15 AM tomorrow.
  const shown = act.shownState(fresh, NOW);
  assert.deepEqual([shown.anchor, shown.date, shown.time, shown.timeChosen], ['leaven', '2026-11-22', '08:15', false]);
  assert.equal(schedule(planOf(shown))[0].at.getTime(), at(2026, 11, 21, 21, 15));
  // Planned from the last loaf out, it shows the same plan in those terms, and stays a suggestion.
  const fromFinish = act.setAnchor(fresh, 'done');
  assert.equal(fromFinish.timeChosen, false);
  const finish = act.shownState(fromFinish, NOW);
  assert.equal(finish.anchor, 'done');
  assert.deepEqual(
    schedule(planOf(finish)).map((x) => +x.at),
    schedule(planOf(shown)).map((x) => +x.at),
  );
  // Each recipe gets its own: Tartine Country Bread builds its leaven at 9:00 PM.
  assert.equal(act.shownState(act.selectRecipe(fresh, 'tartine'), NOW).time, '21:00');
  // A chosen start, or a bake with a step checked, shows as saved.
  const chosen = { ...fresh, timeChosen: true };
  assert.equal(act.shownState(chosen, NOW), chosen);
  const checked = {
    ...fresh,
    recipes: {
      ...fresh.recipes,
      house: { ...fresh.recipes.house, bake: { ...fresh.recipes.house.bake, done: ['feed'] } },
    },
  };
  assert.equal(act.shownState(checked, NOW), checked);
});

test('the first check keeps the suggested start, and a new date or time keeps the rest of it', () => {
  const fresh = frozen(freshState(NOW)),
    later = at(2026, 11, 21, 21, 40);
  // Fed at 9:40 PM: the plan stays where it was shown when the check was made, rather than following the clock.
  const fed = act.setChecked(fresh, 'feed', true, later);
  assert.deepEqual([fed.date, fed.time, fed.timeChosen], ['2026-11-22', '08:30', true]);
  assert.equal(act.shownState(fed, at(2026, 11, 23, 9, 0)), fed);
  // Unchecking leaves it chosen.
  assert.equal(act.setChecked(fed, 'feed', false, later).timeChosen, true);
  // A new date keeps the suggested time; a new time keeps the suggested date.
  const date = act.setDate(fresh, '2026-11-25', NOW),
    time = act.setTime(fresh, '07:00', NOW);
  assert.deepEqual([date.date, date.time, date.timeChosen], ['2026-11-25', '08:15', true]);
  assert.deepEqual([time.date, time.time, time.timeChosen], ['2026-11-22', '07:00', true]);
  // Planned from the finish, a new time keeps the suggested finish date.
  const finish = act.setTime(act.setAnchor(fresh, 'done'), '12:00', NOW);
  assert.deepEqual(
    [finish.anchor, finish.date, finish.time],
    ['done', act.shownState(act.setAnchor(fresh, 'done'), NOW).date, '12:00'],
  );
  // Tartine Country Bread's suggested leaven is tonight, so a new time keeps tonight's date, not the saved tomorrow.
  const book = act.selectRecipe(fresh, 'tartine');
  assert.deepEqual([book.date, act.setTime(book, '20:00', NOW).date], ['2026-11-22', '2026-11-21']);
  assert.equal(act.setDate(book, '2026-11-28', NOW).time, '21:00');
  // A tap a few seconds after a quarter hour keeps the plan the screen last showed: drawn at 9:14:45 PM with the
  // leaven at 9:00 PM, Done at 9:15:05 keeps 9:00, and a new date keeps 21:00.
  const drawn = at(2026, 11, 21, 21, 14, 45),
    tapped = at(2026, 11, 21, 21, 15, 5);
  assert.equal(act.shownState(book, tapped).time, '21:15');
  assert.equal(act.setChecked(book, 'leaven', true, tapped, drawn).time, '21:00');
  assert.equal(act.setTime(book, '21:30', drawn).date, '2026-11-21');
  // A start the quiet-hours warning suggests is chosen too.
  assert.equal(act.startLeavenAt(fresh, new Date(at(2026, 11, 22, 6, 0)), 'cold').timeChosen, true);
});

test('Plan the next bake leaves the start to the planner, which then suggests one', () => {
  const done = act.setChecked(plan(), 'done', true, NOW),
    next = act.planNextBake(done, at(2026, 11, 24, 10, 0));
  assert.equal(next.timeChosen, false);
  const shown = act.shownState(next, at(2026, 11, 24, 10, 0));
  assert.deepEqual([shown.date, shown.time], ['2026-11-25', '08:15']);
});

test('a save from before decision 25 keeps its date and time as chosen; a new one saves whether it was chosen', () => {
  const old = JSON.parse(serialize(plan()));
  delete old.plan.timeChosen;
  assert.equal(fromV6(old, NOW)!.timeChosen, true);
  assert.equal(fromV6({ ...old, plan: { ...old.plan, timeChosen: false } }, NOW)!.timeChosen, false);
  assert.equal(fromV6(JSON.parse(serialize(freshState(NOW))), NOW)!.timeChosen, false);
  assert.equal(fromV6({ ...old, plan: { ...old.plan, timeChosen: 'no' } }, NOW)!.timeChosen, true);
  assert.equal(fromV5({ version: 5, plan: { date: '2026-11-22', time: '09:00' } }, NOW).timeChosen, true);
});

test('until a bake starts, a chosen start that has passed gives way to the suggestion; one still ahead stays (decision 26)', () => {
  // House chosen for a leaven at 9:00 AM tomorrow: its starter feed is at 10:00 PM tonight.
  const chosen = frozen({ ...freshState(NOW), timeChosen: true }),
    feed = at(2026, 11, 21, 22, 0);
  assert.equal(act.suggesting(chosen, NOW), false);
  assert.equal(act.shownState(chosen, NOW), chosen);
  // Up to 14 minutes after the feed it stays, as a suggestion would; from the next quarter hour it looks forward.
  assert.equal(act.shownState(chosen, feed + 14 * 60000), chosen);
  const late = act.shownState(chosen, feed + 15 * 60000);
  assert.deepEqual([late.date, late.time, late.timeChosen], ['2026-11-22', '09:15', false]);
  assert.equal(schedule(planOf(late))[0].at.getTime(), feed + 15 * 60000);
  // A plan that ended with nothing checked, as after a refresh days later, shows the suggestion.
  const ended = { ...chosen, date: '2026-11-08' };
  assert.deepEqual([act.shownState(ended, NOW).date, act.shownState(ended, NOW).time], ['2026-11-22', '08:15']);
  // Checking a step keeps the start shown, not the one that passed.
  const fed = act.setChecked(ended, 'feed', true, NOW);
  assert.deepEqual([fed.date, fed.time, fed.timeChosen], ['2026-11-22', '08:15', true]);
  // A started bake keeps its plan however long ago it began.
  assert.equal(act.shownState(fed, at(2026, 11, 30, 9, 0)), fed);
});

test('Use suggested start goes back to the suggestion from a chosen start, before anything is checked (decision 26)', () => {
  const chosen = act.setTime(freshState(NOW), '13:00', NOW),
    back = act.backToSuggestedStart(chosen, NOW);
  assert.equal(back.timeChosen, false);
  assert.deepEqual([act.shownState(back, NOW).date, act.shownState(back, NOW).time], ['2026-11-22', '08:15']);
  const started = act.setChecked(chosen, 'feed', true, NOW);
  assert.equal(act.backToSuggestedStart(started, NOW), started);
});

test('a chosen start that has passed stays once the bake has a dough temperature or a ticked ingredient (decision 26)', () => {
  const passed = { ...freshState(NOW), timeChosen: true, date: '2026-11-21' },
    later = at(2026, 11, 21, 17, 45);
  assert.equal(act.suggesting(passed, later), true);
  for (const begun of [
    act.setDoughTemp(passed, 60),
    act.addReading(passed, 76, later),
    act.setAdded(passed, 'mix:salt', true),
  ]) {
    assert.equal(act.suggesting(begun, later), false);
    assert.equal(act.shownState(begun, later), begun);
  }
});

test('typing a date or time holds a chosen start as typed, and a bake under way anywhere holds a passed start (decision 26)', () => {
  // A House plan chosen for 9:00 AM tomorrow; typed digit by digit, the date is November 2 for a moment.
  const chosen = frozen({ ...freshState(NOW), timeChosen: true });
  const typing = act.setDate(chosen, '2026-11-02', NOW, true);
  assert.deepEqual([typing.date, typing.time], ['2026-11-02', '09:00']);
  const typed = act.setDate(typing, '2026-11-25', NOW, true);
  assert.deepEqual([typed.date, typed.time, typed.timeChosen], ['2026-11-25', '09:00', true]);
  // Not editing, the same past date builds on what is shown, the suggestion.
  assert.equal(act.setTime(typing, '10:00', NOW).date, '2026-11-22');
  // House's starter feed checked last night at 10:00 PM: the next morning Tartine Country Bread, with nothing checked,
  // keeps the shared start rather than suggesting one, so Done there can't move House's bake.
  const morning = at(2026, 11, 22, 9, 20),
    fed = act.setChecked(chosen, 'feed', true, at(2026, 11, 21, 22, 0)),
    book = act.selectRecipe(fed, 'tartine');
  assert.equal(act.bakeUnderway(book, morning), true);
  assert.equal(act.suggesting(book, morning), false);
  assert.equal(act.backToSuggestedStart(book, morning), book);
  // Once House's plan is over, its checks no longer hold the start.
  assert.equal(act.suggesting(book, at(2026, 11, 24, 9, 0)), true);
  // A dough temperature left from a plan that has ended doesn't hold it either.
  const leftover = act.setDoughTemp({ ...chosen, date: '2026-11-08' }, 76);
  assert.equal(act.suggesting(leftover, NOW), true);
});

/** Every step's time on the screen at `now`, by id. */
const shownTimes = (s: PlannerState, now: number) =>
  Object.fromEntries(scheduleView(act.shownState(s, now), now, String).steps.map((x) => [x.id, +x.at]));

test('ticking a leaven or autolyse ingredient on a suggested plan keeps every time on the screen (Michael, November 28, 2026)', () => {
  // A start chosen for 6:00 AM has passed with nothing checked, so at 10:07 AM the screen suggests a start from now.
  const now = at(2026, 11, 21, 10, 7);
  for (const recipe of ['house', 'tartine', 'whole-wheat'])
    for (const tick of ['leaven:water', 'autolyse:water']) {
      const s = plan((x) => {
        x.recipe = recipe;
        x.time = '06:00';
      });
      assert.ok(act.suggesting(s, now), recipe);
      const ticked = act.setAdded(s, tick, true, now);
      assert.deepEqual(shownTimes(ticked, now), shownTimes(s, now), `${recipe} ${tick}`);
      assert.deepEqual(selected(ticked).bake.added, [tick]);
      assert.equal(act.suggesting(ticked, now), false, `${recipe}: the shown start is now chosen`);
      // Unticking leaves the plan where it is.
      assert.deepEqual(shownTimes(act.setAdded(ticked, tick, false, now), now), shownTimes(s, now));
    }
});

test('checking the autolyse, early, on time or late, moves no step after it, with or without the leaven checked (Michael, November 28, 2026)', () => {
  for (const recipe of ['house', 'olive', 'tartine', 'whole-wheat', 'country-rye'])
    for (const leaven of [null, -30, 0, 30])
      for (const off of [-20, 0, 25]) {
        let s: PlannerState = plan((x) => {
          x.recipe = recipe;
          x.time = '09:00';
        });
        const planned = (id: string) =>
          schedule(planOf(s))
            .find((x) => x.id === id)!
            .at.getTime();
        if (leaven !== null) s = act.setChecked(s, 'leaven', true, planned('leaven') + leaven * 60000);
        const now = planned('autolyse') + off * 60000,
          before = shownTimes(s, now),
          after = shownTimes(act.setChecked(s, 'autolyse', true, now), now);
        delete before.autolyse;
        delete after.autolyse;
        assert.deepEqual(after, before, `${recipe}, leaven ${leaven}, autolyse ${off} minutes off`);
      }
});

test('a saved House-method build at the old default takes the new one once, and any other build stays (decision 32)', () => {
  const OLD = { starter: 28, flour: 71, wheat: 71, water: 142 },
    NEW = { starter: 24, flour: 60, wheat: 60, water: 120 },
    custom = { starter: 30, flour: 50, wheat: 50, water: 100 };
  /** A version 6 save from before decision 32: no marker, House and Sesame at the old default, Olive custom. */
  const before = () => {
    const raw = JSON.parse(serialize(freshState(NOW)));
    delete raw.plan.smallerLeaven;
    raw.plan.recipes.house.settings.build = { ...OLD };
    raw.plan.recipes.sesame.settings.build = { ...OLD };
    raw.plan.recipes.olive.settings.build = { ...custom };
    // A Tartine recipe with the House numbers is not a House-method build, so it stays.
    raw.plan.recipes.tartine.settings.build = { ...OLD };
    return raw;
  };
  const loaded = fromV6(before(), NOW)!;
  assert.deepEqual(loaded.recipes.house.settings.build, NEW);
  assert.deepEqual(loaded.recipes.sesame.settings.build, NEW);
  assert.deepEqual(loaded.recipes.olive.settings.build, custom);
  assert.deepEqual(loaded.recipes.tartine.settings.build, OLD);
  assert.equal(loaded.smallerLeaven, true);
  // Only the build changes: the rest of the recipe and its bake load as saved.
  const raw = before();
  raw.plan.recipes.house.settings.hydration = 80;
  raw.plan.recipes.house.bake.added = ['leaven:water'];
  const house = fromV6(raw, NOW)!.recipes.house;
  assert.equal(house.settings.hydration, 80);
  assert.deepEqual(house.bake.added, ['leaven:water']);
  // Once saved with the marker, the old numbers set on purpose are kept.
  const again = JSON.parse(serialize(loaded));
  assert.equal(again.plan.smallerLeaven, true);
  again.plan.recipes.house.settings.build = { ...OLD };
  assert.deepEqual(fromV6(again, NOW)!.recipes.house.settings.build, OLD);
  // A version 5 save is upgraded the same way, through loadState.
  const v5 = loadState(
    storage({
      [STORAGE_V5]: JSON.stringify({
        version: 5,
        plan: {
          recipe: 'house',
          recipes: { house: { params: { buildSeed: 28, buildBread: 71, buildWheat: 71, buildWater: 142 } } },
        },
      }),
    }),
    NOW,
  );
  assert.deepEqual(v5.recipes.house.settings.build, NEW);
  // A new planner has the marker and the new build.
  assert.equal(freshState(NOW).smallerLeaven, true);
  assert.deepEqual(freshState(NOW).recipes.house.settings.build, NEW);
});

test('a check within 3 minutes of its shown time is recorded at that time and moves nothing; further off, it moves the plan (Michael, November 28, 2026)', () => {
  const MIN = 60000;
  // The starter feed is checked the evening before, so the plan is under way and shows its own times.
  const base = plan((x) => (x.time = '09:00'));
  const planned = (id: string) =>
    schedule(planOf(base))
      .find((x) => x.id === id)!
      .at.getTime();
  const start = act.setChecked(base, 'feed', true, planned('feed'));
  const leaven = planned('leaven');
  for (const off of [-3, -2, -1, 0, 1, 2, 3]) {
    const s = act.setChecked(start, 'leaven', true, leaven + off * MIN);
    assert.equal(selected(s).bake.doneAt.leaven, leaven, `${off} minutes off is on time`);
    const after = shownTimes(s, leaven + off * MIN);
    assert.equal(after.mix, planned('mix'), `${off} minutes off moves nothing`);
  }
  // Seconds count as the rounded minute: 3½ minutes late is 4 and moves the plan; just under is 3 and doesn't.
  assert.equal(selected(act.setChecked(start, 'leaven', true, leaven + 3 * MIN + 29000)).bake.doneAt.leaven, leaven);
  for (const off of [-4, 4, 3.5, 20]) {
    const s = act.setChecked(start, 'leaven', true, leaven + off * MIN),
      at = Math.round(leaven / MIN + off) * MIN;
    assert.equal(selected(s).bake.doneAt.leaven, at, `${off} minutes off keeps its time`);
    assert.equal(shownTimes(s, at).mix, planned('mix') + (at - leaven), `${off} minutes off moves the plan`);
  }
  // After a real 20-minute delay, the next step's shown time is the moved one, and a check 2 minutes off it snaps there.
  const late = act.setChecked(start, 'leaven', true, leaven + 20 * MIN),
    mixShown = planned('mix') + 20 * MIN,
    mixed = act.setChecked(late, 'mix', true, mixShown + 2 * MIN);
  assert.equal(selected(mixed).bake.doneAt.mix, mixShown);
  assert.equal(shownTimes(mixed, mixShown).turn1, planned('turn1') + 20 * MIN);
  // A step that moves nothing, such as a turn, is recorded at its shown time too.
  const turned = act.setChecked(mixed, 'turn1', true, planned('turn1') + 21 * MIN);
  assert.equal(selected(turned).bake.doneAt.turn1, planned('turn1') + 20 * MIN);
  // Early and late round alike: 3½ minutes early moves the plan too.
  assert.equal(
    selected(act.setChecked(start, 'leaven', true, leaven - 3.5 * MIN)).bake.doneAt.leaven,
    leaven - 4 * MIN,
  );
  assert.equal(selected(act.setChecked(start, 'leaven', true, leaven - 3 * MIN - 29000)).bake.doneAt.leaven, leaven);
  // Done at corrections stay exact.
  const corrected = act.setDoneAt(late, 'leaven', '2026-11-21', '09:02');
  assert.equal(selected(corrected).bake.doneAt.leaven, at(2026, 11, 21, 9, 2));
});

test('the 3-minute window uses the time the screen shows: a suggested start, and preshape moved by the dough (decision 35)', () => {
  const MIN = 60000;
  // A suggested plan: the first check keeps the suggestion, and a tap 2 minutes after its first step is on time.
  const now = at(2026, 11, 21, 15, 20),
    suggested = plan((x) => (x.timeChosen = false)),
    feed = shownTimes(suggested, now).feed;
  assert.notEqual(feed, schedule(planOf(suggested))[0].at.getTime(), 'the suggestion differs from the saved start');
  const fed = act.setChecked(suggested, 'feed', true, feed + 2 * MIN, now);
  assert.equal(selected(fed).bake.doneAt.feed, feed);
  // Cool dough moves preshape later; a check 2 minutes after the moved time is on time there, not at the plan's time.
  const base = plan((x) => (x.time = '09:00'));
  const planned = (id: string) =>
    schedule(planOf(base))
      .find((x) => x.id === id)!
      .at.getTime();
  let s = act.setChecked(base, 'feed', true, planned('feed'));
  for (const id of ['leaven', 'autolyse', 'mix', 'rest']) s = act.setChecked(s, id, true, planned(id));
  s = act.setDoughTemp(s, 70);
  const shape = shownTimes(s, planned('rest')).shape;
  assert.ok(shape > planned('shape') + 10 * MIN, 'the estimate moved preshape later');
  const shaped = act.setChecked(s, 'shape', true, shape + 2 * MIN);
  assert.equal(selected(shaped).bake.doneAt.shape, shape);
});

test("Plan the next bake keeps the shared start while another recipe's bake is under way (decision 46)", () => {
  // Tartine's bake is under way; Preuss Country Bread's plan from the same start has ended with nothing checked.
  let s = act.setChecked(
    act.selectRecipe({ ...plan(), date: '2026-11-20', time: '09:00' }, 'tartine'),
    'leaven',
    true,
    at(2026, 11, 20, 9, 0),
  );
  s = act.selectRecipe(s, 'house');
  const later = at(2026, 11, 21, 15, 20),
    next = act.planNextBake(s, later);
  assert.deepEqual([next.date, next.time, next.timeChosen], ['2026-11-20', '09:00', true]);
  assert.equal(scheduleView(s, later, String).startHeld, true);
  assert.deepEqual(next.recipes.tartine.bake, s.recipes.tartine.bake);
});

test("a dough temperature and ticks left on an ended plan with nothing checked don't carry into the suggestion (decision 46)", () => {
  const s = act.setAdded(
    act.setDoughTemp({ ...plan(), date: '2026-11-14', time: '09:00' }, 86),
    'leaven:starter',
    true,
  );
  const shown = act.shownState(s, NOW);
  assert.equal(act.suggesting(s, NOW), true);
  assert.deepEqual([selected(shown).bake.doughTemp, selected(shown).bake.added], [null, []]);
  const checked = act.setChecked(s, 'feed', true, NOW);
  assert.deepEqual([selected(checked).bake.doughTemp, selected(checked).bake.added], [null, []]);
});

test('a damaged save with an absurd loaf count, reheat or mix capacity, or a huge checklist, loads safely (decision 46)', () => {
  const s = JSON.parse(serialize(freshState(NOW)));
  s.plan.recipes.house.settings.count = 9_999_999;
  s.plan.recipes.house.bake.done = Array.from({ length: 200_000 }, (_, i) => `step${i}`);
  Object.assign(s.plan, { reheat: 1e15, mixCapacity: 1e9 });
  const loaded = fromV6(s, NOW)!;
  assert.equal(loaded.recipes.house.settings.count, defaultSettings(recipeById('house')!).count);
  assert.deepEqual([loaded.reheat, loaded.mixCapacity], [30, 2]);
  assert.equal(loaded.recipes.house.bake.done.length, 2000);
  assert.doesNotThrow(() => scheduleView(loaded, NOW, String));
});
