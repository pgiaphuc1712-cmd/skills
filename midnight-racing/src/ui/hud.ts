// ui/hud.ts — In-race HUD: speed, RPM, gear, Nitrous, Speedbreaker, minimap.
// Real DOM overlay updated per frame.

import type { VehicleState } from "../physics/vehicle";
import type { RaceState } from "../core/state";

export interface HUDContext {
  root: HTMLElement;
  speedEl: HTMLElement;
  gearEl: HTMLElement;
  rpmBar: HTMLElement;
  nitrousBar: HTMLElement;
  speedbreakerBar: HTMLElement;
  update(v: VehicleState, race: RaceState): void;
  dispose(): void;
}

/**
 * Create HUD overlay (DOM elements positioned over canvas).
 */
export function createHUD(): HUDContext {
  const root = document.createElement("div");
  root.id = "hud";
  root.style.position = "fixed";
  root.style.bottom = "16px";
  root.style.right = "16px";
  root.style.textAlign = "right";
  root.style.font = "14px/1.4 ui-monospace, monospace";
  root.style.color = "#7df9ff";
  root.style.pointerEvents = "none";
  root.style.zIndex = "10";

  const speedEl = document.createElement("div");
  speedEl.className = "speed";
  speedEl.style.fontSize = "42px";
  speedEl.style.fontWeight = "700";
  speedEl.style.color = "#7df9ff";
  speedEl.textContent = "0";
  root.appendChild(speedEl);

  const unitEl = document.createElement("div");
  unitEl.textContent = "km/h";
  unitEl.style.fontSize = "12px";
  unitEl.style.opacity = "0.7";
  root.appendChild(unitEl);

  const gearEl = document.createElement("div");
  gearEl.textContent = "gear —";
  gearEl.style.marginTop = "8px";
  root.appendChild(gearEl);

  // RPM bar (horizontal)
  const rpmBar = document.createElement("div");
  rpmBar.style.width = "200px";
  rpmBar.style.height = "8px";
  rpmBar.style.background = "rgba(255,255,255,0.1)";
  rpmBar.style.borderRadius = "4px";
  rpmBar.style.marginTop = "12px";
  const rpmFill = document.createElement("div");
  rpmFill.style.width = "0%";
  rpmFill.style.height = "100%";
  rpmFill.style.background = "linear-gradient(90deg, #00ff88, #ffaa00, #ff0066)";
  rpmFill.style.borderRadius = "4px";
  rpmFill.style.transition = "width 0.05s";
  rpmBar.appendChild(rpmFill);
  root.appendChild(rpmBar);

  // Nitrous bar
  const nitrousBar = document.createElement("div");
  nitrousBar.style.width = "150px";
  nitrousBar.style.height = "6px";
  nitrousBar.style.background = "rgba(255,255,255,0.1)";
  nitrousBar.style.borderRadius = "3px";
  nitrousBar.style.marginTop = "8px";
  const nitrousFill = document.createElement("div");
  nitrousFill.style.width = "100%";
  nitrousFill.style.height = "100%";
  nitrousFill.style.background = "#ff00ff";
  nitrousFill.style.borderRadius = "3px";
  nitrousBar.appendChild(nitrousFill);
  root.appendChild(nitrousBar);

  // Speedbreaker bar
  const speedbreakerBar = document.createElement("div");
  speedbreakerBar.style.width = "150px";
  speedbreakerBar.style.height = "6px";
  speedbreakerBar.style.background = "rgba(255,255,255,0.1)";
  speedbreakerBar.style.borderRadius = "3px";
  speedbreakerBar.style.marginTop = "4px";
  const sbFill = document.createElement("div");
  sbFill.style.width = "100%";
  sbFill.style.height = "100%";
  sbFill.style.background = "#00ffff";
  sbFill.style.borderRadius = "3px";
  speedbreakerBar.appendChild(sbFill);
  root.appendChild(speedbreakerBar);

  document.body.appendChild(root);

  return {
    root,
    speedEl,
    gearEl,
    rpmBar: rpmFill,
    nitrousBar: nitrousFill,
    speedbreakerBar: sbFill,
    update(v: VehicleState, race: RaceState) {
      speedEl.textContent = Math.round(v.speedKmh).toString();
      gearEl.textContent = `gear ${v.gear + 1}`;
      const rpmFrac = (v.rpm - 800) / (9000 - 800);
      (rpmFill.parentNode as HTMLElement).style.width = "200px";
      rpmFill.style.width = `${Math.round(rpmFrac * 100)}%`;
      nitrousFill.style.width = `${Math.round(race.nitrous * 100)}%`;
      sbFill.style.width = `${Math.round(race.speedbreaker * 100)}%`;
    },
    dispose() {
      root.remove();
    },
  };
}
