import {expect, test} from '@playwright/test';
import nativeModel from '../docs/evidence/reaudit-viewmodel-native.json' with {type: 'json'};
import nativeAir from '../docs/evidence/reaudit-viewmodel-air-native.json' with {type: 'json'};

for (const mode of ['duel', 'guided'] as const) {
  test(`${mode}: native camera kick responds on the first rendered frame and decays between ticks`, async ({page}, info) => {
    test.setTimeout(180000);
    test.skip(info.project.name !== 'chromium');
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(mode => {
      localStorage.setItem('spraylab.range.v2', JSON.stringify({mode, weapon: 'ak47', quality: 'performance',
        autoFullscreen: false, follow: true, frameLimit: 0, volume: 0, sensitivity: 1, dpi: 800, resolution: '1920x1440', protectShortcuts: false}));
      localStorage.setItem('spraylab.duel.v1', JSON.stringify({botCount: 1, skill: 1, shortcutProtection: false}));
    }, mode);
    await page.goto('/');
    const canvas = page.locator(mode === 'duel' ? 'canvas[data-duel]' : 'canvas[data-range]');
    await expect(canvas).toBeVisible();
    await page.evaluate(async mode => {
      const path = mode === 'duel' ? '/src/range/duel/DuelEngine.ts' : '/src/range/engine.ts';
      const url = performance.getEntriesByType('resource').find(entry => new URL(entry.name).pathname === path)!.name;
      const module = await import(/* @vite-ignore */ url);
      const prototype = (mode === 'duel' ? module.DuelEngine : module.RangeEngine).prototype, tick = prototype.tick;
      prototype.tick = function(time: number) {(window as any).punchEngine = this; return tick.call(this, time);};
    }, mode);
    await page.waitForFunction(mode => {
      const e = (window as any).punchEngine;
      return e && (mode === 'duel' ? e.motionReady && e.worldLoading.size === 0 && e.viewRoot.children.length
        : e.loadedTarget && e.modelCache.has('ak47'));
    }, mode);
    const enter = page.getByRole('button', {name: mode === 'duel' ? 'Enter duel' : 'Enter range', exact: true});
    await expect(enter).toBeEnabled(); await enter.click();
    await page.waitForFunction(() => document.pointerLockElement === (window as any).punchEngine.renderer.domElement);
    await expect(enter).toBeHidden();
    await page.evaluate(mode => {
      const e = (window as any).punchEngine;
      cancelAnimationFrame(e.frame);
      // Drive simulation time explicitly so software WebGL cannot turn this
      // into a frame-rate benchmark. Buttons still use the real DOM bind path.
      e.inputClock.advance = () => {};
      e.sim.accumulator = 0;
      if (mode === 'duel') {
        e.sim.actors[1].weapon.ammo = 0; e.sim.actors[1].weapon.reserve = 0;
        const actor = e.sim.actors[0];
        actor.yaw = Math.PI; actor.pitch = 0;
        actor.command.yawDelta = actor.command.pitchDelta = 0;
        e.report();
      } else {e.sim.yaw = Math.PI; e.sim.pitch = 0;}
      e.renderer.domElement.focus();
    }, mode);
    // Pointer lock is already active: moving to coordinates would also turn aim.
    await page.mouse.down(); await page.mouse.up();
    const sample = async (elapsed: number) => page.evaluate(async ({mode, elapsed}) => {
      const e = (window as any).punchEngine;
      const path = '/src/range/crosshair-follow.ts';
      const {followCrosshairDirection, followCrosshairOffset} = await import(/* @vite-ignore */ path);
      e.sim.advance(elapsed); e.tick(performance.now() + 1000); cancelAnimationFrame(e.frame);
      const actor = mode === 'duel' ? e.sim.actors[0] : e.sim;
      const recovery = mode === 'duel' ? actor.weapon.recovery : actor.recovery;
      const recoil = recovery.predict(e.sim.accumulator), degrees = 180 / Math.PI;
      const expectedTransform = (shown: any) => {
        const point = e.camera.position.clone().copy(followCrosshairDirection(actor.yaw, actor.pitch, shown))
          .multiplyScalar(10).add(e.camera.position).project(e.camera);
        const offset = followCrosshairOffset(point, e.width, e.height);
        return `translate(${offset.x}px, ${offset.y}px)`;
      };
      return {kickPitch: (e.camera.rotation.x - actor.pitch) * degrees - recoil.pitch * .45,
        kickYaw: (actor.yaw - e.camera.rotation.y) * degrees - recoil.yaw * .45,
        crosshair: e.crosshair.style.transform, expectedCrosshair: expectedTransform(recoil), staleCrosshair: expectedTransform(recovery.recoil),
        pitch: actor.pitch, yaw: actor.yaw,
        ammo: mode === 'duel' ? actor.weapon.ammo : actor.loadedAmmo};
    }, {mode, elapsed});
    const first = await sample(0);
    // First native AK impulse: 0.055 times its recoil magnitude, before trig.
    expect(first.kickPitch).toBeCloseTo(1.0993632078, 6);
    expect(first.kickYaw).toBeCloseTo(.5681607127, 6);
    expect(first.pitch).toBe(0); expect(first.yaw).toBe(Math.PI); expect(first.ammo).toBe(29);
    expect(first.crosshair).toBe(first.expectedCrosshair);
    for (const elapsed of [.004, .046]) {
      const current = await sample(elapsed), age = elapsed === .004 ? .004 : .05;
      expect(current.kickPitch).toBeCloseTo(first.kickPitch * Math.exp(-18 * age), 6);
      expect(current.kickYaw).toBeCloseTo(first.kickYaw * Math.exp(-18 * age), 6);
      expect(current.pitch).toBe(0); expect(current.yaw).toBe(Math.PI); expect(current.ammo).toBe(29);
      expect(current.crosshair).toBe(current.expectedCrosshair);
      if (elapsed === .004) expect(current.crosshair).not.toBe(current.staleCrosshair);
    }
    const landing = await page.evaluate(mode => {
      const e = (window as any).punchEngine, sim = e.sim;
      for (let i = 0; i < 8; i++) sim.advance(.25);
      const actor = mode === 'duel' ? sim.actors[0] : sim;
      actor.feet = .015; actor.position.y = .015 + 64 * .0254;
      actor.verticalVelocity = -302 * .0254; actor.grounded = false;
      sim.advance(1 / 128); e.tick(performance.now() + 2000); cancelAnimationFrame(e.frame);
      const recovery = mode === 'duel' ? actor.weapon.recovery : actor.recovery;
      const recoil = recovery.predict(sim.accumulator);
      return {pitch: actor.pitch, kick: (e.camera.rotation.x - actor.pitch) * 180 / Math.PI - recoil.pitch * .45,
        age: sim.time + sim.accumulator - actor.landedAt, grounded: actor.grounded};
    }, mode);
    expect(landing.grounded).toBe(true); expect(landing.pitch).toBe(0);
    expect(landing.kick).toBeCloseTo(-.75 * Math.exp(-18 * landing.age), 6);
    if (mode === 'duel') {
      const damage = await page.evaluate(async () => {
        const e = (window as any).punchEngine, actor = e.sim.actors[0];
        const path = '/src/range/crosshair-follow.ts';
        const {followCrosshairDirection, followCrosshairOffset} = await import(/* @vite-ignore */ path);
        actor.viewPunch.reset(); actor.weapon.recovery.advance(3);
        actor.punch.angle = {pitch: 3, yaw: -1, roll: 2};
        e.sim.accumulator = 0;
        e.tick(performance.now() + 3000); cancelAnimationFrame(e.frame);
        const point = e.camera.position.clone().copy(followCrosshairDirection(actor.yaw, actor.pitch, actor.weapon.recovery.predict(0)))
          .multiplyScalar(10).add(e.camera.position).project(e.camera);
        const offset = followCrosshairOffset(point, e.width, e.height);
        return {pitch: (e.camera.rotation.x - actor.pitch) * 180 / Math.PI,
          yaw: (actor.yaw - e.camera.rotation.y) * 180 / Math.PI,
          roll: e.camera.rotation.z * 180 / Math.PI, shot: actor.punch.shot,
          crosshair: e.crosshair.style.transform, expectedCrosshair: `translate(${offset.x}px, ${offset.y}px)`};
      });
      expect(damage.pitch).toBeCloseTo(2.7, 7); expect(damage.yaw).toBeCloseTo(-.9, 7);
      expect(damage.roll).toBeCloseTo(1.8, 7);
      expect(damage.shot).toEqual({pitch: 6, yaw: -2, roll: 4});
      expect(damage.crosshair).toBe(damage.expectedCrosshair);
    }
    const modelCases = [nativeModel.rows.find(row => row.base[0] === -60 && row.base[1] === 0 &&
      row.physical[0] === -24 && row.kick.every(value => value === 0))!];
    if (mode === 'duel') modelCases.push(nativeModel.rows.find(row => row.base.every(value => value === 0) &&
      row.physical[0] === 6 && row.kick.every(value => value === 0))!);
    for (const row of modelCases) {
      const angleError = await page.evaluate(({mode, row}) => {
        const e = (window as any).punchEngine, actor = mode === 'duel' ? e.sim.actors[0] : e.sim;
        const recovery = mode === 'duel' ? actor.weapon.recovery : actor.recovery;
        const damage = mode === 'duel' && row.physical[2] !== 0;
        actor.yaw = row.base[1] * Math.PI / 180; actor.pitch = -row.base[0] * Math.PI / 180;
        recovery.predict = () => ({pitch: damage ? 0 : -row.physical[0], yaw: damage ? 0 : -row.physical[1]});
        if (mode === 'duel') actor.punch.predict = () => ({pitch: damage ? -row.physical[0] : 0,
          yaw: damage ? -row.physical[1] : 0, roll: damage ? -row.physical[2] : 0});
        actor.viewPunch.sample = () => ({pitch: 0, yaw: 0});
        e.kick = 0; e.sim.accumulator = 0;
        e.tick(performance.now() + 4000); cancelAnimationFrame(e.frame);
        const nativeQuaternion = ([x, y, z, w]: number[]) => e.camera.quaternion.clone().set(-y, z, -x, w).normalize();
        const expected = nativeQuaternion(row.cameraQuaternion).invert().multiply(nativeQuaternion(row.modelQuaternion));
        return (mode === 'duel' ? e.viewRoot : e.weaponRoot).quaternion.angleTo(expected) * 180 / Math.PI;
      }, {mode, row});
      expect(angleError).toBeLessThan(.00005);
    }
    const airSequence = nativeAir.sequences.find(sequence => sequence.name === `${mode === 'guided' ? 'range' : 'duel'}_wiring`)!;
    const airResult = await page.evaluate(({mode, sequence}) => {
      const e = (window as any).punchEngine, actor = mode === 'duel' ? e.sim.actors[0] : e.sim;
      const recovery = mode === 'duel' ? actor.weapon.recovery : actor.recovery;
      const radians = Math.PI / 180;
      // The supplied camera includes the physical-punch camera share.
      actor.yaw = (sequence.camera[1] - sequence.punch[1] * .45) * radians;
      actor.pitch = (-sequence.camera[0] + sequence.punch[0] * .45) * radians;
      recovery.predict = () => ({pitch: -sequence.punch[0], yaw: -sequence.punch[1]});
      if (mode === 'duel') actor.punch.predict = () => ({pitch: 0, yaw: 0, roll: -sequence.punch[2]});
      actor.viewPunch.sample = () => ({pitch: 0, yaw: 0});
      e.sim.accumulator = 0; e.kick = 0; e.viewMotion.reset();
      if (mode === 'duel') { e.paused = false; e.sim.phase = 'fighting'; }
      else e.sim.active = true;
      actor.velocity.x = actor.velocity.z = 0;
      let timestamp = Math.max(e.last ?? e.previous, performance.now()) + 100;
      const samples: any[] = [];
      for (const row of sequence.rows) {
        actor.grounded = row.grounded;
        // Ground flag controls motion even if velocity suggests the opposite.
        actor.verticalVelocity = row.grounded ? 5 : 0;
        timestamp += 1000 / 60; e.tick(timestamp); cancelAnimationFrame(e.frame);
        const model = mode === 'duel' ? e.viewRoot : e.weaponRoot;
        const offset = e.viewOffset ?? {x: 2.5 * .0254, y: -1.5 * .0254, z: 0};
        const actualWorld = model.position.clone().sub(offset).applyQuaternion(e.camera.quaternion);
        const sourceQuaternion = ([x, y, z, w]: number[]) => e.camera.quaternion.clone().set(-y, z, -x, w).normalize();
        const expected = sourceQuaternion(sequence.cameraQuaternion).invert().multiply(sourceQuaternion(row.modelQuaternion));
        samples.push({air: e.viewMotion.amount, world: actualWorld.toArray(), camera: e.camera.quaternion.toArray(),
          modelErrorDegrees: model.quaternion.angleTo(expected) / radians});
      }
      const savedReady = e.pacer.ready;
      actor.grounded = false; e.pacer.ready = () => false;
      e.tick(timestamp + 1); cancelAnimationFrame(e.frame);
      const skippedAmount = e.viewMotion.amount; e.pacer.ready = savedReady;
      return {samples, skippedAmount};
    }, {mode, sequence: airSequence});
    for (let i = 0; i < airResult.samples.length; i++) {
      const actual = airResult.samples[i], expected = airSequence.rows[i];
      expect(actual.air).toBe(expected.air);
      expect(actual.world[0]).toBeCloseTo(0, 8); expect(actual.world[2]).toBeCloseTo(0, 8);
      expect(actual.world[1]).toBeCloseTo(expected.origin[2] * .0254, 8);
      expect(actual.modelErrorDegrees).toBeLessThan(.00005);
      if (i) expect(actual.camera).toEqual(airResult.samples[0].camera);
    }
    expect(airResult.skippedAmount).toBe(0);
    // Velocity bob (client 2000930): the engine feeds the player's velocity, body yaw,
    // weapon max speed and frame time; running forward moves the weapon, stopping settles it.
    const bob = await page.evaluate(({mode}) => {
      const e = (window as any).punchEngine, actor = mode === 'duel' ? e.sim.actors[0] : e.sim;
      const frames: any[] = [], original = e.viewMotion.apply.bind(e.viewMotion);
      e.viewMotion.apply = (model: any, view: any, grounded: boolean, frame: any) => {
        frames.push({grounded, ...frame, velocity: {...frame.velocity}, actorYaw: actor.yaw,
          actorVelocity: {x: actor.velocity.x, y: actor.verticalVelocity ?? 0, z: actor.velocity.z}});
        return original(model, view, grounded, frame);
      };
      e.viewMotion.reset(); actor.grounded = true; actor.verticalVelocity = 0; actor.yaw = .6; actor.pitch = 0;
      const speed = 215 * .0254;
      let timestamp = Math.max(e.last ?? e.previous, performance.now()) + 100, peak = 0;
      for (let i = 0; i < 60; i++) {
        actor.velocity.x = -Math.sin(.6) * speed; actor.velocity.z = -Math.cos(.6) * speed;
        timestamp += 1000 / 60; e.tick(timestamp); cancelAnimationFrame(e.frame);
        peak = Math.max(peak, Math.hypot(...e.viewMotion.bob));
      }
      const running = [...e.viewMotion.bob];
      // Turn at 300 degrees/second: the look-sway history and smoothing follow the eye yaw.
      for (let i = 0; i < 20; i++) {
        // This test holds simulation time still; the 64 Hz look history runs on it, so step it here.
        actor.yaw += 5 * Math.PI / 180; e.sim.time += 1 / 60; timestamp += 1000 / 60; e.tick(timestamp); cancelAnimationFrame(e.frame);
      }
      const sway = [...e.viewMotion.sway];
      e.viewMotion.apply = original;
      return {frames: frames.slice(-23, -20), peak, running, cycle: e.viewMotion.cycle, sway,
        weapon: (mode === 'duel' ? e.sim.actors[0].weapon.actions : e.sim.actions).stats.speed};
    }, {mode});
    for (const frame of bob.frames) {
      expect(frame.bodyYaw).toBe(frame.actorYaw);
      // Trainer metres/second, along the direction the player faces (snapshots may lag a tick).
      const horizontal = Math.hypot(frame.velocity.x, frame.velocity.z);
      expect(horizontal).toBeGreaterThan(100 * .0254); expect(horizontal).toBeLessThanOrEqual(215 * .0254 + 1e-9);
      expect(Math.abs(Math.atan2(-frame.velocity.x, -frame.velocity.z) - .6)).toBeLessThan(1e-6);
      expect(frame.maxSpeed).toBe(bob.weapon);
      expect(frame.dt).toBeGreaterThan(0); expect(frame.dt).toBeLessThan(.05);
      expect(frame.zoomed).toBe(false);
      expect(frame.eye.yaw).toBe(frame.actorYaw); expect(typeof frame.time).toBe('number');
    }
    expect(bob.sway[1]).toBeGreaterThan(100);
    expect(bob.cycle).toBeGreaterThan(1);
    expect(bob.peak).toBeGreaterThan(.5);
    expect(errors).toEqual([]);
  });
}
