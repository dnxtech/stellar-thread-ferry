/**
 * A second, independent derivation of what the contract computes, written from
 * the rules rather than the Rust. `npm run verify` and the tests compare the two.
 * The web app never uses it: what the page shows comes from the chain.
 */
import { isDiagonal, threadKey, type Comparison, type Orders, type Segment } from './model.js';

function unmatched(order: Segment[], other: Segment[]): Segment[] {
  const available = other.map(threadKey);
  return order.filter((stitch) => {
    const at = available.indexOf(threadKey(stitch));
    if (at >= 0) available.splice(at, 1);
    return at < 0;
  });
}

const crossings = (order: Segment[]): Segment[] =>
  order.slice(1).map((next, i) => ({ from: order[i].to, to: next.from }));

export function recheck({ a, b }: Orders): Comparison {
  const onlyA = unmatched(a, b);
  const onlyB = unmatched(b, a);
  const backA = crossings(a);
  const backB = crossings(b);
  return {
    a,
    b,
    sameFront: onlyA.length === 0 && onlyB.length === 0,
    onlyA,
    onlyB,
    backA,
    backB,
    diagonalsA: backA.filter(isDiagonal).length,
    diagonalsB: backB.filter(isDiagonal).length,
  };
}
