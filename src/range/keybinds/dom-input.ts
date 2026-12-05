import {keyFromCode, keyFromMouseButton, mouseButtonKeys} from './keys';
import type {BindRuntime} from './runtime';

type Listen = (target: EventTarget, type: string, listener: EventListener, options?: AddEventListenerOptions) => void;
export type BindInputOptions = {
  canvas: HTMLElement;
  runtime: BindRuntime;
  /** Whether gameplay input is live (session started and not paused). */
  active: () => boolean;
  /** Registers a listener and its cleanup with the owning engine. */
  listen: Listen;
  beforeInput?: (timestamp: number) => void;
  afterInput?: () => void;
};

const typing = (target: EventTarget | null) => target instanceof HTMLElement && target.matches('input,select,textarea,button');

/**
 * Sends keyboard keys, mouse buttons and wheel notches through the CS2 bind
 * table. A click that starts or resumes a session is never also a shot.
 * Esc stays with the engines.
 */
export function attachBindInput({canvas, runtime, active, listen, beforeInput, afterInput}: BindInputOptions) {
  const dispatch = (event: Event, action: () => void) => {
    beforeInput?.(event.timeStamp);
    action();
    afterInput?.();
  };
  const owned = (target: EventTarget | null) => target === canvas || document.pointerLockElement === canvas;
  listen(window, 'keydown', (event => {
    const e = event as KeyboardEvent;
    if (e.code === 'Escape' || !active() || typing(e.target)) return;
    const key = keyFromCode(e.code);
    // Repeats reach the browser too, so keep cancelling them for bound keys.
    if (key && runtime.isPressed(key)) e.preventDefault();
    else if (key && runtime.binding(key) !== undefined) dispatch(e, () => {if (runtime.keyDown(key)) e.preventDefault();});
  }) as EventListener);
  listen(window, 'keyup', (event => {
    const e = event as KeyboardEvent, key = keyFromCode(e.code);
    if (key && runtime.isPressed(key)) dispatch(e, () => {if (runtime.keyUp(key)) e.preventDefault();});
  }) as EventListener);

  const mouseButton = (e: MouseEvent, down: boolean) => {
    const key = keyFromMouseButton(e.button);
    if (!key) return;
    if (down) {
      if (active() && owned(e.target) && runtime.binding(key) !== undefined && !runtime.isPressed(key))
        dispatch(e, () => runtime.keyDown(key));
    } else if (runtime.isPressed(key)) dispatch(e, () => runtime.keyUp(key));
  };

  // Handle the first down and final up immediately, before a canvas click can start play.
  // Windows raw movement can report physical button masks even when the OS swaps buttons.
  // A chord change arrives as a pointermove followed by the actual mousedown or mouseup.
  let mouseChord = false;
  const pointer = (event: Event) => {
    const e = event as PointerEvent;
    mouseChord = e.type === 'pointermove' && e.button >= 0 && e.pointerType === 'mouse';
    if (e.type === 'pointermove' || e.pointerType !== 'mouse') return;
    if (e.type === 'pointerdown') mouseButton(e, true);
    else if (mouseButtonKeys.some(key => runtime.isPressed(key))) {
      // The last up or a cancellation ends the whole mouse chord, even if an intermediate up was lost.
      dispatch(e, () => {for (const key of mouseButtonKeys) runtime.keyUp(key);});
    }
  };
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) listen(window, type, pointer, {capture: true});
  const mouse = (event: Event) => {
    const e = event as MouseEvent;
    if (mouseChord && e.type !== 'auxclick') {
      mouseChord = false;
      mouseButton(e, e.type === 'mousedown');
    }
    // Prevent back/forward navigation and middle-click autoscroll during play.
    if (e.button > 0 && active() && owned(e.target)) e.preventDefault();
  };
  for (const type of ['mousedown', 'mouseup', 'auxclick']) listen(window, type, mouse, {capture: true});

  let wheel = 0, wheelAt = -Infinity;
  listen(canvas, 'wheel', (event => {
    const e = event as WheelEvent;
    if (!active() || !e.deltaY) return;
    e.preventDefault();
    if (e.timeStamp - wheelAt > 250 || Math.sign(e.deltaY) !== Math.sign(wheel)) wheel = 0;
    wheelAt = e.timeStamp;
    // A notched wheel sends one large delta per notch; touchpads send many small ones.
    if (e.deltaMode !== 0 || Math.abs(e.deltaY) >= 50) wheel = Math.sign(e.deltaY) * 100;
    else wheel += e.deltaY;
    if (Math.abs(wheel) < 100) return;
    dispatch(e, () => runtime.tap(wheel < 0 ? 'MWHEELUP' : 'MWHEELDOWN'));
    wheel = 0;
  }) as EventListener, {passive: false});

  return {
    /** Forget button state after a pause or focus loss; the runtime releases separately. */
    reset() {mouseChord = false; wheel = 0;},
  };
}
