import {type Vec} from '../actor-physics';
import type {Arena} from './geometry';
import {isBlockedBySolid} from './geometry';
import type {DuelActorSnapshot} from './types';
import {observeShadows, pointInView, type EnemyShadowProxy, type SensorView, type ShadowCue} from './shadows';

const SAMPLE_X = [0, -.21, .21, 0];
const SAMPLE_Y = [1.62, 1.3, 1.3, .9];
const SAMPLE_DUCK = [.45, .38, .38, .35];
const scratchPoint: Vec = {x: 0, y: 0, z: 0};
const scratchDir: Vec = {x: 0, y: 0, z: 0};

export type VisibleEnemy = {id: number; aimPoint: Vec; bodyPoint?: Vec; position: Vec};
export type BotObservation = {time: number; self: DuelActorSnapshot; visible: VisibleEnemy | null;
  shadowCues?: readonly ShadowCue[]};

export const copyVisibleEnemy = (enemy: VisibleEnemy): VisibleEnemy => ({...enemy,
  position: {...enemy.position}, aimPoint: {...enemy.aimPoint},
  bodyPoint: enemy.bodyPoint ? {...enemy.bodyPoint} : undefined});

// Sight normally updates every four simulation ticks. A stalled sensor must
// not leave a live target (and permission to fire) cached indefinitely.
export const currentVisible = (observation: BotObservation | null, time: number) =>
  observation && time >= observation.time && time - observation.time <= .075 ? observation.visible : null;

export function observeBot(time: number, self: DuelActorSnapshot, opponents: DuelActorSnapshot[], arena: Arena,
  view?: SensorView, shadows: readonly EnemyShadowProxy[] = []): BotObservation {
  let visible: VisibleEnemy | null = null;
  let nearest = Infinity;
  const sx = self.position.x, sy = self.position.y, sz = self.position.z;
  for (let i = 0; i < opponents.length; i++) {
    const opponent = opponents[i];
    if (!opponent.alive || opponent.side === self.side) continue;
    const feet = opponent.feet, duck = opponent.duckAmount;
    const ox = opponent.position.x, oz = opponent.position.z;
    let firstPoint: Vec | null = null;
    let bodyPoint: Vec | undefined;
    for (let sampleIndex = 0; sampleIndex < 4; sampleIndex++) {
      const px = ox + SAMPLE_X[sampleIndex];
      const py = feet + SAMPLE_Y[sampleIndex] - SAMPLE_DUCK[sampleIndex] * duck;
      const dx = px - sx, dy = py - sy, dz = oz - sz;
      const distance = Math.hypot(dx, dy, dz);
      if (distance >= nearest || distance < 1e-6) continue;
      scratchPoint.x = px; scratchPoint.y = py; scratchPoint.z = oz;
      if (!pointInView(self, scratchPoint, view)) continue;
      scratchDir.x = dx / distance; scratchDir.y = dy / distance; scratchDir.z = dz / distance;
      if (isBlockedBySolid(self.position, scratchDir, arena, distance - .01)) continue;
      if (!firstPoint) firstPoint = {x: px, y: py, z: oz};
      if (sampleIndex > 0 && !bodyPoint) bodyPoint = firstPoint.x === px && firstPoint.y === py ? firstPoint : {x: px, y: py, z: oz};
    }
    if (firstPoint) {
      nearest = Math.hypot(firstPoint.x - sx, firstPoint.z - sz);
      visible = {id: opponent.id, aimPoint: firstPoint, bodyPoint, position: {...opponent.position}};
    }
  }
  return shadows.length ? {time, self, visible, shadowCues: observeShadows(time, self, shadows, arena, view)}
    : {time, self, visible};
}
