import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {buildShotMesh, decodeShotMesh, registerShotMesh, shotHits} from './shot-mesh';
import {clipToShotMesh, resolveBulletRay, raySolidInterval, type PenetrationSolid} from './penetration';
import {workshopArena, type WorkshopData} from './workshop';
import ancientData from './maps/de_ancient.json';

/** A closed box wound outward (counter-clockwise seen from outside), as native physics hulls are. */
function boxTriangles([x0, y0, z0]: number[], [x1, y1, z1]: number[]) {
  const v = (x: number, y: number, z: number) => [x ? x1 : x0, y ? y1 : y0, z ? z1 : z0];
  const face = (a: number[], b: number[], c: number[], d: number[]) => [a, b, c, a, c, d];
  return [
    ...face(v(0, 0, 0), v(0, 0, 1), v(0, 1, 1), v(0, 1, 0)), ...face(v(1, 0, 0), v(1, 1, 0), v(1, 1, 1), v(1, 0, 1)),
    ...face(v(0, 0, 0), v(1, 0, 0), v(1, 0, 1), v(0, 0, 1)), ...face(v(0, 1, 0), v(0, 1, 1), v(1, 1, 1), v(1, 1, 0)),
    ...face(v(0, 0, 0), v(0, 1, 0), v(1, 1, 0), v(1, 0, 0)), ...face(v(0, 0, 1), v(1, 0, 1), v(1, 1, 1), v(0, 1, 1)),
  ];
}
function meshOf(triangles: number[][]) {
  const positions = Float32Array.from(triangles.flat());
  return buildShotMesh(positions, Uint32Array.from({length: triangles.length}, (_, i) => i));
}
// A 0.3 m thick wall from x = 1.05 to 1.35, z from 0 to 2, as the physics has it; voxel boxes (0.2 m) overhang to
// x = 1.0..1.4 and z = -0.2..2.2.
const wall = meshOf(boxTriangles([1.05, 0, 0], [1.35, 3, 2]));
const box = (x1: number, x2: number, z1: number, z2: number, id: string): PenetrationSolid =>
  ({id, material: 'concrete', center: {x: (x1 + x2) / 2, y: 1.5, z: (z1 + z2) / 2}, size: {x: x2 - x1, y: 3, z: z2 - z1}});
const voxels = [box(1, 1.2, -.2, 2.2, 'front'), box(1.2, 1.4, -.2, 2.2, 'back')];

describe('bullets against native physics surfaces', () => {
  const shoot = (origin: {x: number; y: number; z: number}, direction: {x: number; y: number; z: number}) =>
    clipToShotMesh(voxels.flatMap(solid => {
      const interval = raySolidInterval(origin, direction, solid);
      return interval ? [{...interval, solid}] : [];
    }), (from, to) => shotHits(wall, origin, direction, from, to));

  it('clips a wall made of several boxes to one crossing at the physics faces', () => {
    const [hit, ...rest] = shoot({x: 0, y: 1.5, z: 1}, {x: 1, y: 0, z: 0});
    expect(rest).toEqual([]);
    expect(hit.entry).toBeCloseTo(1.05, 6); expect(hit.exit).toBeCloseTo(1.35, 6);
    expect([hit.entryNormal.x, hit.entryNormal.y, hit.entryNormal.z].map(v => v + 0)).toEqual([-1, 0, 0]);
    expect([hit.exitNormal.x, hit.exitNormal.y, hit.exitNormal.z].map(v => v + 0)).toEqual([1, 0, 0]);
  });

  it('drops voxel overhang past the corner: no invisible wall', () => {
    // Passes 10 cm beside the physical corner (z = -0.1) but through both voxel boxes.
    expect(shoot({x: 0, y: 1.5, z: -.1}, {x: 1, y: 0, z: 0})).toEqual([]);
    // Grazes the corner diagonally through overhang only.
    const d = Math.SQRT1_2;
    expect(shoot({x: 0, y: 1.5, z: -1.25}, {x: d, y: 0, z: d}).filter(c => c.entry < 1.2)).toEqual([]);
  });

  it('keeps the air between two thin walls whose voxels touch', () => {
    const pair = meshOf([...boxTriangles([1.02, 0, 0], [1.08, 3, 2]), ...boxTriangles([1.32, 0, 0], [1.38, 3, 2])]);
    const origin = {x: 0, y: 1.5, z: 1}, direction = {x: 1, y: 0, z: 0};
    const hits = clipToShotMesh(voxels.map(solid => ({...raySolidInterval(origin, direction, solid)!, solid})),
      (from, to) => shotHits(pair, origin, direction, from, to));
    expect(hits.map(h => [+h.entry.toFixed(6), +h.exit.toFixed(6)])).toEqual([[1.02, 1.08], [1.32, 1.38]]);
    expect(hits.map(h => h.solid.id)).toEqual(['front', 'back']);
  });

  it('keeps the box exit for a single physics surface', () => {
    // One outward-facing quad (normal -x): an open surface with no back face.
    const plane = meshOf([[1.1, 0, -1], [1.1, 0, 3], [1.1, 3, 3], [1.1, 0, -1], [1.1, 3, 3], [1.1, 3, -1]]);
    const origin = {x: 0, y: 1.5, z: 1}, direction = {x: 1, y: 0, z: 0};
    const [hit] = clipToShotMesh(voxels.map(solid => ({...raySolidInterval(origin, direction, solid)!, solid})),
      (from, to) => shotHits(plane, origin, direction, from, to));
    expect(hit.entry).toBeCloseTo(1.1, 6); expect(hit.exit).toBeCloseTo(1.4, 9);
  });

  it('resolveBulletRay uses the registered map mesh and falls back to boxes without it', () => {
    const arena = {solids: voxels, workshop: {name: 'test-wall'}};
    const ray = (z: number) => resolveBulletRay({origin: {x: 0, y: 1.5, z}, direction: {x: 1, y: 0, z: 0}, range: 10, equipment: 'ak47', arena, actors: []});
    expect(ray(-.1).surfaces.length).toBeGreaterThan(0);
    registerShotMesh('test-wall', wall);
    try {
      expect(ray(-.1).surfaces).toEqual([]);
      const through = ray(1);
      expect(through.surfaces.map(s => [s.phase, +s.distance.toFixed(4), +s.thickness.toFixed(4)])).toEqual([['entry', 1.05, .3], ['exit', 1.35, .3]]);
      expect(through.penetrations).toBe(1);
    } finally {registerShotMesh('test-wall', undefined);}
  });
});

import redlineData from './maps/aim_redline.json';

const maps = [['de_ancient', ancientData], ['aim_redline', redlineData]] as const;
for (const [name, data] of maps) describe.runIf(fs.existsSync(`public/revamp/maps/${name}.shots.bin`))(`${name} shot mesh`, () => {
  it('removes phantom voxel walls without letting bullets through real surfaces', () => {
    const bytes = fs.readFileSync(`public/revamp/maps/${name}.shots.bin`);
    const mesh = decodeShotMesh(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    const arena = workshopArena(name, data as unknown as WorkshopData);
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let phantom = 0, rays = 0, shifted = 0, lost = 0, uncovered = 0, penetrationsBefore = 0, penetrationsAfter = 0;
    const shifts: number[] = [], lostCases: unknown[] = [];
    const spawns = arena.workshop!.spawns;
    for (let i = 0; i < 600; i++) {
      const spawn = spawns[i % spawns.length], yaw = random() * Math.PI * 2, pitch = (random() - .5) * .3;
      const origin = {x: spawn.x, y: spawn.y + 1.6, z: spawn.z};
      const direction = {x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch)};
      const before = resolveBulletRay({origin, direction, range: 60, equipment: 'ak47', arena, actors: []});
      registerShotMesh(name, mesh);
      const after = resolveBulletRay({origin, direction, range: 60, equipment: 'ak47', arena, actors: []});
      registerShotMesh(name, undefined);
      rays++;
      const first = (r: typeof before) => r.surfaces.find(s => s.phase === 'entry')?.distance ?? Infinity;
      const physical = shotHits(mesh, origin, direction, 0, 60)[0]?.distance ?? Infinity;
      // Never ignore a real surface: the first physics surface is the first entry after the fix.
      if (Math.abs(Math.min(first(after), 60) - Math.min(physical, 60)) > .01) {
        lost++;
        // A surface outside the imported boxes (above the collision grid's headroom) was never a wall to bullets either.
        if (first(before) > physical + .01) uncovered++;
        else if (lostCases.length < 5) lostCases.push({origin, direction, before: first(before), after: first(after), physical});
      }
      // A whole phantom wall: the old first contact was more than a voxel and a half in front of any physics surface.
      if (first(after) > first(before) + .3) phantom++;
      else if (first(after) > first(before) + .001) {shifted++; shifts.push(first(after) - first(before));}
      penetrationsBefore += before.penetrations; penetrationsAfter += after.penetrations;
    }
    fs.mkdirSync('test-results-claude', {recursive: true});
    fs.writeFileSync(`test-results-claude/${name}-shot-sweep.json`, JSON.stringify({rays, phantom, shifted, lost, uncovered, penetrationsBefore, penetrationsAfter,
      medianShift: shifts.sort((a, b) => a - b)[shifts.length >> 1], maxShift: shifts[shifts.length - 1], lostCases}));
    expect(lost - uncovered).toBe(0);
    // Physics outside every collision box is rare (above the import's headroom). Many such hits would mean misplaced
    // triangles, as when vertices outside the quantisation bounds wrapped around.
    expect(uncovered).toBeLessThanOrEqual(rays / 100);
    expect(shifted + phantom).toBeGreaterThan(rays / 4);
  });
});
