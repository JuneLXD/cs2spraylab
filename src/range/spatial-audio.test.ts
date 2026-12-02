import {describe, expect, it} from 'vitest';
import {AcousticScene, listenerOrientation, spatialChain, reverbTaps} from './spatial-audio';

describe('world-space audio listener', () => {
  it('uses the same forward direction as the camera and ballistic model', () => {
    expect(listenerOrientation(0, 0).forward.z).toBe(-1);
    expect(listenerOrientation(Math.PI / 2, 0).forward.x).toBeCloseTo(-1);
    expect(listenerOrientation(0, Math.PI / 4).forward.y).toBeCloseTo(Math.SQRT1_2);
  });
  it('keeps listener up orthogonal during turns and crouch-height changes', () => {
    for (const yaw of [0, .7, Math.PI, 7]) for (const pitch of [-1.3, 0, 1.2]) {
      const {forward: f, up: u} = listenerOrientation(yaw, pitch);
      expect(f.x * u.x + f.y * u.y + f.z * u.z).toBeCloseTo(0);
      expect(Math.hypot(f.x, f.y, f.z)).toBeCloseTo(1);
      expect(Math.hypot(u.x, u.y, u.z)).toBeCloseTo(1);
    }
  });
});

describe('bounded cover propagation', () => {
  const left = {x: -4, y: 1, z: 0}, right = {x: 4, y: 1, z: 0};
  it('keeps open paths direct and routes thick cover around visible corners', () => {
    expect(new AcousticScene().resolve(left, right)).toMatchObject({distance: 8, gain: 1, routed: false});
    const path = new AcousticScene([{center: {x: 0, y: 1, z: 0}, size: {x: 2, y: 5, z: 2}}]).resolve(left, right);
    expect(path.routed).toBe(true); expect(path.distance).toBeGreaterThan(8);
    expect(path.apparentPosition).not.toEqual(right); expect(path.gain).toBeLessThan(1);
    expect(path.lowpass).toBeLessThan(18000); expect(path.delay).toBeCloseTo(path.distance / 343);
  });
  it('bounds and expires its cache, snapshots cover and invalidates on replacement', () => {
    const boxes = [{center: {x: 0, y: 1, z: 0}, size: {x: 1, y: 5, z: 2}}];
    const scene = new AcousticScene(boxes); const p = scene.resolve(left, right, 1); p.apparentPosition.x = 100;
    boxes[0].center.x = 100; expect(scene.resolve(left, right, 1.05).routed).toBe(true); expect(scene.computations).toBe(1);
    scene.resolve(left, right, 1.2); expect(scene.computations).toBe(2);
    for (let n = 0; n < 300; n++) scene.resolve(left, {...right, z: n}, 2);
    expect(scene.cacheSize).toBeLessThanOrEqual(128); scene.setBoxes([]); expect(scene.cacheSize).toBe(0);
    expect(scene.resolve(left, right).gain).toBe(1);
  });
  it('models at most three stable, non-feedback reflection taps per profile', () => {
    for (const taps of Object.values(reverbTaps)) {
      expect(taps.length).toBeLessThanOrEqual(3); expect(taps.reduce((sum, [, gain]) => sum + gain, 0)).toBeLessThan(.4);
      for (const [time] of taps) expect(time).toBeLessThan(.3);
    }
  });
  it('matches reference slab-AABB and Dijkstra routing across 128 seeded cover boxes', () => {
    let state = 13579;
    const rand = () => {state = (state * 1664525 + 1013904223) >>> 0; return state / 0x100000000;};
    const boxes = Array.from({length: 128}, () => ({
      center: {x: (rand() - .5) * 30, y: 1.5, z: (rand() - .5) * 30},
      size: {x: .8 + rand() * 3.5, y: 3, z: .8 + rand() * 3.5},
    }));
    const refBlocked = (a: {x: number; y: number; z: number}, b: {x: number; y: number; z: number}, box: typeof boxes[number]) => {
      let near = 0, far = 1;
      for (const axis of ['x', 'y', 'z'] as const) {
        const min = box.center[axis] - box.size[axis] / 2, max = box.center[axis] + box.size[axis] / 2, delta = b[axis] - a[axis];
        if (Math.abs(delta) < 1e-9) {if (a[axis] <= min || a[axis] >= max) return false;}
        else {
          const x = (min - a[axis]) / delta, y = (max - a[axis]) / delta;
          near = Math.max(near, Math.min(x, y)); far = Math.min(far, Math.max(x, y));
          if (far <= near) return false;
        }
      }
      return far > .001 && near < .999;
    };
    const scene = new AcousticScene(boxes, 'warehouse');
    for (let q = 0; q < 60; q++) {
      const listener = {x: (rand() - .5) * 34, y: 1.6, z: (rand() - .5) * 34};
      const source = {x: (rand() - .5) * 34, y: 1.6, z: (rand() - .5) * 34};
      const actual = scene.resolve(listener, source, q);
      const blockers = boxes.filter(box => refBlocked(source, listener, box)).slice(0, 3);
      const direct = Math.hypot(listener.x - source.x, listener.y - source.y, listener.z - source.z);
      if (!blockers.length) {
        expect(actual.routed).toBe(false); expect(actual.gain).toBe(1); expect(actual.distance).toBe(direct);
      } else {
        const nodes = [source, listener, ...blockers.flatMap(box => {
          const hx = box.size.x / 2 + .08, hz = box.size.z / 2 + .08, y = Math.max(source.y, listener.y);
          return [{x: box.center.x - hx, y, z: box.center.z - hz}, {x: box.center.x - hx, y, z: box.center.z + hz},
            {x: box.center.x + hx, y, z: box.center.z - hz}, {x: box.center.x + hx, y, z: box.center.z + hz},
            {x: box.center.x, y: box.center.y + box.size.y / 2 + .08, z: box.center.z}];
        })];
        const costs = nodes.map(() => Infinity), parents = nodes.map(() => -1), visited = new Set<number>();
        costs[0] = 0;
        for (let step = 0; step < nodes.length; step++) {
          let best = -1;
          for (let i = 0; i < nodes.length; i++) if (!visited.has(i) && (best < 0 || costs[i] < costs[best])) best = i;
          if (best < 0 || !Number.isFinite(costs[best]) || best === 1) break;
          visited.add(best);
          for (let i = 0; i < nodes.length; i++) {
            if (visited.has(i) || boxes.some(box => refBlocked(nodes[best], nodes[i], box))) continue;
            const cost = costs[best] + Math.hypot(nodes[best].x - nodes[i].x, nodes[best].y - nodes[i].y, nodes[best].z - nodes[i].z);
            if (cost < costs[i]) {costs[i] = cost; parents[i] = best;}
          }
        }
        const routed = Number.isFinite(costs[1]) && costs[1] <= direct * 1.8 + 3;
        expect(actual.routed).toBe(routed);
        expect(actual.distance).toBe(routed ? costs[1] : direct);
        expect(actual.apparentPosition).toEqual(routed ? nodes[parents[1]] : source);
      }
    }
  });
});

describe('optional hearing spatial profile', () => {
  function context() {
    const panners: any[] = [], gains: any[] = [];
    const node = () => ({connect() {}, disconnect() {}, gain: {value: 1}});
    return {panners, gains, createPanner: () => {
      const p = {...node(), positionX: {value: 0}, positionY: {value: 0}, positionZ: {value: 0}}; panners.push(p); return p;
    }, createBiquadFilter: () => ({...node(), frequency: {value: 0}, Q: {value: 0}}), createGain: () => {
      const g = node(); gains.push(g); return g;
    }};
  }
  it('leaves engine HRTF, distance and stereo defaults unchanged', () => {
    const c = context(); const chain = spatialChain(c as unknown as BaseAudioContext, {position: {x: 8, y: 0, z: -4}});
    expect(c.panners[0]).toMatchObject({panningModel: 'HRTF', distanceModel: 'inverse', refDistance: 3, rolloffFactor: .7});
    expect(chain.output).toBe(c.panners[0]); expect(c.gains.length).toBe(1); chain.dispose();
  });
  it('uses a real selectable panner and explicit mono downmix after it', () => {
    const c = context(); const chain = spatialChain(c as unknown as BaseAudioContext, {position: {x: 8, y: 0, z: 0}}, {panningModel: 'equalpower', monoOutput: true});
    expect(c.panners[0].panningModel).toBe('equalpower');
    expect(chain.output).toMatchObject({channelCount: 1, channelCountMode: 'explicit', channelInterpretation: 'speakers'});
    expect(c.gains.length).toBe(2); chain.dispose();
  });
});
