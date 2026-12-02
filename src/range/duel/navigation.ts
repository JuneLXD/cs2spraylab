import {UNIT, type Vec} from '../actor-physics';
import type {Arena, Solid} from './geometry';
import {blocksMovement, environmentSolids, type EnvironmentState} from './environment';

const CELL = .7;
const RADIUS = .49;
type RouteTree = {parent: Int32Array; rank: Int32Array};
const masks = new WeakMap<readonly Solid[], {state?: EnvironmentState; count: number; minX: number; maxX: number; minZ: number; maxZ: number;
  nx: number; nz: number; blocked: Uint8Array; trees: Map<string, RouteTree>}>();

// Imported maps have thousands of collision boxes: keep the ground obstacles and a
// coarse bucket index per solids array / environment revision instead of refiltering per probe.
const BUCKET = 2, MARGIN = .6;
type Obstacles = {list: readonly Solid[]; nx: number; nz: number; buckets: Solid[][]};
const obstacleCache = new WeakMap<readonly Solid[], {state?: EnvironmentState; count: number; minX: number; maxX: number; minZ: number; maxZ: number; obstacles: Obstacles}>();
function groundObstacles(arena: Arena, state?: EnvironmentState): Obstacles {
  const cached = obstacleCache.get(arena.solids);
  if (cached && cached.state === state && cached.count === arena.solids.length &&
    cached.minX === arena.minX && cached.maxX === arena.maxX && cached.minZ === arena.minZ && cached.maxZ === arena.maxZ) {
    return cached.obstacles;
  }
  const resolved = environmentSolids(arena, state);
  const list: Solid[] = [];
  const ceiling = 72 * UNIT;
  for (let i = 0; i < resolved.length; i++) {
    const solid = resolved[i];
    if (blocksMovement(solid) && solid.center.y + solid.size.y / 2 > 1e-8 && solid.center.y - solid.size.y / 2 < ceiling) list.push(solid);
  }
  const nx = Math.max(1, Math.ceil((arena.maxX - arena.minX) / BUCKET)), nz = Math.max(1, Math.ceil((arena.maxZ - arena.minZ) / BUCKET));
  const buckets: Solid[][] = Array.from({length: nx * nz}, () => []);
  const column = (x: number) => Math.max(0, Math.min(nx - 1, Math.floor((x - arena.minX) / BUCKET)));
  const row = (z: number) => Math.max(0, Math.min(nz - 1, Math.floor((z - arena.minZ) / BUCKET)));
  for (const solid of list) {
    const x0 = column(solid.center.x - solid.size.x / 2 - MARGIN), x1 = column(solid.center.x + solid.size.x / 2 + MARGIN);
    const z0 = row(solid.center.z - solid.size.z / 2 - MARGIN), z1 = row(solid.center.z + solid.size.z / 2 + MARGIN);
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) buckets[z * nx + x].push(solid);
  }
  const obstacles = {list, nx, nz, buckets};
  obstacleCache.set(arena.solids, {state, count: arena.solids.length, minX: arena.minX, maxX: arena.maxX, minZ: arena.minZ, maxZ: arena.maxZ, obstacles});
  return obstacles;
}
function blocked(x: number, z: number, arena: Arena, obstacles: Obstacles, radius = RADIUS) {
  if (x < arena.minX + radius || x > arena.maxX - radius || z < arena.minZ + radius || z > arena.maxZ - radius) return true;
  const column = Math.max(0, Math.min(obstacles.nx - 1, Math.floor((x - arena.minX) / BUCKET)));
  const row = Math.max(0, Math.min(obstacles.nz - 1, Math.floor((z - arena.minZ) / BUCKET)));
  const nearby = radius <= MARGIN ? obstacles.buckets[row * obstacles.nx + column] : obstacles.list;
  return nearby.some(({center, size}) => Math.abs(x - center.x) < size.x / 2 + radius && Math.abs(z - center.z) < size.z / 2 + radius);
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
    for (let id = 0; id < cells.length; id++) {const p = coords(id); cells[id] = Number(blocked(p.x, p.z, arena, obstacles));}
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
    const queue = [...roots], parent = new Int32Array(nx * nz).fill(-1), rank = new Int32Array(nx * nz).fill(-1);
    queue.forEach((id, order) => {rank[id] = order;});
    // Round validation reuses the same starts for many goals. Preserve exact
    // cardinal BFS discovery order while retaining at most eight route trees.
    for (let head = 0; head < queue.length && head < nx * nz; head++) {
      const here = queue[head], x = here % nx, z = Math.floor(here / nx);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nextX = x + dx, nextZ = z + dz;
        if (nextX < 0 || nextX >= nx || nextZ < 0 || nextZ >= nz) continue;
        const next = index(nextX, nextZ);
        if (rank[next] >= 0 || mask.blocked[next]) continue;
        // Cardinal cells are closer than the inflated minimum obstacle width.
        // No diagonal links cut a corner; smoothing still uses swept checks.
        rank[next] = queue.length; parent[next] = here; queue.push(next);
      }
    }
    tree = {parent, rank};
    if (mask.trees.size >= 8) mask.trees.delete(mask.trees.keys().next().value!);
    mask.trees.set(key, tree);
  }
  let last = -1;
  for (const end of ends) if (tree.rank[end] >= 0 && (last < 0 || tree.rank[end] < tree.rank[last])) last = end;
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
