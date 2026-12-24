import type { Conditions } from '../core/conditions';
import type { MirrorChoice } from '../render/car';
import type { QualityChoice } from '../render/quality';
import { $ } from './dom';

export interface Settings extends Conditions {
  quality: QualityChoice;
  /** Tells the driver what to do next */
  hints: 'on' | 'off';
  /** The small picture of the right mirror */
  mirrorView: MirrorChoice;
}

const CHOICES: { [K in keyof Settings]: readonly Settings[K][] } = {
  daytime: ['day', 'evening', 'night'],
  weather: ['clear', 'rain', 'fog'],
  quality: ['auto', 'low', 'medium', 'high'],
  hints: ['on', 'off'],
  mirrorView: ['auto', 'always', 'off'],
};
const KEY = 'fahrsimulation';

function load(): Settings {
  let saved: Partial<Record<keyof Settings, unknown>> = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
  } catch {
    // Without storage, the choices start from the beginning each time.
  }
  const known = <K extends keyof Settings>(key: K) => CHOICES[key].find((c) => c === saved[key]) ?? CHOICES[key][0];
  return { daytime: known('daytime'), weather: known('weather'), quality: known('quality'), hints: known('hints'), mirrorView: known('mirrorView') };
}

/** Connects the choices in the menu with the settings and remembers them. */
export function connectSettings(onChange: (settings: Settings) => void) {
  const settings = load();
  const connect = <K extends keyof Settings>(key: K) => {
    const select = $<HTMLSelectElement>(key);
    select.value = settings[key];
    select.onchange = () => {
      settings[key] = select.value as Settings[K];
      try {
        localStorage.setItem(KEY, JSON.stringify(settings));
      } catch {
        // Not remembered, but it works for this visit.
      }
      onChange(settings);
    };
  };
  connect('daytime');
  connect('weather');
  connect('quality');
  connect('hints');
  connect('mirrorView');
  onChange(settings);
  return settings;
}
