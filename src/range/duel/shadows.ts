import {DEG, type Vec} from '../actor-physics';
import {isBlockedBySolid, type Arena} from './geometry';
import type {DuelActorSnapshot} from './types';

const DEFAULT_SHADOW_VIEW: SensorView = {aspect: 16 / 9, verticalFov: 75 * DEG};
const scratchShadowDir: Vec = {x: 0, y: 0, z: 0};

// World-space samples of the rendered shadow surface, not its caster's pose.
export type EnemyShadowProxy = {
  id: string;
  side: DuelActorSnapshot['side'];
  samples: readonly Vec[];
  contrast: number;
};
export type ShadowCue = {id: string; point: Vec; observedAt: number; uncertainty: number};
export type SensorView = {aspect: number; verticalFov: number};

export function pointInView(self: DuelActorSnapshot, point: Vec, view?: SensorView) {
  const dx = point.x - self.position.x, dy = point.y - self.position.y, dz = point.z - self.position.z;
  if (view) {
    const sy = Math.sin(self.yaw), cy = Math.cos(self.yaw), sp = Math.sin(self.pitch), cp = Math.cos(self.pitch);
    const forward = -dx * sy * cp + dy * sp - dz * cy * cp;
    const right = dx * cy - dz * sy, up = dx * sy * sp + dy * cp + dz * cy * sp;
    const height = forward * Math.tan(view.verticalFov / 2);
    return forward > 0 && view.aspect > 0 && view.verticalFov > 0 && view.verticalFov < Math.PI &&
      Math.abs(right) <= height * view.aspect && Math.abs(up) <= height;
  }
  const yaw = Math.atan2(-dx, -dz);
  return Math.abs(Math.atan2(Math.sin(yaw - self.yaw), Math.cos(yaw - self.yaw))) <= 60 * DEG;
}

export function observeShadows(time: number, self: DuelActorSnapshot, proxies: readonly EnemyShadowProxy[],
  arena: Arena, view?: SensorView): ShadowCue[] {
  const cues: ShadowCue[] = [];
  const activeView = view ?? DEFAULT_SHADOW_VIEW;
  const maxProxies = Math.min(proxies.length, 24);
  const sx = self.position.x, sy = self.position.y, sz = self.position.z;
  for (let i = 0; i < maxProxies; i++) {
    const proxy = proxies[i];
    if (proxy.side === self.side || !Number.isFinite(proxy.contrast) || proxy.contrast < .18) continue;
    const maxSamples = Math.min(proxy.samples.length, 12);
    for (let j = 0; j < maxSamples; j++) {
      const point = proxy.samples[j];
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(point.z)) continue;
      const dx = point.x - sx, dy = point.y - sy, dz = point.z - sz;
      const length = Math.hypot(dx, dy, dz);
      if (length < .1 || length > 35 || !pointInView(self, point, activeView)) continue;
      scratchShadowDir.x = dx / length; scratchShadowDir.y = dy / length; scratchShadowDir.z = dz / length;
      if (isBlockedBySolid(self.position, scratchShadowDir, arena, length - .02)) continue;
      cues.push({id: proxy.id, point: {x: point.x, y: point.y, z: point.z}, observedAt: time, uncertainty: 1 + length * .035});
      break;
    }
  }
  return cues;
}
