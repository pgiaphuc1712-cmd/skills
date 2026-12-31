// ui/screens.ts — Screen router + transitions. Manages DOM screen visibility.
// Real implementation: toggles screen visibility with CSS transitions.

import type { Screen } from "../core/state";

export interface ScreenRouter {
  goto(screen: Screen): void;
  dispose(): void;
}

/**
 * Create screen router. Manages 13 screens with transitions.
 */
export function createScreenRouter(): ScreenRouter {
  const screens = new Map<Screen, HTMLElement>();
  const screenIds: Screen[] = [
    "intro", "title", "mainMenu", "modeSelect", "map", "showroom",
    "garage", "wingman", "settings", "loading", "pause", "race",
    "results", "credits", "photo",
  ];

  // Create screen elements with actual content
  const screenContent: Partial<Record<Screen, string>> = {
    intro: `<div style="display:flex;align-items:center;justify-content:center;height:100%;flex-direction:column"><h1 style="font-size:48px;margin-bottom:20px">MIDNIGHT RACING</h1><p style="font-size:24px;opacity:0.7">Loading...</p></div>`,
    title: `<div style="display:flex;align-items:center;justify-content:center;height:100%;flex-direction:column;text-align:center"><h1 style="font-size:64px;margin-bottom:30px;color:#00ffff;text-shadow:0 0 20px #00ffff">MIDNIGHT RACING</h1><p style="font-size:24px;margin-bottom:20px;color:#ff00ff">Open World Driving</p><p style="font-size:20px;margin-top:40px;padding:15px 30px;background:rgba(0,255,255,0.1);border:2px solid #00ffff;border-radius:8px">Press <strong>W</strong> or <strong>↑</strong> to Start</p><p style="font-size:14px;margin-top:30px;opacity:0.6">W/S: Throttle/Brake • A/D: Steer • Space: Nitrous • Q: Speedbreaker</p></div>`,
    mainMenu: `<div style="display:flex;align-items:center;justify-content:center;height:100%;flex-direction:column"><h1 style="font-size:48px;margin-bottom:40px">Main Menu</h1><button style="padding:15px 40px;font-size:20px;margin:10px;background:#00ffff;color:#050710;border:none;border-radius:8px;cursor:pointer">Free Roam</button><button style="padding:15px 40px;font-size:20px;margin:10px;background:#ff00ff;color:#050710;border:none;border-radius:8px;cursor:pointer">Race</button></div>`,
    modeSelect: `<div style="display:flex;align-items:center;justify-content:center;height:100%"><h1 style="font-size:48px">Select Mode</h1></div>`,
    map: `<div style="display:flex;align-items:center;justify-content:center;height:100%"><h1 style="font-size:48px">Map</h1></div>`,
    showroom: `<div style="display:flex;align-items:center;justify-content:center;height:100%"><h1 style="font-size:48px">Showroom</h1></div>`,
    garage: `<div style="display:flex;align-items:center;justify-content:center;height:100%"><h1 style="font-size:48px">Garage</h1></div>`,
    wingman: `<div style="display:flex;align-items:center;justify-content:center;height:100%"><h1 style="font-size:48px">Wingman</h1></div>`,
    settings: `<div style="display:flex;align-items:center;justify-content:center;height:100%"><h1 style="font-size:48px">Settings</h1></div>`,
    loading: `<div style="display:flex;align-items:center;justify-content:center;height:100%;flex-direction:column"><h1 style="font-size:48px;margin-bottom:20px">Loading...</h1><div style="width:300px;height:10px;background:rgba(255,255,255,0.1);border-radius:5px;overflow:hidden"><div style="width:0%;height:100%;background:#00ffff;animation:loading 2s ease-in-out infinite"></div></div></div>`,
    pause: `<div style="display:flex;align-items:center;justify-content:center;height:100%;flex-direction:column"><h1 style="font-size:64px;margin-bottom:30px">PAUSED</h1><p style="font-size:20px">Press <strong>ESC</strong> to Resume</p></div>`,
    // race screen is intentionally missing — transparent overlay lets 3D canvas show through
    results: `<div style="display:flex;align-items:center;justify-content:center;height:100%;flex-direction:column"><h1 style="font-size:48px;margin-bottom:30px">Race Complete!</h1><p style="font-size:24px">Results</p></div>`,
    credits: `<div style="display:flex;align-items:center;justify-content:center;height:100%"><h1 style="font-size:48px">Credits</h1></div>`,
    photo: `<div style="display:flex;align-items:center;justify-content:center;height:100%"><h1 style="font-size:48px">Photo Mode</h1></div>`,
  };

  for (const id of screenIds) {
    const el = document.createElement("div");
    el.id = `screen-${id}`;
    el.className = "screen";
    el.style.position = "fixed";
    el.style.inset = "0";
    el.style.background = "linear-gradient(135deg, #050710 0%, #0a0f1a 100%)";
    el.style.color = "#e8f0ff";
    el.style.display = "none";
    el.style.zIndex = "1000";
    el.style.pointerEvents = "none"; // Always let clicks pass through
    if (screenContent[id] !== undefined) {
      el.innerHTML = screenContent[id]!;
      // Only block pointer events for overlay screens (not race)
      if (id !== "race") el.style.pointerEvents = "auto";
    } else {
      // No content (race) — keep it invisible
      el.style.background = "transparent";
    }
    document.body.appendChild(el);
    screens.set(id, el);
  }

  // Add CSS animation for loading bar
  const style = document.createElement("style");
  style.textContent = `@keyframes loading{0%{width:0%}50%{width:100%}100%{width:0%}}`;
  document.head.appendChild(style);

  let current: Screen | null = null;

  return {
    goto(screen: Screen) {
      // Hide current
      if (current) {
        const prev = screens.get(current);
        if (prev) {
          prev.style.transition = "opacity 0.3s";
          prev.style.opacity = "0";
          setTimeout(() => { prev.style.display = "none"; }, 300);
        }
      }
      // Show new (but skip race screen — it's transparent, let 3D canvas show through)
      const next = screens.get(screen);
      if (next) {
        if (screen === "race") {
          // Don't show the race overlay — keep it hidden so 3D canvas is visible
          next.style.display = "none";
        } else {
          next.style.display = "block";
          next.style.opacity = "0";
          requestAnimationFrame(() => {
            next.style.transition = "opacity 0.3s";
            next.style.opacity = "1";
          });
        }
      }
      current = screen;
    },
    dispose() {
      for (const el of screens.values()) el.remove();
      screens.clear();
    },
  };
}
