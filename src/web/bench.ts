/**
 * The two samplers side by side, drawn from one answer of the contract. Turning
 * them over shows the crossings it derived.
 */
import { isDiagonal, samePoint, threadKey, type Comparison, type Segment } from '../core/model.js';
import { h } from './dom.js';
import { describe, frameFor, hoop, type Frame, type HoopStitch } from './hoop.js';
import { threadNames } from './names.js';

export interface Bench {
  element: HTMLElement;
  turn(showBacks: boolean): void;
}

type Name = (stitch: Segment) => string;

/** Marks the stitches the contract listed as missing from the other front. */
function marked(order: Segment[], only: Segment[], name: Name): HoopStitch[] {
  const remaining = only.map(threadKey);
  return order.map((stitch) => {
    const at = remaining.indexOf(threadKey(stitch));
    if (at >= 0) remaining.splice(at, 1);
    return { stitch, name: name(stitch), odd: at >= 0 };
  });
}

const crossingKind = (hop: Segment) =>
  samePoint(hop.from, hop.to) ? 'same hole' : isDiagonal(hop) ? 'diagonal' : 'straight';

function crossingList(order: Segment[], back: Segment[], name: Name, face: SVGSVGElement) {
  const spotlight = (i: number | null) => {
    face.classList.toggle('dimmed', i !== null);
    for (const group of face.querySelectorAll('[data-crossing]')) {
      group.classList.toggle('lit', group.getAttribute('data-crossing') === String(i));
    }
  };
  return h(
    'ol',
    { class: 'crossings' },
    ...back.map((hop, i) =>
      h(
        'li',
        {
          class: isDiagonal(hop) ? 'diagonal' : '',
          tabindex: 0,
          mouseenter: () => spotlight(i),
          mouseleave: () => spotlight(null),
          focus: () => spotlight(i),
          blur: () => spotlight(null),
        },
        h('b', {}, `${name(order[i])} → ${name(order[i + 1])}`),
        h('span', { class: 'from-to' }, describe(hop)),
        h('span', { class: 'kind' }, crossingKind(hop)),
      ),
    ),
    !back.length && h('li', {}, 'One stitch, so nothing crosses the back.'),
  );
}

interface Side {
  letter: 'A' | 'B';
  order: Segment[];
  back: Segment[];
  only: Segment[];
}

function sampler({ letter, order, back, only }: Side, frame: Frame, name: Name) {
  const stitches = marked(order, only, name);
  const front = hoop({
    frame,
    side: 'front',
    label: `Sampler ${letter}, front: ${stitches.map((t) => `${t.name} ${describe(t.stitch)}`).join(', ')}`,
    stitches,
  });
  const behind = hoop({
    frame,
    side: 'back',
    label: `Sampler ${letter}, back: ${back.map(describe).join(', ') || 'no crossings'}`,
    stitches,
    crossings: back,
  });
  const list = crossingList(order, back, name, behind);
  const element = h(
    'article',
    { class: 'sampler', 'data-sampler': letter },
    h('h3', {}, `Sampler ${letter}`),
    h(
      'div',
      { class: 'flipper' },
      h('div', { class: 'face front-face' }, front),
      h('div', { class: 'face back-face' }, behind),
    ),
    h('p', { class: 'sewn' }, 'Sewn in order ', h('b', {}, stitches.map((t) => t.name).join(' '))),
    list,
  );
  const turn = (showBacks: boolean) => {
    element.classList.toggle('turned', showBacks);
    front.parentElement!.inert = showBacks;
    behind.parentElement!.inert = !showBacks;
    list.hidden = !showBacks;
  };
  return { element, turn };
}

function frontVerdict(found: Comparison, name: Name): HTMLElement {
  const listing = (order: Segment[]) =>
    order.map((stitch) => `${name(stitch)} ${describe(stitch)}`).join(', ');
  if (found.sameFront) {
    return h(
      'p',
      { class: 'verdict same', 'data-testid': 'front-verdict' },
      h('b', {}, 'Same front. '),
      `Both samplers show the same ${found.a.length} stitched threads, so the front cannot tell them apart.`,
    );
  }
  return h(
    'p',
    { class: 'verdict differ', 'data-testid': 'front-verdict' },
    h('b', {}, 'Different fronts. '),
    found.onlyA.length > 0 && `Only on A: ${listing(found.onlyA)}. `,
    found.onlyB.length > 0 && `Only on B: ${listing(found.onlyB)}.`,
  );
}

function backVerdict(found: Comparison, name: Name): HTMLElement {
  const count = (n: number) => (n === 1 ? '1 diagonal crossing' : `${n} diagonal crossings`);
  const longest = (order: Segment[], back: Segment[]) =>
    back.flatMap((hop, i) =>
      isDiagonal(hop) ? [`${name(order[i])} → ${name(order[i + 1])}, ${describe(hop)}`] : [],
    );
  const line = (letter: string, total: number, order: Segment[], back: Segment[]) =>
    h(
      'li',
      {},
      h('b', {}, `${letter}: ${count(total)}`),
      total > 0 ? ` (${longest(order, back).join('; ')})` : '',
    );
  return h(
    'div',
    { class: 'verdict backs', 'data-testid': 'back-verdict' },
    h('p', {}, 'Behind the fabric:'),
    h(
      'ul',
      {},
      line('A', found.diagonalsA, found.a, found.backA),
      line('B', found.diagonalsB, found.b, found.backB),
    ),
  );
}

/**
 * `flip` is called when the reader asks to see the backs; without it the bench
 * turns over by itself.
 */
export function bench(found: Comparison, flip?: () => void): Bench {
  const name = threadNames(found);
  const frame = frameFor([...found.a, ...found.b]);
  const sides = [
    sampler({ letter: 'A', order: found.a, back: found.backA, only: found.onlyA }, frame, name),
    sampler({ letter: 'B', order: found.b, back: found.backB, only: found.onlyB }, frame, name),
  ];
  const behind = backVerdict(found, name);
  let showing = false;
  const button = h('button', {
    type: 'button',
    class: 'flip',
    click: () => (!showing && flip ? flip() : turn(!showing)),
  });
  const turn = (showBacks: boolean) => {
    showing = showBacks;
    for (const side of sides) side.turn(showBacks);
    behind.hidden = !showBacks;
    button.textContent = showBacks ? 'Show the fronts' : 'Flip both';
  };
  turn(false);
  const element = h(
    'section',
    { class: 'bench', 'aria-label': 'The two samplers' },
    frontVerdict(found, name),
    h('div', { class: 'turn' }, button),
    h('div', { class: 'samplers' }, ...sides.map((side) => side.element)),
    behind,
    h(
      'p',
      { class: 'note' },
      'On a back, the hoop is turned over sideways: columns run right to left and keep their front numbers. ' +
        'These are ideal straight paths, not a measure of thread used or of anyone’s workmanship.',
    ),
  );
  return { element, turn };
}

/** Turns a freshly shown bench over, after one frame so the turn is visible. */
export function turnSoon(view: Bench) {
  requestAnimationFrame(() => requestAnimationFrame(() => view.turn(true)));
}
