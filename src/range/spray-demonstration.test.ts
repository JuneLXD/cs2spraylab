import {afterEach, describe, expect, it, vi} from 'vitest';
import {SprayDemonstration} from './spray-demonstration';

function stubCanvasEnvironment() {
  let drawImages = 0;
  const makeContext = () => ({
    fillStyle: '', strokeStyle: '', lineWidth: 0, lineCap: '', lineJoin: '', textAlign: '', font: '',
    fillRect() {}, strokeRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, arc() {}, fill() {},
    fillText() {}, drawImage() {drawImages++;},
  });
  const makeCanvas = () => ({width: 0, height: 0, getContext: () => makeContext()});
  vi.stubGlobal('document', {createElement: () => makeCanvas()});
  vi.stubGlobal('window', {matchMedia: () => ({matches: false, addEventListener() {}, removeEventListener() {}})});
  return {get drawImages() {return drawImages;}};
}

describe('SprayDemonstration texture upload deduplication', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('skips redundant canvas redraws and GPU texture uploads during the end-of-loop hold', () => {
    const env = stubCanvasEnvironment();
    const demo = new SprayDemonstration('impact');
    const pattern = Array.from({length: 10}, (_, i) => ({yaw: i * .2, pitch: i * .6}));
    demo.setPattern('ak47', pattern, .1, 0);
    expect(env.drawImages).toBe(1);
    // Advance into the 1.5s hold after the 0.9s pattern completes (t = 1.0..2.2s at 20 Hz).
    const beforeHold = env.drawImages;
    for (let step = 0; step < 20; step++) demo.update(1.0 + step * .06, 20, true);
    expect(env.drawImages - beforeHold).toBe(1);
    // Static preview also draws once and never re-uploads on subsequent ticks.
    const beforeStatic = env.drawImages;
    demo.update(3.0, 20, false);
    demo.update(3.2, 20, false);
    demo.update(3.4, 20, false);
    expect(env.drawImages - beforeStatic).toBe(0);
    // Changing the pattern resets the pose key and forces a redraw.
    demo.setPattern('m4a1s', pattern, .1, 4.0);
    expect(env.drawImages).toBe(beforeStatic + 1);
    demo.dispose();
  });
});
