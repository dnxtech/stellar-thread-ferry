/**
 * Names front threads P, Q, R … by first appearance, so the same thread has the
 * same name in both samplers.
 */
import { threadKey, type Orders, type Segment } from '../core/model.js';

// A, B and C are left out: A and B already name the samplers.
const LETTERS = 'PQRSTUVWXYZDEFGHIJKLMNO';

export function threadNames({ a, b }: Orders): (stitch: Segment) => string {
  const names = new Map<string, string>();
  for (const stitch of [...a, ...b]) {
    const key = threadKey(stitch);
    if (names.has(key)) continue;
    const i = names.size;
    const round = Math.floor(i / LETTERS.length);
    names.set(key, LETTERS[i % LETTERS.length] + (round ? String(round + 1) : ''));
  }
  return (stitch) => names.get(threadKey(stitch)) ?? '?';
}
