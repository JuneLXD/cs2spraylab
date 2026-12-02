import {UNIT, type Vec} from '../actor-physics';
import type {Arena, Solid} from './geometry';
import {blocksMovement, environmentSolids, type EnvironmentState} from './environment';

const CELL = .7;
const RADIUS = .49;
type RouteTree = {parent: Int32Array; rank: Int32Array; queue: Int32Array; head: number; tail: number};
const masks = new WeakMap<readonly Solid[], {state?: EnvironmentState; count: number; minX: number; maxX: number; minZ: number; maxZ: number;
  nx: number; nz: number; blocked: Uint8Array; trees: Map<string, RouteTree>}>();

// Imported maps have thousands of collision boxes: keep the ground obstacles and a
// coarse CSR bucket index per solids array / environment revision instead of refiltering per probe.
const BUCKET = 2, MARGIN = .6;
type Obstacles = {count: number; bounds: Float64Array; nx: number; nz: number; bucketOffsets: Int32Array; bucketData: Int32Array};
const obstacleCache = new WeakMap<readonly Solid[], {state?: EnvironmentState; count: number; minX: number; maxX: number; minZ: number; maxZ: number; obstacles: Obstacles}>();
function groundObstacles(arena: Arena, state?: EnvironmentState): Obstacles {
  const cached = obstacleCache.get(arena.solids);
  if (cached && cached.state === state && cached.count === arena.solids.length &&
    cached.minX === arena.minX && cached.maxX === arena.maxX && cached.minZ === arena.minZ && cached.maxZ === arena.maxZ) {
    return cached.obstacles;
  }
  const resolved = environmentSolids(arena, state);
  const ceiling = 72 * UNIT;
  const list: Solid[] = [];
  for (let i = 0; i < resolved.length; i++) {
    const solid = resolved[i];
    if (blocksMovement(solid) && solid.center.y + solid.size.y / 2 > 1e-8 && solid.center.y - solid.size.y / 2 < ceiling) list.push(solid);
  }
  const count = list.length;
  const bounds = new Float64Array(count * 4);
  const nx = Math.max(1, Math.ceil((arena.maxX - arena.minX) / BUCKET)), nz = Math.max(1, Math.ceil((arena.maxZ - arena.minZ) / BUCKET));
  const cellCount = nx * nz;
  const counts = new Int32Array(cellCount);
  const minX = arena.minX, minZ = arena.minZ;
  for (let i = 0; i < count; i++) {
    const solid = list[i], cx = solid.center.x, cz = solid.center.z, hx = solid.size.x / 2, hz = solid.size.z / 2;
    const b = i * 4;
    bounds[b] = cx; bounds[b + 1] = cz; bounds[b + 2] = hx; bounds[b + 3] = hz;
    let x0 = Math.floor((cx - hx - MARGIN - minX) / BUCKET), x1 = Math.floor((cx + hx + MARGIN - minX) / BUCKET);
    let z0 = Math.floor((cz - hz - MARGIN - minZ) / BUCKET), z1 = Math.floor((cz + hz + MARGIN - minZ) / BUCKET);
    if (x0 < 0) x0 = 0; else if (x0 >= nx) x0 = nx - 1;
    if (x1 < 0) x1 = 0; else if (x1 >= nx) x1 = nx - 1;
    if (z0 < 0) z0 = 0; else if (z0 >= nz) z0 = nz - 1;
    if (z1 < 0) z1 = 0; else if (z1 >= nz) z1 = nz - 1;
    for (let z = z0; z <= z1; z++) {
      const row = z * nx;
      for (let x = x0; x <= x1; x++) counts[row + x]++;
    }
  }
  const bucketOffsets = new Int32Array(cellCount + 1);
  for (let c = 0; c < cellCount; c++) bucketOffsets[c + 1] = bucketOffsets[c] + counts[c];
  const bucketData = new Int32Array(bucketOffsets[cellCount]);
  const cursor = new Int32Array(bucketOffsets.subarray(0, cellCount));
  for (let i = 0; i < count; i++) {
    const b = i * 4, cx = bounds[b], cz = bounds[b + 1], hx = bounds[b + 2], hz = bounds[b + 3];
    let x0 = Math.floor((cx - hx - MARGIN - minX) / BUCKET), x1 = Math.floor((cx + hx + MARGIN - minX) / BUCKET);
    let z0 = Math.floor((cz - hz - MARGIN - minZ) / BUCKET), z1 = Math.floor((cz + hz + MARGIN - minZ) / BUCKET);
    if (x0 < 0) x0 = 0; else if (x0 >= nx) x0 = nx - 1;
    if (x1 < 0) x1 = 0; else if (x1 >= nx) x1 = nx - 1;
    if (z0 < 0) z0 = 0; else if (z0 >= nz) z0 = nz - 1;
    if (z1 < 0) z1 = 0; else if (z1 >= nz) z1 = nz - 1;
    for (let z = z0; z <= z1; z++) {
      const row = z * nx;
      for (let x = x0; x <= x1; x++) bucketData[cursor[row + x]++] = i;
    }
  }
  const obstacles: Obstacles = {count, bounds, nx, nz, bucketOffsets, bucketData};
  obstacleCache.set(arena.solids, {state, count: arena.solids.length, minX: arena.minX, maxX: arena.maxX, minZ: arena.minZ, maxZ: arena.maxZ, obstacles});
  return obstacles;
}
function blocked(x: number, z: number, arena: Arena, obstacles: Obstacles, radius = RADIUS) {
  if (x < arena.minX + radius || x > arena.maxX - radius || z < arena.minZ + radius || z > arena.maxZ - radius) return true;
  const bounds = obstacles.bounds;
  if (radius <= MARGIN) {
    let col = Math.floor((x - arena.minX) / BUCKET), row = Math.floor((z - arena.minZ) / BUCKET);
    if (col < 0) col = 0; else if (col >= obstacles.nx) col = obstacles.nx - 1;
    if (row < 0) row = 0; else if (row >= obstacles.nz) row = obstacles.nz - 1;
    const cell = row * obstacles.nx + col;
    const from = obstacles.bucketOffsets[cell], to = obstacles.bucketOffsets[cell + 1];
    const data = obstacles.bucketData;
    for (let p = from; p < to; p++) {
      const b = data[p] * 4;
      if (Math.abs(x - bounds[b]) < bounds[b + 2] + radius && Math.abs(z - bounds[b + 1]) < bounds[b + 3] + radius) return true;
    }
    return false;
  }
  const count = obstacles.count;
  for (let i = 0; i < count; i++) {
    const b = i * 4;
    if (Math.abs(x - bounds[b]) < bounds[b + 2] + radius && Math.abs(z - bounds[b + 1]) < bounds[b + 3] + radius) return true;
  }
  return false;
}

/** Whether an actor-sized hull can stand at this point without touching the navigation margin. */
export function navigable(point: Vec, arena: Arena, state?: EnvironmentState) {
  return !blocked(point.x, point.z, arena, groundObstacles(arena, state));
}

export function clearSegment(a: Vec, b: Vec, arena: Arena, state?: EnvironmentState) {
  const distance = Math.hypot(b.x - a.x, b.z - a.z);
  const obstacles = groundObstacles(arena, state), steps = Math.max(1, Math.ceil(distance / .23));
  const escapingMargin = blocked(a.x, a.z, arena, obstacles) && !blocked(a.x, a.z, arena, obstacles, 16 * UNIT - 1e-5);
  for (let n = 0; n <= steps; n++) {
    const t = n / steps;
    const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
    if (!blocked(x, z, arena, obstacles)) continue;
    // Collision may leave an actor inside navigation's extra safety margin.
    // Allow an initial step out of that margin, never through the physical hull.
    if (!(escapingMargin && t < 1 && distance * t < .3 && !blocked(x, z, arena, obstacles, 16 * UNIT - 1e-5))) return false;
  }
  return true;
}

// A bounded, cached occupancy grid route. Only the next bend is used; movement
// still runs through the shared acceleration and collision kernel.
export type RouteOptions = {
  /** Imported maps: let a route start or end inside the navigation margin (spawns tucked against crates) by using
   * the nearest free cells; collision slides the actor along the wall for that leg. Authored arenas keep strict
   * endpoints, which their layout validation relies on. */
  lenient?: boolean;
};

export function routeTo(start: Vec, goal: Vec, arena: Arena, state?: EnvironmentState, options: RouteOptions = {}): Vec[] {
  if (clearSegment(start, goal, arena, state)) return [goal];
  const nx = Math.ceil((arena.maxX - arena.minX) / CELL);
  const nz = Math.ceil((arena.maxZ - arena.minZ) / CELL);
  const index = (x: number, z: number) => z * nx + x;
  const coords = (id: number) => ({x: arena.minX + (id % nx + .5) * CELL,
    z: arena.minZ + (Math.floor(id / nx) + .5) * CELL});
  let mask = masks.get(arena.solids);
  if (!mask || mask.state !== state || mask.count !== arena.solids.length ||
    mask.minX !== arena.minX || mask.maxX !== arena.maxX || mask.minZ !== arena.minZ || mask.maxZ !== arena.maxZ ||
    mask.nx !== nx || mask.nz !== nz) {
    const cells = new Uint8Array(nx * nz), obstacles = groundObstacles(arena, state);
    for (let z = 0, id = 0; z < nz; z++) {
      const wz = arena.minZ + (z + .5) * CELL;
      for (let x = 0; x < nx; x++, id++) cells[id] = blocked(arena.minX + (x + .5) * CELL, wz, arena, obstacles) ? 1 : 0;
    }
    mask = {state, count: arena.solids.length, minX: arena.minX, maxX: arena.maxX, minZ: arena.minZ, maxZ: arena.maxZ, nx, nz, blocked: cells, trees: new Map()};
    masks.set(arena.solids, mask);
  }
  const cell = (point: Vec) => ({x: Math.max(0, Math.min(nx - 1, Math.floor((point.x - arena.minX) / CELL))),
    z: Math.max(0, Math.min(nz - 1, Math.floor((point.z - arena.minZ) / CELL)))});
  // A valid world-space point can round to a blocked grid cell beside a wall.
  // Connect both endpoints to reachable nearby cells, not that single cell.
  const connected = (point: Vec, entering: boolean) => {
    const at = cell(point), result: number[] = [];
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const x = at.x + dx, z = at.z + dz;
      if (x < 0 || x >= nx || z < 0 || z >= nz) continue;
      const id = index(x, z), center = {...coords(id), y: point.y};
      if (!mask!.blocked[id] &&
        (entering ? clearSegment(point, center, arena, state) : clearSegment(center, point, arena, state))) result.push(id);
    }
    return result;
  };
  // A spawn point or a goal tucked against a crate can sit inside the margin with no swept link to any cell.
  // Take the nearest free cells within two cells instead; collision slides the actor out along the wall.
  const nearest = (point: Vec) => {
    const at = cell(point), found: {id: number; gap: number}[] = [];
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      const x = at.x + dx, z = at.z + dz;
      if (x < 0 || x >= nx || z < 0 || z >= nz || mask!.blocked[index(x, z)]) continue;
      const center = coords(index(x, z));
      found.push({id: index(x, z), gap: Math.hypot(center.x - point.x, center.z - point.z)});
    }
    // Several candidates: the closest free cell may be a pocket between crates that connects to nothing.
    return found.sort((a, b) => a.gap - b.gap).slice(0, 4).map(item => item.id);
  };
  let forcedStart = false, forcedEnd = false;
  let roots = connected(start, true), ends = connected(goal, false);
  if (!roots.length && options.lenient) {roots = nearest(start); forcedStart = true;}
  if (!ends.length && options.lenient) {ends = nearest(goal); forcedEnd = true;}
  if (!roots.length || !ends.length) return [];
  const key = roots.join(',');
  let tree = mask.trees.get(key);
  if (!tree) {
    const total = nx * nz;
    const queue = new Int32Array(total), parent = new Int32Array(total).fill(-1), rank = new Int32Array(total).fill(-1);
    let tail = 0;
    for (let i = 0; i < roots.length; i++) {
      const id = roots[i];
      rank[id] = tail;
      queue[tail++] = id;
    }
    tree = {parent, rank, queue, head: 0, tail};
    if (mask.trees.size >= 8) mask.trees.delete(mask.trees.keys().next().value!);
    mask.trees.set(key, tree);
  }
  const {parent, rank, queue} = tree;
  const blockedCells = mask.blocked;
  let last = -1;
  for (let i = 0; i < ends.length; i++) {
    const end = ends[i];
    if (rank[end] >= 0 && (last < 0 || rank[end] < rank[last])) last = end;
  }
  // Incremental resumable BFS: stops on the frontier that discovers the first goal cell (which is
  // guaranteed to have minimum discovery rank), and resumes cleanly if another goal reuses the same start.
  if (last < 0 && tree.head < tree.tail) {
    let minEnd = ends[0], maxEnd = ends[0];
    for (let i = 1; i < ends.length; i++) {
      const end = ends[i];
      if (end < minEnd) minEnd = end;
      if (end > maxEnd) maxEnd = end;
    }
    let head = tree.head, tail = tree.tail;
    let found = false;
    while (head < tail && !found) {
      const here = queue[head++];
      const x = here % nx, z = (here - x) / nx;
      // Preserve exact cardinal BFS discovery order: +x, -x, +z, -z.
      if (x + 1 < nx) {
        const next = here + 1;
        if (rank[next] < 0 && !blockedCells[next]) {
          rank[next] = tail; parent[next] = here; queue[tail++] = next;
          if (next >= minEnd && next <= maxEnd && ends.includes(next)) found = true;
        }
      }
      if (x > 0) {
        const next = here - 1;
        if (rank[next] < 0 && !blockedCells[next]) {
          rank[next] = tail; parent[next] = here; queue[tail++] = next;
          if (next >= minEnd && next <= maxEnd && ends.includes(next)) found = true;
        }
      }
      if (z + 1 < nz) {
        const next = here + nx;
        if (rank[next] < 0 && !blockedCells[next]) {
          rank[next] = tail; parent[next] = here; queue[tail++] = next;
          if (next >= minEnd && next <= maxEnd && ends.includes(next)) found = true;
        }
      }
      if (z > 0) {
        const next = here - nx;
        if (rank[next] < 0 && !blockedCells[next]) {
          rank[next] = tail; parent[next] = here; queue[tail++] = next;
          if (next >= minEnd && next <= maxEnd && ends.includes(next)) found = true;
        }
      }
    }
    tree.head = head;
    tree.tail = tail;
    for (let i = 0; i < ends.length; i++) {
      const end = ends[i];
      if (rank[end] >= 0 && (last < 0 || rank[end] < rank[last])) last = end;
    }
  }
  if (last < 0) return [];
  const path: Vec[] = [];
  for (let at = last; at >= 0; at = tree.parent[at]) {
    const point = coords(at); path.push({x: point.x, y: goal.y, z: point.z});
  }
  path.reverse();
  path.push(goal);
  const smooth: Vec[] = [];
  let from = start, cursor = 0;
  while (cursor < path.length) {
    let next = path.length - 1;
    while (next > cursor && !clearSegment(from, path[next], arena, state)) next--;
    // A forced first leg leaves the margin along the wall; a forced last leg ends against it.
    if (!clearSegment(from, path[next], arena, state) && !(forcedStart && smooth.length === 0) && !(forcedEnd && next === path.length - 1)) return [];
    smooth.push(path[next]); from = path[next]; cursor = next + 1;
  }
  return smooth;
}
