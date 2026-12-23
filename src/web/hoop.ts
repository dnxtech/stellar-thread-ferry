/**
 * Draws one sampler in an embroidery hoop. The back is drawn the way you would
 * see it after turning the hoop over sideways: columns run right to left, but
 * every hole keeps its front coordinates.
 */
import { GRID, isDiagonal, samePoint, type Point, type Segment } from '../core/model.js';
import { s } from './dom.js';

/** The square part of the grid a drawing shows. */
export interface Frame {
  x: number;
  y: number;
  holes: number;
}

export const FULL_FRAME: Frame = { x: 0, y: 0, holes: GRID };

/** The smallest square holding every stitch, at least four holes wide. */
export function frameFor(stitches: Segment[]): Frame {
  const points = stitches.flatMap(({ from, to }) => [from, to]);
  if (!points.length) return FULL_FRAME;
  const span = (values: number[]) => [Math.min(...values), Math.max(...values)] as const;
  const [left, right] = span(points.map((p) => p.x));
  const [top, bottom] = span(points.map((p) => p.y));
  const holes = Math.max(4, right - left + 1, bottom - top + 1);
  const start = (low: number, high: number) => {
    const centred = low - Math.floor((holes - (high - low + 1)) / 2);
    return Math.min(Math.max(centred, 0), GRID - holes);
  };
  return { x: start(left, right), y: start(top, bottom), holes };
}

// The drawing is 200 units square; the grid sits inside the round hoop.
const INSET = 52;
const WIDTH = 200 - 2 * INSET;

export function placer(frame: Frame, mirrored: boolean) {
  const step = WIDTH / (frame.holes - 1);
  return ({ x, y }: Point) => {
    const column = x - frame.x;
    return {
      x: INSET + step * (mirrored ? frame.holes - 1 - column : column),
      y: INSET + step * (y - frame.y),
    };
  };
}

export interface HoopStitch {
  stitch: Segment;
  name: string;
  /** Present in one sampler's front but not the other's. */
  odd?: boolean;
}

export interface HoopOptions {
  frame: Frame;
  side: 'front' | 'back';
  label: string;
  stitches: HoopStitch[];
  /** Crossings to draw on the back, in sewing order. */
  crossings?: Segment[];
}

function fabric(frame: Frame, mirrored: boolean): SVGElement[] {
  const place = placer(frame, mirrored);
  const marks: SVGElement[] = [
    s('circle', { class: 'wood', cx: 100, cy: 100, r: 97 }),
    s('circle', { class: 'cloth', cx: 100, cy: 100, r: 90 }),
    s('rect', { class: 'screw', x: 91, y: 0, width: 18, height: 7, rx: 2 }),
  ];
  for (let i = 0; i < frame.holes; i += 1) {
    const column = frame.x + i;
    const row = frame.y + i;
    const top = place({ x: column, y: frame.y });
    const left = place({ x: mirrored ? frame.x + frame.holes - 1 : frame.x, y: row });
    marks.push(
      s('text', { class: 'axis', x: top.x, y: INSET - 13 }, String(column)),
      s('text', { class: 'axis', x: INSET - 13, y: left.y + 2.5 }, String(row)),
    );
    for (let j = 0; j < frame.holes; j += 1) {
      const { x, y } = place({ x: column, y: frame.y + j });
      marks.push(s('circle', { class: 'hole', cx: x, cy: y, r: 1.7 }));
    }
  }
  return marks;
}

function thread(
  from: { x: number; y: number },
  to: { x: number; y: number },
  className: string,
  title: string,
): SVGElement {
  return s(
    'line',
    { class: className, x1: from.x, y1: from.y, x2: to.x, y2: to.y },
    s('title', {}, title),
  );
}

const coordinates = ({ x, y }: Point) => `(${x},${y})`;
export const describe = ({ from, to }: Segment) => `${coordinates(from)} → ${coordinates(to)}`;

/** Keeps a label off the thread it names, and apart from a twin going back. */
function beside(from: { x: number; y: number }, to: { x: number; y: number }, by: number) {
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  let normal = { x: (from.y - to.y) / length, y: (to.x - from.x) / length };
  if (normal.y > 0 || (normal.y === 0 && normal.x > 0)) normal = { x: -normal.x, y: -normal.y };
  return {
    x: (from.x + to.x) / 2 + normal.x * by,
    y: (from.y + to.y) / 2 + normal.y * by + 3,
  };
}

/**
 * One label for each midpoint: threads that cross there, as in a cross stitch,
 * share a label above the cross, and a thread sewn twice is named once.
 */
function labels(stitches: HoopStitch[], place: ReturnType<typeof placer>): SVGElement[] {
  const spots = new Map<string, HoopStitch[]>();
  for (const item of stitches) {
    const { from, to } = item.stitch;
    const middle = `${from.x + to.x} ${from.y + to.y}`;
    spots.set(middle, [...(spots.get(middle) ?? []), item]);
  }
  return [...spots.values()].map((items) => {
    const names = [...new Set(items.map((item) => item.name))];
    const from = place(items[0].stitch.from);
    const to = place(items[0].stitch.to);
    const at =
      names.length === 1
        ? beside(from, to, 9)
        : { x: (from.x + to.x) / 2, y: Math.min(from.y, to.y) - 4 };
    return s('text', { class: 'name', ...at }, names.join(''));
  });
}

export function hoop({ frame, side, label, stitches, crossings = [] }: HoopOptions): SVGSVGElement {
  const back = side === 'back';
  const place = placer(frame, back);
  const picture = s(
    'svg',
    { class: `hoop ${side}`, viewBox: '0 0 200 200', role: 'img', 'aria-label': label },
    ...fabric(frame, back),
  );

  for (const { stitch, name, odd } of stitches) {
    const kind = back ? 'stitch-ghost' : odd ? 'stitch odd' : 'stitch';
    const title = `${name} ${describe(stitch)}`;
    picture.append(thread(place(stitch.from), place(stitch.to), kind, title));
  }
  if (!back) picture.append(...labels(stitches, place));

  crossings.forEach((hop, i) => {
    const from = place(hop.from);
    const to = place(hop.to);
    const diagonal = isDiagonal(hop);
    const title = `crossing ${i + 1}: ${describe(hop)}`;
    const group = s('g', { class: `hop h${Math.min(i, 24)}`, 'data-crossing': i });
    if (samePoint(hop.from, hop.to)) {
      group.append(
        s('circle', { class: 'stay', cx: from.x, cy: from.y, r: 4 }, s('title', {}, title)),
      );
    } else {
      group.append(thread(from, to, diagonal ? 'crossing diagonal' : 'crossing', title));
    }
    if (diagonal) {
      for (const [end, at] of [
        [hop.from, from],
        [hop.to, to],
      ] as const) {
        const above = at.y < 100;
        group.append(
          s('text', { class: 'end', x: at.x, y: at.y + (above ? -6 : 12) }, coordinates(end)),
        );
      }
    }
    picture.append(group);
  });
  return picture;
}
