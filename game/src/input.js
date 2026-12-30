// Keyboard + gamepad input, normalised into one frame state.
export class Input {
  constructor() {
    this.keys = new Set();
    this.pressed = new Set();
    this.gamepad = null;
    window.addEventListener('keydown', e => {
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', e => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    this.prevPad = {};
  }
  poll() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    this.gamepad = pads ? Array.from(pads).find(p => p && p.connected) || null : null;
    const pad = this.gamepad;
    this.padPressed = new Set();
    if (pad) {
      pad.buttons.forEach((b, i) => {
        const was = this.prevPad[i] || false;
        if (b.pressed && !was) this.padPressed.add('b' + i);
        this.prevPad[i] = b.pressed;
      });
    }
  }
  // edge-triggered action check (consumes the event)
  tap(code, padBtn) {
    if (this.pressed.has(code)) { this.pressed.delete(code); return true; }
    if (padBtn !== undefined && this.padPressed && this.padPressed.has('b' + padBtn)) return true;
    return false;
  }
  flush() { this.pressed.clear(); }
  axes() {
    const k = this.keys;
    let steer = (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0) - (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0);
    let throttle = k.has('KeyW') || k.has('ArrowUp') ? 1 : 0;
    let brake = k.has('KeyS') || k.has('ArrowDown') ? 1 : 0;
    let handbrake = k.has('Space');
    let nitro = k.has('ShiftLeft') || k.has('ShiftRight');
    let speedbreaker = k.has('KeyE');
    let drift = k.has('KeyF');
    const pad = this.gamepad;
    if (pad) {
      const ax = pad.axes[0] || 0;
      if (Math.abs(ax) > 0.12) steer = -ax;
      const rt = pad.buttons[7] ? pad.buttons[7].value : 0, lt = pad.buttons[6] ? pad.buttons[6].value : 0;
      if (rt > 0.05) throttle = rt; if (lt > 0.05) brake = lt;
      if (pad.buttons[0] && pad.buttons[0].pressed) handbrake = true;
      if (pad.buttons[5] && pad.buttons[5].pressed) nitro = true;
      if (pad.buttons[4] && pad.buttons[4].pressed) speedbreaker = true;
      if (pad.buttons[2] && pad.buttons[2].pressed) drift = true;
    }
    return { steer: Math.max(-1, Math.min(1, steer)), throttle, brake, handbrake, nitro, speedbreaker, drift };
  }
}
