/** The drawing page: two boards, their sewing orders, and what to do with them. */
import { CROSS_ROW, ORIGINAL } from '../core/examples.js';
import { GRID, MAX_STITCHES, samePoint, type Orders, type Point } from '../core/model.js';
import {
  addStitch,
  copyAToB,
  emptyDraft,
  moveStitch,
  parseDraft,
  removeStitch,
  reverseStitch,
  shuffleB,
  type Side,
} from './draft.js';
import { h, s } from './dom.js';
import { describe, FULL_FRAME, hoop, placer } from './hoop.js';
import { threadNames } from './names.js';

const STORAGE = 'thread-ferry-draft';

export interface Editor {
  element: HTMLElement;
  draft(): Orders;
}

export function saveDraft(draft: Orders) {
  try {
    localStorage.setItem(STORAGE, JSON.stringify(draft));
  } catch {
    // Without storage the drawing simply does not survive a reload.
  }
}

function loadDraft(): Orders {
  try {
    return parseDraft(localStorage.getItem(STORAGE));
  } catch {
    return emptyDraft();
  }
}

/** `changed` runs after every edit, so results for older stitches can be cleared. */
export function editor(changed: (draft: Orders) => void): Editor {
  let draft = loadDraft();
  /** The hole where an unfinished stitch starts. */
  let pending: { side: Side; hole: Point } | undefined;
  /** The hole each board's keyboard focus rests on. */
  const cursor: Record<Side, Point> = { a: { x: 0, y: 0 }, b: { x: 0, y: 0 } };

  const element = h('div', { class: 'editor' });
  const hint = h('p', { class: 'hint', role: 'status' });

  const replace = (next: Orders) => {
    draft = next;
    pending = undefined;
    saveDraft(draft);
    render();
    changed(draft);
  };

  function pick(side: Side, hole: Point) {
    cursor[side] = hole;
    if (pending?.side !== side) {
      if (draft[side].length >= MAX_STITCHES) {
        hint.textContent = `A sampler holds at most ${MAX_STITCHES} stitches.`;
        return;
      }
      pending = { side, hole };
      render();
      hint.textContent = `Needle up at (${hole.x},${hole.y}). Now pick where it goes down.`;
    } else if (samePoint(pending.hole, hole)) {
      pending = undefined;
      render();
      hint.textContent = 'Stitch cancelled.';
    } else {
      replace(addStitch(draft, side, pending.hole, hole));
      hint.textContent = `Stitch added to sampler ${side.toUpperCase()}.`;
    }
  }

  function board(side: Side, name: ReturnType<typeof threadNames>) {
    const letter = side.toUpperCase();
    const picture = hoop({
      frame: FULL_FRAME,
      side: 'front',
      label: `Drawing board for sampler ${letter}`,
      stitches: draft[side].map((stitch) => ({ stitch, name: name(stitch) })),
    });
    picture.setAttribute('role', 'group');
    picture.classList.add('board');
    const place = placer(FULL_FRAME, false);
    const steps: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const holes: SVGElement[] = [];
    for (let y = 0; y < GRID; y += 1) {
      for (let x = 0; x < GRID; x += 1) {
        const hole = { x, y };
        const at = place(hole);
        const started = pending?.side === side && samePoint(pending.hole, hole);
        const target = s('circle', {
          class: started ? 'target started' : 'target',
          cx: at.x,
          cy: at.y,
          r: 7,
          role: 'button',
          tabindex: samePoint(cursor[side], hole) ? 0 : -1,
          'aria-label': `Sampler ${letter}, hole ${x},${y}`,
          'aria-pressed': started,
          'data-hole': `${x},${y}`,
          click: () => pick(side, hole),
          keydown: (event: Event) => {
            const key = (event as KeyboardEvent).key;
            if (key === 'Enter' || key === ' ') {
              event.preventDefault();
              pick(side, hole);
              return;
            }
            const step = steps[key];
            if (!step) return;
            event.preventDefault();
            const clamp = (n: number) => Math.min(Math.max(n, 0), GRID - 1);
            const next = { x: clamp(x + step[0]), y: clamp(y + step[1]) };
            cursor[side] = next;
            holes[y * GRID + x].setAttribute('tabindex', '-1');
            holes[next.y * GRID + next.x].setAttribute('tabindex', '0');
            holes[next.y * GRID + next.x].focus();
          },
        });
        holes.push(target);
        picture.append(target);
      }
    }
    return picture;
  }

  function orderList(side: Side, name: ReturnType<typeof threadNames>) {
    const letter = side.toUpperCase();
    const count = draft[side].length;
    const tool = (
      symbol: string,
      what: string,
      at: number,
      edit: () => Orders,
      disabled = false,
    ) => {
      const label = `${what} stitch ${at + 1} of sampler ${letter}`;
      return h(
        'button',
        {
          type: 'button',
          title: what,
          'aria-label': label,
          disabled,
          click: () => replace(edit()),
        },
        symbol,
      );
    };
    if (!count) return h('p', { class: 'empty' }, 'No stitches yet. Pick two holes to sew one.');
    return h(
      'ol',
      { class: 'order', 'data-order': side },
      ...draft[side].map((stitch, i) =>
        h(
          'li',
          {},
          h('b', {}, name(stitch)),
          h('span', { class: 'from-to' }, describe(stitch)),
          tool('↑', 'Sew earlier:', i, () => moveStitch(draft, side, i, -1), i === 0),
          tool('↓', 'Sew later:', i, () => moveStitch(draft, side, i, 1), i === count - 1),
          tool('⇄', 'Reverse', i, () => reverseStitch(draft, side, i)),
          tool('✕', 'Remove', i, () => removeStitch(draft, side, i)),
        ),
      ),
    );
  }

  const command = (label: string, run: () => Orders, disabled = false) =>
    h('button', { type: 'button', disabled, click: () => replace(run()) }, label);

  function render() {
    const held = document.activeElement?.closest<HTMLElement>('[data-side]')?.dataset.side;
    const focused = document.activeElement?.getAttribute('aria-label');
    const name = threadNames(draft);
    const column = (side: Side) =>
      h(
        'div',
        { class: 'column', 'data-side': side },
        h('h3', {}, `Sampler ${side.toUpperCase()}`),
        board(side, name),
        orderList(side, name),
      );
    element.replaceChildren(
      h(
        'div',
        { class: 'tools' },
        command('Load the cross-stitch example', () => CROSS_ROW),
        command('Load the lesson’s stitches', () => ORIGINAL),
        command('Start B from A', () => copyAToB(draft), !draft.a.length),
        command('Shuffle B’s order', () => shuffleB(draft), draft.b.length < 2),
        command('Clear both', emptyDraft, !draft.a.length && !draft.b.length),
      ),
      hint,
      h('div', { class: 'columns' }, column('a'), column('b')),
    );
    // Rebuilding the boards must not throw a keyboard user back to the top.
    if (held && focused) {
      element.querySelector<HTMLElement>(`[aria-label="${focused}"]:not(:disabled)`)?.focus();
    }
  }

  render();
  return { element, draft: () => draft };
}
