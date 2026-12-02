/**
 * How long each stage takes, in minutes. These were cells of the source spreadsheet (House) and the book's times
 * (Tartine); there is no editor, so they are constants, except the autolyse and Tartine's rest, which are only each
 * recipe's default for its `autolyse` setting (decision 22). Bulk runs from its start to preshape, with a turn every 30
 * minutes in between.
 */
export const HOUSE = {
  feed: 660,
  leaven: 300,
  /**
   * The autolyse runs the leaven's last 90 minutes. Michael's change on November 22, 2026 (decision 15): it was 270,
   * from 30 minutes after the leaven started. Both autolyse guides he reviewed put mostly white flour at 2 hours or less.
   */
  autolyse: 90,
  mix: 15,
  turnEvery: 30,
  /**
   * Seven turns, so bulk runs 4 hours. It was six turns and 3½ hours from November 29 to December 2, 2026 (decision
   * 40), with the half hour moved to the cold proof. Michael asked for the turn and the time back after a loaf that
   * looked slightly underproofed (decision 44).
   */
  turns: 7,
  preshape: 10,
  bench: 30,
  shape: 5,
  /** The sheet's 5-minute rest after shaping and 15-minute basket rest, now one basket rest. */
  basket: 20,
  /** 12½ hours until the oven goes on. It was 13 while bulk was half an hour shorter (decisions 40 and 44). */
  fridge: 750,
  /** The oven and pots preheat for an hour while the loaves stay in the fridge. */
  preheat: 60,
  /**
   * The loaves come out of the fridge about 5 minutes before they go into the oven. Michael's change on November 29,
   * 2026 (decision 38): they came out an hour before, as the preheat started, to warm up.
   */
  takeOut: 5,
  covered: 20,
  /** 30 minutes uncovered, at Michael's request on November 29, 2026 (decision 39): it was 23. */
  uncovered: 30,
  /** 525°F, at Michael's request on November 29, 2026 (decision 39): it was 540°F / 282°C. */
  preheatTo: '525°F / 274°C',
  bakeAt: '460°F / 238°C',
} as const;

export const TARTINE = {
  leaven: 720,
  /** The rest after the initial mix: Tartine Country Bread's default for its `autolyse` setting. */
  rest: 30,
  turnEvery: 30,
  bulk: 180,
  preshape: 5,
  bench: 30,
  shape: 5,
  cold: 720,
  warm: 210,
  warmup: 60,
  preheat: 30,
  covered: 20,
  uncovered: 20,
  preheatTo: '500°F / 260°C',
  bakeAt: '450°F / 232°C',
} as const;

/** Every loaf cools for 15 minutes before slicing. */
export const COOLING = 15;
