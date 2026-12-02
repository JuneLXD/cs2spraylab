import type {Vec, ResolveVertical} from './actor-physics';
import {CONTACT_EPSILON as EPS, TERRAIN_RULES as RULES, add, subtract, scale, dot, collidable,
  hullPlanes, surfaceHeight, normalize, rampSurface, type TerrainSolid, type TerrainWorld} from './terrain';

export type HullContact = {normal: Vec; solid?: TerrainSolid};
export type HullSweep = {position: Vec; fraction: number; contact?: HullContact; startSolid: boolean};
export type TerrainMove = {position: Vec; contacts: HullContact[]; grounded: boolean; ceiling: boolean; stepped: boolean;
  support?: TerrainSolid; fraction: number};

const NX_POS: Vec = {x: 1, y: 0, z: 0}, NX_NEG: Vec = {x: -1, y: 0, z: 0};
const NZ_POS: Vec = {x: 0, y: 0, z: 1}, NZ_NEG: Vec = {x: 0, y: 0, z: -1};
const NY_NEG: Vec = {x: 0, y: -1, z: 0}, NY_POS: Vec = {x: 0, y: 1, z: 0};

export function fitsHull(position: Vec, feet: number, height: number, boxes: readonly TerrainSolid[]) {
  const px = position.x, py = feet, pz = position.z, r = RULES.hullRadius;
  for (let i = 0; i < boxes.length; i++) {
    const box = boxes[i];
    if (!collidable(box)) continue;
    const {center: c, size: s} = box;
    const hsx = s.x / 2, hsz = s.z / 2, hsy = s.y / 2;
    if (px < c.x - hsx - r - EPS || px > c.x + hsx + r + EPS ||
      pz < c.z - hsz - r - EPS || pz > c.z + hsz + r + EPS ||
      py < c.y - hsy - height - EPS || py > c.y + hsy + EPS) continue;
    if (box.traversal?.kind !== 'ramp') {
      if (px < c.x + hsx + r - EPS && -px < -c.x + hsx + r - EPS &&
        pz < c.z + hsz + r - EPS && -pz < -c.z + hsz + r - EPS &&
        -py < -c.y + hsy + height - EPS && py < c.y + hsy - EPS) return false;
      continue;
    }
    const p = {x: px, y: py, z: pz};
    if (hullPlanes(box, height).every(plane => dot(p, plane.normal) < plane.distance - EPS)) return false;
  }
  return true;
}

// Continuous swept Minkowski hull; tangent motion is not a collision.
export function sweepHull(from: Vec, to: Vec, height: number, boxes: readonly TerrainSolid[]): HullSweep {
  let fraction = 1, contact: HullContact | undefined, startSolid = false;
  const r = RULES.hullRadius;
  const fx = from.x, fy = from.y, fz = from.z;
  const tx = to.x, ty = to.y, tz = to.z;
  const maxX = fx > tx ? fx : tx, minX = fx < tx ? fx : tx;
  const maxY = fy > ty ? fy : ty, minY = fy < ty ? fy : ty;
  const maxZ = fz > tz ? fz : tz, minZ = fz < tz ? fz : tz;
  for (let i = 0; i < boxes.length; i++) {
    const solid = boxes[i];
    if (!collidable(solid)) continue;
    const {center: c, size: s} = solid;
    const hsx = s.x / 2, hsz = s.z / 2, hsy = s.y / 2;
    if (maxX < c.x - hsx - r - EPS || minX > c.x + hsx + r + EPS ||
      maxZ < c.z - hsz - r - EPS || minZ > c.z + hsz + r + EPS ||
      maxY < c.y - hsy - height - EPS || minY > c.y + hsy + EPS) continue;
    let enter = 0, exit = 1, normal: Vec | undefined, miss = false;
    let strictlyInside = true;
    if (solid.traversal?.kind !== 'ramp') {
      // Exact same 6-plane order and IEEE-754 evaluation order as hullPlanes(solid, height) without allocations.
      for (let p = 0; p < 6; p++) {
        let a: number, b: number, n: Vec;
        if (p === 0) {const d = c.x + hsx + r; a = fx - d; b = tx - d; n = NX_POS;}
        else if (p === 1) {const d = -c.x + hsx + r; a = -fx - d; b = -tx - d; n = NX_NEG;}
        else if (p === 2) {const d = c.z + hsz + r; a = fz - d; b = tz - d; n = NZ_POS;}
        else if (p === 3) {const d = -c.z + hsz + r; a = -fz - d; b = -tz - d; n = NZ_NEG;}
        else if (p === 4) {const d = -c.y + hsy + height; a = -fy - d; b = -ty - d; n = NY_NEG;}
        else {const d = c.y + hsy; a = fy - d; b = ty - d; n = NY_POS;}
        strictlyInside &&= a < -EPS;
        if (a >= -EPS && b >= -EPS) {miss = true; break;}
        if (a < -EPS && b < -EPS) continue;
        const time = a / (a - b);
        if (a > b && Math.max(0, time) >= enter) {enter = Math.max(0, time); normal = n;}
        else if (a < b) exit = Math.min(exit, time);
        if (enter > exit + EPS) {miss = true; break;}
      }
    } else {
      for (const plane of hullPlanes(solid, height)) {
        const a = dot(from, plane.normal) - plane.distance, b = dot(to, plane.normal) - plane.distance;
        strictlyInside &&= a < -EPS;
        if (a >= -EPS && b >= -EPS) {miss = true; break;}
        if (a < -EPS && b < -EPS) continue;
        const time = a / (a - b);
        if (a > b && Math.max(0, time) >= enter) {enter = Math.max(0, time); normal = plane.normal;}
        else if (a < b) exit = Math.min(exit, time);
        if (enter > exit + EPS) {miss = true; break;}
      }
    }
    if (miss) continue;
    if (strictlyInside) {startSolid = true; fraction = 0; contact = {normal: {x: 0, y: 0, z: 0}, solid};}
    else if (normal && enter <= fraction && enter <= exit + EPS) {fraction = Math.max(0, enter); contact = {normal, solid};}
  }
  return {position: {x: fx + (tx - fx) * fraction, y: fy + (ty - fy) * fraction, z: fz + (tz - fz) * fraction}, fraction, contact, startSolid};
}

export function clipContactVelocity(velocity: Vec, normal: Vec): Vec {
  const into = dot(velocity, normal);
  return into < 0 ? subtract(velocity, scale(normal, into)) : {...velocity};
}

export function slideHull(from: Vec, to: Vec, height: number, boxes: readonly TerrainSolid[]) {
  let position = {...from}, remaining = subtract(to, from);
  const contacts: HullContact[] = [];
  let fraction = 1;
  for (let bump = 0; bump < 4 && Math.hypot(remaining.x, remaining.y, remaining.z) > EPS; bump++) {
    const trace = sweepHull(position, add(position, remaining), height, boxes);
    position = trace.position;
    if (!trace.contact) break;
    if (!contacts.length) fraction = trace.fraction;
    contacts.push(trace.contact);
    if (trace.startSolid) break;
    remaining = scale(remaining, 1 - trace.fraction);
    for (const contact of contacts) remaining = clipContactVelocity(remaining, contact.normal);
    if (contacts.some(contact => dot(remaining, contact.normal) < -EPS)) break;
  }
  return {position, contacts, fraction};
}

export function verticalContact(position: Vec, from: number, to: number, height: number,
  boxes: readonly TerrainSolid[], floor: number | null = 0): ReturnType<ResolveVertical> {
  let feet = floor === null ? to : Math.max(floor, to), grounded = floor !== null && to <= floor, ceiling = false;
  let normal: Vec | undefined, support: TerrainSolid | undefined;
  const px = position.x, pz = position.z, r = RULES.hullRadius;
  for (let i = 0; i < boxes.length; i++) {
    const box = boxes[i];
    if (!collidable(box)) continue;
    const {center: c, size: s} = box;
    if (Math.abs(px - c.x) >= s.x / 2 + r - EPS || Math.abs(pz - c.z) >= s.z / 2 + r - EPS) continue;
    const isRamp = box.traversal?.kind === 'ramp';
    const top = isRamp ? surfaceHeight(box, px, pz) : c.y + s.y / 2;
    const bottom = c.y - s.y / 2;
    if (to <= from && from >= top - EPS && to <= top + EPS && top >= feet) {
      if (isRamp) {
        const {slopeX, slopeZ} = rampSurface(box);
        normal = normalize({x: -slopeX, y: 1, z: -slopeZ});
      } else {
        normal = NY_POS;
      }
      feet = top; grounded = normal.y >= RULES.standableNormal; support = grounded ? box : undefined;
    } else if (to > from && from + height <= bottom + EPS && to + height >= bottom && bottom - height < feet) {
      feet = bottom - height; ceiling = true; grounded = false; normal = NY_NEG;
    }
  }
  return {feet, grounded, ceiling, normal, support};
}

export function fitsTerrain(position: Vec, feet: number, height: number, world: TerrainWorld) {
  const b = world.bounds, r = RULES.hullRadius;
  return (world.floor === null || feet >= (world.floor ?? 0) - EPS) &&
    (!b || position.x >= b.minX + r - EPS && position.x <= b.maxX - r + EPS &&
      position.z >= b.minZ + r - EPS && position.z <= b.maxZ - r + EPS) && fitsHull(position, feet, height, world.solids);
}

export function terrainColliders(world: TerrainWorld): readonly TerrainSolid[] {
  const b = world.bounds;
  if (!b) return world.solids;
  const h = RULES.maxVelocity * 100, w = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) + 2;
  return [...world.solids,
    {center: {x: b.minX - .5, y: 0, z: (b.minZ + b.maxZ) / 2}, size: {x: 1, y: h, z: w}},
    {center: {x: b.maxX + .5, y: 0, z: (b.minZ + b.maxZ) / 2}, size: {x: 1, y: h, z: w}},
    {center: {x: (b.minX + b.maxX) / 2, y: 0, z: b.minZ - .5}, size: {x: w, y: h, z: 1}},
    {center: {x: (b.minX + b.maxX) / 2, y: 0, z: b.maxZ + .5}, size: {x: w, y: h, z: 1}}];
}

export function moveOnTerrain(from: Vec, to: Vec, height: number, world: TerrainWorld, supported = false): TerrainMove {
  const b = world.bounds;
  // Skip copying world.solids and constructing boundary walls when the full sweep stays well inside bounds.
  const margin = RULES.hullRadius + Math.hypot(to.x - from.x, to.z - from.z) + .05;
  const insideBounds = !b || (from.x > b.minX + margin && from.x < b.maxX - margin &&
    to.x > b.minX + margin && to.x < b.maxX - margin &&
    from.z > b.minZ + margin && from.z < b.maxZ - margin &&
    to.z > b.minZ + margin && to.z < b.maxZ - margin);
  const boxes = insideBounds ? world.solids : terrainColliders(world), floor = world.floor === undefined ? 0 : world.floor;
  let moved = slideHull(from, to, height, boxes), stepped = false;
  const distance = (p: Vec) => (p.x - from.x) ** 2 + (p.z - from.z) ** 2;
  // Compare ordinary sliding with up/forward/down. Actors are never stairs.
  if (supported && to.y <= from.y + EPS && moved.contacts.some(c => c.normal.y >= 0)) {
    const up = sweepHull(from, {...from, y: from.y + RULES.stepHeight}, height, boxes);
    const across = slideHull(up.position, {x: to.x, y: up.position.y, z: to.z}, height, boxes);
    const down = verticalContact(across.position, up.position.y, to.y - RULES.stepHeight, height, boxes, floor);
    const landing = {...across.position, y: down.feet};
    if (down.grounded && down.support?.traversal?.kind !== 'actor' && distance(landing) > distance(moved.position) + EPS &&
      fitsTerrain(landing, landing.y, height, world)) {
      moved = {...across, position: landing, contacts: [...across.contacts, {normal: down.normal ?? {x: 0, y: 1, z: 0}, solid: down.support}]};
      stepped = true;
    }
  }
  const down = verticalContact(moved.position, moved.position.y,
    moved.position.y - (supported && to.y <= from.y + EPS ? RULES.stepHeight : EPS), height, boxes, floor);
  const snapped = down.grounded && (supported || moved.position.y - down.feet <= EPS) &&
    (down.support?.traversal?.kind !== 'actor' || moved.position.y - down.feet <= EPS);
  if (floor !== null && moved.position.y < floor) moved.position.y = floor;
  if (snapped) moved.position.y = down.feet;
  const ground = moved.contacts.find(c => c.normal.y >= RULES.standableNormal);
  const grounded = snapped || !!ground || (floor !== null && moved.position.y <= floor + EPS);
  return {...moved, grounded, ceiling: moved.contacts.some(c => c.normal.y < -.5), stepped,
    support: snapped ? down.support : ground?.solid};
}
