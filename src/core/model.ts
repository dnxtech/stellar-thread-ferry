/**
 * The shapes the contract takes and returns, and their XDR form. The grid limits
 * mirror contract/src/lib.rs, which enforces them.
 */
import { hash, scValToNative, xdr } from '@stellar/stellar-sdk';

export const GRID = 8;
export const MAX_STITCHES = 24;

export interface Point {
  x: number;
  y: number;
}

/** A stitch on the front, or a crossing on the back. */
export interface Segment {
  from: Point;
  to: Point;
}

/** Two sewing orders, each a list of stitches in the order they are sewn. */
export interface Orders {
  a: Segment[];
  b: Segment[];
}

/** What the contract derives from two sewing orders. */
export interface Comparison extends Orders {
  sameFront: boolean;
  onlyA: Segment[];
  onlyB: Segment[];
  backA: Segment[];
  backB: Segment[];
  diagonalsA: number;
  diagonalsB: number;
}

/** A published comparison as the contract stores it. */
export interface PublishedRecord {
  comparison: Comparison;
  ledger: number;
  /** Unix seconds. */
  timestamp: number;
}

export const segment = (x: number, y: number, u: number, v: number): Segment => ({
  from: { x, y },
  to: { x: u, y: v },
});

export const reversed = ({ from, to }: Segment): Segment => ({ from: to, to: from });

export const samePoint = (p: Point, q: Point) => p.x === q.x && p.y === q.y;

export const isDiagonal = ({ from, to }: Segment) => from.x !== to.x && from.y !== to.y;

/** Identifies a thread as seen from the front, where direction cannot be seen. */
export function threadKey({ from, to }: Segment): string {
  const ends = [from.y * GRID + from.x, to.y * GRID + to.x].sort((p, q) => p - q);
  return ends.join('-');
}

const symbolMap = (entries: [string, xdr.ScVal][]) =>
  xdr.ScVal.scvMap(
    entries.map(([key, val]) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val })),
  );

// Soroban orders struct fields by name, so these lists must stay sorted.
const pointValue = ({ x, y }: Point) =>
  symbolMap([
    ['x', xdr.ScVal.scvU32(x)],
    ['y', xdr.ScVal.scvU32(y)],
  ]);

export const orderValue = (order: Segment[]): xdr.ScVal =>
  xdr.ScVal.scvVec(
    order.map(({ from, to }) =>
      symbolMap([
        ['from', pointValue(from)],
        ['to', pointValue(to)],
      ]),
    ),
  );

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function fromHex(hex: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));
}

/** The ID the contract files a published comparison under. */
export function comparisonId({ a, b }: Orders): string {
  return toHex(hash(xdr.ScVal.scvVec([orderValue(a), orderValue(b)]).toXDR()));
}

export const isComparisonId = (text: string) => /^[0-9a-f]{64}$/.test(text);

export class DecodeError extends Error {}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new DecodeError('expected a structure');
  }
  return value as Record<string, unknown>;
}

function count(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new DecodeError('expected a whole number');
  }
  return value;
}

function point(value: unknown): Point {
  const fields = record(value);
  const x = count(fields.x);
  const y = count(fields.y);
  if (x >= GRID || y >= GRID) throw new DecodeError('a hole lies off the grid');
  return { x, y };
}

function segments(value: unknown): Segment[] {
  if (!Array.isArray(value)) throw new DecodeError('expected a list');
  return value.map((item) => {
    const fields = record(item);
    return { from: point(fields.from), to: point(fields.to) };
  });
}

function comparisonFrom(value: unknown): Comparison {
  const fields = record(value);
  if (typeof fields.same_front !== 'boolean') throw new DecodeError('expected a verdict');
  const comparison: Comparison = {
    a: segments(fields.a),
    b: segments(fields.b),
    sameFront: fields.same_front,
    onlyA: segments(fields.only_a),
    onlyB: segments(fields.only_b),
    backA: segments(fields.back_a),
    backB: segments(fields.back_b),
    diagonalsA: count(fields.diagonals_a),
    diagonalsB: count(fields.diagonals_b),
  };
  const { a, b, backA, backB } = comparison;
  if (!a.length || !b.length || backA.length !== a.length - 1 || backB.length !== b.length - 1) {
    throw new DecodeError('the sewing orders and their backs do not fit together');
  }
  return comparison;
}

export const decodeComparison = (value: xdr.ScVal): Comparison =>
  comparisonFrom(scValToNative(value));

export function decodeRecord(value: xdr.ScVal): PublishedRecord {
  const fields = record(scValToNative(value));
  if (typeof fields.timestamp !== 'bigint') throw new DecodeError('expected a time');
  return {
    comparison: comparisonFrom(fields.comparison),
    ledger: count(fields.ledger),
    timestamp: Number(fields.timestamp),
  };
}
