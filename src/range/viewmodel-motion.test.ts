import {describe, expect, it} from 'vitest';
import {Euler, Group, Quaternion, Vector3} from 'three';
import {DEG, UNIT} from './actor-physics';
import {ViewmodelMotion, sourceAngleVectors, type SourceAngles, type SourceVector} from './viewmodel-motion';
import {recoilView} from './view-recoil';
import native from '../../docs/evidence/viewmodel-bob-native.json';

type Row = {case: string; zoomed: boolean; maxSpeed: number; samples: {dt: number; velocity: SourceVector; grounded: boolean;
  base: SourceAngles; bodyYaw: number; out: {origin: SourceVector; angles: SourceAngles; cycle: number; smooth: number[]; bob: SourceVector; air: number}}[]};
const TOL = 1e-9;
const wrap = (degrees: number) => ((degrees % 360) + 540) % 360 - 180;

describe('native weapon bob (client 2000930)', () => {
  for (const row of native.rows as Row[]) it(`replays every native frame: ${row.case}`, () => {
    const motion = new ViewmodelMotion();
    let worst = {origin: 0, angle: 0, state: 0};
    for (const sample of row.samples) {
      const {origin, angles} = motion.step(sample.base, sample.grounded, {velocity: sample.velocity, bodyYaw: sample.bodyYaw,
        maxSpeed: row.maxSpeed, dt: sample.dt, zoomed: row.zoomed});
      const out = sample.out;
      worst = {
        origin: Math.max(worst.origin, ...origin.map((value, i) => Math.abs(value - out.origin[i]))),
        angle: Math.max(worst.angle, ...angles.map((value, i) => Math.abs(wrap(value - out.angles[i])))),
        state: Math.max(worst.state, Math.abs(motion.cycle - out.cycle), Math.abs(motion.air - out.air),
          ...motion.smooth.map((value, i) => Math.abs(value - out.smooth[i])), ...motion.bob.map((value, i) => Math.abs(value - out.bob[i]))),
      };
    }
    // Source units and degrees. The port reproduces every float32 step; the oracle's sin/cos shims are float32 rounded.
    expect(worst.origin).toBeLessThan(TOL);
    expect(worst.angle).toBeLessThan(TOL);
    expect(worst.state).toBeLessThan(TOL);
  });

  it('moves the gun while running and settles when stopped', () => {
    const forward = (native.rows as Row[]).find(row => row.case === 'forward60')!;
    const running = forward.samples[45].out, stopped = forward.samples[forward.samples.length - 1].out;
    expect(Math.hypot(...running.bob)).toBeGreaterThan(.5);
    expect(Math.hypot(...stopped.bob)).toBeLessThan(.05);
  });

  it('matches AngleVectors axes', () => {
    const {forward, side, up} = sourceAngleVectors([0, 0, 0]);
    expect(forward).toEqual([1, 0, -0]); expect(side).toEqual([0, 1, 0]); expect(up).toEqual([0, 0, 1]);
  });
});

describe('weapon bob in the trainer weapon scene', () => {
  it('converts Source offsets and angles into the camera-relative model transform', () => {
    const view = {...recoilView(.7, -.2, {pitch: 0, yaw: 0}), roll: .05};
    const camera = new Quaternion().setFromEuler(new Euler(view.pitch, view.yaw, view.roll, 'YXZ'));
    const reference = new ViewmodelMotion(), motion = new ViewmodelMotion(), model = new Group();
    // Trainer forward at yaw .7 is (-sin, 0, -cos); Source velocity is (cos, sin, 0) * speed at the same yaw.
    const speed = 215 * UNIT, trainerVelocity = {x: -Math.sin(.7) * speed, y: 0, z: -Math.cos(.7) * speed};
    for (let i = 0; i < 40; i++) {
      model.position.set(0, 0, 0);
      motion.apply(model, view, true, {velocity: trainerVelocity, bodyYaw: .7, maxSpeed: 215, dt: 1 / 60, zoomed: false});
      const expected = reference.step([-view.pitch / DEG, view.yaw / DEG, -view.roll / DEG], true,
        {velocity: [Math.cos(.7) * 215, Math.sin(.7) * 215, 0], bodyYaw: .7 / DEG, maxSpeed: 215, dt: 1 / 60, zoomed: false});
      const world = model.position.clone().applyQuaternion(camera);
      const source = new Vector3(-expected.origin[1], expected.origin[2], -expected.origin[0]).multiplyScalar(UNIT);
      expect(world.distanceTo(source)).toBeLessThan(1e-6);
      const modelWorld = camera.clone().multiply(model.quaternion);
      const target = new Quaternion().setFromEuler(new Euler(-expected.angles[0] * DEG, expected.angles[1] * DEG, -expected.angles[2] * DEG, 'YXZ'));
      expect(modelWorld.angleTo(target) / DEG).toBeLessThan(1e-3);
    }
    expect(model.position.length()).toBeGreaterThan(.2 * UNIT);
  });

  it('leaves the model at rest without a movement frame, as before', () => {
    const motion = new ViewmodelMotion(), model = new Group();
    model.position.set(0, 0, 0); motion.apply(model, recoilView(0, 0, {pitch: 0, yaw: 0}), true);
    expect(model.position.length()).toBe(0);
  });
});

import swayNative from '../../docs/evidence/viewmodel-sway-native.json';
import {LookHistory} from './viewmodel-motion';

type SwayRow = {case: string; maxSpeed: number; samples: {dt: number; now: number; rate: SourceVector; velocity: SourceVector; grounded: boolean;
  base: SourceAngles; out: {origin: SourceVector; angles: SourceAngles; sway: SourceVector; swayTime: number}}[]};

describe('native look sway (client 2000930)', () => {
  for (const row of swayNative.rows as unknown as SwayRow[]) it(`replays every native frame: ${row.case}`, () => {
    const motion = new ViewmodelMotion(), history = new LookHistory();
    let worst = 0, rateError = 0;
    for (const sample of row.samples) {
      // The 64 Hz writer: wrapped difference to the entry four ticks older, times 16.
      const rate = history.sample(sample.now, sample.base[0], sample.base[1]);
      rateError = Math.max(rateError, ...rate.map((value, i) => Math.abs(value - sample.rate[i])));
      const {origin, angles} = motion.step(sample.base, sample.grounded, {velocity: sample.velocity, bodyYaw: sample.base[1],
        maxSpeed: row.maxSpeed, dt: sample.dt, zoomed: false}, {rate: sample.rate, now: sample.now});
      worst = Math.max(worst, ...origin.map((value, i) => Math.abs(value - sample.out.origin[i])),
        ...angles.map((value, i) => Math.abs(wrap(value - sample.out.angles[i]))),
        ...motion.sway.map((value, i) => Math.abs(value - sample.out.sway[i])), Math.abs(motion.swayTime - sample.out.swayTime));
    }
    // The generator subtracts double angles before rounding; the port stores float32 angles as the history does.
    expect(rateError).toBeLessThan(2e-4);
    expect(worst).toBeLessThan(TOL);
  });

  it('lags the weapon behind a flick and recentres after it', () => {
    const flick = (swayNative.rows as unknown as SwayRow[]).find(row => row.case === 'flickRight')!;
    expect(Math.hypot(...flick.samples[10].out.origin)).toBeGreaterThan(.3);
    expect(Math.hypot(...flick.samples[flick.samples.length - 1].out.origin)).toBeLessThan(.01);
  });
});

import burstNative from '../../docs/evidence/viewmodel-burst-native.json';
import {burstMotion} from './viewmodel-motion';

type BurstRow = {case: string; maxSpeed: number; samples: {dt: number; now: number; burst: boolean; changeTime: number; velocity: SourceVector;
  base: SourceAngles; out: {origin: SourceVector; angles: SourceAngles; burstState: number}}[]};

describe('native burst-mode weapon motion (client 2000930)', () => {
  for (const row of burstNative.rows as unknown as BurstRow[]) it(`replays every native frame: ${row.case}`, () => {
    const motion = new ViewmodelMotion();
    let worst = 0;
    for (const sample of row.samples) {
      const {origin, angles} = motion.step(sample.base, true, {velocity: sample.velocity, bodyYaw: sample.base[1], maxSpeed: row.maxSpeed,
        dt: sample.dt, zoomed: false, burst: {on: sample.burst, sinceChange: Math.fround(sample.now - sample.changeTime)}}, {rate: [0, 0, 0], now: sample.now});
      worst = Math.max(worst, ...origin.map((value, i) => Math.abs(value - sample.out.origin[i])),
        ...angles.map((value, i) => Math.abs(wrap(value - sample.out.angles[i]))), Math.abs(motion.burstState - sample.out.burstState));
    }
    expect(worst).toBeLessThan(TOL);
  });

  it('applies only to burst weapons and measures time since the last switch', () => {
    expect(burstMotion({id: 'ak47', burst: false, burstChangedAt: -Infinity}, 3)).toBeUndefined();
    expect(burstMotion({id: 'glock', burst: true, burstChangedAt: 2.5}, 3)).toEqual({on: true, sinceChange: .5});
    expect(burstMotion({id: 'famas', burst: false, burstChangedAt: -Infinity}, 3)!.sinceChange).toBe(Infinity);
  });
});
