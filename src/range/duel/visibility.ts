import type {Vec} from '../actor-physics';
import {rayBox, traceSolid, type Arena} from './geometry';
import type {DuelActorSnapshot} from './types';

const scratchDir: Vec = {x: 0, y: 0, z: 0};
const scratchMin: Vec = {x: 0, y: 0, z: 0};
const scratchMax: Vec = {x: 0, y: 0, z: 0};

// Cull only when one convex solid occludes every corner of an oversized
// character/weapon box. Separate walls cannot accidentally hide a visible gap.
export function fullyOccluded(eye: Vec, actor: DuelActorSnapshot, arena: Arena) {
  const cx = actor.position.x, cy = actor.feet + 1.1, cz = actor.position.z;
  const dx = cx - eye.x, dy = cy - eye.y, dz = cz - eye.z;
  const distance = Math.hypot(dx, dy, dz);
  if (distance < 2) return false;
  scratchDir.x = dx / distance; scratchDir.y = dy / distance; scratchDir.z = dz / distance;
  const hit = traceSolid(eye, scratchDir, arena, distance);
  if (hit.surfaceId < 0) return false;
  const solid = arena.solids[hit.surfaceId];
  scratchMin.x = solid.center.x - solid.size.x / 2; scratchMin.y = solid.center.y - solid.size.y / 2; scratchMin.z = solid.center.z - solid.size.z / 2;
  scratchMax.x = solid.center.x + solid.size.x / 2; scratchMax.y = solid.center.y + solid.size.y / 2; scratchMax.z = solid.center.z + solid.size.z / 2;
  for (let ix = 0; ix < 2; ix++) {
    const vx = cx + (ix ? 1.25 : -1.25) - eye.x;
    for (let iz = 0; iz < 2; iz++) {
      const vz = cz + (iz ? 1.25 : -1.25) - eye.z;
      for (let iy = 0; iy < 2; iy++) {
        const vy = actor.feet + (iy ? 2.25 : -.1) - eye.y;
        const length = Math.hypot(vx, vy, vz);
        scratchDir.x = vx / length; scratchDir.y = vy / length; scratchDir.z = vz / length;
        const blockedAt = rayBox(eye, scratchDir, scratchMin, scratchMax, length);
        if (!Number.isFinite(blockedAt) || blockedAt < .01 || blockedAt >= length - .01) return false;
      }
    }
  }
  return true;
}
