import {UNIT, type Vec} from '../actor-physics';
import {equipmentStats, type Equipment} from '../equipment';
import {forEachShotRaySolid, pointOnRay, traceActor} from './geometry';
import type {Hitgroup} from './types';
import nativeSurfaces from './native-surface-fixture.json';
import {traceHitboxes, type HitCapsule} from './hitboxes';
import {armorDamage, truncate} from './damage';
import {shotMeshFor, shotHits, type ShotSurfaceHit} from './shot-mesh';

export type PenetrationMaterial = 'concrete' | 'metal' | 'wood' | 'plastic' | 'glass' | 'grate' | 'water' | 'flesh';
export type PenetrationSolid = {
  center: Vec; size: Vec; id?: string; kind?: string; material?: string;
  active?: boolean; health?: number; shotBlocking?: boolean; penetrable?: boolean;
  penetrationModifier?: number; damageLoss?: number; maxPenetrationThickness?: number;
  shape?: {kind: 'ramp'; axis: 'x' | 'z'; highSide: -1 | 1};
};
export type PenetrationActor = {
  hitboxes?: readonly HitCapsule[];
  id: number; side: string; position: Vec; feet: number; alive: boolean;
  duckAmount?: number; crouched?: boolean; armor?: number; helmet?: boolean;
};
export type PenetrationStats = {
  damage: number; penetration?: number; rangeModifier: number;
  armorRatio: number; headshotMultiplier: number; range?: number;
};
export type BulletRayRequest = {
  origin: Vec; direction: Vec; range: number; equipment?: Equipment; stats?: PenetrationStats;
  arena: {solids: readonly PenetrationSolid[]; workshop?: {name: string}}; actors: readonly PenetrationActor[];
  shooterId?: number; shooterSide?: string; maxPenetrations?: number;
  // Trainer policy: never damage teammates. Zero makes friendly flesh opaque.
  friendlyFleshPenetration?: number;
  // Range scoring supplies actual mesh entry/exit distances instead of the
  // Duel's analytic hit zones. An empty array intentionally means no hits.
  physicalActorIntervals?: readonly {actorId: number; entry: number; exit: number; group: Hitgroup}[];
};
export type SurfaceContact = {
  kind: 'surface'; phase: 'entry' | 'exit'; surfaceId: number; environmentId?: string;
  material: PenetrationMaterial; point: Vec; distance: number; normal: Vec;
  thickness: number; residualDamage: number; penetrations: number;
};
export type PenetratingActorHit = {
  kind: 'actor'; actorId: number; group: Hitgroup; point: Vec; distance: number;
  exitPoint: Vec; exitDistance: number; thickness: number; friendly: boolean;
  residualDamage: number; healthDamage: number; armorDamage: number; penetrations: number;
};
export type FleshExit = {kind: 'flesh-exit'; actorId: number; point: Vec; distance: number; residualDamage: number; penetrations: number};
export type BulletRayResult = {
  contacts: (SurfaceContact | PenetratingActorHit | FleshExit)[];
  surfaces: SurfaceContact[]; hits: PenetratingActorHit[];
  direction: Vec; endPoint: Vec; distance: number; residualDamage: number; penetrations: number;
  stopped: 'range' | 'surface' | 'flesh' | 'damage' | 'penetration-limit';
};

// Base modifiers extracted from installed scripts/surfaceproperties_game.txt.
// Same-material and thin-glass branches below were inspected in client 2000924.
export const penetrationMaterials: Readonly<Record<PenetrationMaterial, {modifier: number; damageLoss: number}>> = {
  concrete: {modifier: nativeSurfaces.materials.concrete.distanceModifier, damageLoss: .16},
  metal: {modifier: nativeSurfaces.materials.metal.distanceModifier, damageLoss: .16},
  wood: {modifier: nativeSurfaces.materials.wood.distanceModifier, damageLoss: .16},
  plastic: {modifier: nativeSurfaces.materials.plastic.distanceModifier, damageLoss: .16},
  glass: {modifier: nativeSurfaces.materials.glass.distanceModifier, damageLoss: .16},
  grate: {modifier: nativeSurfaces.materials.grate.distanceModifier, damageLoss: .16},
  water: {modifier: nativeSurfaces.materials.water.distanceModifier, damageLoss: .16},
  flesh: {modifier: nativeSurfaces.materials.flesh.distanceModifier, damageLoss: .16},
};
const f = Math.fround;
function effectiveMaterial(material: PenetrationMaterial, thickness: number) {
  if ((material === 'glass' || material === 'grate') && f(thickness / UNIT) < 6) return {modifier: 3, damageLoss: .05};
  if (material === 'wood') return {modifier: 3, damageLoss: .16};
  if (material === 'plastic') return {modifier: 2, damageLoss: .16};
  return penetrationMaterials[material];
}
const EPS = 1e-9;
const axes = ['x', 'y', 'z'] as const;
const zero = (): Vec => ({x: 0, y: 0, z: 0});
const dot = (a: Vec, b: Vec) => a.x * b.x + a.y * b.y + a.z * b.z;
const finiteVec = (v: Vec) => axes.every(axis => Number.isFinite(v[axis]));
const materialOf = (s: PenetrationSolid): PenetrationMaterial =>
  s.material && Object.prototype.hasOwnProperty.call(penetrationMaterials, s.material)
    ? s.material as PenetrationMaterial : s.kind === 'crate' ? 'wood' : s.kind === 'cargo' ? 'metal' : 'concrete';

type Interval = {entry: number; exit: number; entryNormal: Vec; exitNormal: Vec};

// Clip against convex half-spaces, retaining physical exits even beyond range.
export function raySolidInterval(origin: Vec, direction: Vec, solid: PenetrationSolid): Interval | undefined {
  if (!finiteVec(solid.center) || !finiteVec(solid.size) || axes.some(a => solid.size[a] <= 0)) return;
  let entry = 0, exit = Infinity, entryNormal = zero(), exitNormal = zero();
  const clip = (normal: Vec, bound: number) => {
    const slope = dot(normal, direction), offset = bound - dot(normal, origin);
    if (Math.abs(slope) < EPS) return offset >= -EPS;
    const distance = offset / slope;
    if (slope < 0 && distance > entry) {entry = distance; entryNormal = normal;}
    if (slope > 0 && distance < exit) {exit = distance; exitNormal = normal;}
    return exit > entry + EPS;
  };
  for (const axis of axes) {
    if (!clip({...zero(), [axis]: 1}, solid.center[axis] + solid.size[axis] / 2) ||
      !clip({...zero(), [axis]: -1}, -solid.center[axis] + solid.size[axis] / 2)) return;
  }
  if (solid.shape?.kind === 'ramp') {
    const {axis, highSide} = solid.shape, slope = highSide * solid.size.y / solid.size[axis];
    const normal = {...zero(), y: 1, [axis]: -slope};
    if (!clip(normal, solid.center.y - slope * solid.center[axis])) return;
    const length = Math.hypot(entryNormal.x, entryNormal.y, entryNormal.z);
    if (length) entryNormal = {x: entryNormal.x / length, y: entryNormal.y / length, z: entryNormal.z / length};
    const exitLength = Math.hypot(exitNormal.x, exitNormal.y, exitNormal.z);
    if (exitLength) exitNormal = {x: exitNormal.x / exitLength, y: exitNormal.y / exitLength, z: exitNormal.z / exitLength};
  }
  return exit > entry + EPS ? {entry, exit, entryNormal, exitNormal} : undefined;
}

function actorInterval(origin: Vec, direction: Vec, actor: PenetrationActor, range: number) {
  if (actor.hitboxes !== undefined) {
    const hit = traceHitboxes(origin, direction, actor.hitboxes, range);
    return hit.group ? {entry: hit.distance, exit: hit.exitDistance, group: hit.group} : undefined;
  }
  const feet = {...actor.position, y: actor.feet}, duck = actor.duckAmount ?? Number(actor.crouched ?? false);
  const hit = traceActor(origin, direction, feet, duck, range);
  if (!hit.group || !Number.isFinite(hit.distance)) return;
  // Existing analytic hit zones, not render bones. Reverse from beyond all zones
  // to obtain the flesh chord; gaps between zones belong to the same actor.
  const end = Math.max(hit.distance + 3, dot({x: feet.x - origin.x, y: feet.y + 1 - origin.y, z: feet.z - origin.z}, direction) + 3);
  const reverse = {x: -direction.x, y: -direction.y, z: -direction.z};
  const back = traceActor(pointOnRay(origin, direction, end), reverse, feet, duck, end - hit.distance + EPS);
  if (!Number.isFinite(back.distance)) return;
  return {entry: hit.distance, exit: Math.max(hit.distance, end - back.distance), group: hit.group};
}

// Same hitgroup and armor arithmetic as resolveDamage, truncated to whole points per hit like the game.
function actorDamage(raw: number, stats: PenetrationStats, group: Hitgroup, actor: PenetrationActor) {
  const multiplier = group === 'head' ? stats.headshotMultiplier : group === 'stomach' ? 1.25 : group === 'leg' ? .75 : 1;
  const damage = raw * multiplier, armor = Math.max(0, actor.armor ?? 0);
  if (!armor || group === 'leg' || (group === 'head' && !actor.helmet)) return {healthDamage: truncate(damage), armorDamage: 0};
  return armorDamage(damage, armor, stats.armorRatio);
}

export function penetrationLoss(damage: number, thickness: number, power: number, modifier: number, damageLoss: number) {
  if (![damage, thickness, power, modifier, damageLoss].every(Number.isFinite) || thickness < 0 || power <= 0 || modifier <= 0) return Infinity;
  const inverse = f(1 / f(modifier)), units = f(thickness / UNIT);
  const powerTerm = f(f(3 / f(power)) * f(1.25));
  const base = f(f(powerTerm * f(inverse * 3)) + f(f(damageLoss) * f(damage)));
  const loss = f(f(f(f(units * units) * inverse) / 24) + base);
  return Number.isNaN(loss) ? Infinity : Math.max(0, loss);
}

export type SurfaceDamageOptions = {penetrable?: boolean; penetrationModifier?: number; damageLoss?: number; maxPenetrationThickness?: number};
export function damageThroughSurface(remainingDamage: number, weapon: Equipment | PenetrationStats,
  entryExit: {entry: Vec; exit: Vec}, material: PenetrationMaterial, options: SurfaceDamageOptions = {}) {
  const stats: PenetrationStats = typeof weapon === 'string' ? equipmentStats(weapon) : weapon;
  const thickness = Math.hypot(entryExit.exit.x - entryExit.entry.x, entryExit.exit.y - entryExit.entry.y, entryExit.exit.z - entryExit.entry.z);
  const properties = effectiveMaterial(material, thickness);
  const loss = options.penetrable === false || thickness > (options.maxPenetrationThickness ?? Infinity) ? Infinity :
    penetrationLoss(remainingDamage, thickness, stats.penetration ?? 0,
      options.penetrationModifier ?? properties.modifier, options.damageLoss ?? properties.damageLoss);
  const penetrated = Number.isFinite(remainingDamage) && remainingDamage - loss >= 1;
  return {thickness, penetrated, residualDamage: penetrated ? remainingDamage - loss : 0,
    lostDamage: penetrated ? loss : Math.max(0, remainingDamage)};
}

type ClippableCrossing = Interval & {solid: PenetrationSolid};
const JOIN = 1e-6, SURFACE_PAD = .005;

function clipRun<T extends ClippableCrossing>(sorted: readonly T[], start: number, end: number, entry: number, exit: number,
  hits: readonly ShotSurfaceHit[], out: T[]) {
  if (!hits.length) return;
  const first = sorted[start];
  const owner = (at: number) => {
    for (let k = start; k < end; k++) {
      const c = sorted[k];
      if (c.entry <= at + SURFACE_PAD && c.exit >= at - SURFACE_PAD) return c;
    }
    return first;
  };
  let depth = 0, open: {distance: number; normal: Vec} | undefined;
  // A ray that begins inside this run starts in solid: its first stretch opens at the run's entry.
  if (!hits[0].entering && entry < SURFACE_PAD) {open = {distance: Math.max(0, entry), normal: first.entryNormal}; depth = 1;}
  for (let h = 0; h < hits.length; h++) {
    const hit = hits[h];
    if (hit.entering || !open) {
      // A one-sided surface seen from behind is still a surface where the bullet strikes.
      if (!open) open = hit.entering ? hit : {distance: hit.distance, normal: {x: -hit.normal.x, y: -hit.normal.y, z: -hit.normal.z}};
      depth++;
    } else {
      depth = Math.max(0, depth - 1);
      if (depth === 0) {
        out.push({...owner(open.distance), entry: Math.max(0, open.distance), entryNormal: open.normal, exit: hit.distance, exitNormal: hit.normal});
        open = undefined;
      }
    }
  }
  if (open) out.push({...owner(open.distance), entry: Math.max(0, open.distance), entryNormal: open.normal,
    exit: Math.max(exit, open.distance + 1e-4), exitNormal: sorted[end - 1].exitNormal});
}

/**
 * Imported maps: touching voxel boxes along the ray form one run, and the native physics surfaces inside it decide
 * where solid really is (CS2 traces bullets against physics). The outward-wound surfaces are walked in order: a stretch
 * from entering to leaving is one crossing, so a wall built from several boxes is one thickness and two thin walls
 * whose voxels touch keep the air between them. A run without a physics surface is voxel overhang past a corner, not a
 * wall, and is dropped. A stretch that never leaves (open or single-sided geometry) ends at the boxes' far side.
 */
export function clipToShotMesh<T extends ClippableCrossing>(crossings: readonly T[],
  surfaces: (from: number, to: number) => readonly ShotSurfaceHit[]): T[] {
  const sorted = [...crossings].sort((a, b) => a.entry - b.entry), out: T[] = [];
  for (let i = 0; i < sorted.length;) {
    const entry = sorted[i].entry;
    let exit = sorted[i].exit, j = i + 1;
    while (j < sorted.length && sorted[j].entry <= exit + JOIN) {exit = Math.max(exit, sorted[j].exit); j++;}
    const hits = surfaces(Math.max(0, entry - SURFACE_PAD), exit + SURFACE_PAD);
    clipRun(sorted, i, j, entry, exit, hits, out);
    i = j;
  }
  return out;
}

export function resolveBulletRay(request: BulletRayRequest): BulletRayResult {
  const {origin, arena, actors} = request;
  const length = Math.hypot(request.direction.x, request.direction.y, request.direction.z);
  if (!finiteVec(origin) || !finiteVec(request.direction) || !Number.isFinite(length) || length < EPS || !Number.isFinite(request.range) || request.range < 0) {
    throw new RangeError('Bullet ray requires finite origin/direction and non-negative metre range');
  }
  const direction = {x: request.direction.x / length, y: request.direction.y / length, z: request.direction.z / length};
  const stats = request.stats ?? (request.equipment ? equipmentStats(request.equipment) : undefined);
  if (!stats || !Number.isFinite(stats.damage) || stats.damage < 0 ||
    !Number.isFinite(stats.rangeModifier) || stats.rangeModifier <= 0 || stats.rangeModifier > 1 ||
    !Number.isFinite(stats.armorRatio) || !Number.isFinite(stats.headshotMultiplier)) {
    throw new RangeError('Bullet ray requires valid native damage stats or equipment');
  }
  const range = Math.min(request.range, stats.range === undefined ? Infinity : stats.range * UNIT);
  if (!Number.isFinite(range) || range < 0 || !Number.isFinite(request.maxPenetrations ?? 4)) throw new RangeError('Invalid bullet range or penetration budget');
  const maxPenetrations = Math.max(0, Math.floor(request.maxPenetrations ?? 4));
  const power = Math.max(0, (stats as PenetrationStats).penetration ?? 0);
  type SolidCrossing = Interval & {kind: 'surface'; solid: PenetrationSolid; surfaceId: number};
  type ActorCrossing = {kind: 'actor'; actor: PenetrationActor; entry: number; exit: number; group: Hitgroup};
  type Crossing = SolidCrossing | ActorCrossing;
  type Boundary = {crossing: Crossing; exit: boolean; distance: number};
  const compareBoundary = (a: Boundary, b: Boundary) =>
    a.distance - b.distance || Number(b.exit) - Number(a.exit) ||
      (a.crossing.kind === 'surface' ? -1 : 1) - (b.crossing.kind === 'surface' ? -1 : 1);
  const solidCrossings: SolidCrossing[] = [];
  const mesh = shotMeshFor(arena.workshop?.name);
  const boundaries: Boundary[] = [];
  for (const actor of actors) {
    if (!actor.alive || actor.id === request.shooterId) continue;
    const interval = request.physicalActorIntervals === undefined ? actorInterval(origin, direction, actor, range)
      : request.physicalActorIntervals.find(interval=>interval.actorId===actor.id);
    if (interval) {
      if(!Number.isFinite(interval.entry)||!Number.isFinite(interval.exit)||interval.entry<0||interval.exit<interval.entry)
        throw new RangeError('Physical actor intervals require ordered finite metre distances');
      if (interval.entry <= range) {
        const crossing: ActorCrossing = {...interval, kind: 'actor', actor};
        boundaries.push({crossing, exit: false, distance: crossing.entry});
        if (crossing.exit <= range) boundaries.push({crossing, exit: true, distance: crossing.exit});
      }
    }
  }
  if (boundaries.length > 1) boundaries.sort(compareBoundary);
  let head = 0, consumed = 0, dirty = false;
  const clippedScratch: SolidCrossing[] = [];
  const insertBoundary = (item: Boundary) => {
    let pos = boundaries.length;
    while (pos > head && compareBoundary(boundaries[pos - 1], item) > 0) pos--;
    boundaries.splice(pos, 0, item);
  };
  const contacts: BulletRayResult['contacts'] = [], surfaces: SurfaceContact[] = [], hits: PenetratingActorHit[] = [];
  let damage = stats.damage, distance = 0, penetrations = 0, stopped: BulletRayResult['stopped'] = 'range';
  const travel = (to: number) => {
    damage *= Math.pow(stats.rangeModifier, Math.max(0, to - distance) / (500 * UNIT));
    distance = to;
  };
  const stepBoundary = (boundary: Boundary): boolean => {
    travel(boundary.distance);
    if (damage < 1) {stopped = 'damage'; return false;}
    const crossing = boundary.crossing, thickness = crossing.exit - crossing.entry;
    if (crossing.kind === 'surface') {
      const material = materialOf(crossing.solid);
      const contact: SurfaceContact = {kind: 'surface', phase: boundary.exit ? 'exit' : 'entry',
        surfaceId: crossing.surfaceId, environmentId: crossing.solid.id, material,
        point: pointOnRay(origin, direction, distance), distance,
        normal: {...(boundary.exit ? crossing.exitNormal : crossing.entryNormal)}, thickness, residualDamage: damage, penetrations};
      surfaces.push(contact); contacts.push(contact);
      if (boundary.exit) return true;
      if (penetrations >= maxPenetrations) {stopped = 'penetration-limit'; return false;}
      const properties = effectiveMaterial(material, thickness);
      if (distance > 3000 * UNIT || crossing.solid.penetrable === false ||
        thickness > (crossing.solid.maxPenetrationThickness ?? Infinity)) {stopped = 'surface'; return false;}
      const loss = penetrationLoss(damage, thickness, power, crossing.solid.penetrationModifier ?? properties.modifier,
        crossing.solid.damageLoss ?? properties.damageLoss);
      if (loss >= damage) {stopped = 'surface'; return false;}
      damage -= loss;
      if (damage < 1) {stopped = 'damage'; return false;}
      penetrations++;
    } else {
      if (boundary.exit) {
        contacts.push({kind: 'flesh-exit', actorId: crossing.actor.id,
          point: pointOnRay(origin, direction, distance), distance, residualDamage: damage, penetrations});
        return true;
      }
      const side = request.shooterSide ?? actors.find(a => a.id === request.shooterId)?.side;
      const friendly = side !== undefined && crossing.actor.side === side;
      const hit: PenetratingActorHit = {kind: 'actor', actorId: crossing.actor.id, group: crossing.group,
        point: pointOnRay(origin, direction, distance), distance, exitDistance: crossing.exit,
        exitPoint: pointOnRay(origin, direction, crossing.exit), thickness, friendly, residualDamage: damage, penetrations,
        ...(friendly ? {healthDamage: 0, armorDamage: 0} : actorDamage(damage, stats, crossing.group, crossing.actor))};
      hits.push(hit); contacts.push(hit);
      if (penetrations >= maxPenetrations) {stopped = 'penetration-limit'; return false;}
      const modifier = friendly ? request.friendlyFleshPenetration ?? penetrationMaterials.flesh.modifier : penetrationMaterials.flesh.modifier;
      const loss = penetrationLoss(damage, thickness, power, modifier, penetrationMaterials.flesh.damageLoss);
      if (distance > 3000 * UNIT || loss >= damage) {stopped = 'flesh'; return false;}
      damage -= loss;
      if (damage < 1) {stopped = 'damage'; return false;}
      penetrations++;
    }
    return true;
  };
  const sortUnconsumed = () => {
    if (!dirty || solidCrossings.length - consumed <= 1) {dirty = false; return;}
    // Insertion sort on the small unconsumed tail (typically 1-8 boxes per DDA step).
    for (let i = consumed + 1; i < solidCrossings.length; i++) {
      const item = solidCrossings[i];
      let k = i;
      while (k > consumed && solidCrossings[k - 1].entry > item.entry) {solidCrossings[k] = solidCrossings[k - 1]; k--;}
      solidCrossings[k] = item;
    }
    dirty = false;
  };
  const drainTo = (horizon: number, finalizeAll: boolean): boolean => {
    if (mesh) {
      if (consumed < solidCrossings.length) {
        sortUnconsumed();
        while (consumed < solidCrossings.length) {
          const entry = solidCrossings[consumed].entry;
          let exit = solidCrossings[consumed].exit, j = consumed + 1;
          while (j < solidCrossings.length && solidCrossings[j].entry <= exit + JOIN) {exit = Math.max(exit, solidCrossings[j].exit); j++;}
          // Wait for later DDA columns if an unvisited solid (entry >= horizon) could still extend this run.
          if (!finalizeAll && exit + JOIN >= horizon) break;
          const runHits = shotHits(mesh, origin, direction, Math.max(0, entry - SURFACE_PAD), exit + SURFACE_PAD);
          if (runHits.length) {
            clippedScratch.length = 0;
            clipRun(solidCrossings, consumed, j, entry, exit, runHits, clippedScratch);
            for (let k = 0; k < clippedScratch.length; k++) {
              const crossing = clippedScratch[k];
              if (crossing.entry <= range) insertBoundary({crossing, exit: false, distance: crossing.entry});
              if (crossing.exit <= range) insertBoundary({crossing, exit: true, distance: crossing.exit});
            }
          }
          consumed = j;
        }
      }
      const nextUnfinalized = consumed < solidCrossings.length ? Math.min(solidCrossings[consumed].entry, horizon) : horizon;
      const safeLimit = finalizeAll ? Infinity : nextUnfinalized - SURFACE_PAD;
      while (head < boundaries.length && boundaries[head].distance < safeLimit) {
        if (!stepBoundary(boundaries[head++])) return false;
      }
    } else {
      if (consumed < solidCrossings.length) {
        for (let i = consumed; i < solidCrossings.length; i++) {
          const crossing = solidCrossings[i];
          if (crossing.entry <= range) insertBoundary({crossing, exit: false, distance: crossing.entry});
          if (crossing.exit <= range) insertBoundary({crossing, exit: true, distance: crossing.exit});
        }
        consumed = solidCrossings.length;
      }
      const safeLimit = finalizeAll ? Infinity : horizon;
      while (head < boundaries.length && boundaries[head].distance < safeLimit) {
        if (!stepBoundary(boundaries[head++])) return false;
      }
    }
    return true;
  };
  forEachShotRaySolid(origin, direction, arena.solids, range, (solid, surfaceId) => {
    const interval = raySolidInterval(origin, direction, solid);
    if (interval && interval.entry <= range) {
      solidCrossings.push({...interval, kind: 'surface', solid, surfaceId});
      dirty = true;
    }
  }, entered => {
    if (consumed >= solidCrossings.length && head >= boundaries.length) return true;
    return drainTo(entered, false);
  });
  if (stopped === 'range') drainTo(Infinity, true);
  if (stopped === 'range') travel(range);
  return {contacts, surfaces, hits, direction, endPoint: pointOnRay(origin, direction, distance),
    distance, residualDamage: damage, penetrations, stopped};
}

export const resolvePenetratingRay = resolveBulletRay;
