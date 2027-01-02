import type { TouchMode } from './TouchControls';
import type { HandlingChoice } from '../core/car';
import type { Conditions, Week } from '../core/conditions';
import type { Density } from '../core/hazards';
import type { Town } from '../core/town';
import { districtName, FIRST_PLACE } from '../core/town/districtNames';
import { SOURCES, type ObservationMode } from '../core/observation/gaze';
import type { MirrorChoice } from '../render/car';
import type { QualityChoice } from '../render/quality';
import { connectStreet } from './addresses';
import { $ } from './dom';
import { PRACTICE } from './practice';
import { trafficLine, transitLine } from './trafficLine';

export interface Settings extends Pick<Conditions, 'daytime' | 'weather' | 'week'> {
  /** What the button on the main page starts */
  drive: 'exam' | 'practice' | 'free';
  /** Where one drives: a district of Frankfurt, or `practice`. Another place needs a new start of the page. */
  place: string;
  /** A street or an address of Frankfurt where the drive begins, such as "Berger Straße 212"; empty for the usual place in the district */
  street: string;
  quality: QualityChoice;
  /** Tells the driver what to do next */
  hints: 'on' | 'off';
  /** The words of the examiner also in English */
  english: 'on' | 'off';
  /** The small picture of the right mirror */
  mirrorView: MirrorChoice;
  /** What tells where the driver looks */
  observation: ObservationMode;
  /** The picture of the rear camera in reverse, and the tones of the parking sensors */
  headView: 'on' | 'off';
  rearCamera: 'on' | 'off';
  parkingTones: 'on' | 'off';
  /** Minutes of a test */
  minutes: '10' | '20' | '30' | '45';
  /** `auto` fits the traffic to the time and the day. */
  density: Density | 'auto';
  week: Week;
  /** Cyclists, buses, roadworks, people on the road, sirens */
  hazards: 'on' | 'off';
  touch: TouchMode;
  handling: HandlingChoice;
  transmission: 'automatic' | 'manual';
  /** Seat, mirrors, belt and a question before a test */
  preparation: 'on' | 'off';
  /** A parking, turning or braking exercise in the test */
  exercise: 'on' | 'off';
}

/** The first one is the choice at the beginning. */
const CHOICES: { [K in keyof Omit<Settings, 'place' | 'street'>]: readonly Settings[K][] } = {
  drive: ['exam', 'practice', 'free'],
  daytime: ['day', 'morning', 'noon', 'evening', 'night'],
  week: ['workday', 'free'],
  weather: ['clear', 'rain', 'fog'],
  quality: ['auto', 'low', 'medium', 'high', 'ultra'],
  hints: ['off', 'on'],
  english: ['on', 'off'],
  mirrorView: ['auto', 'always', 'off'],
  observation: Object.keys(SOURCES) as ObservationMode[],
  headView: ['on', 'off'],
  rearCamera: ['on', 'off'],
  parkingTones: ['on', 'off'],
  minutes: ['20', '10', '30', '45'],
  density: ['auto', 'quiet', 'light', 'normal', 'dense', 'rush'],
  hazards: ['on', 'off'],
  touch: ['auto', 'on', 'off'],
  handling: ['realistic', 'easy'],
  transmission: ['automatic', 'manual'],
  preparation: ['on', 'off'],
  exercise: ['on', 'off'],
};
const KEY = 'fahrsimulation';

function localStorageItem(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function loadSettings(): Settings {
  let saved: Partial<Record<keyof Settings, unknown>> = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
  } catch {
    // Without storage, the choices start from the beginning each time.
  }
  const known = <K extends keyof typeof CHOICES>(key: K) => CHOICES[key].find((c) => c === saved[key]) ?? CHOICES[key][0];
  // Whoever has set up a wheel looks around with its buttons, as before this choice existed.
  const hasWheel = !saved.observation && !!localStorageItem('fahrsimulation-wheel');
  // Unknown districts are replaced when the list of the districts is there.
  const place = typeof saved.place === 'string' ? districtName(saved.place) : FIRST_PLACE;
  const street = typeof saved.street === 'string' && place !== PRACTICE ? saved.street : '';
  return { place, street, drive: known('drive'), daytime: known('daytime'), week: known('week'), weather: known('weather'), quality: known('quality'), hints: known('hints'), english: known('english'), mirrorView: known('mirrorView'), observation: hasWheel ? 'wheel' : known('observation'), headView: known('headView'), rearCamera: known('rearCamera'), parkingTones: known('parkingTones'),
    minutes: known('minutes'), density: known('density'), hazards: known('hazards'), touch: known('touch'), handling: known('handling'), transmission: known('transmission'), preparation: known('preparation'), exercise: known('exercise'),
  };
}

/** Writes the districts into the choice of the place. */
export function fillPlaces(districts: readonly string[]) {
  const group = document.createElement('optgroup');
  group.label = 'Frankfurt';
  group.append(...districts.map((name) => new Option(name, name)));
  $('place').replaceChildren(group, new Option('Practice town', PRACTICE));
}

/** Connects the choices in the menu with the settings and remembers them. */
export function connectSettings(town: Town, onChange: (settings: Settings) => void) {
  const settings = loadSettings();
  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(settings));
    } catch {
      // Not remembered, but it works for this visit.
    }
    show();
  };
  const show = () => {
    $('trafficLine').textContent = trafficLine(settings);
    $('transitLine').textContent = settings.hazards === 'off' ? 'Buses and trams: switched off in the settings' : transitLine(settings, town.timetable, Date.now());
    onChange(settings);
  };
  /** A list, a switch for on and off, or a group of radio buttons */
  const connect = <K extends keyof Settings>(key: K) => {
    const field = $<HTMLSelectElement | HTMLInputElement | HTMLFieldSetElement>(key);
    if (key === 'place' && !Array.from((field as HTMLSelectElement).options).some((o) => o.value === settings.place)) settings.place = FIRST_PLACE;
    const isSwitch = field.type === 'checkbox';
    if (isSwitch) (field as HTMLInputElement).checked = settings[key] === 'on';
    else if (field.type === 'fieldset') for (const radio of field.querySelectorAll('input')) radio.checked = radio.value === settings[key];
    else (field as HTMLSelectElement).value = settings[key]!;
    field.onchange = ({ target }) => {
      const { value, checked } = target as HTMLInputElement;
      settings[key] = (isSwitch ? (checked ? 'on' : 'off') : value) as Settings[K];
      // The street belongs to the place before.
      if (key === 'place') settings.street = '';
      save();
    };
  };
  connect('place');
  connectStreet(town, settings, save);
  connect('drive');
  connect('daytime');
  connect('week');
  connect('weather');
  connect('quality');
  connect('hints');
  connect('english');
  connect('mirrorView');
  connect('observation');
  connect('headView');
  connect('rearCamera');
  connect('parkingTones');
  connect('minutes');
  connect('density');
  connect('hazards');
  connect('touch');
  connect('handling');
  connect('transmission');
  connect('preparation');
  connect('exercise');
  show();
  return settings;
}
