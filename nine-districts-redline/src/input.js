// Keyboard + gamepad input. Gameplay is polled; UI actions are events.

const KEYMAP = {
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  Space: 'drift',
  ShiftLeft: 'boost',
  ShiftRight: 'boost',
};

export class Input {
  constructor() {
    this.keys = new Set();
    this.state = { throttle: 0, brake: 0, steer: 0, drift: false, boost: false };
    this.listeners = new Set();
    this.padIndex = null;
    this.enabled = true;
    this.override = null;

    this._onKeyDown = (e) => {
      const action = KEYMAP[e.code];
      if (action || ['Escape', 'Enter', 'KeyP', 'KeyR', 'KeyM', 'KeyQ'].includes(e.code)) {
        if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      }
      if (action) this.keys.add(action);
      this.listeners.forEach((fn) => fn(e));
    };
    this._onKeyUp = (e) => {
      const action = KEYMAP[e.code];
      if (action) this.keys.delete(action);
      // UI actions fire on keydown only, otherwise a keyup acts on the mode the
      // keydown just switched to (pause/resume in the same frame).
    };
    this._onBlur = () => {
      this.keys.clear();
    };
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    window.addEventListener('gamepadconnected', (e) => {
      this.padIndex = e.gamepad.index;
    });
  }

  onKey(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  update() {
    const s = this.state;
    let steer = (this.keys.has('left') ? -1 : 0) + (this.keys.has('right') ? 1 : 0);
    let throttle = this.keys.has('up') ? 1 : 0;
    let brake = this.keys.has('down') ? 1 : 0;
    let drift = this.keys.has('drift');
    let boost = this.keys.has('boost');

    // gamepad
    if (navigator.getGamepads) {
      const pads = navigator.getGamepads();
      const pad = pads && (pads[this.padIndex] || pads.find((p) => p && p.connected));
      if (pad) {
        const axis = pad.axes[0] || 0;
        if (Math.abs(axis) > 0.14) steer = axis;
        const rt = pad.buttons[7]?.value || 0;
        const lt = pad.buttons[6]?.value || 0;
        if (rt > 0.08) throttle = Math.max(throttle, rt);
        if (lt > 0.08) brake = Math.max(brake, lt);
        if (pad.buttons[0]?.pressed) drift = true;
        if (pad.buttons[2]?.pressed || pad.buttons[5]?.pressed) boost = true;
        if (pad.buttons[9]?.pressed) this._padStart = true;
      }
    }

    if (this.override) {
      s.throttle = this.override.throttle ?? throttle;
      s.brake = this.override.brake ?? brake;
      s.steer = this.override.steer ?? steer;
      s.drift = this.override.drift ?? drift;
      s.boost = this.override.boost ?? boost;
      return s;
    }

    s.steer = Math.max(-1, Math.min(1, steer));
    s.throttle = throttle;
    s.brake = brake;
    s.drift = drift;
    s.boost = boost;
    return s;
  }

  get startPressed() {
    const v = this._padStart;
    this._padStart = false;
    return !!v;
  }
}
