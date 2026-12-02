import {describe, expect, it} from 'vitest';
import {defaults, type Weapon} from './config';
import {Simulation} from './simulation';
import {DuelSimulation} from './duel/simulation';
import {sanitizeDuelConfig} from './duel/config';
import {testArena} from './duel/geometry';
import {NativeReloadState} from './weapon-actions';
import {reloadGate} from './reload-clock';
import {sanitizeKeyboard, defaultKeyboard} from './keybinds/profile';
import {exportCfg, importCs2Config} from './keybinds/cs2-import';
import {ActionSoundTimeline, nativeSoundTimelines} from './sound-model';

// CS2 2026-10-28: "With toggle enabled, once the silent reload starts you can let go of the
// reload button. To cancel a silent reload and go back to a fast reload, you can tap the
// reload button again." (cl_weapon_stealth_reload_toggle, Settings > Keyboard & Mouse).
function ak(toggle: boolean) {
  const reload = new NativeReloadState('ak47'); reload.ammo = 10; reload.silentToggle = toggle;
  return reload;
}
const latchAt = reloadGate.holdDelay;

describe('Silent Reload Mode: Hold and Toggle', () => {
  it('hold mode stops being silent as soon as R is released', () => {
    const reload = ak(false); reload.start(0, true);
    reload.advance(latchAt + .05, true); expect(reload.silent).toBe(true);
    reload.advance(latchAt + .1, false); expect(reload.silent).toBe(false);
  });
  it('toggle mode keeps the silent reload after R is released', () => {
    const hold = ak(false), toggle = ak(true);
    for (const reload of [hold, toggle]) {reload.start(0, true); reload.advance(latchAt + .05, true); reload.advance(latchAt + .1, false);}
    expect(toggle.silent).toBe(true);
    // Silent work runs at the slow rate, so the toggled reload ends later than the released one.
    expect(toggle.until).toBeGreaterThan(hold.until + .5);
    // Releasing R did not change the toggled reload's schedule.
    const held = ak(true); held.start(0, true); held.advance(latchAt + .05, true); held.advance(latchAt + .1, true);
    expect(toggle.until).toBeCloseTo(held.until, 9);
  });
  it('a release before the silent reload starts still gives a fast reload in toggle mode', () => {
    const hold = ak(false), toggle = ak(true);
    for (const reload of [hold, toggle]) {reload.start(0, true); reload.advance(latchAt / 2, false); reload.advance(1, false);}
    expect(toggle.silent).toBe(false);
    expect(toggle.until).toBeCloseTo(hold.until, 9);
  });
  it('tapping R again cancels a toggled silent reload back to a fast one', () => {
    const reload = ak(true); reload.start(0, true);
    reload.advance(latchAt + .05, true); reload.advance(latchAt + .1, false);
    expect(reload.silent).toBe(true);
    reload.pressReload(.6); reload.advance(.6, true);
    expect(reload.silent).toBe(false);
    expect(reload.drainActionEvents().filter(e => e.kind === 'reload-mode').map(e => e.silent)).toEqual([true, false]);
    // Holding that second press does not bring the silent reload back.
    reload.advance(1.2, true); expect(reload.silent).toBe(false);
    reload.advance(1.3, false); reload.pressReload(1.4); reload.advance(1.6, true);
    expect(reload.silent).toBe(false);
  });
  it('a press without a latched silent reload changes nothing', () => {
    const pressed = ak(true), plain = ak(true);
    for (const reload of [pressed, plain]) {reload.start(0, true); reload.advance(.05, true);}
    pressed.pressReload(.05);
    pressed.advance(1, true); plain.advance(1, true);
    expect(pressed.silent).toBe(plain.silent); expect(pressed.until).toBeCloseTo(plain.until, 9);
  });
  it('switching the option to Hold mid-reload releases the latch', () => {
    const reload = ak(true); reload.start(0, true);
    reload.advance(latchAt + .05, true); reload.advance(latchAt + .1, false);
    reload.silentToggle = false; reload.advance(latchAt + .15, false);
    expect(reload.silent).toBe(false);
  });
});

const engines = ['range', 'duel'] as const;
function make(engine: typeof engines[number], weapon: Weapon, reloadToggle: boolean) {
  const keyboard = {...defaults.keyboard, reloadToggle};
  const range = engine === 'range' ? new Simulation({...defaults, keyboard, weapon, mode: 'guided', spread: false, burst: 0}, () => .5) : undefined;
  const duel = range ? undefined : new DuelSimulation(sanitizeDuelConfig({botCount: 1, roundSeconds: 60}), 1, testArena(), weapon);
  const state = () => range?.reloadState ?? duel!.actors[0].weapon.reload;
  if (range) range.active = true;
  else {duel!.start(); duel!.actors[0].yaw = Math.PI; duel!.command(1, {fireHeld: false});}
  return {state,
    at(time: number) {
      const sim = range ?? duel!;
      while (sim.time < time - 1e-10) {
        const dt = Math.min(1 / 128, time - sim.time);
        if (range) range.step(dt); else duel!.step(dt, true);
      }
    },
    reload(down: boolean) {
      if (range) {if (down) range.pressReload(); else range.reloadHeld = false;}
      else {duel!.command(0, down ? {reloadHeld: true, reloadPressed: true, silentReloadToggle: reloadToggle} : {reloadHeld: false}); duel!.processInput();}
    },
  };
}

for (const engine of engines) describe(`${engine}: Silent Reload Mode through physical R input`, () => {
  function run(toggle: boolean, cancelAt?: number) {
    const trainer = make(engine, 'ak47', toggle);
    trainer.state().ammo = 5;
    trainer.at(.5); trainer.reload(true);
    trainer.at(.5 + latchAt + .1); const silentWhileHeld = trainer.state().silent;
    trainer.reload(false); trainer.at(.5 + latchAt + .2); const silentAfterRelease = trainer.state().silent;
    if (cancelAt !== undefined) {trainer.at(cancelAt); trainer.reload(true); trainer.at(cancelAt + .05); trainer.reload(false);}
    let ended = 0;
    while (trainer.state().active && ended < 10) {ended += 1 / 128; trainer.at(.5 + latchAt + .2 + ended);}
    return {silentWhileHeld, silentAfterRelease, done: .5 + latchAt + .2 + ended, ammo: trainer.state().ammo};
  }
  it('Hold: releasing R returns to a fast reload', () => {
    const result = run(false);
    expect(result).toMatchObject({silentWhileHeld: true, silentAfterRelease: false, ammo: 30});
  });
  it('Toggle: the reload stays silent after release and a second tap cancels it', () => {
    const hold = run(false), toggle = run(true), cancelled = run(true, 1.2);
    expect(toggle).toMatchObject({silentWhileHeld: true, silentAfterRelease: true, ammo: 30});
    expect(toggle.done).toBeGreaterThan(hold.done + .5);
    expect(cancelled.ammo).toBe(30);
    expect(cancelled.done).toBeGreaterThan(hold.done);
    expect(cancelled.done).toBeLessThan(toggle.done);
  });
});

describe('cl_weapon_stealth_reload_toggle in the keyboard profile', () => {
  it('defaults to Hold and survives sanitizing', () => {
    expect(defaultKeyboard.reloadToggle).toBe(false);
    expect(sanitizeKeyboard({...defaultKeyboard, reloadToggle: true}).reloadToggle).toBe(true);
    expect(sanitizeKeyboard({}).reloadToggle).toBe(false);
  });
  it('round-trips through CS2 config import and export', () => {
    const cfg = exportCfg({...defaultKeyboard, reloadToggle: true}, {sensitivity: 1, invertY: false});
    expect(cfg).toContain('cl_weapon_stealth_reload_toggle "1"');
    const imported = importCs2Config([{name: 'config.cfg', text: 'cl_weapon_stealth_reload_toggle "1"'}], defaultKeyboard);
    expect(imported.profile.reloadToggle).toBe(true);
    expect(imported.report.settings).toContain('cl_weapon_stealth_reload_toggle');
  });
});

describe('first reload cue of a requested silent reload (CS2 2026-10-28)', () => {
  // AK-47's reload timeline has a cue at 0.133 s, before the 0.2 s hold gate makes the reload silent.
  function akAudio(held: boolean, releaseAt = Infinity) {
    const reload = new NativeReloadState('ak47'); reload.ammo = 10; reload.start(0, held);
    const audio = new ActionSoundTimeline(nativeSoundTimelines);
    const cues: number[] = [];
    for (let at = 0; at <= .5 + 1e-9; at += 1 / 128) {
      reload.advance(at, held && at < releaseAt);
      audio.sync({id: 0, equipment: 'ak47', alive: true, local: true, reloading: reload.active, silent: reload.silent,
        silentRequested: reload.silentRequested, reloadEmpty: reload.empty, reloadPhase: reload.phase,
        reloadDuration: reload.phaseDuration, reloadProgress: reload.progress}, at);
      for (const _cue of audio.update(at)) cues.push(at);
    }
    return cues;
  }
  it('plays it on an ordinary reload', () => {
    const first = nativeSoundTimelines.ak47!.reload!.cues[0].time;
    expect(first).toBeLessThan(reloadGate.holdDelay);
    expect(akAudio(false)[0]).toBeCloseTo(first, 1);
  });
  it('drops it while R is held for a silent reload', () => {
    expect(akAudio(true)).toEqual([]);
  });
  it('plays it when R was released before the cue', () => {
    expect(akAudio(true, .05).length).toBeGreaterThan(0);
  });
});
