import {UNIT, type Vec} from '../actor-physics';
import type {Hitgroup} from './types';
import {createArena} from './arena-layout';
import type {PlacedPOI, POITheme} from './arena-pois';
import {blocksMovement, blocksShots, environmentPieceId, resolveEnvironmentSolid, surfaceMaterial,
  type EnvironmentMetadata, type EnvironmentState, type SurfaceMaterial, type TraversalLink, type TraversalVolume} from './environment';

export type PropStyle = 'plain' | 'generator' | 'pallets' | 'vent' | 'cabinet' | 'concrete-stack' | 'roadblock' | 'kiosk' | 'rack' | 'planter' | 'dock' | 'pump' | 'bench' | 'stairs' | 'ramp' | 'door' | 'glass' | 'vent-panel' | 'movable';
export type Solid = {center: Vec; size: Vec; kind?: 'concrete' | 'cargo' | 'crate' | 'barrier'; style?: PropStyle; poiId?: string} & EnvironmentMetadata;
export type CoverLane = {side: -1 | 1; anchor: Vec; edge: Vec; retreat: Vec;
  axis?: {x: number; z: number}; role?: 'entry' | 'flank' | 'camp' | 'offAngle'};
export type Arena = {minX: number; maxX: number; minZ: number; maxZ: number; solids: Solid[]; lanes?: CoverLane[]; design?: string; seed?: number; pois?: PlacedPOI[]; poiTheme?: POITheme;
  traversalVolumes?: TraversalVolume[]; traversalLinks?: TraversalLink[];
  /** An imported CS2 map: its solids are invisible collision for `model`, which is drawn instead of the hall. */
  workshop?: WorkshopMap};
export type WorkshopSpawn = {team: 't' | 'ct'; x: number; y: number; z: number; yaw: number};
export type WorkshopMap = {name: string; credits: string; model: string; spawns: WorkshopSpawn[];
  /** Native bullet-blocking physics surfaces (tools/map-shot-mesh.mjs), when the map has them. */
  shots?: string;
  /** The ground plane under everything (the collision grid's bottom): the duel hall's y = 0 does not hold on a competitive map. */
  floor: number;
  /** Where Aim Botz puts you, when not at a team spawn: the floor spot nearest x, z, facing yaw. */
  aimBotz?: {x: number; z: number; yaw: number};
  /** Where a bot can stand: x, feet height, z. */
  spots: readonly (readonly [number, number, number])[]};
export const testArena = (): Arena => ({minX: -12, maxX: 12, minZ: -20, maxZ: 12, solids: []});

export function duelArena(seed: number, scale = 1, theme?: POITheme): Arena {
  // Repack full-size cover instead of scaling gaps below the native actor hull.
  return createArena(seed, {scale, theme});
}

export function solidTopAt(solid: Solid, x: number, z: number, radius = 0): number | undefined {
  if (Math.abs(x - solid.center.x) > solid.size.x / 2 + radius || Math.abs(z - solid.center.z) > solid.size.z / 2 + radius) return undefined;
  if (!solid.shape) return solid.center.y + solid.size.y / 2;
  const {axis, highSide} = solid.shape, at = (axis === 'x' ? x : z) + highSide * radius;
  const fraction = Math.max(0, Math.min(1, .5 + highSide * (at - solid.center[axis]) / solid.size[axis]));
  return solid.center.y - solid.size.y / 2 + fraction * solid.size.y;
}
const intersects = (x: number, z: number, feet: number, height: number, solid: Solid) => {
  if (!blocksMovement(solid)) return false;
  if (Math.abs(x - solid.center.x) >= solid.size.x / 2 + 16 * UNIT - 1e-8 ||
    Math.abs(z - solid.center.z) >= solid.size.z / 2 + 16 * UNIT - 1e-8) return false;
  const top = solidTopAt(solid, x, z, 16 * UNIT);
  return top !== undefined && feet < top - 1e-8 && feet + height > solid.center.y - solid.size.y / 2 + 1e-8;
};

function intersectsIndexed(x: number, z: number, feet: number, height: number, arena: Arena, index: RayIndex): boolean {
  const {minX, minZ, columns, rows, cellOffsets, cellData, bounds, flags, seen} = index;
  const r = 16 * UNIT;
  const maxX = minX + columns * RAY_CELL, maxZ = minZ + rows * RAY_CELL;
  if (x + r <= minX || x - r >= maxX || z + r <= minZ || z - r >= maxZ) return false;
  const c0 = Math.max(0, Math.min(columns - 1, Math.floor((x - r - minX) / RAY_CELL)));
  const c1 = Math.max(0, Math.min(columns - 1, Math.floor((x + r - minX) / RAY_CELL)));
  const r0 = Math.max(0, Math.min(rows - 1, Math.floor((z - r - minZ) / RAY_CELL)));
  const r1 = Math.max(0, Math.min(rows - 1, Math.floor((z + r - minZ) / RAY_CELL)));
  const stamp = nextStamp(index);
  const solids = arena.solids;
  for (let row = r0; row <= r1; row++) {
    const rowOff = row * columns;
    for (let col = c0; col <= c1; col++) {
      const cell = rowOff + col;
      const from = cellOffsets[cell], to = cellOffsets[cell + 1];
      for (let p = from; p < to; p++) {
        const i = cellData[p];
        if (seen[i] === stamp) continue;
        seen[i] = stamp;
        if (!(flags[i] & 8)) continue;
        const base = i * 6;
        if (x <= bounds[base] - r + 1e-8 || x >= bounds[base + 3] + r - 1e-8 ||
          z <= bounds[base + 2] - r + 1e-8 || z >= bounds[base + 5] + r - 1e-8 ||
          feet >= bounds[base + 4] - 1e-8 || feet + height <= bounds[base + 1] + 1e-8) continue;
        if (!(flags[i] & 2) || intersects(x, z, feet, height, solids[i])) return true;
      }
    }
  }
  return false;
}

export function canFitInArena(position: Vec, feet: number, height: number, arena: Arena, state?: EnvironmentState) {
  if (position.x < arena.minX + 16 * UNIT || position.x > arena.maxX - 16 * UNIT ||
    position.z < arena.minZ + 16 * UNIT || position.z > arena.maxZ - 16 * UNIT) return false;
  if (!state) {
    const index = rayIndex(arena);
    if (index) return !intersectsIndexed(position.x, position.z, feet, height, arena, index);
  }
  return !arena.solids.some((solid, index) => intersects(position.x, position.z, feet, height, resolveEnvironmentSolid(solid, index, state)));
}

export function moveInArena(from: Vec, desired: Vec, feet: number, height: number, arena: Arena, state?: EnvironmentState): Vec {
  const x = Math.max(arena.minX + 16 * UNIT, Math.min(arena.maxX - 16 * UNIT, desired.x));
  const z = Math.max(arena.minZ + 16 * UNIT, Math.min(arena.maxZ - 16 * UNIT, desired.z));
  let nextX = from.x, nextZ = from.z;
  let blockedX = false, blockedZ = false;
  const index = state ? null : rayIndex(arena);
  const steps = Math.max(1, Math.ceil(Math.hypot(x - from.x, z - from.z) / .2));
  for (let step = 1; step <= steps; step++) {
    const candidateX = from.x + (x - from.x) * step / steps;
    const candidateZ = from.z + (z - from.z) * step / steps;
    if (!blockedX) {
      blockedX = index ? intersectsIndexed(candidateX, nextZ, feet, height, arena, index)
        : arena.solids.some((solid, i) => intersects(candidateX, nextZ, feet, height, resolveEnvironmentSolid(solid, i, state)));
      if (!blockedX) nextX = candidateX;
    }
    if (!blockedZ) {
      blockedZ = index ? intersectsIndexed(nextX, candidateZ, feet, height, arena, index)
        : arena.solids.some((solid, i) => intersects(nextX, candidateZ, feet, height, resolveEnvironmentSolid(solid, i, state)));
      if (!blockedZ) nextZ = candidateZ;
    }
  }
  return {x: nextX, y: desired.y, z: nextZ};
}

export type RayInterval = {entryDistance: number; exitDistance: number; entryNormal: Vec; exitNormal: Vec};
const validRay = (origin: Vec, direction: Vec, maxDistance: number) =>
  Number.isFinite(origin.x) && Number.isFinite(origin.y) && Number.isFinite(origin.z) &&
  Number.isFinite(direction.x) && Number.isFinite(direction.y) && Number.isFinite(direction.z) &&
  Math.hypot(direction.x, direction.y, direction.z) >= 1e-12 && maxDistance >= 0;

// Distance-only queries dominate sight/cover tests. Use the same slabs without
// allocating normals/intervals for every miss; full contacts remain unchanged.
function boundsDistance(origin: Vec, direction: Vec, minX: number, minY: number, minZ: number,
  maxX: number, maxY: number, maxZ: number, maxDistance: number) {
  if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(minZ) ||
    !Number.isFinite(maxX) || !Number.isFinite(maxY) || !Number.isFinite(maxZ) ||
    minX > maxX || minY > maxY || minZ > maxZ) return Infinity;
  let near = 0, far = Infinity;
  if (Math.abs(direction.x) < 1e-12) {
    if (origin.x < minX || origin.x > maxX) return Infinity;
  } else {
    const a = (minX - origin.x) / direction.x, b = (maxX - origin.x) / direction.x;
    near = Math.max(near, Math.min(a, b)); far = Math.min(far, Math.max(a, b));
    if (far < near) return Infinity;
  }
  if (Math.abs(direction.y) < 1e-12) {
    if (origin.y < minY || origin.y > maxY) return Infinity;
  } else {
    const a = (minY - origin.y) / direction.y, b = (maxY - origin.y) / direction.y;
    near = Math.max(near, Math.min(a, b)); far = Math.min(far, Math.max(a, b));
    if (far < near) return Infinity;
  }
  if (Math.abs(direction.z) < 1e-12) {
    if (origin.z < minZ || origin.z > maxZ) return Infinity;
  } else {
    const a = (minZ - origin.z) / direction.z, b = (maxZ - origin.z) / direction.z;
    near = Math.max(near, Math.min(a, b)); far = Math.min(far, Math.max(a, b));
    if (far < near) return Infinity;
  }
  return near <= maxDistance ? near : Infinity;
}
export function rayBoxInterval(origin: Vec, direction: Vec, min: Vec, max: Vec, maxDistance = Infinity): RayInterval | undefined {
  if ([origin, direction, min, max].some(v => !Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z)) ||
    Math.hypot(direction.x, direction.y, direction.z) < 1e-12 || maxDistance < 0 || Number.isNaN(maxDistance) ||
    (['x', 'y', 'z'] as const).some(axis => min[axis] > max[axis])) return undefined;
  let near = 0, far = Infinity, entryNormal: Vec = {x: 0, y: 0, z: 0}, exitNormal: Vec = {x: 0, y: 0, z: 0};
  for (const axis of ['x', 'y', 'z'] as const) {
    const delta = direction[axis];
    if (Math.abs(delta) < 1e-12) {
      if (origin[axis] < min[axis] || origin[axis] > max[axis]) return undefined;
      continue;
    }
    let enter = (min[axis] - origin[axis]) / delta;
    let exit = (max[axis] - origin[axis]) / delta;
    if (enter > exit) [enter, exit] = [exit, enter];
    if (enter > near) {near = enter; entryNormal = {x: 0, y: 0, z: 0}; entryNormal[axis] = delta > 0 ? -1 : 1;}
    if (exit < far) {far = exit; exitNormal = {x: 0, y: 0, z: 0}; exitNormal[axis] = delta > 0 ? 1 : -1;}
    if (far < near) return undefined;
  }
  return near <= maxDistance ? {entryDistance: near, exitDistance: far, entryNormal, exitNormal} : undefined;
}
export function rayBox(origin: Vec, direction: Vec, min: Vec, max: Vec, maxDistance = Infinity) {
  return validRay(origin, direction, maxDistance)
    ? boundsDistance(origin, direction, min.x, min.y, min.z, max.x, max.y, max.z, maxDistance) : Infinity;
}

export function raySolidInterval(origin: Vec, direction: Vec, solid: Solid, maxDistance = Infinity): RayInterval | undefined {
  const {center: c, size: s} = solid;
  const interval = rayBoxInterval(origin, direction, {x: c.x - s.x / 2, y: c.y - s.y / 2, z: c.z - s.z / 2},
    {x: c.x + s.x / 2, y: c.y + s.y / 2, z: c.z + s.z / 2}, maxDistance);
  if (!interval || !solid.shape) return interval;
  const {axis, highSide} = solid.shape, slope = highSide * s.y / s[axis];
  // Clip the bounding box by the actual wedge top, never trace its empty half.
  const value = origin.y - c.y - slope * (origin[axis] - c[axis]);
  const delta = direction.y - slope * direction[axis];
  if (Math.abs(delta) < 1e-12) return value <= 1e-10 ? interval : undefined;
  const crossing = -value / delta, length = Math.hypot(slope, 1), normal: Vec = {x: 0, y: 1 / length, z: 0};
  normal[axis] = -slope / length;
  if (delta < 0 && crossing > interval.entryDistance) {interval.entryDistance = crossing; interval.entryNormal = normal;}
  if (delta > 0 && crossing < interval.exitDistance) {interval.exitDistance = crossing; interval.exitNormal = normal;}
  return interval.exitDistance >= interval.entryDistance && interval.entryDistance <= maxDistance ? interval : undefined;
}

function raySphere(origin: Vec, direction: Vec, center: Vec, radius: number, maxDistance: number) {
  const x = origin.x - center.x, y = origin.y - center.y, z = origin.z - center.z;
  const halfB = x * direction.x + y * direction.y + z * direction.z;
  const c = x * x + y * y + z * z - radius * radius;
  const discriminant = halfB * halfB - c;
  if (discriminant < 0) return Infinity;
  const root = Math.sqrt(discriminant);
  const entry = -halfB - root, exit = -halfB + root;
  const distance = entry >= 0 ? entry : exit >= 0 ? exit : Infinity;
  return distance <= maxDistance ? distance : Infinity;
}

export function traceActor(origin: Vec, direction: Vec, feet: Vec, crouch: boolean | number, maxDistance = Infinity) {
  // Analytic hit zones share the movement stance fraction; visual animation is separate.
  const base = feet.y;
  const fraction = typeof crouch === 'boolean' ? Number(crouch) : Math.max(0, Math.min(1, crouch));
  const lerp = (stand: number, duck: number) => stand + (duck - stand) * fraction;
  let closest = {distance: Infinity, group: undefined as Hitgroup | undefined};
  const head = raySphere(origin, direction, {x: feet.x, y: base + lerp(1.62, 1.17), z: feet.z}, .135, maxDistance);
  if (head < closest.distance) closest = {distance: head, group: 'head'};
  const zones: {group: Hitgroup; centerX: number; low: number; high: number; halfWidth: number; halfDepth: number}[] = [
    {group: 'chest', centerX: 0, low: lerp(1.08, .76), high: lerp(1.47, 1.07), halfWidth: lerp(.25, .24), halfDepth: .17},
    {group: 'stomach', centerX: 0, low: lerp(.76, .42), high: lerp(1.08, .76), halfWidth: .22, halfDepth: .17},
    {group: 'arm', centerX: -.31, low: lerp(.79, .55), high: lerp(1.4, 1.02), halfWidth: .09, halfDepth: .15},
    {group: 'arm', centerX: .31, low: lerp(.79, .55), high: lerp(1.4, 1.02), halfWidth: .09, halfDepth: .15},
    {group: 'leg', centerX: 0, low: .02, high: lerp(.76, .42), halfWidth: .22, halfDepth: .15},
  ];
  for (const zone of zones) {
    const x = feet.x + zone.centerX;
    const distance = rayBox(origin, direction,
      {x: x - zone.halfWidth, y: base + zone.low, z: feet.z - zone.halfDepth},
      {x: x + zone.halfWidth, y: base + zone.high, z: feet.z + zone.halfDepth}, maxDistance);
    if (distance < closest.distance) closest = {distance, group: zone.group};
  }
  return closest;
}

export type SolidTrace = {distance: number; exitDistance: number; surfaceId: number; pieceId?: string; material?: SurfaceMaterial;
  entry?: Vec; exit?: Vec; normal?: Vec; exitNormal?: Vec; thickness: number};
const MISS_TRACE: SolidTrace = {distance: Infinity, exitDistance: Infinity, surfaceId: -1, thickness: 0};
export function traceSolid(origin: Vec, direction: Vec, arena: Arena, maxDistance = Infinity, state?: EnvironmentState): SolidTrace {
  if (!validRay(origin, direction, maxDistance)) return {...MISS_TRACE};
  if (!state) {
    const index = rayIndex(arena);
    if (index) return traceIndexed(origin, direction, arena, maxDistance, index);
  }
  return traceCandidates(origin, direction, arena, maxDistance, state);
}

/** Fast occlusion query equivalent to `Number.isFinite(traceSolid(...).distance)`, stopping at the first hit. */
export function isBlockedBySolid(origin: Vec, direction: Vec, arena: Arena, maxDistance = Infinity, state?: EnvironmentState): boolean {
  if (!validRay(origin, direction, maxDistance)) return false;
  if (!state) {
    const index = rayIndex(arena);
    if (index) return blockedIndexed(origin, direction, arena, maxDistance, index, 1);
  }
  for (let i = 0; i < arena.solids.length; i++) {
    const solid = resolveEnvironmentSolid(arena.solids[i], i, state);
    if (!blocksShots(solid)) continue;
    const {center: c, size: s} = solid;
    const entry = boundsDistance(origin, direction,
      c.x - s.x / 2, c.y - s.y / 2, c.z - s.z / 2, c.x + s.x / 2, c.y + s.y / 2, c.z + s.z / 2, maxDistance);
    if (Number.isFinite(entry) && (!solid.shape || raySolidInterval(origin, direction, solid, maxDistance) !== undefined)) return true;
  }
  return false;
}

/** Like `isBlockedBySolid`, but also treats `shotBlocking === false` solids (fences, glass, clips) as blocking sight. */
export function isSightBlocked(origin: Vec, direction: Vec, arena: Arena, maxDistance = Infinity, state?: EnvironmentState): boolean {
  if (!validRay(origin, direction, maxDistance)) return false;
  if (!state) {
    const index = rayIndex(arena);
    if (index) return blockedIndexed(origin, direction, arena, maxDistance, index, 4);
  }
  for (let i = 0; i < arena.solids.length; i++) {
    const solid = resolveEnvironmentSolid(arena.solids[i], i, state);
    if (solid.active === false || solid.health === 0) continue;
    const {center: c, size: s} = solid;
    const entry = boundsDistance(origin, direction,
      c.x - s.x / 2, c.y - s.y / 2, c.z - s.z / 2, c.x + s.x / 2, c.y + s.y / 2, c.z + s.z / 2, maxDistance);
    if (Number.isFinite(entry) && (!solid.shape || raySolidInterval(origin, direction, solid, maxDistance) !== undefined)) return true;
  }
  return false;
}

export type RayIndexSolid = {
  center: Vec; size: Vec; active?: boolean; health?: number; passable?: boolean;
  shotBlocking?: boolean; shape?: {kind: 'ramp'; axis: 'x' | 'z'; highSide: -1 | 1}; interaction?: unknown;
};

/** Visits every shot-blocking solid whose AABB intersects the ray up to `maxDistance` (indexed on large static maps).
 * When `onAdvance` is provided on indexed maps, it is called after each DDA column with the next column's entry
 * distance; returning `false` stops traversal early (every solid with `entry < entered` has already been visited). */
export function forEachShotRaySolid<T extends RayIndexSolid>(origin: Vec, direction: Vec, solids: readonly T[],
  maxDistance: number, visitor: (solid: T, surfaceId: number) => void, onAdvance?: (entered: number) => boolean) {
  if (!validRay(origin, direction, maxDistance)) return;
  const index = rayIndexForSolids(solids);
  if (!index) {
    for (let i = 0; i < solids.length; i++) {
      const solid = solids[i];
      if (solid.active === false || solid.health === 0 || solid.shotBlocking === false) continue;
      visitor(solid, i);
    }
    return;
  }
  const {minX, minZ, columns, rows, cellOffsets, cellData, bounds, flags, seen} = index;
  const maxX = minX + columns * RAY_CELL, maxZ = minZ + rows * RAY_CELL;
  const ox = origin.x, oy = origin.y, oz = origin.z;
  const dx = direction.x, dy = direction.y, dz = direction.z;
  let start = 0, end = maxDistance;
  if (Math.abs(dx) < 1e-12) {if (ox < minX || ox > maxX) return;}
  else {
    const a = (minX - ox) / dx, b = (maxX - ox) / dx;
    const lo = a < b ? a : b, hi = a < b ? b : a;
    if (lo > start) start = lo; if (hi < end) end = hi;
  }
  if (Math.abs(dz) < 1e-12) {if (oz < minZ || oz > maxZ) return;}
  else {
    const a = (minZ - oz) / dz, b = (maxZ - oz) / dz;
    const lo = a < b ? a : b, hi = a < b ? b : a;
    if (lo > start) start = lo; if (hi < end) end = hi;
  }
  if (start > end) return;
  const stamp = nextStamp(index);
  let column = Math.max(0, Math.min(columns - 1, Math.floor((ox + dx * start - minX) / RAY_CELL)));
  let row = Math.max(0, Math.min(rows - 1, Math.floor((oz + dz * start - minZ) / RAY_CELL)));
  const stepX = dx > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
  let nextX = Math.abs(dx) < 1e-12 ? Infinity : (minX + (column + (stepX > 0 ? 1 : 0)) * RAY_CELL - ox) / dx;
  let nextZ = Math.abs(dz) < 1e-12 ? Infinity : (minZ + (row + (stepZ > 0 ? 1 : 0)) * RAY_CELL - oz) / dz;
  const deltaX = Math.abs(dx) < 1e-12 ? Infinity : RAY_CELL / Math.abs(dx);
  const deltaZ = Math.abs(dz) < 1e-12 ? Infinity : RAY_CELL / Math.abs(dz);
  let entered = start;
  while (column >= 0 && column < columns && row >= 0 && row < rows && entered <= maxDistance) {
    const cell = row * columns + column;
    const from = cellOffsets[cell], to = cellOffsets[cell + 1];
    for (let p = from; p < to; p++) {
      const i = cellData[p];
      if (seen[i] === stamp) continue;
      seen[i] = stamp;
      if (!(flags[i] & 1)) continue;
      const base = i * 6;
      const entry = boundsDistanceFast(ox, oy, oz, dx, dy, dz,
        bounds[base], bounds[base + 1], bounds[base + 2], bounds[base + 3], bounds[base + 4], bounds[base + 5], maxDistance);
      if (Number.isFinite(entry)) visitor(solids[i], i);
    }
    if (nextX < nextZ) {entered = nextX; nextX += deltaX; column += stepX;} else {entered = nextZ; nextZ += deltaZ; row += stepZ;}
    if (onAdvance && !onAdvance(entered)) return;
  }
}

/** Every solid, for checking the indexed trace against. */
export function traceSolidUnindexed(origin: Vec, direction: Vec, arena: Arena, maxDistance = Infinity, state?: EnvironmentState): SolidTrace {
  if (!validRay(origin, direction, maxDistance)) return {...MISS_TRACE};
  return traceCandidates(origin, direction, arena, maxDistance, state);
}

// Same slab arithmetic as boundsDistance, taking pre-validated finite bounds without object lookups.
function boundsDistanceFast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number,
  minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number, maxDistance: number) {
  let near = 0, far = Infinity;
  if (Math.abs(dx) < 1e-12) {
    if (ox < minX || ox > maxX) return Infinity;
  } else {
    const a = (minX - ox) / dx, b = (maxX - ox) / dx;
    const lo = a < b ? a : b, hi = a < b ? b : a;
    if (lo > near) near = lo;
    if (hi < far) far = hi;
    if (far < near) return Infinity;
  }
  if (Math.abs(dy) < 1e-12) {
    if (oy < minY || oy > maxY) return Infinity;
  } else {
    const a = (minY - oy) / dy, b = (maxY - oy) / dy;
    const lo = a < b ? a : b, hi = a < b ? b : a;
    if (lo > near) near = lo;
    if (hi < far) far = hi;
    if (far < near) return Infinity;
  }
  if (Math.abs(dz) < 1e-12) {
    if (oz < minZ || oz > maxZ) return Infinity;
  } else {
    const a = (minZ - oz) / dz, b = (maxZ - oz) / dz;
    const lo = a < b ? a : b, hi = a < b ? b : a;
    if (lo > near) near = lo;
    if (hi < far) far = hi;
    if (far < near) return Infinity;
  }
  return near <= maxDistance ? near : Infinity;
}

// Imported maps have thousands of static boxes. Above this many, a ray only tests the boxes in the 2 m columns it
// crosses (xz), in order along the ray. Arenas with doors or breakables keep the full scan.
const RAY_INDEX = 256, RAY_CELL = 2;
type RayIndex = {
  count: number; minX: number; minZ: number; columns: number; rows: number;
  cellOffsets: Int32Array; cellData: Int32Array;
  bounds: Float64Array; flags: Uint8Array;
  seen: Int32Array; stamp: number;
};
const rayIndexes = new WeakMap<readonly RayIndexSolid[], RayIndex | null>();
function rayIndex(arena: Arena): RayIndex | null {
  return rayIndexForSolids(arena.solids);
}
function rayIndexForSolids(solids: readonly RayIndexSolid[]): RayIndex | null {
  const n = solids.length;
  const cached = rayIndexes.get(solids);
  if (cached !== undefined && (cached === null ? n <= RAY_INDEX : cached.count === n)) return cached;
  if (n <= RAY_INDEX || solids.some(solid => solid.interaction)) {rayIndexes.set(solids, null); return null;}
  const bounds = new Float64Array(n * 6), flags = new Uint8Array(n);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    const solid = solids[i], c = solid.center, s = solid.size;
    const x0 = c.x - s.x / 2, y0 = c.y - s.y / 2, z0 = c.z - s.z / 2;
    const x1 = c.x + s.x / 2, y1 = c.y + s.y / 2, z1 = c.z + s.z / 2;
    const base = i * 6;
    bounds[base] = x0; bounds[base + 1] = y0; bounds[base + 2] = z0;
    bounds[base + 3] = x1; bounds[base + 4] = y1; bounds[base + 5] = z1;
    let flag = 0;
    const valid = Number.isFinite(x0 + y0 + z0 + x1 + y1 + z1) && x0 <= x1 && y0 <= y1 && z0 <= z1;
    if (valid && solid.active !== false && solid.health !== 0) {
      flag |= 4; // sight-blocking (includes player clips/glass/fences)
      if (solid.shotBlocking !== false) flag |= 1;
      if (!solid.passable) flag |= 8;
    }
    if (solid.shape) flag |= 2;
    flags[i] = flag;
    if (x0 < minX) minX = x0; if (x1 > maxX) maxX = x1;
    if (z0 < minZ) minZ = z0; if (z1 > maxZ) maxZ = z1;
  }
  const columns = Math.max(1, Math.ceil((maxX - minX) / RAY_CELL)), rows = Math.max(1, Math.ceil((maxZ - minZ) / RAY_CELL));
  const cellCount = columns * rows;
  const counts = new Int32Array(cellCount);
  const clampCol = (x: number) => Math.max(0, Math.min(columns - 1, Math.floor((x - minX) / RAY_CELL)));
  const clampRow = (z: number) => Math.max(0, Math.min(rows - 1, Math.floor((z - minZ) / RAY_CELL)));
  for (let i = 0; i < n; i++) {
    if (!(flags[i] & 4)) continue;
    const base = i * 6;
    const r0 = clampRow(bounds[base + 2]), r1 = clampRow(bounds[base + 5]);
    const c0 = clampCol(bounds[base]), c1 = clampCol(bounds[base + 3]);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) counts[r * columns + c]++;
  }
  const cellOffsets = new Int32Array(cellCount + 1);
  for (let k = 0; k < cellCount; k++) cellOffsets[k + 1] = cellOffsets[k] + counts[k];
  const cellData = new Int32Array(cellOffsets[cellCount]);
  const cursor = new Int32Array(cellOffsets.subarray(0, cellCount));
  for (let i = 0; i < n; i++) {
    if (!(flags[i] & 4)) continue;
    const base = i * 6;
    const r0 = clampRow(bounds[base + 2]), r1 = clampRow(bounds[base + 5]);
    const c0 = clampCol(bounds[base]), c1 = clampCol(bounds[base + 3]);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const cell = r * columns + c;
      cellData[cursor[cell]++] = i;
    }
  }
  const index: RayIndex = {count: n, minX, minZ, columns, rows, cellOffsets, cellData, bounds, flags, seen: new Int32Array(n), stamp: 0};
  rayIndexes.set(solids, index);
  return index;
}

function nextStamp(index: RayIndex) {
  let stamp = index.stamp + 1;
  if (stamp >= 0x7fffffff) {index.seen.fill(0); stamp = 1;}
  index.stamp = stamp;
  return stamp;
}

/** Single-pass DDA traversal: tests each candidate once with a stamp array, preserving exact index tie-breaking. */
function traceIndexed(origin: Vec, direction: Vec, arena: Arena, maxDistance: number, index: RayIndex): SolidTrace {
  const {minX, minZ, columns, rows, cellOffsets, cellData, bounds, flags, seen} = index;
  const maxX = minX + columns * RAY_CELL, maxZ = minZ + rows * RAY_CELL;
  const ox = origin.x, oy = origin.y, oz = origin.z;
  const dx = direction.x, dy = direction.y, dz = direction.z;
  let start = 0, end = maxDistance;
  if (Math.abs(dx) < 1e-12) {if (ox < minX || ox > maxX) return {...MISS_TRACE};}
  else {
    const a = (minX - ox) / dx, b = (maxX - ox) / dx;
    const lo = a < b ? a : b, hi = a < b ? b : a;
    if (lo > start) start = lo; if (hi < end) end = hi;
  }
  if (Math.abs(dz) < 1e-12) {if (oz < minZ || oz > maxZ) return {...MISS_TRACE};}
  else {
    const a = (minZ - oz) / dz, b = (maxZ - oz) / dz;
    const lo = a < b ? a : b, hi = a < b ? b : a;
    if (lo > start) start = lo; if (hi < end) end = hi;
  }
  if (start > end) return {...MISS_TRACE};
  const stamp = nextStamp(index);
  let column = Math.max(0, Math.min(columns - 1, Math.floor((ox + dx * start - minX) / RAY_CELL)));
  let row = Math.max(0, Math.min(rows - 1, Math.floor((oz + dz * start - minZ) / RAY_CELL)));
  const stepX = dx > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
  let nextX = Math.abs(dx) < 1e-12 ? Infinity : (minX + (column + (stepX > 0 ? 1 : 0)) * RAY_CELL - ox) / dx;
  let nextZ = Math.abs(dz) < 1e-12 ? Infinity : (minZ + (row + (stepZ > 0 ? 1 : 0)) * RAY_CELL - oz) / dz;
  const deltaX = Math.abs(dx) < 1e-12 ? Infinity : RAY_CELL / Math.abs(dx);
  const deltaZ = Math.abs(dz) < 1e-12 ? Infinity : RAY_CELL / Math.abs(dz);
  let nearest = maxDistance, entered = start, bestDist = Infinity, bestIndex = -1;
  while (column >= 0 && column < columns && row >= 0 && row < rows && entered <= nearest) {
    const cell = row * columns + column;
    const from = cellOffsets[cell], to = cellOffsets[cell + 1];
    for (let p = from; p < to; p++) {
      const i = cellData[p];
      if (seen[i] === stamp) continue;
      seen[i] = stamp;
      if (!(flags[i] & 1)) continue;
      const base = i * 6;
      const entry = boundsDistanceFast(ox, oy, oz, dx, dy, dz,
        bounds[base], bounds[base + 1], bounds[base + 2], bounds[base + 3], bounds[base + 4], bounds[base + 5], nearest);
      if (entry > bestDist || (entry === bestDist && i >= bestIndex) || !Number.isFinite(entry)) continue;
      if (flags[i] & 2) {
        const interval = raySolidInterval(origin, direction, arena.solids[i], nearest);
        if (!interval) continue;
        const dist = interval.entryDistance;
        if (dist < bestDist || (dist === bestDist && i < bestIndex)) {
          bestDist = dist; bestIndex = i;
          if (dist < nearest) nearest = dist;
        }
      } else {
        bestDist = entry; bestIndex = i;
        if (entry < nearest) nearest = entry;
      }
    }
    if (nextX < nextZ) {entered = nextX; nextX += deltaX; column += stepX;} else {entered = nextZ; nextZ += deltaZ; row += stepZ;}
  }
  if (bestIndex < 0) return {...MISS_TRACE};
  const winner = arena.solids[bestIndex];
  const interval = raySolidInterval(origin, direction, winner, maxDistance)!;
  return traceFromInterval(origin, direction, winner, bestIndex, interval);
}

function blockedIndexed(origin: Vec, direction: Vec, arena: Arena, maxDistance: number, index: RayIndex, flagMask: number): boolean {
  const {minX, minZ, columns, rows, cellOffsets, cellData, bounds, flags, seen} = index;
  const maxX = minX + columns * RAY_CELL, maxZ = minZ + rows * RAY_CELL;
  const ox = origin.x, oy = origin.y, oz = origin.z;
  const dx = direction.x, dy = direction.y, dz = direction.z;
  let start = 0, end = maxDistance;
  if (Math.abs(dx) < 1e-12) {if (ox < minX || ox > maxX) return false;}
  else {
    const a = (minX - ox) / dx, b = (maxX - ox) / dx;
    const lo = a < b ? a : b, hi = a < b ? b : a;
    if (lo > start) start = lo; if (hi < end) end = hi;
  }
  if (Math.abs(dz) < 1e-12) {if (oz < minZ || oz > maxZ) return false;}
  else {
    const a = (minZ - oz) / dz, b = (maxZ - oz) / dz;
    const lo = a < b ? a : b, hi = a < b ? b : a;
    if (lo > start) start = lo; if (hi < end) end = hi;
  }
  if (start > end) return false;
  const stamp = nextStamp(index);
  let column = Math.max(0, Math.min(columns - 1, Math.floor((ox + dx * start - minX) / RAY_CELL)));
  let row = Math.max(0, Math.min(rows - 1, Math.floor((oz + dz * start - minZ) / RAY_CELL)));
  const stepX = dx > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
  let nextX = Math.abs(dx) < 1e-12 ? Infinity : (minX + (column + (stepX > 0 ? 1 : 0)) * RAY_CELL - ox) / dx;
  let nextZ = Math.abs(dz) < 1e-12 ? Infinity : (minZ + (row + (stepZ > 0 ? 1 : 0)) * RAY_CELL - oz) / dz;
  const deltaX = Math.abs(dx) < 1e-12 ? Infinity : RAY_CELL / Math.abs(dx);
  const deltaZ = Math.abs(dz) < 1e-12 ? Infinity : RAY_CELL / Math.abs(dz);
  let entered = start;
  while (column >= 0 && column < columns && row >= 0 && row < rows && entered <= maxDistance) {
    const cell = row * columns + column;
    const from = cellOffsets[cell], to = cellOffsets[cell + 1];
    for (let p = from; p < to; p++) {
      const i = cellData[p];
      if (seen[i] === stamp) continue;
      seen[i] = stamp;
      if (!(flags[i] & flagMask)) continue;
      const base = i * 6;
      const entry = boundsDistanceFast(ox, oy, oz, dx, dy, dz,
        bounds[base], bounds[base + 1], bounds[base + 2], bounds[base + 3], bounds[base + 4], bounds[base + 5], maxDistance);
      if (Number.isFinite(entry) && (!(flags[i] & 2) || raySolidInterval(origin, direction, arena.solids[i], maxDistance) !== undefined)) return true;
    }
    if (nextX < nextZ) {entered = nextX; nextX += deltaX; column += stepX;} else {entered = nextZ; nextZ += deltaZ; row += stepZ;}
  }
  return false;
}

function traceCandidates(origin: Vec, direction: Vec, arena: Arena, maxDistance: number, state: EnvironmentState | undefined, candidates?: readonly number[]): SolidTrace {
  let closest: SolidTrace = {distance: Infinity, exitDistance: Infinity, surfaceId: -1, thickness: 0};
  const count = candidates ? candidates.length : arena.solids.length;
  for (let n = 0; n < count; n++) {
    const index = candidates ? candidates[n] : n;
    const solid = resolveEnvironmentSolid(arena.solids[index], index, state);
    if (!blocksShots(solid)) continue;
    const {center: c, size: s} = solid;
    const limit = Math.min(maxDistance, closest.distance);
    const entry = boundsDistance(origin, direction, c.x - s.x / 2, c.y - s.y / 2, c.z - s.z / 2,
      c.x + s.x / 2, c.y + s.y / 2, c.z + s.z / 2, limit);
    if (!Number.isFinite(entry) || entry >= closest.distance) continue;
    const interval = raySolidInterval(origin, direction, solid, limit);
    if (interval && interval.entryDistance < closest.distance) closest = traceFromInterval(origin, direction, solid, index, interval);
  }
  return closest;
}

function traceFromInterval(origin: Vec, direction: Vec, solid: Solid, index: number, interval: RayInterval): SolidTrace {
  return {distance: interval.entryDistance, exitDistance: interval.exitDistance, surfaceId: index, pieceId: environmentPieceId(solid, index),
    material: surfaceMaterial(solid), entry: pointOnRay(origin, direction, interval.entryDistance), exit: pointOnRay(origin, direction, interval.exitDistance),
    normal: interval.entryNormal, exitNormal: interval.exitNormal,
    thickness: (interval.exitDistance - interval.entryDistance) * Math.hypot(direction.x, direction.y, direction.z)};
}

export function traceSolidEntries(origin: Vec, direction: Vec, arena: Arena, maxDistance = Infinity, state?: EnvironmentState): SolidTrace[] {
  return arena.solids.flatMap((authored, index) => {
    const solid = resolveEnvironmentSolid(authored, index, state);
    const interval = blocksShots(solid) ? raySolidInterval(origin, direction, solid, maxDistance) : undefined;
    return interval ? [traceFromInterval(origin, direction, solid, index, interval)] : [];
  }).sort((a, b) => a.distance - b.distance || a.surfaceId - b.surfaceId);
}

const acousticCache = new WeakMap<readonly Solid[], {count: number; boxes: Solid[]}>();
/** Sound occlusion tests at most 128 boxes. An imported map has thousands, mostly small: give it the largest ones above
 * the floor (walls, containers, crate stacks). */
export function acousticSolids(arena: Arena): Solid[] {
  const solids = arena.solids, n = solids.length;
  if (n > 128) {
    const cached = acousticCache.get(solids);
    if (cached && cached.count === n) return cached.boxes;
  }
  const blocking = solids.filter(blocksMovement);
  const boxes = blocking.length <= 128 ? blocking
    : blocking.filter(solid => solid.center.y + solid.size.y / 2 > .05 && blocksShots(solid))
      .sort((a, b) => b.size.x * b.size.y * b.size.z - a.size.x * a.size.y * a.size.z).slice(0, 128);
  if (n > 128) acousticCache.set(solids, {count: n, boxes});
  return boxes;
}

export function materialForSurface(arena: Arena, surfaceId: number): SurfaceMaterial | undefined {
  const solid = arena.solids[surfaceId];
  return solid ? surfaceMaterial(solid) : undefined;
}

// Use targets remain in the closed doorway footprint, so an open door can close.
// Call useEnvironmentPiece afterwards for reach, occlusion and occupant checks.
export function traceEnvironmentUse(origin: Vec, direction: Vec, arena: Arena, state?: EnvironmentState, maxDistance = 1.8): SolidTrace {
  let closest: SolidTrace = {distance: Infinity, exitDistance: Infinity, surfaceId: -1, thickness: 0};
  arena.solids.forEach((authored, index) => {
    if (authored.interaction?.kind !== 'door' || resolveEnvironmentSolid(authored, index, state).active === false) return;
    const interval = raySolidInterval(origin, direction, authored, Math.min(maxDistance, authored.interaction.useRadius));
    if (interval && interval.entryDistance < closest.distance) closest = traceFromInterval(origin, direction, authored, index, interval);
  });
  return closest;
}

export const pointOnRay = (origin: Vec, direction: Vec, distance: number): Vec => ({
  x: origin.x + direction.x * distance, y: origin.y + direction.y * distance, z: origin.z + direction.z * distance,
});
