/** The two sewing orders being drawn, and the edits the page can make to them. */
import {
  GRID,
  MAX_STITCHES,
  reversed,
  samePoint,
  type Orders,
  type Point,
  type Segment,
} from '../core/model.js';

export type Side = keyof Orders;

export const emptyDraft = (): Orders => ({ a: [], b: [] });

const replace = (draft: Orders, side: Side, order: Segment[]): Orders => ({
  ...draft,
  [side]: order,
});

export function addStitch(draft: Orders, side: Side, from: Point, to: Point): Orders {
  if (samePoint(from, to) || draft[side].length >= MAX_STITCHES) return draft;
  return replace(draft, side, [...draft[side], { from, to }]);
}

export const removeStitch = (draft: Orders, side: Side, at: number): Orders =>
  replace(
    draft,
    side,
    draft[side].filter((_, i) => i !== at),
  );

export const reverseStitch = (draft: Orders, side: Side, at: number): Orders =>
  replace(
    draft,
    side,
    draft[side].map((stitch, i) => (i === at ? reversed(stitch) : stitch)),
  );

/** Sews a stitch one place earlier (-1) or later (+1). */
export function moveStitch(draft: Orders, side: Side, at: number, by: -1 | 1): Orders {
  const order = [...draft[side]];
  const to = at + by;
  if (to < 0 || to >= order.length) return draft;
  [order[at], order[to]] = [order[to], order[at]];
  return replace(draft, side, order);
}

export const copyAToB = (draft: Orders): Orders => replace(draft, 'b', [...draft.a]);

export function shuffleB(draft: Orders, random: () => number = Math.random): Orders {
  const order = [...draft.b];
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return replace(draft, 'b', order);
}

function isOrder(value: unknown): value is Segment[] {
  const onGrid = (point: Point | undefined) =>
    [point?.x, point?.y].every((n) => Number.isInteger(n) && n! >= 0 && n! < GRID);
  return (
    Array.isArray(value) &&
    value.length <= MAX_STITCHES &&
    value.every((s: Segment) => onGrid(s?.from) && onGrid(s?.to) && !samePoint(s.from, s.to))
  );
}

/** Reads a saved draft, ignoring anything that is not one. */
export function parseDraft(saved: string | null): Orders {
  try {
    const value = JSON.parse(saved ?? 'null') as Partial<Orders> | null;
    if (isOrder(value?.a) && isOrder(value?.b)) return { a: value.a, b: value.b };
  } catch {
    // A damaged save is the same as none.
  }
  return emptyDraft();
}
