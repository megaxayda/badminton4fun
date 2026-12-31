import { describe, expect, it } from 'vitest';
import { bench, computeStats, finishMatch, isFull, isWaiting, pairKey, settle, startMatch, suggestPairs } from './scheduler';
import type { Session } from './types';

let n = 0;
const id = () => `m${n++}`;

function session(players: number, courts: number): Session {
  return {
    id: 's',
    name: 'test',
    createdAt: 0,
    target: 21,
    players: Array.from({ length: players }, (_, i) => ({ id: `p${i}`, name: `P${i}`, active: true, joinedAt: 0 })),
    courts: Array.from({ length: courts }, () => ({ a: null, b: null, startedAt: null })),
    matches: [],
  };
}

/** Start every empty court from the suggestions, as a user tapping Start would. */
function startAll(s: Session) {
  const pairs = suggestPairs(s);
  s.courts.forEach((c, i) => {
    const p = pairs.shift();
    if (!c.a && !c.b && p) startMatch(s, i, p[0], p[1], 0);
  });
}

/** Finish matches round-robin over the courts; `a` always wins. */
function play(s: Session, matches: number, from = 0) {
  for (let k = from; k < from + matches; k++) {
    const full = s.courts.map((c, i) => (isFull(c) ? i : -1)).filter((i) => i >= 0);
    const ci = full[k % full.length];
    finishMatch(s, ci, s.courts[ci].a!, k + 1, id);
  }
}

describe('single court', () => {
  it('lets everyone meet everyone before any repeat piles up', () => {
    const s = session(5, 1);
    startAll(s);
    play(s, 14);
    const st = computeStats(s);
    for (let i = 0; i < 5; i++)
      for (let j = i + 1; j < 5; j++) expect(st.meets.get(pairKey(`p${i}`, `p${j}`)) ?? 0).toBeGreaterThanOrEqual(1);
  });

  it('never plays anyone twice in a row when the bench has two or more', () => {
    const s = session(5, 1);
    startAll(s);
    play(s, 20);
    for (let k = 1; k < s.matches.length; k++) {
      const prev = [s.matches[k - 1].a, s.matches[k - 1].b];
      expect(prev).not.toContain(s.matches[k].a);
      expect(prev).not.toContain(s.matches[k].b);
    }
  });

  it('keeps play time even', () => {
    const s = session(6, 1);
    startAll(s);
    play(s, 30);
    const games = [...computeStats(s).games.values()];
    expect(Math.max(...games) - Math.min(...games)).toBeLessThanOrEqual(2);
  });

  it('with one bench player, the less-played finisher stays on', () => {
    const s = session(3, 1);
    startMatch(s, 0, 'p0', 'p1', 0);
    finishMatch(s, 0, 'p0', 1, id); // equal games: winner p0 stays, p2 comes on
    expect([s.courts[0].a, s.courts[0].b].sort()).toEqual(['p0', 'p2']);
    finishMatch(s, 0, 'p0', 2, id); // p0 has 2 games, p2 has 1: p2 stays, p1 comes on
    expect([s.courts[0].a, s.courts[0].b].sort()).toEqual(['p1', 'p2']);
  });

  it('with an empty bench, the same two play again', () => {
    const s = session(2, 1);
    startMatch(s, 0, 'p0', 'p1', 0);
    finishMatch(s, 0, 'p1', 1, id);
    expect(isFull(s.courts[0])).toBe(true);
    expect(s.matches).toHaveLength(1);
  });
});

describe('multiple courts', () => {
  it('with an empty bench, one player waits and the courts get mixed', () => {
    const s = session(4, 2);
    startMatch(s, 0, 'p0', 'p1', 0);
    startMatch(s, 1, 'p2', 'p3', 0);
    finishMatch(s, 0, 'p0', 1, id);
    expect(isWaiting(s.courts[0])).toBe(true);
    expect(bench(s)).toHaveLength(1);
    finishMatch(s, 1, 'p2', 2, id);
    expect(s.courts.every(isFull)).toBe(true);
    const pairs = s.courts.map((c) => pairKey(c.a!, c.b!));
    expect(pairs).not.toContain(pairKey('p0', 'p1'));
    expect(pairs).not.toContain(pairKey('p2', 'p3'));
  });

  it('never puts a player on two courts and covers all pairings', () => {
    const s = session(7, 2);
    startAll(s);
    for (let k = 0; k < 60; k++) {
      play(s, 1, k);
      const on = s.courts.flatMap((c) => [c.a, c.b]).filter(Boolean);
      expect(new Set(on).size).toBe(on.length);
    }
    const st = computeStats(s);
    for (let i = 0; i < 7; i++)
      for (let j = i + 1; j < 7; j++) expect(st.meets.get(pairKey(`p${i}`, `p${j}`)) ?? 0).toBeGreaterThanOrEqual(1);
  });

  it('skips resting players', () => {
    const s = session(5, 1);
    s.players[4].active = false;
    startAll(s);
    play(s, 12);
    expect(s.matches.some((m) => m.a === 'p4' || m.b === 'p4')).toBe(false);
  });

  it('settle gives a waiting player a newly arrived opponent', () => {
    const s = session(4, 2);
    startMatch(s, 0, 'p0', 'p1', 0);
    startMatch(s, 1, 'p2', 'p3', 0);
    finishMatch(s, 0, 'p0', 1, id);
    settle(s, 2);
    expect(isWaiting(s.courts[0])).toBe(true); // only the opponent just played is free
    s.players.push({ id: 'p9', name: 'New', active: true, joinedAt: 1 });
    settle(s, 3);
    expect([s.courts[0].a, s.courts[0].b]).toContain('p9');
  });
});
