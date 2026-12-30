import { useEffect, useRef, useState, type ReactNode } from "react";
import { Game, type Hud, type Settings } from "./game/engine";
import { CAMERAS, QUALITY, WEATHERS, type Quality, type QualityName, type WeatherName } from "./game/config";
import { GRADES } from "./game/post";
import { CAR_IDS } from "./game/playerCar";
import { cn } from "./utils/cn";

const fmtTime = (h: number) => `${String(Math.floor(h)).padStart(2, "0")}:${String(Math.floor((h % 1) * 60)).padStart(2, "0")}`;

export default function App() {
  const host = useRef<HTMLDivElement>(null);
  const game = useRef<Game | null>(null);
  const [hud, setHud] = useState<Hud | null>(null);
  const [st, setSt] = useState<Settings | null>(null);
  const [load, setLoad] = useState({ p: 0, label: "Starting engine" });
  const [panel, setPanel] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let g: Game;
    try {
      g = new Game(host.current!);
    } catch (e) {
      setError(String(e));
      return;
    }
    game.current = g;
    (window as any).__game = g;
    g.onHud = setHud;
    g.onSettings = setSt;
    setSt({ ...g.settings });
    g.init((p, label) => setLoad({ p, label })).catch((e) => {
      console.error(e);
      setError(String(e?.message ?? e));
    });
    return () => g.dispose();
  }, []);

  const set = (p: Partial<Settings>) => game.current?.set(p);
  const state = hud?.state ?? "loading";

  return (
    <main className="fixed inset-0 overflow-hidden bg-black font-sans text-white select-none">
      <div ref={host} className="absolute inset-0" />

      {(state === "loading" || error) && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-[radial-gradient(ellipse_at_center,#1b2233,#05060a)] px-6">
          <Logo />
          {error ? (
            <p className="mt-8 max-w-md text-center text-sm text-red-300">Could not start the 3D engine (WebGL2 with hardware acceleration is required). {error}</p>
          ) : (
            <>
              <div className="mt-10 h-1 w-72 overflow-hidden rounded bg-white/10">
                <div className="h-full bg-gradient-to-r from-orange-500 to-red-500 transition-all duration-300" style={{ width: `${load.p * 100}%` }} />
              </div>
              <p className="mt-3 text-xs uppercase tracking-[0.3em] text-white/50">{load.label}…</p>
            </>
          )}
        </div>
      )}

      {hud && st && state !== "loading" && (
        <>
          {/* top-right toolbar */}
          <div className="absolute top-3 right-3 z-30 flex gap-1.5">
            <Tool title="Next weather (Y)" onClick={() => dispatchEvent(new KeyboardEvent("keydown", { code: "KeyY" }))}>{WEATHERS[st.weather].icon}</Tool>
            <Tool title="Advance time (T)" onClick={() => dispatchEvent(new KeyboardEvent("keydown", { code: "KeyT" }))}>
              <span className="text-xs font-bold tabular-nums">{fmtTime(hud.hour)}</span>
            </Tool>
            <Tool title="Camera (C)" onClick={() => set({ camera: (st.camera + 1) % CAMERAS.length })}>🎥</Tool>
            <Tool title="Path traced photo (P)" onClick={() => game.current?.photo()}>📷</Tool>
            <Tool title="Sound (M)" onClick={() => set({ muted: !st.muted })}>{st.muted ? "🔇" : "🔊"}</Tool>
            {state === "driving" && <Tool title="Pause (Esc)" onClick={() => game.current?.pause(true)}>⏸</Tool>}
            <Tool title="Weather, time & graphics" onClick={() => (!panel && game.current?.pause(true), setPanel(!panel))} active={panel}>⚙️</Tool>
          </div>

          {state === "menu" && (
            <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-end bg-gradient-to-t from-black/80 via-black/10 to-black/30 p-6 sm:p-12">
              <div className="pointer-events-auto max-w-2xl">
                <Logo />
                <p className="mt-3 max-w-lg text-sm text-white/70">Flat out on an endless motorway. Thread the traffic, chain near misses, and drive through every kind of weather, day or night.</p>
                <div className="mt-6 flex flex-wrap items-center gap-4">
                  <button onClick={() => game.current?.drive()} className="-skew-x-12 bg-gradient-to-r from-orange-500 to-red-600 px-10 py-3.5 text-xl font-black italic tracking-wider shadow-lg shadow-red-900/50 transition hover:scale-105">
                    DRIVE ▸
                  </button>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  {CAR_IDS.map((c) => (
                    <button key={c} onClick={() => game.current?.setCar(c)} className={cn("rounded px-3 py-1.5 text-xs font-bold uppercase tracking-wider transition hover:bg-white/20", st.car === c ? "bg-white text-black" : "bg-white/10 text-white")}>{c}</button>
                  ))}
                </div>
                <div className="mt-6 flex flex-wrap gap-x-5 gap-y-1 text-[11px] text-white/55">
                  <span><Key>W A S D</Key> / arrows drive</span>
                  <span><Key>Shift</Key> nitro</span>
                  <span><Key>Space</Key> handbrake</span>
                  <span><Key>C</Key> camera</span>
                  <span><Key>Y</Key> weather</span>
                  <span><Key>T</Key> time</span>
                  <span><Key>G</Key> graphics</span>
                  <span><Key>V</Key> colour grade</span>
                  <span><Key>L</Key> lightning</span>
                  <span><Key>P</Key> photo</span>
                </div>
                {hud.best > 0 && <p className="mt-3 text-xs text-amber-300">Best score: {hud.best.toLocaleString()}</p>}
              </div>
            </div>
          )}

          {(state === "driving" || state === "paused") && <DriveHud hud={hud} />}

          {state === "paused" && !panel && (
            <Modal title="PAUSED">
              <Btn primary onClick={() => game.current?.pause(false)}>Resume</Btn>
              <Btn onClick={() => game.current?.drive()}>Restart</Btn>
              <Btn onClick={() => game.current?.toMenu()}>Main menu</Btn>
            </Modal>
          )}

          {state === "over" && (
            <Modal title="WRECKED">
              <div className="mb-4 grid grid-cols-2 gap-x-8 gap-y-2 text-left text-sm">
                <Stat k="Score" v={hud.score.toLocaleString()} />
                <Stat k="Best" v={hud.best.toLocaleString()} />
                <Stat k="Distance" v={`${(hud.distance / 1000).toFixed(2)} km`} />
                <Stat k="Top speed" v={`${Math.round(hud.top)} km/h`} />
                <Stat k="Overtakes" v={String(hud.overtakes)} />
              </div>
              <Btn primary onClick={() => game.current?.drive()}>Drive again (Enter)</Btn>
              <Btn onClick={() => game.current?.toMenu()}>Main menu</Btn>
            </Modal>
          )}

          {state === "photo" && (
            <div className="absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-4 rounded-full bg-black/60 px-5 py-2 text-xs whitespace-nowrap backdrop-blur">
              <span className="font-bold text-orange-400">PATH TRACED</span>
              <span className="tabular-nums">{hud.samples} / 600 samples</span>
              <span className="hidden text-white/50 sm:inline">drag to orbit · scroll to zoom</span>
              <button className="rounded-full bg-white/15 px-3 py-1 hover:bg-white/25" onClick={() => game.current?.photo()}>Exit</button>
            </div>
          )}

          {panel && <Panel st={st} hud={hud} set={set} close={() => setPanel(false)} />}

          {state === "driving" && <Touch game={game} />}
        </>
      )}
    </main>
  );
}

function Logo() {
  return (
    <h1 className="text-5xl leading-none font-black italic tracking-tight sm:text-7xl">
      APEX <span className="bg-gradient-to-r from-orange-400 to-red-600 bg-clip-text pr-2 text-transparent">HIGHWAY</span>
    </h1>
  );
}

const Key = ({ children }: { children: ReactNode }) => <kbd className="rounded border border-white/25 bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-white/90">{children}</kbd>;

function Tool({ children, onClick, title, active }: { children: ReactNode; onClick: () => void; title: string; active?: boolean }) {
  return (
    <button title={title} aria-label={title} onClick={(e) => (e.currentTarget.blur(), onClick())} className={cn("flex h-9 min-w-9 items-center justify-center rounded-lg border border-white/10 bg-black/45 px-2 backdrop-blur transition hover:bg-white/20", active && "bg-orange-600/80")}>
      {children}
    </button>
  );
}

function DriveHud({ hud }: { hud: Hud }) {
  const R = 80, C = 2 * Math.PI * R, arc = 0.75;
  return (
    <div className="pointer-events-none absolute inset-0 z-10">
      <div className="absolute top-14 left-3 sm:top-3 rounded-xl bg-black/35 px-4 py-2 backdrop-blur-sm">
        <div className="text-[10px] uppercase tracking-[0.25em] text-white/50">Score</div>
        <div className="text-3xl font-black italic tabular-nums">{hud.score.toLocaleString()}</div>
        <div className="flex gap-3 text-xs text-white/60 tabular-nums">
          <span>{(hud.distance / 1000).toFixed(2)} km</span>
          <span>{hud.overtakes} passed</span>
        </div>
        {hud.combo > 1 && <div className="mt-1 text-sm font-black text-amber-300 italic">COMBO ×{hud.combo}</div>}
      </div>

      {hud.message && (
        <div className="absolute top-[18%] left-1/2 -translate-x-1/2 text-center text-2xl font-black whitespace-nowrap text-amber-200 italic drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)] sm:text-4xl">{hud.message}</div>
      )}

      <div className="absolute right-2 bottom-2 h-48 w-48 origin-bottom-right scale-75 sm:right-5 sm:bottom-5 sm:scale-100">
        <svg viewBox="0 0 200 200" className="absolute inset-0 rotate-[135deg]">
          <circle cx="100" cy="100" r="92" fill="rgba(0,0,0,0.35)" />
          <circle cx="100" cy="100" r={R} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="9" strokeDasharray={`${C * arc} ${C}`} />
          <circle cx="100" cy="100" r={R} fill="none" stroke={hud.rpm > 0.88 ? "#ff3b30" : "#ff9f0a"} strokeWidth="9" strokeDasharray={`${C * arc * hud.rpm} ${C}`} />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <div className="text-5xl font-black italic tabular-nums">{Math.round(hud.speed)}</div>
          <div className="text-[10px] tracking-[0.3em] text-white/50">KM/H</div>
          <div className="mt-1 text-lg font-bold text-orange-400">{hud.gear}</div>
        </div>
      </div>

      <div className="absolute bottom-3 left-3 w-44 space-y-2 rounded-xl bg-black/35 p-3 backdrop-blur-sm sm:w-56">
        <Bar label="NITRO" value={hud.nitro} className="bg-gradient-to-r from-sky-500 to-cyan-300" />
        <Bar label="DAMAGE" value={hud.damage / 100} className="bg-gradient-to-r from-amber-500 to-red-600" />
      </div>
    </div>
  );
}

const Bar = ({ label, value, className }: { label: string; value: number; className: string }) => (
  <div>
    <div className="mb-0.5 text-[9px] tracking-[0.25em] text-white/60">{label}</div>
    <div className="h-2 overflow-hidden rounded bg-white/15">
      <div className={cn("h-full", className)} style={{ width: `${value * 100}%` }} />
    </div>
  </div>
);

const Stat = ({ k, v }: { k: string; v: string }) => (
  <div>
    <div className="text-[10px] uppercase tracking-widest text-white/45">{k}</div>
    <div className="text-xl font-black italic">{v}</div>
  </div>
);

function Modal({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm">
      <div className="flex w-full max-w-sm flex-col items-stretch gap-2 rounded-2xl border border-white/10 bg-neutral-950/85 p-6 text-center">
        <h2 className="mb-2 text-3xl font-black italic">{title}</h2>
        {children}
      </div>
    </div>
  );
}

const Btn = ({ children, onClick, primary }: { children: ReactNode; onClick: () => void; primary?: boolean }) => (
  <button onClick={onClick} className={cn("rounded-lg px-4 py-2.5 font-bold transition", primary ? "bg-gradient-to-r from-orange-500 to-red-600 hover:brightness-110" : "bg-white/10 hover:bg-white/20")}>
    {children}
  </button>
);

const TOGGLES: [keyof Quality, string][] = [
  ["ao", "Ambient occlusion"],
  ["volumetrics", "Volumetric light & smoke"],
  ["ssr", "Raymarched reflections"],
  ["reflections", "Live car reflections"],
  ["motionBlur", "Per-object motion blur"],
  ["dof", "Diaphragm depth of field"],
  ["pom", "Parallax occlusion road"],
  ["bloom", "Bloom"],
  ["haze", "Heat haze"],
];

function Panel({ st, hud, set, close }: { st: Settings; hud: Hud; set: (p: Partial<Settings>) => void; close: () => void }) {
  return (
    <aside className="absolute top-14 right-3 bottom-3 z-30 w-80 max-w-[calc(100vw-1.5rem)] space-y-5 overflow-y-auto rounded-2xl border border-white/10 bg-neutral-950/85 p-4 text-sm backdrop-blur-md">
      <div className="flex items-center justify-between">
        <h2 className="font-black italic">CONTROL CENTRE</h2>
        <button onClick={close} aria-label="Close" className="text-white/50 hover:text-white">✕</button>
      </div>

      <Section title="Weather">
        <div className="grid grid-cols-3 gap-1">
          {(Object.keys(WEATHERS) as WeatherName[]).map((n) => (
            <Chip key={n} on={st.weather === n} onClick={() => set({ weather: n })}>
              <div className="text-base">{WEATHERS[n].icon}</div>
              <div className="text-[10px] leading-tight">{n}</div>
            </Chip>
          ))}
        </div>
        <Check label="Changing weather" on={st.autoWeather} onChange={(v) => set({ autoWeather: v })} />
      </Section>

      <Section title={`Time of day — ${fmtTime(hud.hour)}`}>
        <input type="range" min={0} max={23.9} step={0.1} value={hud.hour} onChange={(e) => set({ hour: +e.target.value })} className="w-full accent-orange-500" />
        <div className="grid grid-cols-4 gap-1">
          {([["Dawn", 6.5], ["Noon", 12], ["Sunset", 17.6], ["Night", 22]] as const).map(([n, h]) => (
            <Chip key={n} on={Math.abs(st.hour - h) < 0.2} onClick={() => set({ hour: h })}>{n}</Chip>
          ))}
        </div>
        <Check label="Time flows" on={st.autoTime} onChange={(v) => set({ autoTime: v })} />
      </Section>

      <Section title="Graphics preset">
        <div className="grid grid-cols-4 gap-1">
          {(Object.keys(QUALITY) as QualityName[]).map((n) => (
            <Chip key={n} on={st.quality === n} onClick={() => set({ quality: n })}>{n}</Chip>
          ))}
        </div>
        {TOGGLES.map(([k, label]) => (
          <Check key={k} label={label} on={!!st.q[k]} onChange={(v) => set({ q: { ...st.q, [k]: v } })} />
        ))}
        <Check label="Dynamic resolution" on={st.dynamicRes} onChange={(v) => set({ dynamicRes: v })} />
      </Section>

      <Section title="Colour grade">
        <div className="grid grid-cols-3 gap-1">
          {GRADES.map((n, i) => (
            <Chip key={n} on={st.grade === i} onClick={() => set({ grade: i })}>{n}</Chip>
          ))}
        </div>
      </Section>

      <Section title="Camera">
        <div className="grid grid-cols-3 gap-1">
          {CAMERAS.map((n, i) => (
            <Chip key={n} on={st.camera === i} onClick={() => set({ camera: i })}>{n}</Chip>
          ))}
        </div>
      </Section>

      <div className="rounded-lg bg-black/50 p-2 font-mono text-[11px] text-emerald-300">
        {hud.fps} fps · {(hud.tris / 1e6).toFixed(2)} M triangles · {hud.calls} draws · res {Math.round(hud.scale * 100)}%
      </div>
    </aside>
  );
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="space-y-2">
    <h3 className="text-[10px] font-bold uppercase tracking-[0.25em] text-white/45">{title}</h3>
    {children}
  </div>
);

const Chip = ({ children, on, onClick }: { children: ReactNode; on: boolean; onClick: () => void }) => (
  <button onClick={(e) => (e.currentTarget.blur(), onClick())} className={cn("rounded-md border px-1 py-1.5 text-xs transition", on ? "border-orange-500 bg-orange-500/25" : "border-white/10 bg-white/5 hover:bg-white/15")}>
    {children}
  </button>
);

const Check = ({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) => (
  <label className="flex cursor-pointer items-center justify-between text-xs text-white/80">
    {label}
    <input type="checkbox" checked={on} onChange={(e) => (e.currentTarget.blur(), onChange(e.target.checked))} className="h-4 w-4 accent-orange-500" />
  </label>
);

function Touch({ game }: { game: React.RefObject<Game | null> }) {
  const b = (code: string, label: string, cls: string) => (
    <button
      className={cn("pointer-events-auto h-16 w-16 touch-none rounded-full border border-white/25 bg-black/40 text-lg font-black active:bg-orange-500/60", cls)}
      onPointerDown={(e) => (e.currentTarget.setPointerCapture(e.pointerId), game.current?.press(code, true))}
      onPointerUp={() => game.current?.press(code, false)}
      onPointerCancel={() => game.current?.press(code, false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      {label}
    </button>
  );
  return (
    <div className="pointer-events-none absolute inset-x-3 bottom-28 z-20 hidden justify-between pointer-coarse:flex">
      <div className="flex gap-3">
        {b("KeyA", "◀", "")}
        {b("KeyD", "▶", "")}
      </div>
      <div className="flex flex-col items-end gap-3">
        {b("ShiftLeft", "N₂O", "text-cyan-300")}
        <div className="flex gap-3">
          {b("KeyS", "▼", "")}
          {b("KeyW", "▲", "")}
        </div>
      </div>
    </div>
  );
}
