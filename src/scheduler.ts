import type { Court, Session } from './types';

/**
 * Pairing rules. All functions here are pure or mutate only the session passed in,
 * so they can be unit-tested without a browser.
 */

export type Pair = [string, string];

export interface Stats {
  games: Map<string, number>;
  wins: Map<string, number>;
  /** Times each pair has met, keyed by pairKey. */
  meets: Map<string, number>;
  /** Index in session.matches of each player's most recent match. */
  lastIdx: Map<string, number>;
  /** Opponent in each player's most recent match. */
  lastOpp: Map<string, string>;
}

export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function computeStats(s: Session): Stats {
  const st: Stats = { games: new Map(), wins: new Map(), meets: new Map(), lastIdx: new Map(), lastOpp: new Map() };
  s.matches.forEach((m, i) => {
    for (const p of [m.a, m.b]) {
      st.games.set(p, (st.games.get(p) ?? 0) + 1);
      st.lastIdx.set(p, i);
    }
    st.lastOpp.set(m.a, m.b);
    st.lastOpp.set(m.b, m.a);
    st.wins.set(m.winner, (st.wins.get(m.winner) ?? 0) + 1);
    const k = pairKey(m.a, m.b);
    st.meets.set(k, (st.meets.get(k) ?? 0) + 1);
  });
  return st;
}

/** Matches finished since this player last played (or since they joined). */
export function waited(s: Session, st: Stats, id: string): number {
  const last = st.lastIdx.get(id);
  if (last !== undefined) return s.matches.length - 1 - last;
  const joined = s.players.find((p) => p.id === id)?.joinedAt ?? 0;
  return Math.max(0, s.matches.length - joined);
}

export const isFull = (c: Court) => c.a !== null && c.b !== null;
export const isEmpty = (c: Court) => c.a === null && c.b === null;
export const isWaiting = (c: Court) => !isFull(c) && !isEmpty(c);

/** Active players who are not on any court, in list order. */
export function bench(s: Session): string[] {
  const on = new Set<string>();
  for (const c of s.courts) {
    if (c.a) on.add(c.a);
    if (c.b) on.add(c.b);
  }
  return s.players.filter((p) => p.active && !on.has(p.id)).map((p) => p.id);
}

/** True when these two played each other in the most recent match of both. */
const isRematch = (st: Stats, i: string, j: string) => st.lastOpp.get(i) === j && st.lastOpp.get(j) === i;

/** A back-to-back game costs as much as this many extra meetings of the same pair. */
const REST_WEIGHT = 2;

/**
 * Rank of a candidate pair; lower is better, compared left to right.
 *
 * An immediate rematch of the same two players is always the last resort. After that:
 *
 * With two or more rested players available (`shortBench` false), rest and "everyone
 * meets everyone" are balanced: a pair costs its number of past meetings plus REST_WEIGHT
 * for each player who has just come off court. So rested players go first, but a pairing
 * that keeps being skipped eventually wins instead of never happening.
 *
 * With a short bench (`shortBench` true) someone has to continue, and it is the one who
 * has played least; past meetings only break ties.
 *
 * Remaining ties: fewer total games, then longer waiting, then the winner stays.
 */
export function rank(
  s: Session,
  st: Stats,
  i: string,
  j: string,
  justFinished: Set<string>,
  winner?: string,
  shortBench = false,
): number[] {
  const jf = [i, j].filter((p) => justFinished.has(p));
  const g = (p: string) => st.games.get(p) ?? 0;
  const meets = st.meets.get(pairKey(i, j)) ?? 0;
  const jfGames = jf.reduce((n, p) => n + g(p), 0);
  return [
    isRematch(st, i, j) ? 1 : 0,
    ...(shortBench ? [jf.length, jfGames, meets] : [meets + REST_WEIGHT * jf.length, jf.length, jfGames]),
    g(i) + g(j),
    -(waited(s, st, i) + waited(s, st, j)),
    jf.length === 1 && jf[0] !== winner ? 1 : 0,
  ];
}

function less(x: number[], y: number[]): boolean {
  for (let k = 0; k < x.length; k++) if (x[k] !== y[k]) return x[k] < y[k];
  return false;
}

export function bestPair(
  s: Session,
  st: Stats,
  pool: string[],
  justFinished: Set<string> = new Set(),
  winner?: string,
): { pair: Pair; rank: number[] } | null {
  const shortBench = pool.filter((p) => !justFinished.has(p)).length < 2;
  let best: { pair: Pair; rank: number[] } | null = null;
  for (let x = 0; x < pool.length; x++)
    for (let y = x + 1; y < pool.length; y++) {
      const r = rank(s, st, pool[x], pool[y], justFinished, winner, shortBench);
      if (!best || less(r, best.rank)) best = { pair: [pool[x], pool[y]], rank: r };
    }
  return best;
}

/** Suggested pairs from the bench, best first, each player used once. */
export function suggestPairs(s: Session): Pair[] {
  const st = computeStats(s);
  let pool = bench(s);
  const out: Pair[] = [];
  for (;;) {
    const b = bestPair(s, st, pool);
    if (!b) return out;
    out.push(b.pair);
    pool = pool.filter((p) => !b.pair.includes(p));
  }
}

export function startMatch(s: Session, court: number, a: string, b: string, now: number): void {
  s.courts[court] = { a, b, startedAt: now };
}

/**
 * Record the winner on a court, then fill it straight away with the next pair.
 * If the bench is short, the less-played of the two who just finished stays on.
 */
export function finishMatch(s: Session, court: number, winner: string, now: number, newId: () => string): void {
  const c = s.courts[court];
  if (!c.a || !c.b || (winner !== c.a && winner !== c.b)) return;
  s.matches.push({
    id: newId(),
    court,
    a: c.a,
    b: c.b,
    winner,
    target: s.target,
    startedAt: c.startedAt ?? now,
    endedAt: now,
  });
  const justFinished = new Set([c.a, c.b]);
  s.courts[court] = { a: null, b: null, startedAt: null };

  // Players waiting alone on other courts rejoin the pool so courts get mixed.
  const toFill = [court];
  s.courts.forEach((o, i) => {
    if (i !== court && isWaiting(o)) {
      s.courts[i] = { a: null, b: null, startedAt: null };
      toFill.push(i);
    }
  });

  const st = computeStats(s);
  let pool = bench(s);
  let othersPlaying = s.courts.some(isFull);
  for (const ci of toFill) {
    const b = bestPair(s, st, pool, justFinished, winner);
    if (!b) break;
    if (b.rank[0] === 1 && othersPlaying) {
      // Only an immediate rematch is possible: the less-played one stays and waits for a free player.
      const [p, q] = b.pair;
      const gp = st.games.get(p) ?? 0;
      const gq = st.games.get(q) ?? 0;
      const stay = gp !== gq ? (gp < gq ? p : q) : q === winner ? q : p;
      s.courts[ci] = { a: stay, b: null, startedAt: null };
      break;
    }
    startMatch(s, ci, b.pair[0], b.pair[1], now);
    pool = pool.filter((p) => !b.pair.includes(p));
    othersPlaying = true;
  }
}

/**
 * Give an opponent to anyone waiting alone on a court, when the bench has one.
 * Called after players are added or come back from resting.
 */
export function settle(s: Session, now: number, skipCourt: number | null = null): void {
  s.courts.forEach((c, i) => {
    if (i === skipCourt || !isWaiting(c)) return;
    const single = (c.a ?? c.b)!;
    const st = computeStats(s);
    const none = new Set<string>();
    let best: { id: string; rank: number[] } | null = null;
    for (const p of bench(s)) {
      const r = rank(s, st, single, p, none);
      if (!best || less(r, best.rank)) best = { id: p, rank: r };
    }
    if (!best) return;
    const othersPlaying = s.courts.some((o, j) => j !== i && isFull(o));
    if (best.rank[0] === 1 && othersPlaying) return; // rather wait than replay the same opponent
    startMatch(s, i, single, best.id, now);
  });
}
