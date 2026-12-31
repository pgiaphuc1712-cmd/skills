// ui/settings-panel.ts — Full settings UI with graphics, audio, and controls panels.
// Interactive sliders, dropdowns, and keybinding UI.

import type { AppSettings } from "../core/state";

export interface SettingsPanel {
  element: HTMLElement;
  updateSettings(settings: AppSettings): void;
  show(): void;
  hide(): void;
  dispose(): void;
}

type GraphicsPreset = "low" | "medium" | "high" | "ultra";

export function createSettingsPanel(
  settings: AppSettings,
  onChange: (patch: Partial<AppSettings>) => void,
): SettingsPanel {
  const element = document.createElement("div");
  element.id = "settings-panel";
  element.style.position = "fixed";
  element.style.inset = "0";
  element.style.background = "linear-gradient(135deg, rgba(5,7,16,0.95) 0%, rgba(10,15,26,0.95) 100%)";
  element.style.color = "#e8f0ff";
  element.style.font = "16px/1.6 'Orbitron', ui-monospace, monospace";
  element.style.display = "none";
  element.style.zIndex = "2000";
  element.style.overflow = "auto";
  element.style.pointerEvents = "auto";

  let currentTab: "graphics" | "audio" | "controls" = "graphics";

  // Callback registries
  const sliderCallbacks = new Map<string, (value: number) => void>();
  const toggleCallbacks = new Map<string, (value: boolean) => void>();

  function render() {
    element.innerHTML = `
      <div style="max-width:800px;margin:0 auto;padding:40px 20px">
        <h1 style="font-size:36px;margin-bottom:30px;color:#00ffff;text-shadow:0 0 15px #00ffff">Settings</h1>
        
        <div style="display:flex;gap:10px;margin-bottom:30px">
          ${["graphics", "audio", "controls"].map(tab => `
            <button class="settings-tab" data-tab="${tab}" style="
              padding:10px 24px;border:2px solid ${currentTab === tab ? "#00ffff" : "#333"};
              background:${currentTab === tab ? "rgba(0,255,255,0.1)" : "transparent"};
              color:#e8f0ff;border-radius:6px;cursor:pointer;font-size:14px;text-transform:capitalize;
            ">${tab}</button>
          `).join("")}
        </div>
        
        <div id="settings-content"></div>
        
        <button id="settings-back" style="
          margin-top:30px;padding:12px 30px;background:#ff00ff;color:#050710;
          border:none;border-radius:6px;cursor:pointer;font-size:16px;font-weight:bold;
        ">Back</button>
      </div>
    `;

    const content = element.querySelector("#settings-content")!;

    switch (currentTab) {
      case "graphics":
        content.innerHTML = `
          <div style="display:flex;flex-direction:column;gap:20px">
            ${createPresetSelector(settings.graphics.preset)}
            ${createToggle("Meshlets", settings.graphics.meshlets, (v) => {
              onChange({ graphics: { ...settings.graphics, meshlets: v } });
            })}
            ${createSlider("CSM Cascades", settings.graphics.csmCascades, 1, 4, null, (v) => {
              onChange({ graphics: { ...settings.graphics, csmCascades: v } });
            })}
            ${createToggle("GTAO", settings.graphics.gtao, (v) => {
              onChange({ graphics: { ...settings.graphics, gtao: v } });
            })}
            ${createToggle("Volumetrics", settings.graphics.volumetrics, (v) => {
              onChange({ graphics: { ...settings.graphics, volumetrics: v } });
            })}
            ${createToggle("TAA", settings.graphics.taa, (v) => {
              onChange({ graphics: { ...settings.graphics, taa: v } });
            })}
            ${createToggle("Bloom", settings.graphics.bloom, (v) => {
              onChange({ graphics: { ...settings.graphics, bloom: v } });
            })}
            ${createToggle("Path Tracing", settings.graphics.pathTraceMode, (v) => {
              onChange({ graphics: { ...settings.graphics, pathTraceMode: v } });
            })}
          </div>
        `;
        break;

      case "audio":
        content.innerHTML = `
          <div style="display:flex;flex-direction:column;gap:20px">
            ${createSlider("Master Volume", Math.round(settings.audio.master * 100), 0, 100, null, (v) => {
              onChange({ audio: { ...settings.audio, master: v / 100 } });
            }, "%")}
            ${createSlider("Engine Volume", Math.round(settings.audio.engine * 100), 0, 100, null, (v) => {
              onChange({ audio: { ...settings.audio, engine: v / 100 } });
            }, "%")}
            ${createSlider("Tires FX Volume", Math.round(settings.audio.tiresFX * 100), 0, 100, null, (v) => {
              onChange({ audio: { ...settings.audio, tiresFX: v / 100 } });
            }, "%")}
            ${createSlider("Environment Volume", Math.round(settings.audio.environment * 100), 0, 100, null, (v) => {
              onChange({ audio: { ...settings.audio, environment: v / 100 } });
            }, "%")}
            ${createSlider("Music Volume", Math.round(settings.audio.music * 100), 0, 100, null, (v) => {
              onChange({ audio: { ...settings.audio, music: v / 100 } });
            }, "%")}
            ${createSlider("UI Volume", Math.round(settings.audio.ui * 100), 0, 100, null, (v) => {
              onChange({ audio: { ...settings.audio, ui: v / 100 } });
            }, "%")}
          </div>
        `;
        break;

      case "controls":
        content.innerHTML = `
          <div style="display:flex;flex-direction:column;gap:12px">
            <h2 style="color:#ff00ff;font-size:20px;margin-bottom:10px">Keyboard</h2>
            ${Object.entries(settings.controls.keyboard).map(([action, code]) => 
              createKeybinding(action, code)
            ).join("")}
            <h2 style="color:#ff00ff;font-size:20px;margin:20px 0 10px">Gamepad</h2>
            ${Object.entries(settings.controls.gamepad).map(([action, binding]) => 
              createGamepadBinding(action, binding)
            ).join("")}
          </div>
        `;
        break;
    }

    // Tab click handlers
    element.querySelectorAll(".settings-tab").forEach(btn => {
      btn.addEventListener("click", () => {
        currentTab = (btn as HTMLElement).dataset.tab as "graphics" | "audio" | "controls";
        render();
      });
    });

    // Back button
    element.querySelector("#settings-back")?.addEventListener("click", () => {
      hide();
    });

    // Slider handlers
    element.querySelectorAll("[data-slider]").forEach(slider => {
      const input = slider.querySelector("input") as HTMLInputElement;
      const action = (slider as HTMLElement).dataset.slider!;
      input?.addEventListener("input", () => {
        const value = Number(input.value);
        const callback = sliderCallbacks.get(action);
        if (callback) callback(value);
      });
    });

    // Toggle handlers
    element.querySelectorAll("[data-toggle]").forEach(toggle => {
      toggle.addEventListener("click", () => {
        const action = (toggle as HTMLElement).dataset.toggle!;
        const current = (toggle as HTMLElement).dataset.value === "true";
        const callback = toggleCallbacks.get(action);
        if (callback) callback(!current);
      });
    });

    // Preset selector handlers
    element.querySelectorAll("[data-preset]").forEach(btn => {
      btn.addEventListener("click", () => {
        const preset = (btn as HTMLElement).dataset.preset as GraphicsPreset;
        onChange({ graphics: { ...settings.graphics, preset } });
      });
    });
  }

  function createPresetSelector(current: GraphicsPreset): string {
    const presets: GraphicsPreset[] = ["low", "medium", "high", "ultra"];
    return `
      <div style="display:flex;gap:10px;margin-bottom:10px">
        ${presets.map(p => `
          <button data-preset="${p}" style="
            padding:10px 20px;border:2px solid ${p === current ? "#00ffff" : "#333"};
            background:${p === current ? "rgba(0,255,255,0.15)" : "transparent"};
            color:${p === current ? "#00ffff" : "#e8f0ff"};
            border-radius:6px;cursor:pointer;font-size:14px;text-transform:uppercase;
          ">${p}</button>
        `).join("")}
      </div>
    `;
  }

  function createSlider(
    label: string,
    value: number,
    min: number,
    max: number,
    _labels: string[] | null,
    callback: (value: number) => void,
    suffix: string = "",
  ): string {
    const id = label.toLowerCase().replace(/\s+/g, "-");
    sliderCallbacks.set(id, callback);
    const displayValue = `${value}${suffix}`;
    return `
      <div data-slider="${id}" style="display:flex;align-items:center;justify-content:space-between;gap:20px">
        <span style="min-width:180px">${label}</span>
        <input type="range" min="${min}" max="${max}" value="${value}" style="flex:1;accent-color:#00ffff" />
        <span style="min-width:60px;text-align:right;color:#00ffff">${displayValue}</span>
      </div>
    `;
  }

  function createToggle(
    label: string,
    value: boolean,
    callback: (value: boolean) => void,
  ): string {
    const id = label.toLowerCase().replace(/\s+/g, "-");
    toggleCallbacks.set(id, callback);
    return `
      <div data-toggle="${id}" data-value="${value}" style="
        display:flex;align-items:center;justify-content:space-between;cursor:pointer;padding:8px 0;
      ">
        <span>${label}</span>
        <div style="
          width:50px;height:26px;border-radius:13px;
          background:${value ? "#00ffff" : "#333"};
          position:relative;transition:background 0.2s;
        ">
          <div style="
            width:22px;height:22px;border-radius:50%;background:white;
            position:absolute;top:2px;
            left:${value ? "26px" : "2px"};
            transition:left 0.2s;
          "></div>
        </div>
      </div>
    `;
  }

  function createKeybinding(action: string, code: string): string {
    return `
      <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1px solid rgba(255,255,255,0.05)">
        <span style="text-transform:capitalize">${action.replace(/([A-Z])/g, " $1")}</span>
        <button style="
          padding:6px 16px;background:rgba(0,255,255,0.1);border:1px solid #00ffff;
          color:#00ffff;border-radius:4px;cursor:pointer;font-family:monospace;
        ">${code}</button>
      </div>
    `;
  }

  function createGamepadBinding(action: string, binding: string): string {
    return `
      <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1px solid rgba(255,255,255,0.05)">
        <span style="text-transform:capitalize">${action.replace(/([A-Z])/g, " $1")}</span>
        <span style="color:#ff00ff;font-family:monospace">${binding}</span>
      </div>
    `;
  }

  function show() {
    render();
    element.style.display = "block";
    element.style.opacity = "0";
    requestAnimationFrame(() => {
      element.style.transition = "opacity 0.3s";
      element.style.opacity = "1";
    });
  }

  function hide() {
    element.style.transition = "opacity 0.3s";
    element.style.opacity = "0";
    setTimeout(() => { element.style.display = "none"; }, 300);
  }

  return {
    element,
    updateSettings(newSettings: AppSettings) {
      Object.assign(settings, newSettings);
      if (element.style.display !== "none") render();
    },
    show,
    hide,
    dispose() {
      element.remove();
    },
  };
}
