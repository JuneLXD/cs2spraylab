import {afterEach, describe, expect, it, vi} from 'vitest';
import {attachBindInput} from './dom-input';
import {defaultKeyboard} from './profile';
import {BindRuntime} from './runtime';

function fixture(binds = defaultKeyboard.binds) {
  const canvas = new EventTarget() as HTMLElement, host = new EventTarget();
  vi.stubGlobal('window', host);
  vi.stubGlobal('document', {pointerLockElement: canvas});
  const emit = vi.fn(), runtime = new BindRuntime({...defaultKeyboard, binds}, emit);
  const session = {active: true};
  const input = attachBindInput({canvas, runtime, active: () => session.active,
    listen: (target, type, listener, options) => target.addEventListener(type, listener, options)});
  const send = (type: string, button: number, buttons: number, pointerType = 'mouse') => {
    const event = Object.assign(new Event(type, {cancelable: true}), {button, buttons});
    if (type.startsWith('pointer')) Object.assign(event, {pointerType});
    host.dispatchEvent(event);
  };
  return {session, runtime, emit, send, input};
}

afterEach(() => vi.unstubAllGlobals());

describe('mouse binds', () => {
  it('keeps the click that enters play out of the fire bind', () => {
    const {session, send, emit} = fixture();
    session.active = false;
    send('pointerdown', 0, 1);
    session.active = true;
    send('mousedown', 0, 1);
    send('pointermove', -1, 2);
    send('pointerup', 0, 0);
    send('mouseup', 0, 0);
    expect(emit).not.toHaveBeenCalled();
  });

  it.each(['touch', 'pen'])('ignores %s compatibility mouse events', device => {
    const {send, emit} = fixture();
    send('pointerdown', 0, 1, device);
    send('mousedown', 0, 1);
    send('pointermove', 2, 3, device);
    send('mousedown', 2, 3);
    send('pointerup', 0, 0, device);
    send('mouseup', 0, 0);
    expect(emit).not.toHaveBeenCalled();
  });

  it('honors a secondary-button fire bind and ignores a chord release after focus loss', () => {
    const {runtime, input, send, emit} = fixture({...defaultKeyboard.binds, MOUSE2: '+attack'});
    send('pointerdown', 2, 1);
    send('mousedown', 2, 1);
    send('pointermove', -1, 0);
    expect(emit.mock.calls).toEqual([[{kind: 'press', action: 'attack'}]]);
    runtime.releaseAll(); input.reset();
    send('pointermove', 2, 1);
    send('mouseup', 2, 1);
    expect(emit.mock.calls).toEqual([[{kind: 'press', action: 'attack'}], [{kind: 'release', action: 'attack'}]]);
  });

  it.each(['pointerup', 'pointercancel'])('clears the mouse chord at %s while preserving keyboard holds', final => {
    const {runtime, send} = fixture({...defaultKeyboard.binds, k: '+attack'});
    runtime.keyDown('k');
    send('pointerdown', 0, 1);
    send('mousedown', 0, 1);
    send('pointermove', 2, 3);
    send('mousedown', 2, 3);
    expect(runtime.isHeld('attack2')).toBe(true);
    // The intermediate release of MOUSE1 never reached this window.
    send(final, 2, 0);
    expect(runtime.isPressed('MOUSE1')).toBe(false);
    expect(runtime.isHeld('attack2')).toBe(false);
    expect(runtime.isHeld('attack')).toBe(true);
  });
});
