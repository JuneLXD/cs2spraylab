import {describe, expect, it} from 'vitest';
import {UNIT} from '../actor-physics';
import {clearSegment, navigable, routeTo} from './navigation';
import {randomStream} from './rng';
import {testArena, type Arena, type Solid} from './geometry';

function makeMazeArena(seed: number): Arena {
  const random = randomStream(seed, 'nav-maze');
  const solids: Solid[] = [];
  for (let i = 0; i < 65; i++) {
    solids.push({
      center: {x: (random() - .5) * 32, y: 1.2, z: (random() - .5) * 32},
      size: {x: .6 + random() * 2.2, y: 2.4, z: .6 + random() * 2.2},
      active: i % 11 !== 0,
      passable: i % 13 === 0,
    });
  }
  return {...testArena(), minX: -18, maxX: 18, minZ: -18, maxZ: 18, solids};
}

describe('incremental navigation routing and CSR obstacle queries', () => {
  it('matches linear ground obstacle tests across seeded solids', () => {
    const arena = makeMazeArena(777);
    const random = randomStream(778, 'nav-probes');
    const ceiling = 72 * UNIT;
    const referenceBlocked = (x: number, z: number) => {
      if (x < arena.minX + .49 || x > arena.maxX - .49 || z < arena.minZ + .49 || z > arena.maxZ - .49) return true;
      for (const s of arena.solids) {
        if (s.active === false || s.health === 0 || s.passable) continue;
        if (s.center.y + s.size.y / 2 <= 1e-8 || s.center.y - s.size.y / 2 >= ceiling) continue;
        if (Math.abs(x - s.center.x) < s.size.x / 2 + .49 && Math.abs(z - s.center.z) < s.size.z / 2 + .49) return true;
      }
      return false;
    };
    for (let i = 0; i < 500; i++) {
      const point = {x: (random() - .5) * 38, y: 0, z: (random() - .5) * 38};
      expect(navigable(point, arena)).toBe(!referenceBlocked(point.x, point.z));
    }
    const a = {x: -16, y: 0, z: -16}, b = {x: 16, y: 0, z: 16};
    expect(clearSegment(a, b, arena)).toBe(clearSegment(a, b, {...arena, solids: [...arena.solids]}));
  });

  it('resumes cached BFS trees with bit-identical paths regardless of goal order', () => {
    const shared = makeMazeArena(901);
    const random = randomStream(902, 'nav-goals');
    const freePoints: {x: number; y: number; z: number}[] = [];
    for (let i = 0; i < 400 && freePoints.length < 30; i++) {
      const p = {x: (random() - .5) * 34, y: 0, z: (random() - .5) * 34};
      if (navigable(p, shared)) freePoints.push(p);
    }
    expect(freePoints.length).toBeGreaterThanOrEqual(12);
    const start = freePoints[0];
    const goals = freePoints.slice(1).sort((a, b) =>
      Math.hypot(a.x - start.x, a.z - start.z) - Math.hypot(b.x - start.x, b.z - start.z));
    // Query near-to-far on shared cached tree, then far-to-near on a second cached tree,
    // and compare every route against a completely fresh arena clone (cold BFS).
    const reverseShared: Arena = {...shared, solids: [...shared.solids]};
    const nearFirst = goals.map(goal => routeTo(start, goal, shared));
    const farFirst = [...goals].reverse().map(goal => routeTo(start, goal, reverseShared)).reverse();
    for (let i = 0; i < goals.length; i++) {
      const cold: Arena = {...shared, solids: [...shared.solids]};
      const expected = routeTo(start, goals[i], cold);
      expect(nearFirst[i]).toEqual(expected);
      expect(farFirst[i]).toEqual(expected);
    }
    // Also verify unreachable goals and lenient mode produce identical results when resumed.
    const walled: Arena = {
      ...testArena(), minX: -10, maxX: 10, minZ: -10, maxZ: 10,
      solids: [
        {center: {x: 0, y: 1.2, z: 0}, size: {x: 20, y: 2.4, z: 1.5}},
        {center: {x: -4, y: 1.2, z: -4}, size: {x: 1.6, y: 2.4, z: 1.6}},
      ],
    };
    const from = {x: -7, y: 0, z: -7};
    expect(routeTo(from, {x: -1, y: 0, z: -4}, walled)).toEqual(
      routeTo(from, {x: -1, y: 0, z: -4}, {...walled, solids: [...walled.solids]}));
    expect(routeTo(from, {x: 5, y: 0, z: 5}, walled)).toEqual([]);
    expect(routeTo(from, {x: 5, y: 0, z: 5}, walled, undefined, {lenient: true})).toEqual([]);
  });
});
