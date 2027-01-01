import { describe, expect, it } from 'vitest';
import { heightAt, REPLIES, SHOTS, type ShotName } from './rally';

/** Height of the net as a share of the strip (12px of 42px), see styles.css. */
const NET = 12 / 42;
const names = Object.keys(SHOTS) as ShotName[];

describe('rally shots', () => {
  it('every arrival has at least one reply, and every reply is a known shot', () => {
    for (const shot of Object.values(SHOTS)) {
      expect(REPLIES[shot.arrival].length).toBeGreaterThan(0);
      for (const [name] of REPLIES[shot.arrival]) expect(SHOTS[name]).toBeDefined();
    }
  });

  it('every shot type except the serves can come up as a reply', () => {
    const used = new Set(Object.values(REPLIES).flatMap((list) => list.map(([name]) => name)));
    for (const name of names) if (!name.startsWith('serve')) expect(used.has(name)).toBe(true);
  });

  it('each possible shot clears the net and stays inside the strip', () => {
    // Every (previous shot -> reply) pair, over the range of depths each can land at.
    const cases: [ShotName | null, ShotName][] = [
      [null, 'serveShort'],
      [null, 'serveLong'],
    ];
    for (const prev of names) for (const [reply] of REPLIES[SHOTS[prev].arrival]) cases.push([prev, reply]);

    for (const [prev, reply] of cases) {
      const shot = SHOTS[reply];
      const h0 = prev ? SHOTS[prev].height : 0.25;
      const fromDepths = prev ? SHOTS[prev].depth : [0.45, 0.45];
      for (const d0 of fromDepths)
        for (const d1 of shot.depth) {
          // Progress along the flight at which the shuttle is over the net.
          const atNet = d0 / (d0 + d1);
          expect(heightAt(shot, h0, atNet), `${prev} -> ${reply}`).toBeGreaterThan(NET);
          for (let t = 0; t <= 1; t += 0.05) {
            const h = heightAt(shot, h0, t);
            expect(h).toBeGreaterThanOrEqual(0);
            expect(h).toBeLessThanOrEqual(1);
          }
        }
    }
  });
});
