import type { Conditions } from '../core/conditions';
import { districtName, FIRST_PLACE } from '../core/town/districtNames';
import type { MirrorChoice } from '../render/car';
import type { QualityChoice } from '../render/quality';
import { $ } from './dom';
import { PRACTICE } from './towns';

export interface Settings extends Conditions {
  /** Where one drives: a district of Frankfurt, or `practice`. Another place needs a new start of the page. */
  place: string;
  quality: QualityChoice;
  /** Tells the driver what to do next */
  hints: 'on' | 'off';
  /** The small picture of the right mirror */
  mirrorView: MirrorChoice;
}

/** The first one is the choice at the beginning. */
const CHOICES: { [K in keyof Omit<Settings, 'place'>]: readonly Settings[K][] } = {
  daytime: ['day', 'evening', 'night'],
  weather: ['clear', 'rain', 'fog'],
  quality: ['auto', 'low', 'medium', 'high'],
  hints: ['on', 'off'],
  mirrorView: ['auto', 'always', 'off'],
};
const KEY = 'fahrsimulation';

export function loadSettings(): Settings {
  let saved: Partial<Record<keyof Settings, unknown>> = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
  } catch {
    // Without storage, the choices start from the beginning each time.
  }
  const known = <K extends keyof typeof CHOICES>(key: K) => CHOICES[key].find((c) => c === saved[key]) ?? CHOICES[key][0];
  // Unknown districts are replaced when the list of the districts is there.
  const place = typeof saved.place === 'string' ? districtName(saved.place) : FIRST_PLACE;
  return { place, daytime: known('daytime'), weather: known('weather'), quality: known('quality'), hints: known('hints'), mirrorView: known('mirrorView') };
}

/** Writes the districts into the choice of the place. */
export function fillPlaces(districts: readonly string[]) {
  const group = document.createElement('optgroup');
  group.label = 'Frankfurt';
  group.append(...districts.map((name) => new Option(name, name)));
  $('place').replaceChildren(group, new Option('Practice town', PRACTICE));
}

/** Connects the choices in the menu with the settings and remembers them. */
export function connectSettings(onChange: (settings: Settings) => void) {
  const settings = loadSettings();
  const connect = <K extends keyof Settings>(key: K) => {
    const select = $<HTMLSelectElement>(key);
    if (key === 'place' && !Array.from(select.options).some((o) => o.value === settings.place)) settings.place = FIRST_PLACE;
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
  connect('place');
  connect('daytime');
  connect('weather');
  connect('quality');
  connect('hints');
  connect('mirrorView');
  onChange(settings);
  return settings;
}
