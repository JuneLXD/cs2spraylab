// Bullet geometry for an imported map: the native physics triangles that stop bullets (no player/npc clips, no
// pass-bullets, no grenade/light/sound clips), quantised and deduplicated into a small binary. Movement keeps the
// voxel boxes; bullets clip each run of boxes to these surfaces, so voxel overhang at corners is not a wall.
// Usage: node tools/map-shot-mesh.mjs <world_physics_physics.glb> <collision.json> <out.shots.bin>
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {NodeIO} from '@gltf-transform/core';
import {mapMaterials, physicsCollisionLabel} from './map-collision.mjs';
import {clipTriangle} from './refine-map-collision.mjs';

const CLIP = mapMaterials.length + 1;
export const SHOT_MESH_MAGIC = 0x4d53_4c53; // 'SLSM'

export async function buildShotMesh(physics, collision, margin = 2) {
  const voxel = collision.voxel, origin = collision.origin, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const box of [...collision.boxes, ...(collision.detailRegions ?? []).flatMap(region => region.boxes.map(b => [...b, region]))]) {
    const region = box[7], size = region ? region.voxel : voxel, base = region ? region.origin : origin;
    for (let a = 0; a < 3; a++) {lo[a] = Math.min(lo[a], base[a] + box[a] * size); hi[a] = Math.max(hi[a], base[a] + box[a + 3] * size);}
  }
  const min = lo.map(v => v - margin), max = hi.map(v => v + margin);
  // 16-bit coordinates: a 184 m map quantises to under 3 mm.
  const step = Math.fround(Math.max(...max.map((v, a) => v - min[a])) / 65000);
  const vertices = new Map(), coords = [], indices = [];
  const vertex = p => {
    const q = p.map((v, a) => Math.min(65535, Math.max(0, Math.round((v - min[a]) / step))));
    const key = q[0] + q[1] * 65536 + q[2] * 4294967296;
    let id = vertices.get(key);
    if (id === undefined) {id = coords.length / 3; vertices.set(key, id); coords.push(...q);}
    return id;
  };
  let kept = 0, dropped = 0, outside = 0;
  for (const node of (await new NodeIO().read(physics)).getRoot().listNodes()) {
    const mesh = node.getMesh(); if (!mesh) continue;
    const label = physicsCollisionLabel(node.getName(), node.getExtras());
    const m = node.getWorldMatrix();
    for (const primitive of mesh.listPrimitives()) {
      const position = primitive.getAttribute('POSITION'), index = primitive.getIndices(), v = [0, 0, 0];
      const world = i => {position.getElement(i, v); return [0, 1, 2].map(a => m[a] * v[0] + m[4 + a] * v[1] + m[8 + a] * v[2] + m[12 + a]);};
      const count = index ? index.getCount() : position.getCount();
      for (let i = 0; i < count; i += 3) {
        if (!label || label === CLIP) {dropped++; continue;}
        const points = [0, 1, 2].map(k => world(index ? index.getScalar(i + k) : i + k));
        if ([0, 1, 2].some(a => Math.max(...points.map(p => p[a])) < min[a] || Math.min(...points.map(p => p[a])) > max[a])) {outside++; continue;}
        // Triangles crossing the bounds (sky and outer shells) are clipped to them, so every vertex quantises in range.
        const inside = points.every(p => p.every((v, a) => v >= min[a] && v <= max[a]));
        for (const triangle of inside ? [points] : clipTriangle(points, min, max)) {
          const ids = triangle.map(vertex);
          if (ids[0] === ids[1] || ids[1] === ids[2] || ids[0] === ids[2]) {outside++; continue;}
          indices.push(...ids); kept++;
        }
      }
    }
  }
  return {min, step, coords: Uint16Array.from(coords), indices: Uint32Array.from(indices), stats: {kept, dropped, outside, vertices: coords.length / 3}};
}

export function encodeShotMesh({min, step, coords, indices}) {
  const header = new ArrayBuffer(32), view = new DataView(header);
  view.setUint32(0, SHOT_MESH_MAGIC, true); view.setUint32(4, 1, true);
  view.setUint32(8, coords.length / 3, true); view.setUint32(12, indices.length / 3, true);
  min.forEach((v, a) => view.setFloat32(16 + a * 4, v, true)); view.setFloat32(28, step, true);
  const pad = coords.byteLength % 4 ? 2 : 0;
  return Buffer.concat([Buffer.from(header), Buffer.from(coords.buffer, coords.byteOffset, coords.byteLength), Buffer.alloc(pad),
    Buffer.from(indices.buffer, indices.byteOffset, indices.byteLength)]);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [physics, collisionFile, out] = process.argv.slice(2);
  const mesh = await buildShotMesh(physics, JSON.parse(fs.readFileSync(collisionFile, 'utf8')));
  const bytes = encodeShotMesh(mesh);
  fs.writeFileSync(out, bytes);
  console.log(JSON.stringify({...mesh.stats, bytes: bytes.length}));
}
