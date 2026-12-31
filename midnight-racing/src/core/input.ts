// core/input.ts — Keyboard + gamepad input abstraction with rebindable controls.
// Pure: no DOM import (uses global window/document types).

import type { AppSettings } from "./state";

export interface InputState {
  throttle: number;
  brake: number;
  steerLeft: boolean;
  steerRight: boolean;
  nitrous: boolean;
  handbrake: boolean;
  speedbreaker: boolean;
  cameraNext: boolean;
  pause: boolean;
}

export interface InputBridge {
  /** Poll current input state (combines keyboard + gamepad). */
  poll(): InputState;
  /** Subscribe to rebind requests (for settings UI). */
  onRebind(cb: (action: string, code: string) => void): () => void;
  /** Start listening for a rebind of a specific action. */
  startRebind(action: string): void;
  /** Stop listening. */
  cancelRebind(): void;
  dispose(): void;
}

/**
 * Create input bridge from keyboard + gamepad, using settings.controls bindings.
 */
export function createInputBridge(settings: AppSettings["controls"]): InputBridge {
  const keys = new Set<string>();
  let gamepadIndex: number | null = null;
  let rebinding: string | null = null;
  const rebindCbs = new Set<(action: string, code: string) => void>();

  const keyMap = settings.keyboard;

  function onKeyDown(e: KeyboardEvent) {
    if (rebinding) {
      e.preventDefault();
      for (const cb of rebindCbs) cb(rebinding, e.code);
      rebinding = null;
      return;
    }
    keys.add(e.code);
  }
  function onKeyUp(e: KeyboardEvent) { keys.delete(e.code); }
  function onGamepadConnected(e: GamepadEvent) { gamepadIndex = e.gamepad.index; }
  function onGamepadDisconnected() { gamepadIndex = null; }

  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("gamepadconnected", onGamepadConnected);
  window.addEventListener("gamepaddisconnected", onGamepadDisconnected);

  return {
    poll() {
      // Keyboard
      const throttleKey = keys.has(keyMap.throttle) ? 1 : 0;
      const brakeKey = keys.has(keyMap.brake) ? 1 : 0;
      const steerLeftKey = keys.has(keyMap.steerLeft);
      const steerRightKey = keys.has(keyMap.steerRight);
      const nitrousKey = keys.has(keyMap.nitrous);
      const handbrakeKey = keys.has(keyMap.handbrake);
      const speedbreakerKey = keys.has(keyMap.speedbreaker);
      const cameraNextKey = keys.has(keyMap.cameraNext);
      const pauseKey = keys.has(keyMap.pause);

      // Gamepad
      let throttleGamepad = 0, brakeGamepad = 0;
      let steerGamepad = 0;
      let nitrousGamepad = false, handbrakeGamepad = false, speedbreakerGamepad = false;
      let cameraNextGamepad = false, pauseGamepad = false;

      if (gamepadIndex !== null) {
        const gp = navigator.getGamepads()[gamepadIndex];
        if (gp) {
          throttleGamepad = gp.buttons[7]?.value ?? 0; // RightTrigger
          brakeGamepad = gp.buttons[6]?.value ?? 0;     // LeftTrigger
          steerGamepad = gp.axes[0] ?? 0;               // LeftStickX
          nitrousGamepad = gp.buttons[3]?.pressed ?? false;    // Y
          handbrakeGamepad = gp.buttons[2]?.pressed ?? false;  // X
          speedbreakerGamepad = gp.buttons[1]?.pressed ?? false; // B
          cameraNextGamepad = gp.buttons[5]?.pressed ?? false; // RB
          pauseGamepad = gp.buttons[9]?.pressed ?? false;       // Start
        }
      }

      return {
        throttle: Math.max(throttleKey, throttleGamepad),
        brake: Math.max(brakeKey, brakeGamepad),
        steerLeft: steerLeftKey || steerGamepad < -0.1,
        steerRight: steerRightKey || steerGamepad > 0.1,
        nitrous: nitrousKey || nitrousGamepad,
        handbrake: handbrakeKey || handbrakeGamepad,
        speedbreaker: speedbreakerKey || speedbreakerGamepad,
        cameraNext: cameraNextKey || cameraNextGamepad,
        pause: pauseKey || pauseGamepad,
      };
    },
    onRebind(cb) {
      rebindCbs.add(cb);
      return () => rebindCbs.delete(cb);
    },
    startRebind(action) { rebinding = action; },
    cancelRebind() { rebinding = null; },
    dispose() {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("gamepadconnected", onGamepadConnected);
      window.removeEventListener("gamepaddisconnected", onGamepadDisconnected);
    },
  };
}
