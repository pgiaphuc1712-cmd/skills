export type Weather = {
  icon: string; cover: number; dark: number; fog: number; rain: number; snow: number; hail: number; sand: number;
  wind: number; lightning: number; wet: number; snowCover: number; heat: number; turbidity: number;
};

const base: Weather = { icon: "☀️", cover: 0.2, dark: 0, fog: 0.00055, rain: 0, snow: 0, hail: 0, sand: 0, wind: 0.25, lightning: 0, wet: 0, snowCover: 0, heat: 0.15, turbidity: 1 };
const w = (o: Partial<Weather>): Weather => ({ ...base, ...o });

export const WEATHERS = {
  Clear: w({}),
  "Partly Cloudy": w({ icon: "⛅", cover: 0.48, heat: 0 }),
  Overcast: w({ icon: "☁️", cover: 0.86, dark: 0.2, fog: 0.0012, heat: 0 }),
  "Dense Fog": w({ icon: "🌫️", cover: 0.72, fog: 0.017, wet: 0.35, heat: 0, wind: 0.05, turbidity: 3 }),
  "Light Rain": w({ icon: "🌦️", cover: 0.78, dark: 0.3, fog: 0.0026, rain: 0.35, wet: 0.72, heat: 0 }),
  "Heavy Rain": w({ icon: "🌧️", cover: 0.95, dark: 0.55, fog: 0.0055, rain: 1, wet: 1, wind: 0.6, heat: 0 }),
  Thunderstorm: w({ icon: "⛈️", cover: 1, dark: 0.82, fog: 0.005, rain: 1, wet: 1, wind: 1, lightning: 1, heat: 0 }),
  Hail: w({ icon: "🧊", cover: 0.95, dark: 0.55, fog: 0.004, hail: 1, rain: 0.25, wet: 0.85, wind: 0.7, lightning: 0.35, heat: 0 }),
  Snow: w({ icon: "🌨️", cover: 0.84, dark: 0.1, fog: 0.0038, snow: 0.45, snowCover: 0.82, wet: 0.2, wind: 0.2, heat: 0 }),
  Blizzard: w({ icon: "❄️", cover: 1, dark: 0.22, fog: 0.015, snow: 1, snowCover: 1, wet: 0.1, wind: 1, heat: 0 }),
  Sandstorm: w({ icon: "🏜️", cover: 0.55, fog: 0.012, sand: 1, wind: 1, heat: 0.4, turbidity: 6 }),
  Heatwave: w({ icon: "🥵", cover: 0.04, fog: 0.0009, heat: 1, wind: 0.08, turbidity: 2.6 }),
} satisfies Record<string, Weather>;
export type WeatherName = keyof typeof WEATHERS;

export type Quality = {
  scale: number; msaa: number; shadow: number; ao: boolean; volumetrics: boolean; volSteps: number; cloudSteps: number; cloudRes: number;
  ssr: boolean; motionBlur: boolean; dof: boolean; bloom: boolean; haze: boolean; reflections: boolean; pom: boolean;
  trees: number; grass: number; lod: number; particles: number;
};

export const QUALITY: Record<"Low" | "Medium" | "High" | "Ultra", Quality> = {
  Low: { scale: 0.75, msaa: 0, shadow: 1024, ao: false, volumetrics: true, volSteps: 12, cloudSteps: 14, cloudRes: 0.25, ssr: false, motionBlur: false, dof: false, bloom: true, haze: false, reflections: false, pom: false, trees: 0.45, grass: 0.15, lod: 0.65, particles: 0.35 },
  Medium: { scale: 0.9, msaa: 2, shadow: 1024, ao: true, volumetrics: true, volSteps: 18, cloudSteps: 22, cloudRes: 0.35, ssr: true, motionBlur: true, dof: true, bloom: true, haze: true, reflections: true, pom: true, trees: 0.7, grass: 0.5, lod: 0.85, particles: 0.6 },
  High: { scale: 1, msaa: 4, shadow: 2048, ao: true, volumetrics: true, volSteps: 28, cloudSteps: 32, cloudRes: 0.5, ssr: true, motionBlur: true, dof: true, bloom: true, haze: true, reflections: true, pom: true, trees: 0.9, grass: 0.8, lod: 1, particles: 0.85 },
  Ultra: { scale: 1.25, msaa: 4, shadow: 4096, ao: true, volumetrics: true, volSteps: 44, cloudSteps: 48, cloudRes: 0.6, ssr: true, motionBlur: true, dof: true, bloom: true, haze: true, reflections: true, pom: true, trees: 1, grass: 1, lod: 1.35, particles: 1 },
};
export type QualityName = keyof typeof QUALITY;

export const CAMERAS = ["Chase", "Low Chase", "Hood", "Bumper", "Cinematic"];

// Car used for the player. Any of the 11 studio models: aeris, forma, lumen, noctis, regalia, sola, strata, tamarack, tidewater, vane, vesper.
export const PLAYER_CAR = "vane";
