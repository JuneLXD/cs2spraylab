import type {Settings} from './config';

export type MouseSettings = Pick<Settings, 'sensitivity' | 'mouseYaw' | 'mousePitch' | 'sensitivityYScale' | 'invertX' | 'invertY'>;

/** Under pointer lock client coordinates stand still. Some browsers expose the
 * original relative samples. Only use them when they account for the entire
 * delivered delta, so mixed units or missing samples cannot change sensitivity. */
export function readMouseMotion(event: PointerEvent, move: (x: number, y: number, timestamp: number) => void) {
  const samples = event.getCoalescedEvents?.();
  if (samples && samples.length > 1) {
    let x = 0, y = 0;
    for (const sample of samples) {x += sample.movementX; y += sample.movementY;}
    if (x === event.movementX && y === event.movementY) {
      for (const sample of samples) {
        if (sample.movementX || sample.movementY) move(sample.movementX, sample.movementY, sample.timeStamp);
      }
      return;
    }
  }
  if (event.movementX || event.movementY) move(event.movementX, event.movementY, event.timeStamp);
}

export function mouseAngle(count: number, sensitivity: number, coefficient = .022) {
  return count * coefficient * sensitivity * Math.PI / 180;
}

/** Signed convars and analog-binding inversion are independent in a CS2 config. */
export function mouseLook(dx: number, dy: number, settings: MouseSettings, touch = false) {
  const x = touch ? .0025 : mouseAngle(1, settings.sensitivity, settings.mouseYaw) * (settings.invertX ? -1 : 1);
  const y = touch ? .0025 : mouseAngle(1, settings.sensitivity, settings.mousePitch) * settings.sensitivityYScale;
  return {yaw: -dx * x, pitch: -dy * y * (settings.invertY ? -1 : 1)};
}
