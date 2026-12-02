import {afterEach, describe, expect, it} from 'vitest';
import {clipToShotMesh, resolveBulletRay, type PenetrationActor, type PenetrationSolid} from './penetration';
import {forEachShotRaySolid, raySolidInterval, testArena, type Solid} from './geometry';
import {buildShotMesh, registerShotMesh, shotHits, type ShotMesh} from './shot-mesh';
import {randomStream} from './rng';

function boxTriangles(min: [number, number, number], max: [number, number, number]): [number, number, number][] {
  const [x0, y0, z0] = min, [x1, y1, z1] = max;
  const quad = (a: [number, number, number], b: [number, number, number], c: [number, number, number], d: [number, number, number]) =>
    [a, b, c, a, c, d];
  return [
    ...quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]),
    ...quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]),
    ...quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]),
    ...quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]),
    ...quad([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]),
    ...quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]),
  ];
}

function meshOf(tris: [number, number, number][]): ShotMesh {
  const positions = new Float32Array(tris.length * 3);
  const indices = new Uint32Array(tris.length);
  for (let i = 0; i < tris.length; i++) {
    positions[i * 3] = tris[i][0]; positions[i * 3 + 1] = tris[i][1]; positions[i * 3 + 2] = tris[i][2];
    indices[i] = i;
  }
  return buildShotMesh(positions, indices);
}

describe('streaming bullet DDA and shot-mesh parity', () => {
  afterEach(() => registerShotMesh('perf-parity-map', undefined));

  it('matches eager clipToShotMesh and unindexed traces across indexed arenas with walls and actors', () => {
    const random = randomStream(2026, 'shot-mesh-stream');
    const solids: PenetrationSolid[] = [];
    const tris: [number, number, number][] = [];
    for (let i = 0; i < 360; i++) {
      const cx = (random() - .5) * 44, cy = .2 + random() * 3.5, cz = (random() - .5) * 44;
      const sx = .2 + random() * 1.6, sy = .4 + random() * 2.4, sz = .2 + random() * 1.6;
      solids.push({
        id: `b-${i}`,
        center: {x: cx, y: cy, z: cz},
        size: {x: sx, y: sy, z: sz},
        material: i % 3 === 0 ? 'wood' : i % 3 === 1 ? 'metal' : 'concrete',
      });
      // Leave 20% of boxes as phantom overhang with no physics triangles.
      if (i % 5 !== 0) {
        const inset = .05;
        tris.push(...boxTriangles(
          [cx - sx / 2 + inset, cy - sy / 2, cz - sz / 2 + inset],
          [cx + sx / 2 - inset, cy + sy / 2, cz + sz / 2 - inset],
        ));
      }
    }
    const mesh = meshOf(tris);
    registerShotMesh('perf-parity-map', mesh);
    const indexedArena = {...testArena(), minX: -30, maxX: 30, minZ: -30, maxZ: 30, solids, workshop: {name: 'perf-parity-map'}};
    // Dynamic interaction forces unindexed linear scan (no DDA streaming).
    const unindexedSolids: PenetrationSolid[] = [...solids, {
      id: 'sentinel', center: {x: 999, y: 999, z: 999}, size: {x: 1, y: 1, z: 1},
      interaction: {kind: 'breakable', debris: 'wood'},
    } as Solid];
    const unindexedArena = {...indexedArena, solids: unindexedSolids};
    const actors: PenetrationActor[] = [
      {id: 1, side: 'enemy', alive: true, position: {x: 3, y: 1.6, z: 0}, feet: 0, duckAmount: 0, armor: 100, helmet: true},
      {id: 2, side: 'enemy', alive: true, position: {x: -4, y: 1.6, z: 5}, feet: 0, duckAmount: 0, armor: 0, helmet: false},
    ];
    for (let i = 0; i < 120; i++) {
      const origin = {x: (random() - .5) * 40, y: .5 + random() * 3, z: (random() - .5) * 40};
      const direction = {x: random() - .5, y: (random() - .5) * .5, z: random() - .5};
      const range = i % 3 === 0 ? 15 : 90;
      const streaming = resolveBulletRay({origin, direction, range, equipment: 'ak47', arena: indexedArena, actors});
      const eager = resolveBulletRay({origin, direction, range, equipment: 'ak47', arena: unindexedArena, actors});
      expect(streaming.stopped, `ray=${i}`).toBe(eager.stopped);
      expect(streaming.distance, `ray=${i}`).toBeCloseTo(eager.distance, 10);
      expect(streaming.residualDamage, `ray=${i}`).toBeCloseTo(eager.residualDamage, 10);
      expect(streaming.penetrations, `ray=${i}`).toBe(eager.penetrations);
      expect(streaming.surfaces.map(s => [s.phase, s.surfaceId, +s.distance.toFixed(9)]))
        .toEqual(eager.surfaces.map(s => [s.phase, s.surfaceId, +s.distance.toFixed(9)]));
      expect(streaming.hits.map(h => [h.actorId, h.healthDamage, +h.distance.toFixed(9)]))
        .toEqual(eager.hits.map(h => [h.actorId, h.healthDamage, +h.distance.toFixed(9)]));
    }

    // Verify DDA stops early when onAdvance returns false, never visiting columns beyond the stopping wall.
    const rowSolids: PenetrationSolid[] = [
      ...solids,
      {id: 'near-wall', center: {x: -20, y: 1.5, z: 0}, size: {x: 1, y: 3, z: 2}},
      {id: 'far-wall', center: {x: 20, y: 1.5, z: 0}, size: {x: 1, y: 3, z: 2}},
    ];
    const ordered: number[] = [];
    forEachShotRaySolid({x: -25, y: 1.5, z: 0}, {x: 1, y: 0, z: 0}, rowSolids, 100,
      (_solid, id) => ordered.push(id), entered => entered < 10);
    const full: number[] = [];
    forEachShotRaySolid({x: -25, y: 1.5, z: 0}, {x: 1, y: 0, z: 0}, rowSolids, 100,
      (_solid, id) => full.push(id));
    expect(ordered.length).toBeGreaterThan(0);
    expect(ordered.length).toBeLessThan(full.length);
  });

  it('handles grids exceeding 256 cells per axis and rays outside the mesh AABB', () => {
    // Two walls 300 m apart force dims[0] > 256 (unpacked buildShotMesh path).
    const mesh = meshOf([...boxTriangles([0, 0, 0], [1, 3, 2]), ...boxTriangles([300, 0, 0], [301, 3, 2])]);
    expect(mesh.dims[0]).toBeGreaterThan(256);
    expect(shotHits(mesh, {x: -10, y: 50, z: 1}, {x: 1, y: 0, z: 0}, 0, 400)).toEqual([]);
    const hits = shotHits(mesh, {x: -5, y: 1.3, z: .7}, {x: 1, y: 0, z: 0}, 0, 400);
    expect(hits.map(h => [+h.distance.toFixed(4), h.entering])).toEqual([[5, true], [6, false], [305, true], [306, false]]);
    const solid: Solid = {id: 'far', center: {x: 300.5, y: 1.5, z: 1}, size: {x: 1.4, y: 3, z: 2}};
    const interval = raySolidInterval({x: -5, y: 1.3, z: .7}, {x: 1, y: 0, z: 0}, solid)!;
    const clipped = clipToShotMesh([{entry: interval.entryDistance, exit: interval.exitDistance,
      entryNormal: interval.entryNormal, exitNormal: interval.exitNormal, solid}],
      (from, to) => shotHits(mesh, {x: -5, y: 1.3, z: .7}, {x: 1, y: 0, z: 0}, from, to));
    expect(clipped).toHaveLength(1);
    expect(clipped[0].entry).toBeCloseTo(305, 6);
    expect(clipped[0].exit).toBeCloseTo(306, 6);
  });
});
