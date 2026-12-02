import type {Vec} from './actor-physics';

export type ReverbProfile = 'outdoor' | 'room' | 'warehouse';
export type AcousticPath = {distance: number; gain: number; lowpass: number; delay: number;
  apparentPosition: Vec; routed: boolean; reverb: ReverbProfile};
export type AcousticBox = {center: Vec; size: Vec};
export type SpatialSound = {position: Vec; occluded?: boolean; range?: number; distanceMapped?: boolean;
  path?: AcousticPath; reverb?: ReverbProfile};
export type SpatialAudioProfile = {panningModel?: PanningModelType; monoOutput?: boolean};

export function listenerOrientation(yaw: number, pitch: number) {
  return {
    forward: {x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch)},
    up: {x: Math.sin(yaw) * Math.sin(pitch), y: Math.cos(pitch), z: Math.cos(yaw) * Math.sin(pitch)},
  };
}

export function positionListener(context: BaseAudioContext, position: Vec, yaw: number, pitch: number) {
  const listener = context.listener;
  const {forward, up} = listenerOrientation(yaw, pitch);
  if (listener.positionX) {
    const time = context.currentTime;
    listener.positionX.setValueAtTime(position.x, time); listener.positionY.setValueAtTime(position.y, time);
    listener.positionZ.setValueAtTime(position.z, time);
    listener.forwardX.setValueAtTime(forward.x, time); listener.forwardY.setValueAtTime(forward.y, time);
    listener.forwardZ.setValueAtTime(forward.z, time);
    listener.upX.setValueAtTime(up.x, time); listener.upY.setValueAtTime(up.y, time); listener.upZ.setValueAtTime(up.z, time);
  } else {
    listener.setPosition(position.x, position.y, position.z);
    listener.setOrientation(forward.x, forward.y, forward.z, up.x, up.y, up.z);
  }
}

export function spatialChain(context: BaseAudioContext, sound: SpatialSound, profile: SpatialAudioProfile = {}) {
  const panner = context.createPanner();
  panner.panningModel = profile.panningModel ?? 'HRTF'; panner.distanceModel = 'inverse';
  panner.refDistance = 3; panner.maxDistance = sound.range ?? 55; panner.rolloffFactor = sound.distanceMapped ? 0 : .7;
  const position = sound.path?.apparentPosition ?? sound.position;
  panner.positionX.value = position.x; panner.positionY.value = position.y; panner.positionZ.value = position.z;
  const filter = context.createBiquadFilter();
  filter.type = 'lowpass'; filter.frequency.value = sound.path?.lowpass ?? (sound.occluded ? 1600 : 18000);
  filter.Q.value = .3;
  const gain = context.createGain(); gain.gain.value = sound.path?.gain ?? (sound.occluded ? .58 : 1);
  filter.connect(gain); gain.connect(panner);
  // Downmix after spatialization, then let the destination duplicate the mono signal.
  const mono = profile.monoOutput ? context.createGain() : undefined;
  if (mono) {mono.channelCount = 1; mono.channelCountMode = 'explicit'; mono.channelInterpretation = 'speakers'; panner.connect(mono);}
  return {input: filter, output: mono ?? panner, dispose: () => {filter.disconnect(); gain.disconnect(); panner.disconnect(); mono?.disconnect();}};
}

const distance = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
function blockedBox(ax: number, ay: number, az: number, dx: number, dy: number, dz: number,
  minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number) {
  let near = 0, far = 1;
  if (Math.abs(dx) < 1e-9) {if (ax <= minX || ax >= maxX) return false;}
  else {
    const x = (minX - ax) / dx, y = (maxX - ax) / dx;
    const lo = x < y ? x : y, hi = x < y ? y : x;
    if (lo > near) near = lo; if (hi < far) far = hi;
    if (far <= near) return false;
  }
  if (Math.abs(dy) < 1e-9) {if (ay <= minY || ay >= maxY) return false;}
  else {
    const x = (minY - ay) / dy, y = (maxY - ay) / dy;
    const lo = x < y ? x : y, hi = x < y ? y : x;
    if (lo > near) near = lo; if (hi < far) far = hi;
    if (far <= near) return false;
  }
  if (Math.abs(dz) < 1e-9) {if (az <= minZ || az >= maxZ) return false;}
  else {
    const x = (minZ - az) / dz, y = (maxZ - az) / dz;
    const lo = x < y ? x : y, hi = x < y ? y : x;
    if (lo > near) near = lo; if (hi < far) far = hi;
    if (far <= near) return false;
  }
  return far > .001 && near < .999;
}

function anyBlocked(a: Vec, b: Vec, bounds: Float64Array, count: number) {
  const ax = a.x, ay = a.y, az = a.z;
  const dx = b.x - ax, dy = b.y - ay, dz = b.z - az;
  for (let i = 0, base = 0; i < count; i++, base += 6) {
    if (blockedBox(ax, ay, az, dx, dy, dz,
      bounds[base], bounds[base + 1], bounds[base + 2], bounds[base + 3], bounds[base + 4], bounds[base + 5])) return true;
  }
  return false;
}

/** Small visibility graph around nearby solid corners, not Source 2 acoustic portals. */
export class AcousticScene {
  private boxes: AcousticBox[] = [];
  private bounds = new Float64Array(0);
  private cache = new Map<string, {at: number; value: AcousticPath}>();
  private readonly costs = new Float64Array(20);
  private readonly parents = new Int32Array(20);
  private readonly visited = new Uint8Array(20);
  computations = 0;
  constructor(boxes: readonly AcousticBox[] = [], readonly reverb: ReverbProfile = 'outdoor') {this.setBoxes(boxes);}
  setBoxes(boxes: readonly AcousticBox[]) {
    const count = Math.min(boxes.length, 128);
    this.boxes = new Array(count);
    const bounds = new Float64Array(count * 6);
    for (let i = 0; i < count; i++) {
      const box = boxes[i], cx = box.center.x, cy = box.center.y, cz = box.center.z;
      const sx = box.size.x, sy = box.size.y, sz = box.size.z;
      this.boxes[i] = {center: {x: cx, y: cy, z: cz}, size: {x: sx, y: sy, z: sz}};
      const b = i * 6;
      bounds[b] = cx - sx / 2; bounds[b + 1] = cy - sy / 2; bounds[b + 2] = cz - sz / 2;
      bounds[b + 3] = cx + sx / 2; bounds[b + 4] = cy + sy / 2; bounds[b + 5] = cz + sz / 2;
    }
    this.bounds = bounds;
    this.cache.clear();
  }
  resolve(listener: Vec, source: Vec, now = 0): AcousticPath {
    const key = `${Math.round(listener.x * 4)},${Math.round(listener.y * 4)},${Math.round(listener.z * 4)},${Math.round(source.x * 4)},${Math.round(source.y * 4)},${Math.round(source.z * 4)}`;
    const cached = this.cache.get(key);
    if (cached && now >= cached.at && now - cached.at < .1) return {...cached.value, apparentPosition: {...cached.value.apparentPosition}};
    this.computations++;
    const direct = distance(listener, source);
    const bounds = this.bounds, boxCount = this.boxes.length;
    const sx = source.x, sy = source.y, sz = source.z;
    const dx = listener.x - sx, dy = listener.y - sy, dz = listener.z - sz;
    let b0 = -1, b1 = -1, b2 = -1, blockerCount = 0;
    for (let i = 0, base = 0; i < boxCount; i++, base += 6) {
      if (blockedBox(sx, sy, sz, dx, dy, dz,
        bounds[base], bounds[base + 1], bounds[base + 2], bounds[base + 3], bounds[base + 4], bounds[base + 5])) {
        if (blockerCount === 0) b0 = i;
        else if (blockerCount === 1) b1 = i;
        else if (blockerCount === 2) b2 = i;
        blockerCount++;
        if (blockerCount >= 3) break;
      }
    }
    let value: AcousticPath = {distance: direct, gain: 1, lowpass: 18000,
      delay: Math.min(.18, direct / 343), apparentPosition: {...source}, routed: false, reverb: this.reverb};
    if (blockerCount > 0) {
      const nodes: Vec[] = [{x: sx, y: sy, z: sz}, {x: listener.x, y: listener.y, z: listener.z}];
      const y = Math.max(sy, listener.y);
      for (let k = 0; k < blockerCount; k++) {
        const box = this.boxes[k === 0 ? b0 : k === 1 ? b1 : b2];
        const hx = box.size.x / 2 + .08, hz = box.size.z / 2 + .08;
        nodes.push(
          {x: box.center.x - hx, y, z: box.center.z - hz},
          {x: box.center.x - hx, y, z: box.center.z + hz},
          {x: box.center.x + hx, y, z: box.center.z - hz},
          {x: box.center.x + hx, y, z: box.center.z + hz},
          {x: box.center.x, y: box.center.y + box.size.y / 2 + .08, z: box.center.z},
        );
      }
      const n = nodes.length;
      const costs = this.costs, parents = this.parents, visited = this.visited;
      for (let i = 0; i < n; i++) {costs[i] = Infinity; parents[i] = -1; visited[i] = 0;}
      costs[0] = 0;
      for (let step = 0; step < n; step++) {
        let best = -1;
        for (let i = 0; i < n; i++) if (!visited[i] && (best < 0 || costs[i] < costs[best])) best = i;
        if (best < 0 || !Number.isFinite(costs[best]) || best === 1) break;
        visited[best] = 1;
        const fromNode = nodes[best], baseCost = costs[best];
        for (let i = 0; i < n; i++) {
          if (visited[i]) continue;
          const cost = baseCost + distance(fromNode, nodes[i]);
          if (cost >= costs[i] || anyBlocked(fromNode, nodes[i], bounds, boxCount)) continue;
          costs[i] = cost; parents[i] = best;
        }
      }
      const routed = Number.isFinite(costs[1]) && costs[1] <= direct * 1.8 + 3;
      const length = routed ? costs[1] : direct;
      value = {distance: length, gain: routed ? Math.max(.2, .72 * Math.exp(-(length - direct) * .08)) : .32,
        lowpass: routed ? 4800 : 1300, delay: Math.min(.18, length / 343),
        apparentPosition: {...(routed ? nodes[parents[1]] : source)}, routed, reverb: this.reverb};
    }
    if (this.cache.size >= 128) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(key, {at: now, value});
    return {...value, apparentPosition: {...value.apparentPosition}};
  }
  get cacheSize() {return this.cache.size;}
  clear() {this.cache.clear();}
}

export const reverbTaps: Record<ReverbProfile, readonly (readonly [number, number])[]> = {
  outdoor: [[.043, .045], [.083, .025]],
  room: [[.029, .13], [.061, .09], [.113, .055]],
  warehouse: [[.067, .16], [.137, .11], [.229, .075]],
};

/** Shared, feed-forward early reflections: no convolution, per-voice IR, or feedback loop. */
export class AcousticReverb {
  private buses = new Map<ReverbProfile, {input: GainNode; nodes: AudioNode[]}>();
  constructor(private context: BaseAudioContext, private output: AudioNode) {}
  input(profile: ReverbProfile) {
    const old = this.buses.get(profile); if (old) return old.input;
    const input = this.context.createGain(), filter = this.context.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 4200; input.connect(filter);
    const nodes: AudioNode[] = [input, filter];
    for (const [seconds, level] of reverbTaps[profile]) {
      const delay = this.context.createDelay(.3), gain = this.context.createGain();
      delay.delayTime.value = seconds; gain.gain.value = level;
      filter.connect(delay); delay.connect(gain); gain.connect(this.output); nodes.push(delay, gain);
    }
    this.buses.set(profile, {input, nodes}); return input;
  }
  dispose() {for (const bus of this.buses.values()) for (const node of bus.nodes) node.disconnect(); this.buses.clear();}
}
