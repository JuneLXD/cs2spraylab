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
  const ox = view.getFloat32(16, true), oy = view.getFloat32(20, true), oz = view.getFloat32(24, true);
  const step = view.getFloat32(28, true);
  const coords = new Uint16Array(buffer, 32, vertices * 3);
  const indexOffset = 32 + vertices * 6 + (vertices * 6 % 4 ? 2 : 0);
  const indices = new Uint32Array(buffer, indexOffset, triangles * 3);
  const positions = new Float32Array(vertices * 3);
  for (let i = 0, n = coords.length; i < n; i += 3) {
    positions[i] = ox + coords[i] * step;
    positions[i + 1] = oy + coords[i + 1] * step;
    positions[i + 2] = oz + coords[i + 2] * step;
  }
  return buildShotMesh(positions, indices);
}

/** Bin triangles into a uniform grid of CELL-metre cells by their bounds (CSR layout). */
export function buildShotMesh(positions: Float32Array, indices: Uint32Array): ShotMesh {
  const triangles = indices.length / 3;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0, n = positions.length; i < n; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  if (!triangles) {minX = minY = minZ = 0; maxX = maxY = maxZ = 0;}
  const invCell = 1 / CELL;
  const dimX = Math.max(1, Math.ceil((maxX - minX) * invCell) + 1);
  const dimY = Math.max(1, Math.ceil((maxY - minY) * invCell) + 1);
  const dimZ = Math.max(1, Math.ceil((maxZ - minZ) * invCell) + 1);
  const maxCX = dimX - 1, maxCY = dimY - 1, maxCZ = dimZ - 1;
  const counts = new Uint32Array(dimX * dimY * dimZ + 1);
  const packBounds = dimX <= 256 && dimY <= 256 && dimZ <= 256 ? new Uint8Array(triangles * 6) : undefined;
  if (packBounds) {
    for (let t = 0, idx = 0, b = 0; t < triangles; t++, idx += 3, b += 6) {
      const i0 = indices[idx] * 3, i1 = indices[idx + 1] * 3, i2 = indices[idx + 2] * 3;
      const ax = positions[i0], bx = positions[i1], cx = positions[i2];
      const loX = ax < bx ? (ax < cx ? ax : cx) : (bx < cx ? bx : cx);
      const hiX = ax > bx ? (ax > cx ? ax : cx) : (bx > cx ? bx : cx);
      let x0 = ((loX - minX) * invCell) | 0, x1 = ((hiX - minX) * invCell) | 0;
      if (x0 > maxCX) x0 = maxCX; if (x1 > maxCX) x1 = maxCX;

      const ay = positions[i0 + 1], by = positions[i1 + 1], cy = positions[i2 + 1];
      const loY = ay < by ? (ay < cy ? ay : cy) : (by < cy ? by : cy);
      const hiY = ay > by ? (ay > cy ? ay : cy) : (by > cy ? by : cy);
      let y0 = ((loY - minY) * invCell) | 0, y1 = ((hiY - minY) * invCell) | 0;
      if (y0 > maxCY) y0 = maxCY; if (y1 > maxCY) y1 = maxCY;

      const az = positions[i0 + 2], bz = positions[i1 + 2], cz = positions[i2 + 2];
      const loZ = az < bz ? (az < cz ? az : cz) : (bz < cz ? bz : cz);
      const hiZ = az > bz ? (az > cz ? az : cz) : (bz > cz ? bz : cz);
      let z0 = ((loZ - minZ) * invCell) | 0, z1 = ((hiZ - minZ) * invCell) | 0;
      if (z0 > maxCZ) z0 = maxCZ; if (z1 > maxCZ) z1 = maxCZ;

      packBounds[b] = x0; packBounds[b + 1] = x1;
      packBounds[b + 2] = y0; packBounds[b + 3] = y1;
      packBounds[b + 4] = z0; packBounds[b + 5] = z1;
      if (x0 === x1 && y0 === y1 && z0 === z1) {
        counts[x0 + dimX * (z0 + dimZ * y0) + 1]++;
      } else {
        for (let y = y0; y <= y1; y++) {
          const yOff = dimZ * y;
          for (let z = z0; z <= z1; z++) {
            const base = dimX * (z + yOff) + 1;
            for (let x = x0; x <= x1; x++) counts[x + base]++;
          }
        }
      }
    }
  } else {
    for (let t = 0, idx = 0; t < triangles; t++, idx += 3) {
      const i0 = indices[idx] * 3, i1 = indices[idx + 1] * 3, i2 = indices[idx + 2] * 3;
      const ax = positions[i0], bx = positions[i1], cx = positions[i2];
      const loX = ax < bx ? (ax < cx ? ax : cx) : (bx < cx ? bx : cx);
      const hiX = ax > bx ? (ax > cx ? ax : cx) : (bx > cx ? bx : cx);
      let x0 = Math.floor((loX - minX) * invCell), x1 = Math.floor((hiX - minX) * invCell);
      if (x0 < 0) x0 = 0; else if (x0 > maxCX) x0 = maxCX;
      if (x1 < 0) x1 = 0; else if (x1 > maxCX) x1 = maxCX;

      const ay = positions[i0 + 1], by = positions[i1 + 1], cy = positions[i2 + 1];
      const loY = ay < by ? (ay < cy ? ay : cy) : (by < cy ? by : cy);
      const hiY = ay > by ? (ay > cy ? ay : cy) : (by > cy ? by : cy);
      let y0 = Math.floor((loY - minY) * invCell), y1 = Math.floor((hiY - minY) * invCell);
      if (y0 < 0) y0 = 0; else if (y0 > maxCY) y0 = maxCY;
      if (y1 < 0) y1 = 0; else if (y1 > maxCY) y1 = maxCY;

      const az = positions[i0 + 2], bz = positions[i1 + 2], cz = positions[i2 + 2];
      const loZ = az < bz ? (az < cz ? az : cz) : (bz < cz ? bz : cz);
      const hiZ = az > bz ? (az > cz ? az : cz) : (bz > cz ? bz : cz);
      let z0 = Math.floor((loZ - minZ) * invCell), z1 = Math.floor((hiZ - minZ) * invCell);
      if (z0 < 0) z0 = 0; else if (z0 > maxCZ) z0 = maxCZ;
      if (z1 < 0) z1 = 0; else if (z1 > maxCZ) z1 = maxCZ;

      for (let y = y0; y <= y1; y++) {
        const yOff = dimZ * y;
        for (let z = z0; z <= z1; z++) {
          const base = dimX * (z + yOff) + 1;
          for (let x = x0; x <= x1; x++) counts[x + base]++;
        }
      }
    }
  }
  for (let i = 1, n = counts.length; i < n; i++) counts[i] += counts[i - 1];
  const cellTriangles = new Uint32Array(counts[counts.length - 1]);
  const fill = counts.slice(0, -1);
  if (packBounds) {
    for (let t = 0, b = 0; t < triangles; t++, b += 6) {
      const x0 = packBounds[b], x1 = packBounds[b + 1];
      const y0 = packBounds[b + 2], y1 = packBounds[b + 3];
      const z0 = packBounds[b + 4], z1 = packBounds[b + 5];
      if (x0 === x1 && y0 === y1 && z0 === z1) {
        const c = x0 + dimX * (z0 + dimZ * y0);
        cellTriangles[fill[c]++] = t;
      } else {
        for (let y = y0; y <= y1; y++) {
          const yOff = dimZ * y;
          for (let z = z0; z <= z1; z++) {
            const base = dimX * (z + yOff);
            for (let x = x0; x <= x1; x++) cellTriangles[fill[x + base]++] = t;
          }
        }
      }
    }
  } else {
    for (let t = 0, idx = 0; t < triangles; t++, idx += 3) {
      const i0 = indices[idx] * 3, i1 = indices[idx + 1] * 3, i2 = indices[idx + 2] * 3;
      const ax = positions[i0], bx = positions[i1], cx = positions[i2];
      const loX = ax < bx ? (ax < cx ? ax : cx) : (bx < cx ? bx : cx);
      const hiX = ax > bx ? (ax > cx ? ax : cx) : (bx > cx ? bx : cx);
      let x0 = Math.floor((loX - minX) * invCell), x1 = Math.floor((hiX - minX) * invCell);
      if (x0 < 0) x0 = 0; else if (x0 > maxCX) x0 = maxCX;
      if (x1 < 0) x1 = 0; else if (x1 > maxCX) x1 = maxCX;

      const ay = positions[i0 + 1], by = positions[i1 + 1], cy = positions[i2 + 1];
      const loY = ay < by ? (ay < cy ? ay : cy) : (by < cy ? by : cy);
      const hiY = ay > by ? (ay > cy ? ay : cy) : (by > cy ? by : cy);
      let y0 = Math.floor((loY - minY) * invCell), y1 = Math.floor((hiY - minY) * invCell);
      if (y0 < 0) y0 = 0; else if (y0 > maxCY) y0 = maxCY;
      if (y1 < 0) y1 = 0; else if (y1 > maxCY) y1 = maxCY;

      const az = positions[i0 + 2], bz = positions[i1 + 2], cz = positions[i2 + 2];
      const loZ = az < bz ? (az < cz ? az : cz) : (bz < cz ? bz : cz);
      const hiZ = az > bz ? (az > cz ? az : cz) : (bz > cz ? bz : cz);
      let z0 = Math.floor((loZ - minZ) * invCell), z1 = Math.floor((hiZ - minZ) * invCell);
      if (z0 < 0) z0 = 0; else if (z0 > maxCZ) z0 = maxCZ;
      if (z1 < 0) z1 = 0; else if (z1 > maxCZ) z1 = maxCZ;

      for (let y = y0; y <= y1; y++) {
        const yOff = dimZ * y;
        for (let z = z0; z <= z1; z++) {
          const base = dimX * (z + yOff);
          for (let x = x0; x <= x1; x++) cellTriangles[fill[x + base]++] = t;
        }
      }
    }
  }
  return {positions, indices, triangles, min: [minX, minY, minZ], cell: CELL, dims: [dimX, dimY, dimZ],
    cellStart: counts, cellTriangles, seen: new Uint32Array(triangles), stamp: 0};
}

/** Every physics-surface crossing with distance in [from, to] along a unit ray, nearest first. */
export function shotHits(mesh: ShotMesh, origin: Vec, direction: Vec, from: number, to: number): ShotSurfaceHit[] {
  const hits: ShotSurfaceHit[] = [];
  if (!(to >= from) || !mesh.triangles) return hits;
  const min = mesh.min, dims = mesh.dims, cell = mesh.cell;
  const minX = min[0], minY = min[1], minZ = min[2];
  const dimX = dims[0], dimY = dims[1], dimZ = dims[2];
  const ox = origin.x, oy = origin.y, oz = origin.z;
  const dx = direction.x, dy = direction.y, dz = direction.z;

  // Clip [from, to] against the grid's 3D AABB before stepping cells.
  let tStart = from, tEnd = to;
  const maxX = minX + dimX * cell, maxY = minY + dimY * cell, maxZ = minZ + dimZ * cell;
  if (dx === 0) {if (ox < minX || ox > maxX) return hits;}
  else {
    const a = (minX - ox) / dx, b = (maxX - ox) / dx;
    const lo = a < b ? a : b, hi = a < b ? b : a;
    if (lo > tStart) tStart = lo; if (hi < tEnd) tEnd = hi;
  }
  if (dy === 0) {if (oy < minY || oy > maxY) return hits;}
  else {
    const a = (minY - oy) / dy, b = (maxY - oy) / dy;
    const lo = a < b ? a : b, hi = a < b ? b : a;
    if (lo > tStart) tStart = lo; if (hi < tEnd) tEnd = hi;
  }
  if (dz === 0) {if (oz < minZ || oz > maxZ) return hits;}
  else {
    const a = (minZ - oz) / dz, b = (maxZ - oz) / dz;
    const lo = a < b ? a : b, hi = a < b ? b : a;
    if (lo > tStart) tStart = lo; if (hi < tEnd) tEnd = hi;
  }
  if (tStart > tEnd) return hits;

  if (++mesh.stamp === 0xffffffff) {mesh.seen.fill(0); mesh.stamp = 1;}
  const stamp = mesh.stamp;
  const positions = mesh.positions, indices = mesh.indices;
  const cellStart = mesh.cellStart, cellTriangles = mesh.cellTriangles, seen = mesh.seen;

  const invCell = 1 / cell;
  const sx = ox + dx * tStart, sy = oy + dy * tStart, sz = oz + dz * tStart;
  let ix = Math.floor((sx - minX) * invCell), iy = Math.floor((sy - minY) * invCell), iz = Math.floor((sz - minZ) * invCell);
  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
  const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;
  let nextX = stepX === 0 ? Infinity : tStart + ((minX + (ix + (stepX > 0 ? 1 : 0)) * cell) - sx) / dx;
  let nextY = stepY === 0 ? Infinity : tStart + ((minY + (iy + (stepY > 0 ? 1 : 0)) * cell) - sy) / dy;
  let nextZ = stepZ === 0 ? Infinity : tStart + ((minZ + (iz + (stepZ > 0 ? 1 : 0)) * cell) - sz) / dz;
  const deltaX = stepX === 0 ? Infinity : cell / Math.abs(dx);
  const deltaY = stepY === 0 ? Infinity : cell / Math.abs(dy);
  const deltaZ = stepZ === 0 ? Infinity : cell / Math.abs(dz);

  let entered = tStart;
  for (let guard = 0; guard < 100000 && entered <= tEnd; guard++) {
    if (ix >= 0 && iy >= 0 && iz >= 0 && ix < dimX && iy < dimY && iz < dimZ) {
      const c = ix + dimX * (iz + dimZ * iy);
      for (let i = cellStart[c], end = cellStart[c + 1]; i < end; i++) {
        const t = cellTriangles[i];
        if (seen[t] === stamp) continue;
        seen[t] = stamp;
        // Möller–Trumbore, double-sided; normal faces outward (matching native winding).
        const t3 = t * 3;
        const i0 = indices[t3] * 3, i1 = indices[t3 + 1] * 3, i2 = indices[t3 + 2] * 3;
        const v0x = positions[i0], v0y = positions[i0 + 1], v0z = positions[i0 + 2];
        const e1x = positions[i1] - v0x, e1y = positions[i1 + 1] - v0y, e1z = positions[i1 + 2] - v0z;
        const e2x = positions[i2] - v0x, e2y = positions[i2 + 1] - v0y, e2z = positions[i2 + 2] - v0z;
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-12) continue;
        const inv = 1 / det;
        const rx = ox - v0x, ry = oy - v0y, rz = oz - v0z;
        const u = (rx * px + ry * py + rz * pz) * inv;
        if (u < 0 || u > 1) continue;
        const qx = ry * e1z - rz * e1y, qy = rz * e1x - rx * e1z, qz = rx * e1y - ry * e1x;
        const v = (dx * qx + dy * qy + dz * qz) * inv;
        if (v < 0 || u + v > 1) continue;
        const distance = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (distance >= from && distance <= to) {
          let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
          const length = Math.hypot(nx, ny, nz) || 1;
          nx /= length; ny /= length; nz /= length;
          const entering = nx * dx + ny * dy + nz * dz < 0;
          hits.push({distance, normal: {x: nx + 0, y: ny + 0, z: nz + 0}, entering});
        }
      }
    } else if ((ix < 0 && stepX <= 0) || (ix >= dimX && stepX >= 0) ||
      (iy < 0 && stepY <= 0) || (iy >= dimY && stepY >= 0) ||
      (iz < 0 && stepZ <= 0) || (iz >= dimZ && stepZ >= 0)) break;
    if (nextX < nextY) {
      if (nextX < nextZ) {entered = nextX; ix += stepX; nextX += deltaX;}
      else {entered = nextZ; iz += stepZ; nextZ += deltaZ;}
    } else if (nextY < nextZ) {
      entered = nextY; iy += stepY; nextY += deltaY;
    } else {
      entered = nextZ; iz += stepZ; nextZ += deltaZ;
    }
  }
  if (hits.length > 1) hits.sort((a, b) => a.distance - b.distance);
  return hits;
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
