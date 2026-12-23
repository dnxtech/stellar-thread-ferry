/**
 * Built-in stitch orders. They are inputs only: every result shown for them
 * comes back from the contract.
 */
import { segment, type Orders, type Segment } from './model.js';

const P = segment(0, 0, 1, 0);
const Q = segment(1, 1, 2, 1);
const R = segment(2, 2, 3, 2);

/** The teaching edition the contract is deployed with. */
export const ORIGINAL: Orders = { a: [P, Q, R], b: [R, P, Q] };

// A row of three cross stitches. y counts downwards, so "/" runs from y=1 to y=0.
const rising = (cell: number): Segment => segment(cell, 1, cell + 1, 0);
const falling = (cell: number): Segment => segment(cell + 1, 1, cell, 0);
const CELLS = [0, 1, 2];

/**
 * The same three crosses sewn two ways: every "/" first and then every "\" on
 * the way back, or each cross finished before the next.
 */
export const CROSS_ROW: Orders = {
  a: [...CELLS.map(rising), ...[...CELLS].reverse().map(falling)],
  b: CELLS.flatMap((cell) => [rising(cell), falling(cell)]),
};
