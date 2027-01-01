import { useEffect, useRef } from 'preact/hooks';

/**
 * The shuttle animation on a court that is playing: an endless series of rallies made of
 * real shot types, chosen at random but only where they make sense (you can only smash a
 * shuttle that arrives high, a net shot answers a shuttle that lands short, and so on).
 *
 * Positions use two numbers:
 *   depth  0 = at the net, 1 = at the back line, on whichever side the shuttle is
 *   height 0 = floor, 1 = top of the strip
 */

export const Shuttle = () => (
  <svg class="shuttle" viewBox="0 0 100 100" width="18" height="18">
    <polygon points="22,8 78,8 60,58 40,58" fill="#fff" />
    <circle cx="50" cy="70" r="18" fill="#ffd400" />
  </svg>
);

/** How the shuttle reaches the receiver, which decides what they can play next. */
export type Arrival = 'high' | 'front' | 'mid' | 'smashed';

export type ShotName = 'serveShort' | 'serveLong' | 'clear' | 'drop' | 'smash' | 'drive' | 'netShot' | 'lift' | 'block';

export interface Shot {
  /** Landing depth on the other side, picked at random between the two values. */
  depth: [number, number];
  /** Height at which the receiver meets it. */
  height: number;
  /** Extra height of the arc above the straight line between the two ends. */
  arc: number;
  /** Flight time in milliseconds. */
  ms: number;
  /** True when the shuttle slows down towards the end, as a drop or net shot does. */
  slows?: boolean;
  arrival: Arrival;
}

export const SHOTS: Record<ShotName, Shot> = {
  serveShort: { depth: [0.2, 0.3], height: 0.2, arc: 0.28, ms: 750, slows: true, arrival: 'front' },
  serveLong: { depth: [0.85, 0.95], height: 0.8, arc: 0.3, ms: 1050, arrival: 'high' },
  clear: { depth: [0.85, 0.97], height: 0.8, arc: 0.2, ms: 1150, arrival: 'high' },
  drop: { depth: [0.14, 0.26], height: 0.14, arc: 0.2, ms: 950, slows: true, arrival: 'front' },
  smash: { depth: [0.55, 0.78], height: 0.1, arc: 0, ms: 300, arrival: 'smashed' },
  drive: { depth: [0.4, 0.65], height: 0.45, arc: 0.06, ms: 380, arrival: 'mid' },
  netShot: { depth: [0.08, 0.16], height: 0.2, arc: 0.34, ms: 620, slows: true, arrival: 'front' },
  lift: { depth: [0.85, 0.97], height: 0.8, arc: 0.3, ms: 1050, arrival: 'high' },
  block: { depth: [0.12, 0.22], height: 0.15, arc: 0.32, ms: 520, slows: true, arrival: 'front' },
};

/** What can be played against each kind of arrival, with relative likelihoods. */
export const REPLIES: Record<Arrival, [ShotName, number][]> = {
  high: [['clear', 3], ['drop', 3], ['smash', 4]],
  front: [['netShot', 4], ['lift', 6]],
  mid: [['drive', 5], ['block', 2], ['lift', 3]],
  smashed: [['block', 5], ['lift', 3], ['drive', 2]],
};

/** Height of the shuttle at progress t (0 to 1) of a shot that was hit at height h0. */
export const heightAt = (shot: Shot, h0: number, t: number) =>
  Math.min(1, h0 + (shot.height - h0) * t + shot.arc * 4 * t * (1 - t));

const rand = (a: number, b: number) => a + Math.random() * (b - a);

function pick(options: [ShotName, number][]): ShotName {
  let r = Math.random() * options.reduce((n, o) => n + o[1], 0);
  for (const [name, weight] of options) if ((r -= weight) <= 0) return name;
  return options[0][0];
}

const SIZE = 18; // shuttle size in px
const SPAN = 0.44; // how far the back line is from the net, as a share of the strip width

export function Rally() {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = ref.current!;
    const box = el.parentElement!;
    const icon = el.firstElementChild as SVGElement;

    /** Draw the shuttle at (x share of width, height share) pointing along (vx, vy). */
    const place = (x: number, h: number, vx: number, vy: number) => {
      const px = x * box.clientWidth - SIZE / 2;
      const py = (1 - h) * (box.clientHeight - SIZE - 2);
      el.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px)`;
      // The cork is at the bottom of the drawing; turn it to lead the flight.
      icon.style.transform = `rotate(${((Math.atan2(vy, vx) * 180) / Math.PI - 90).toFixed(0)}deg)`;
    };

    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      place(0.3, 0.6, 1, -0.4); // a still frame instead of motion
      return;
    }

    let frame = 0;
    let timer = 0;
    // Where the shuttle is now: which side (-1 left, 1 right), how deep, how high.
    let side = Math.random() < 0.5 ? -1 : 1;
    let depth = 0.45;
    let height = 0.25;
    let shotsPlayed = 0;

    const xOf = (s: number, d: number) => 0.5 + s * d * SPAN;

    const serve = () => {
      side = Math.random() < 0.5 ? -1 : 1;
      depth = 0.45;
      height = 0.25;
      shotsPlayed = 0;
      play(Math.random() < 0.5 ? 'serveShort' : 'serveLong');
    };

    /** The rally is over: the shuttle drops to the floor, lies there a moment, then a new serve. */
    const land = () => {
      const x = xOf(side, depth);
      const from = height;
      const start = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / 180);
        place(x, from * (1 - t), side * 0.2, 1);
        if (t < 1) frame = requestAnimationFrame(step);
        else timer = window.setTimeout(serve, 900);
      };
      frame = requestAnimationFrame(step);
    };

    const play = (name: ShotName) => {
      const shot = SHOTS[name];
      const x0 = xOf(side, depth);
      const h0 = height;
      const toSide = -side;
      const toDepth = rand(shot.depth[0], shot.depth[1]);
      const x1 = xOf(toSide, toDepth);
      const ms = shot.ms * rand(0.9, 1.15);
      const start = performance.now();
      let lastX = x0;
      let lastH = h0;

      const step = (now: number) => {
        const raw = Math.min(1, (now - start) / ms);
        const t = shot.slows ? 1 - (1 - raw) * (1 - raw) : raw;
        const x = x0 + (x1 - x0) * t;
        const h = heightAt(shot, h0, t);
        // Direction in screen terms, where up is negative and the strip is much wider than tall.
        place(x, h, (x - lastX) * box.clientWidth, -(h - lastH) * box.clientHeight);
        lastX = x;
        lastH = h;
        if (raw < 1) {
          frame = requestAnimationFrame(step);
          return;
        }
        side = toSide;
        depth = toDepth;
        height = shot.height;
        shotsPlayed++;
        // A smash is often a winner; otherwise rallies end now and then, and never run for ever.
        const over =
          (shot.arrival === 'smashed' && Math.random() < 0.3) || (shotsPlayed >= 3 && Math.random() < 0.12) || shotsPlayed >= 16;
        if (over) land();
        else play(pick(REPLIES[shot.arrival]));
      };
      frame = requestAnimationFrame(step);
    };

    serve();
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, []);

  return (
    <span class="rally" ref={ref}>
      <Shuttle />
    </span>
  );
}
