import type {Vec} from '../actor-physics';

/**
 * Bullet geometry for an imported CS2 map: the native physics triangles that stop bullets, written by
 * tools/map-shot-mesh.mjs. CS2 traces bullets against this physics; the voxel boxes are only a conservative superset
 * (up to one voxel past every surface), so bullets clip each run of boxes to these triangles instead.
 */
export type ShotMesh = {
  positions: Float32Array; indices: Uint32Array; triangles: number;
  min: [number, number, number]; cell: number; dims: [number, number, number];
  cellStart: Uint32Array; cellTriangles: Uint32Array;
  seen: Uint32Array; stamp: number;
};
/** `entering`: the surface faces the shooter (native physics is wound outward), so the ray goes into solid. */
export type ShotSurfaceHit = {distance: number; normal: Vec; entering: boolean};

const MAGIC = 0x4d534c53, CELL = 1;

export function decodeShotMesh(buffer: ArrayBuffer): ShotMesh {
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== MAGIC || view.getUint32(4, true) !== 1) throw new Error('Not a SprayLab shot mesh');
  const vertices = view.getUint32(8, true), triangles = view.getUint32(12, true);
  const origin = [view.getFloat32(16, true), view.getFloat32(20, true), view.getFloat32(24, true)] as const;
  const step = view.getFloat32(28, true);
  const coords = new Uint16Array(buffer, 32, vertices * 3);
  const indexOffset = 32 + vertices * 6 + (vertices * 6 % 4 ? 2 : 0);
  const indices = new Uint32Array(buffer, indexOffset, triangles * 3);
  const positions = new Float32Array(vertices * 3);
  for (let i = 0; i < coords.length; i++) positions[i] = origin[i % 3] + coords[i] * step;
  return buildShotMesh(positions, indices);
}

/** Bin triangles into a uniform grid of CELL-metre cells by their bounds (CSR layout). */
export function buildShotMesh(positions: Float32Array, indices: Uint32Array): ShotMesh {
  const triangles = indices.length / 3;
  const min: [number, number, number] = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) for (let a = 0; a < 3; a++) {
    const v = positions[i + a]; if (v < min[a]) min[a] = v; if (v > max[a]) max[a] = v;
  }
  if (!triangles) {min[0] = min[1] = min[2] = 0; max[0] = max[1] = max[2] = 0;}
  const dims: [number, number, number] = [0, 1, 2].map(a => Math.max(1, Math.ceil((max[a] - min[a]) / CELL) + 1)) as [number, number, number];
  const span = (t: number, a: number, edge: 'lo' | 'hi') => {
    const i0 = indices[t * 3] * 3 + a, i1 = indices[t * 3 + 1] * 3 + a, i2 = indices[t * 3 + 2] * 3 + a;
    const value = edge === 'lo' ? Math.min(positions[i0], positions[i1], positions[i2]) : Math.max(positions[i0], positions[i1], positions[i2]);
    return Math.min(dims[a] - 1, Math.max(0, Math.floor((value - min[a]) / CELL)));
  };
  const counts = new Uint32Array(dims[0] * dims[1] * dims[2] + 1);
  const visit = (t: number, add: (cell: number) => void) => {
    const x0 = span(t, 0, 'lo'), x1 = span(t, 0, 'hi'), y0 = span(t, 1, 'lo'), y1 = span(t, 1, 'hi'), z0 = span(t, 2, 'lo'), z1 = span(t, 2, 'hi');
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) add(x + dims[0] * (z + dims[2] * y));
  };
  for (let t = 0; t < triangles; t++) visit(t, cell => counts[cell + 1]++);
  for (let i = 1; i < counts.length; i++) counts[i] += counts[i - 1];
  const cellTriangles = new Uint32Array(counts[counts.length - 1]), fill = counts.slice(0, -1);
  for (let t = 0; t < triangles; t++) visit(t, cell => {cellTriangles[fill[cell]++] = t;});
  return {positions, indices, triangles, min, cell: CELL, dims, cellStart: counts, cellTriangles, seen: new Uint32Array(triangles), stamp: 0};
}

/** Möller–Trumbore, double-sided; returns the distance along the unit ray or -1. */
function intersect(mesh: ShotMesh, t: number, o: Vec, d: Vec) {
  const p = mesh.positions, i0 = mesh.indices[t * 3] * 3, i1 = mesh.indices[t * 3 + 1] * 3, i2 = mesh.indices[t * 3 + 2] * 3;
  const e1x = p[i1] - p[i0], e1y = p[i1 + 1] - p[i0 + 1], e1z = p[i1 + 2] - p[i0 + 2];
  const e2x = p[i2] - p[i0], e2y = p[i2 + 1] - p[i0 + 1], e2z = p[i2 + 2] - p[i0 + 2];
  const px = d.y * e2z - d.z * e2y, py = d.z * e2x - d.x * e2z, pz = d.x * e2y - d.y * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-12) return -1;
  const inv = 1 / det, sx = o.x - p[i0], sy = o.y - p[i0 + 1], sz = o.z - p[i0 + 2];
  const u = (sx * px + sy * py + sz * pz) * inv;
  if (u < 0 || u > 1) return -1;
  const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
  const v = (d.x * qx + d.y * qy + d.z * qz) * inv;
  if (v < 0 || u + v > 1) return -1;
  return (e2x * qx + e2y * qy + e2z * qz) * inv;
}

function hitOf(mesh: ShotMesh, t: number, distance: number, d: Vec): ShotSurfaceHit {
  const p = mesh.positions, i0 = mesh.indices[t * 3] * 3, i1 = mesh.indices[t * 3 + 1] * 3, i2 = mesh.indices[t * 3 + 2] * 3;
  const e1x = p[i1] - p[i0], e1y = p[i1 + 1] - p[i0 + 1], e1z = p[i1 + 2] - p[i0 + 2];
  const e2x = p[i2] - p[i0], e2y = p[i2 + 1] - p[i0 + 1], e2z = p[i2 + 2] - p[i0 + 2];
  let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
  const length = Math.hypot(nx, ny, nz) || 1;
  nx /= length; ny /= length; nz /= length;
  const entering = nx * d.x + ny * d.y + nz * d.z < 0;
  // Entry normals face the shooter and exit normals face along the ray, as the box intervals report them.
  return {distance, normal: {x: nx + 0, y: ny + 0, z: nz + 0}, entering};
}

/** Every physics-surface crossing with distance in [from, to] along a unit ray, nearest first. */
export function shotHits(mesh: ShotMesh, origin: Vec, direction: Vec, from: number, to: number): ShotSurfaceHit[] {
  const hits: ShotSurfaceHit[] = [];
  if (!(to >= from) || !mesh.triangles) return hits;
  if (++mesh.stamp === 0xffffffff) {mesh.seen.fill(0); mesh.stamp = 1;}
  const stamp = mesh.stamp, {min, cell, dims} = mesh;
  // 3D DDA over the cells the segment passes through.
  const start = {x: origin.x + direction.x * from, y: origin.y + direction.y * from, z: origin.z + direction.z * from};
  const axes = ['x', 'y', 'z'] as const;
  const index = axes.map((a, k) => Math.floor((start[a] - min[k]) / cell));
  const step = axes.map(a => direction[a] > 0 ? 1 : direction[a] < 0 ? -1 : 0);
  const next = axes.map((a, k) => step[k] === 0 ? Infinity
    : from + ((min[k] + (index[k] + (step[k] > 0 ? 1 : 0)) * cell) - start[a]) / direction[a]);
  const delta = axes.map((a, k) => step[k] === 0 ? Infinity : cell / Math.abs(direction[a]));
  let entered = from;
  for (let guard = 0; guard < 100000 && entered <= to; guard++) {
    if (index[0] >= 0 && index[1] >= 0 && index[2] >= 0 && index[0] < dims[0] && index[1] < dims[1] && index[2] < dims[2]) {
      const c = index[0] + dims[0] * (index[2] + dims[2] * index[1]);
      for (let i = mesh.cellStart[c], end = mesh.cellStart[c + 1]; i < end; i++) {
        const t = mesh.cellTriangles[i];
        if (mesh.seen[t] === stamp) continue;
        mesh.seen[t] = stamp;
        const distance = intersect(mesh, t, origin, direction);
        if (distance >= from && distance <= to) hits.push(hitOf(mesh, t, distance, direction));
      }
    } else if (step.every((s, k) => (s >= 0 && index[k] >= dims[k]) || (s <= 0 && index[k] < 0))) break;
    const k = next[0] < next[1] ? (next[0] < next[2] ? 0 : 2) : (next[1] < next[2] ? 1 : 2);
    entered = next[k]; index[k] += step[k]; next[k] += delta[k];
  }
  return hits.sort((a, b) => a.distance - b.distance);
}

const meshes = new Map<string, ShotMesh | Promise<ShotMesh>>();
/** The loaded shot mesh of a workshop map, if any (bullets fall back to the boxes while it loads). */
export function shotMeshFor(map: string | undefined): ShotMesh | undefined {
  const mesh = map ? meshes.get(map) : undefined;
  return mesh instanceof Promise ? undefined : mesh;
}
export function registerShotMesh(map: string, mesh: ShotMesh | undefined) {
  if (mesh) meshes.set(map, mesh); else meshes.delete(map);
}
/** Fetch and index a map's shot mesh once; rejects (and forgets the attempt) if it cannot be loaded. */
export function loadShotMesh(map: string, url: string): Promise<ShotMesh> {
  const existing = meshes.get(map);
  if (existing) return Promise.resolve(existing);
  const pending = fetch(url).then(response => response.ok ? response.arrayBuffer() : Promise.reject(new Error(`${url}: ${response.status}`)))
    .then(buffer => {const mesh = decodeShotMesh(buffer); meshes.set(map, mesh); return mesh;})
    .catch(error => {meshes.delete(map); throw error;});
  meshes.set(map, pending);
  return pending;
}
