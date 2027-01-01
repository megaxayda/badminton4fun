import { useEffect, useRef } from 'preact/hooks';
import { reduceMotion } from './motion';

/**
 * The animation on a court that is playing: two little players keep one endless rally going.
 * Each shot is a real shot type, chosen at random but only where it makes sense (you can only
 * smash a shuttle that arrives high, a net shot answers a shuttle that lands short, and so on).
 * The receiver runs to where the shuttle is going and swings as it arrives, with a jump for a
 * smash, a lunge for a shuttle that drops short, and often a dive to dig out a smash.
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

/** A stick figure facing right, racket held up in front. The right-hand player is mirrored in CSS. */
const Figure = () => (
  <svg viewBox="0 0 24 30" width="20" height="25">
    <circle cx="10" cy="5" r="4" fill="#fff" />
    <path d="M10 9V19M10 12L5 17" stroke="#fff" stroke-width="2.4" stroke-linecap="round" fill="none" />
    <path class="leg front" d="M10 19L15 29" stroke="#fff" stroke-width="2.4" stroke-linecap="round" />
    <path class="leg back" d="M10 19L5 29" stroke="#fff" stroke-width="2.4" stroke-linecap="round" />
    <g class="arm">
      <path d="M10 12L17 7" stroke="#fff" stroke-width="2.4" stroke-linecap="round" />
      <ellipse cx="20" cy="4.5" rx="3" ry="4" transform="rotate(35 20 4.5)" fill="none" stroke="#ffd400" stroke-width="1.8" />
    </g>
  </svg>
);

/** How the shuttle reaches the receiver, which decides what they can play next. */
export type Arrival = 'high' | 'front' | 'mid' | 'smashed';

export type ShotName = 'clear' | 'drop' | 'smash' | 'drive' | 'netShot' | 'lift' | 'block';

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
const FIGURE_W = 20; // figure width in px
// Lunges and dives: most of the move is going down to the shuttle; the player is back on
// their feet within about 150ms of hitting it.
const LUNGE_MS = 420;
const DIVE_MS = 480;
const HIT_AT = 0.68; // share of the move spent getting down, so the rest is standing back up
const REACH = 8; // how far in front of the body the racket meets the shuttle, in px

export function Rally() {
  const bird = useRef<HTMLSpanElement>(null);
  const left = useRef<HTMLSpanElement>(null);
  const right = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = bird.current!;
    const box = el.parentElement!;
    const icon = el.firstElementChild as SVGElement;
    const players = { [-1]: left.current!, 1: right.current! } as Record<number, HTMLSpanElement>;

    /** Draw the shuttle at (x share of width, height share) pointing along (vx, vy). */
    const place = (x: number, h: number, vx: number, vy: number) => {
      const px = x * box.clientWidth - SIZE / 2;
      const py = (1 - h) * (box.clientHeight - SIZE - 2);
      el.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px)`;
      // The cork is at the bottom of the drawing; turn it to lead the flight.
      icon.style.transform = `rotate(${((Math.atan2(vy, vx) * 180) / Math.PI - 90).toFixed(0)}deg)`;
    };

    const xOf = (s: number, d: number) => 0.5 + s * d * SPAN;

    /** Send the player on side s to meet the shuttle at depth d, taking ms to get there. */
    const run = (s: number, d: number, ms: number) => {
      // The body stands a racket's reach behind the shuttle, on the side away from the net.
      const centre = xOf(s, d) * box.clientWidth + s * REACH;
      const bodyFromLeftEdge = s < 0 ? 8.3 : FIGURE_W - 8.3;
      const px = Math.max(0, Math.min(box.clientWidth - FIGURE_W, centre - bodyFromLeftEdge));
      players[s].style.transition = `transform ${Math.round(ms)}ms ease-out`;
      players[s].style.transform = `translateX(${px.toFixed(1)}px)`;
    };

    /** Swing the racket of the player on side s: overhead for a high shuttle, underarm for a low one. */
    const swing = (s: number, h: number) => {
      const arm = players[s].querySelector('.arm');
      const from = h > 0.5 ? 'rotate(-55deg)' : 'rotate(150deg)';
      const through = h > 0.5 ? 'rotate(65deg)' : 'rotate(35deg)';
      arm?.animate([{ transform: from }, { transform: through, offset: 0.45 }, { transform: 'rotate(0deg)' }], {
        duration: 280,
        easing: 'ease-out',
      });
    };

    /**
     * Move the whole body of the player on side s through a pose and back. The pose is given for
     * a player facing right; `forward` flips it for the one facing left. `at` is how far through
     * the move (0 to 1) the shuttle should arrive, so the move is started early by that much.
     */
    const pose = (s: number, arriveIn: number, ms: number, at: number, frames: (forward: number) => Keyframe[]) => {
      players[s].firstElementChild!.animate(frames(-s), {
        duration: ms,
        delay: Math.max(0, arriveIn - ms * at),
        easing: 'ease-out',
      });
    };

    /** Spread the legs of the player on side s into a lunge and back, timed like `pose`. */
    const splitLegs = (s: number, arriveIn: number, ms: number, at: number) => {
      const timing = { duration: ms, delay: Math.max(0, arriveIn - ms * at), easing: 'ease-out' };
      const move = (sel: string, deg: number) =>
        players[s]
          .querySelector(sel)
          ?.animate([{ transform: 'rotate(0deg)' }, { transform: `rotate(${deg}deg)`, offset: at }, { transform: 'rotate(0deg)' }], timing);
      move('.leg.front', -42);
      move('.leg.back', 38);
    };

    /** Get the receiver on side s ready for a shuttle arriving in `ms`, which they will answer with `reply`. */
    const prepare = (s: number, arrival: Arrival, reply: ShotName, ms: number) => {
      if (reply === 'smash') {
        // Jump smash: leave the ground and meet the shuttle at the top of the jump.
        pose(s, ms, 520, 0.5, () => [
          { transform: 'translateY(0)' },
          { transform: 'translateY(-14px)', offset: 0.5 },
          { transform: 'translateY(0)' },
        ]);
      } else if (arrival === 'smashed' && Math.random() < 0.65) {
        // Dive: throw the body flat along the floor to dig the smash out, then spring straight back up.
        pose(s, ms, DIVE_MS, HIT_AT, (f) => [
          { transform: 'translate(0, 0) rotate(0deg)' },
          { transform: `translate(${f * 8}px, 1px) rotate(${f * 80}deg)`, offset: HIT_AT },
          { transform: 'translate(0, 0) rotate(0deg)' },
        ]);
      } else if (arrival === 'front' || arrival === 'smashed') {
        // Lunge: a long step in, body low and leaning over the front leg.
        pose(s, ms, LUNGE_MS, HIT_AT, (f) => [
          { transform: 'translate(0, 0) rotate(0deg)' },
          { transform: `translate(${f * 4}px, 5px) rotate(${f * 14}deg)`, offset: HIT_AT },
          { transform: 'translate(0, 0) rotate(0deg)' },
        ]);
        splitLegs(s, ms, LUNGE_MS, HIT_AT);
      }
    };

    // Where the shuttle is now: which side (-1 left, 1 right), how deep, how high.
    let side = Math.random() < 0.5 ? -1 : 1;
    let depth = 0.9;
    let height = 0.8;
    run(side, depth, 0);
    run(-side, 0.5, 0);

    if (reduceMotion()) {
      place(xOf(side, depth), height, -side, -0.4); // a still frame instead of motion
      return;
    }

    let frame = 0;

    const play = (name: ShotName, next: ShotName = pick(REPLIES[SHOTS[name].arrival])) => {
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

      swing(side, h0);
      run(toSide, toDepth, ms * 0.85); // the receiver gets there just before the shuttle
      run(side, 0.5, ms * 1.4); // the hitter drifts back to the middle
      prepare(toSide, shot.arrival, next, ms); // the reply is already decided, so the receiver can set up for it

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
        // It arrived: the receiver hits it straight back. The rally never ends.
        side = toSide;
        depth = toDepth;
        height = shot.height;
        play(next);
      };
      frame = requestAnimationFrame(step);
    };

    play(pick(REPLIES.high));
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <>
      <span class="player left" ref={left}>
        <span class="pose">
          <Figure />
        </span>
      </span>
      <span class="player right" ref={right}>
        <span class="pose">
          <Figure />
        </span>
      </span>
      <span class="rally" ref={bird}>
        <Shuttle />
      </span>
    </>
  );
}
