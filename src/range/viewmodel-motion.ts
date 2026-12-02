import {Euler, Quaternion, Vector3} from 'three';
import {DEG, UNIT} from './actor-physics';
import {applyViewmodelRecoil, type recoilView} from './view-recoil';
import {gameData} from './config';

const f = Math.fround;
const AIR_STEP = f(.1), AIR_PITCH = f(.2), AIR_DROP = f(.4), PITCH_LIMIT = f(89.999);
const ALPHA_TIME = f(.03), ALPHA_LONG = f(.8), CYCLE_TIME = f(.32), CYCLE_TIME_ZOOMED = f(.65), ZOOMED_AMPLITUDE = f(.8);
const PI = f(Math.PI), RADIANS = f(Math.PI / 180);
const TINY = f(1e-17), HUGE = f(1e17);
const SWAY_SMOOTHING = f(15), SWAY_ANGLE = f(.075), HISTORY_RATE = 64, HISTORY_LOOKBACK = 4, RATE_SCALE = f(16);

export type SourceVector = [number, number, number];
/** Source angles in degrees: pitch (positive down), yaw, roll. */
export type SourceAngles = [number, number, number];
export type BobState = {air: number; cycle: number; smooth: [number, number, number, number]; bob: SourceVector};
/** Look sway input: the angle-history rate (degrees/second) and the global clock. */
export type LookFrame = {rate: SourceVector; now: number};

const wrapDegrees = (degrees: number) => f(degrees - Math.round(degrees / 360) * 360);

/**
 * The player's 64 Hz eye-angle history (four slots behind the newest): rate is the
 * wrapped difference to the entry 1/16 s older, times 16. Passes 25-30 replay this
 * arithmetic exactly; the writer's phase against the trainer's 128 Hz steps is not bound.
 */
export class LookHistory {
  private readonly angles: [number, number][] = [];
  private tick?: number;
  reset() {this.angles.length = 0; this.tick = undefined;}
  /** Source pitch/yaw in degrees at simulation time `time`. */
  sample(time: number, pitch: number, yaw: number): SourceVector {
    const tick = Math.floor(time * HISTORY_RATE + 1e-9), entry: [number, number] = [f(pitch), f(yaw)];
    if (this.tick === undefined || tick < this.tick || tick - this.tick > HISTORY_LOOKBACK * 4) {
      this.angles.length = 0;
      for (let i = 0; i <= HISTORY_LOOKBACK; i++) this.angles.push(entry);
    } else for (let i = this.tick; i < tick; i++) {
      this.angles.push(entry);
      if (this.angles.length > HISTORY_LOOKBACK + 1) this.angles.shift();
    }
    this.tick = tick;
    const newest = this.angles[this.angles.length - 1], oldest = this.angles[0];
    return [f(wrapDegrees(f(newest[0] - oldest[0])) * RATE_SCALE), f(wrapDegrees(f(newest[1] - oldest[1])) * RATE_SCALE), 0];
  }
}
export type BobFrame = {
  /** FL_ONGROUND. */
  grounded?: boolean;
  /** Evaluated velocity, Source units/s in Source world axes (x forward at yaw 0, y left, z up). */
  velocity: SourceVector;
  /** Player body yaw in Source degrees (the scene node's absolute rotation about z). */
  bodyYaw: number;
  /** m_flMaxSpeed for the current weapon mode, Source units/s. */
  maxSpeed: number;
  /** Seconds since the previous HUD update. */
  dt: number;
  /** Scoped weapon at a zoom level above 0: slower, smaller bob. */
  zoomed: boolean;
  /** Burst weapons (m_bHasBurstMode): current mode and seconds since it last changed. */
  burst?: {on: boolean; sinceChange: number};
};

const sincos = (degrees: number) => {
  const x = f(degrees * RADIANS);
  return [f(Math.sin(x)), f(Math.cos(x))] as const;
};

/** libclient AngleVectors (2000930, 0x23b4580): forward, the second (left-pointing) axis, up. */
export function sourceAngleVectors([pitch, yaw, roll]: SourceAngles) {
  const [sp, cp] = sincos(pitch), [sy, cy] = sincos(yaw), [sr, cr] = sincos(roll);
  const spsr = f(sp * sr), spcr = f(sp * cr);
  return {
    forward: [f(cy * cp), f(sy * cp), -sp] as SourceVector,
    side: [f(f(-sy * cr) + f(cy * spsr)), f(f(cr * cy) + f(sy * spsr)), f(sr * cp)] as SourceVector,
    up: [f(f(cy * spcr) + f(sr * sy)), f(f(sy * spcr) + f(-sr * cy)), f(cr * cp)] as SourceVector,
  };
}

/** Rotate a world vector into the body frame: native conjugate-quaternion rotation in float32. */
function bodyLocal(v: SourceVector, bodyYaw: number): SourceVector {
  const half = bodyYaw * Math.PI / 360;
  let qx = -0, qy = -0, qz = -f(Math.sin(half)), qw = f(Math.cos(half));
  const length = f(Math.sqrt(f(f(f(qx * qx) + f(qy * qy)) + f(f(qz * qz) + f(qw * qw)))));
  if (length === 0) {qx = qy = qz = 0; qw = 1;}
  else {qx = f(qx / length); qy = f(qy / length); qz = f(qz / length); qw = f(qw / length);}
  const [vx, vy, vz] = v;
  const t0 = f(2 * f(f(vz * qy) - f(vy * qz))), t1 = f(2 * f(f(vx * qz) - f(vz * qx))), t2 = f(2 * f(f(vy * qx) - f(vx * qy)));
  const c0 = f(f(t2 * qy) - f(t1 * qz)), c1 = f(f(t0 * qz) - f(t2 * qx)), c2 = f(f(t1 * qx) - f(t0 * qy));
  return [f(f(f(qw * t0) + vx) + c0), f(f(f(qw * t1) + vy) + c1), f(f(f(qw * t2) + vz) + c2)];
}

const toward = (value: number, target: number, alpha: number) => f(f(f(target - value) * alpha) + value);
/** libclient 0x23b5810: (1 - cos(pi x)) / 2. */
const ease = (x: number) => f(f(1 - f(Math.cos(f(x * PI)))) * f(.5));
const BURST_KICK = f(.3), BURST_PEAK = f(.15), BURST_RATE = f(4), BURST_DROP = f(.2);

/**
 * Native HUD weapon motion (client 2000930, 0x1fa68cb..0x1fa6f9c): the air
 * state, then velocity bob. It advances once per displayed HUD update and
 * changes the model's origin and angles only; the camera is untouched.
 * Burst weapons add their mode-switch motion before the bob; look sway follows it.
 */
export class ViewmodelMotion implements BobState {
  air = 0;
  cycle = 0;
  smooth: [number, number, number, number] = [0, 0, 0, 0];
  bob: SourceVector = [0, 0, 0];
  sway: SourceVector = [0, 0, 0];
  swayTime = 0;
  burstState = 0;
  private clock = 0;
  readonly history = new LookHistory();
  private readonly euler = new Euler(0, 0, 0, 'YXZ');
  private readonly inverseCamera = new Quaternion();
  private readonly offset = new Vector3();

  /** Kept for the air-only callers and tests. */
  get amount() {return this.air;}
  set amount(value: number) {this.air = value;}

  reset() {
    this.air = 0; this.cycle = 0; this.smooth = [0, 0, 0, 0]; this.bob = [0, 0, 0];
    this.sway = [0, 0, 0]; this.swayTime = 0; this.burstState = 0; this.clock = 0; this.history.reset();
  }

  /** One native update. Returns the Source origin offset and the model's Source angles. */
  step(base: SourceAngles, grounded: boolean, frame?: Omit<BobFrame, 'grounded'>, look?: LookFrame): {origin: SourceVector; angles: SourceAngles} {
    let [pitch, yaw, roll] = base.map(f) as SourceAngles;
    const origin: SourceVector = [0, 0, 0];
    const target = grounded ? 0 : f(2), gap = f(target - this.air);
    this.air = gap > AIR_STEP ? f(this.air + AIR_STEP) : gap < -AIR_STEP ? f(this.air - AIR_STEP) : target;
    pitch = f(pitch - f(this.air * AIR_PITCH));
    origin[2] = f(origin[2] - f(AIR_DROP * this.air));
    if (frame?.burst) {
      // Burst weapons (0x1fa7620..): a 0.3 s pitch/roll hump after switching mode
      // (right-handed model), and a 0.2 unit drop eased in while burst mode is on.
      const since = f(frame.burst.sinceChange);
      if (since > 0 && BURST_KICK > since) {
        const kick = ease(f(1 - f(f(Math.abs(f(since - BURST_PEAK))) / BURST_PEAK)));
        roll = f(-kick + roll); pitch = f(kick + pitch);
      }
      const stepSize = f(BURST_RATE * f(frame.dt)), target = frame.burst.on ? 1 : 0, gap = f(target - this.burstState);
      this.burstState = gap > stepSize ? f(stepSize + this.burstState) : -stepSize > gap ? f(this.burstState - stepSize) : target;
      origin[2] = f(origin[2] - f(ease(this.burstState) * BURST_DROP));
    }
    if (frame) {
      const dt = f(frame.dt);
      let alpha = f(dt / ALPHA_TIME);
      if (1 < alpha) alpha = ALPHA_LONG;
      const [lx, ly, lz] = bodyLocal(frame.velocity.map(f) as SourceVector, frame.bodyYaw);
      const lx2 = f(lx * lx), ly2 = f(ly * ly);
      const fraction = Math.min(f(f(Math.sqrt(f(lx2 + ly2))) / f(frame.maxSpeed)), 1);
      const speed = f(Math.sqrt(f(f(f(lz * lz) + ly2) + lx2)));
      let direction: SourceVector = [0, 0, 0];
      if (speed >= TINY && speed <= HUGE) {
        const inverse = f(1 / speed);
        direction = [f(lx * inverse), f(ly * inverse), f(lz * inverse)];
      } else if (speed !== 0) {
        direction = [lx, ly, lz].map(value => f(value / speed)) as SourceVector;
      }
      const goal = [f(direction[0] * fraction), f(direction[1] * fraction), f(direction[2] * fraction), fraction];
      this.smooth = this.smooth.map((value, index) => toward(value, goal[index], alpha)) as BobState['smooth'];
      const weight = this.smooth[3];
      const amplitude = frame.zoomed ? ZOOMED_AMPLITUDE : 1;
      this.cycle = f(f(f(f(dt / (frame.zoomed ? CYCLE_TIME_ZOOMED : CYCLE_TIME)) * weight) * PI) + this.cycle);
      const sine = f(Math.sin(this.cycle)), cosine = f(Math.cos(this.cycle));
      const swing = f(f(amplitude * weight) * sine);
      const groundFactor = grounded ? 1 : 0;
      const lift = f(f(f(.1) * swing) * groundFactor);
      const sway = f(f(f(.15) * swing) * groundFactor);
      const dip = f(f(.12) * f(swing * cosine));
      const goals: SourceVector = [
        f(f(-2 * Math.abs(this.smooth[0])) + lift),
        f(f(f(.4) * this.smooth[1]) + sway),
        f(dip - f(weight * f(.5))),
      ];
      this.bob = this.bob.map((value, index) => toward(value, goals[index], alpha)) as SourceVector;
      const axes = sourceAngleVectors([pitch, yaw, roll]);
      for (const [amount, axis] of [[this.bob[0], axes.forward], [this.bob[1], axes.side], [this.bob[2], axes.up]] as const)
        for (let i = 0; i < 3; i++) origin[i] = f(f(amount * axis[i]) + origin[i]);
      roll = f(roll + f(f(.5) * this.bob[2]));
      pitch = f(pitch - f(f(.4) * this.bob[2]));
      yaw = f(yaw - f(f(.3) * this.bob[1]));
      yaw = f(f(f(f(yaw + 360) + 180) % 360) - 180);
    }
    pitch = -PITCH_LIMIT > pitch ? -PITCH_LIMIT : Math.min(PITCH_LIMIT, pitch);
    if (look) {
      // Look sway (0x1fa6f9c..0x1fa710b): smooth the history rate on the global
      // clock, then move the origin by Forward(A - .075 rate) - Forward(A). No rotation.
      const now = f(look.now);
      if (this.swayTime > 0) {
        const blend = Math.min(Math.max(f(f(now - this.swayTime) * SWAY_SMOOTHING), 0), 1);
        this.sway = this.sway.map((value, index) => toward(value, f(look.rate[index]), blend)) as SourceVector;
      }
      this.swayTime = now;
      const lagged = sourceAngleVectors([f(pitch - f(this.sway[0] * SWAY_ANGLE)), f(yaw - f(this.sway[1] * SWAY_ANGLE)),
        f(roll - f(this.sway[2] * SWAY_ANGLE))]).forward;
      const current = sourceAngleVectors([pitch, yaw, roll]).forward;
      for (let i = 0; i < 3; i++) origin[i] = f(f(lagged[i] - current[i]) + origin[i]);
    }
    return {origin, angles: [pitch, yaw, roll]};
  }

  /**
   * Place the weapon in the stationary weapon scene. `frame` velocity is in
   * trainer world metres/second (y up) and bodyYaw in trainer radians; without
   * it only the air state applies (the earlier behaviour).
   */
  apply(model: {position: Vector3; quaternion: Quaternion}, view: ReturnType<typeof recoilView>, grounded: boolean,
    frame?: {velocity: {x: number; y: number; z: number}; bodyYaw: number; maxSpeed: number; dt: number; zoomed: boolean;
      /** Eye angles (trainer radians) and simulation time for the 64 Hz look history. */
      eye?: {pitch: number; yaw: number}; time?: number; burst?: {on: boolean; sinceChange: number}}) {
    const base: SourceAngles = [-view.pitch / DEG, view.yaw / DEG, -view.roll / DEG];
    let look: LookFrame | undefined;
    if (frame?.eye && frame.time !== undefined) {
      this.clock += Math.max(0, frame.dt);
      look = {rate: this.history.sample(frame.time, -frame.eye.pitch / DEG, frame.eye.yaw / DEG), now: this.clock};
    }
    const {origin, angles} = this.step(base, grounded, frame && {maxSpeed: frame.maxSpeed, dt: frame.dt, zoomed: frame.zoomed, burst: frame.burst,
      bodyYaw: frame.bodyYaw / DEG, velocity: [-frame.velocity.z / UNIT, -frame.velocity.x / UNIT, frame.velocity.y / UNIT]}, look);
    // Yaw and roll as deltas, so wrapping never turns the model a full circle.
    const yawDelta = ((angles[1] - base[1] + 540) % 360) - 180;
    applyViewmodelRecoil(model.quaternion, view, -angles[0] * DEG, view.yaw + yawDelta * DEG, view.roll - (angles[2] - f(base[2])) * DEG);
    this.inverseCamera.setFromEuler(this.euler.set(view.pitch, view.yaw, view.roll)).invert();
    this.offset.set(-origin[1], origin[2], -origin[0]).multiplyScalar(UNIT).applyQuaternion(this.inverseCamera);
    model.position.add(this.offset);
  }
}

/** Burst-mode input for weapons whose vdata has m_bHasBurstMode (Glock, FAMAS). */
export function burstMotion(actions: {id: string; burst: boolean; burstChangedAt: number}, time: number) {
  if (actions.id === 'knife' || !gameData.weapons[actions.id as keyof typeof gameData.weapons]?.hasBurst) return undefined;
  return {on: actions.burst, sinceChange: f(f(time) - f(actions.burstChangedAt))};
}
