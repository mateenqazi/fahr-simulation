import { AddressBook, addressLabel, findStreet, setAddresses, startAt, streetNames, type Address, type AddressFile, type Town } from '../core/town';
import { loadPacked } from '../packed';
import { t } from '../i18n';
import { $, h } from './dom';

const FOLDER = `${import.meta.env.BASE_URL}maps/frankfurt/`;

/** Reads one file of the map of Frankfurt. */
export async function fileOfMap<T>(name: string): Promise<T> {
  return JSON.parse(new TextDecoder().decode(await loadPacked(`${FOLDER}${name}.json`))) as T;
}

let book: Promise<AddressBook> | null = null;
/** The list of all houses is large, so it is only read when somebody needs it. Without it, the streets still work. */
export const loadAddresses = () =>
  (book ??= fileOfMap<AddressFile>('addresses').then((file) => new AddressBook(file)).catch(() => {
    // The next try may have a connection again.
    book = null;
    return new AddressBook(null);
  }));

/** "Berger Straße 212" without its number */
export const streetOf = (saved: string) => saved.replace(/ [^ \d]*\d[^ ]*( [^ \d]+)?$/, '');
/** The house of a saved address; null for a street alone */
export const houseOf = async (saved: string): Promise<Address | null> => (streetOf(saved) === saved ? null : (await loadAddresses()).find(saved)?.address ?? null);

/** Farther away than this, the car does not stand in front of the house any more. */
const NEAR_HOUSE = 130;
/** A written street brings no more than this many numbers into the list. */
const NUMBERS = 60;
/** Milliseconds after which the numbers for the houses are read, when the page has nothing else to do */
const LATER = 3000;
const NOTE = 'fahrsimulation-address';

/** What the page has to say after it has started again. A browser without storage says nothing. */
const note = {
  leave(text: string) {
    try {
      sessionStorage.setItem(NOTE, text);
    } catch { /* The address works without it. */ }
  },
  take() {
    try {
      const text = sessionStorage.getItem(NOTE) ?? '';
      sessionStorage.removeItem(NOTE);
      return text;
    } catch {
      return '';
    }
  },
};

/** The start for a house in this town */
const placeFor = ({ network, crossings }: Town, house: Address) => startAt(network, house, crossings.map(({ road, metres }) => ({ road: road.id, along: metres })));

/** What the field means: a saved text, a remark, or a street in which nobody may drive */
export interface Answer {
  /** What is saved; null when there is no such place */
  saved: string | null;
  text: string;
  /** Only with a question: the street in which the drive would begin */
  instead?: string;
}

/** Finds the place for a text. Whoever only knows a part of the address gets the nearest house and hears about it. */
export function answerFor(town: Town, houses: AddressBook, written: string): Answer {
  const text = written.trim();
  if (!text) return { saved: '', text: '' };
  const drivable = new Set(streetNames(town.network));
  const found = houses.find(text, (name) => findStreet(town.network, name));
  if (!found) return { saved: null, text: 'This address is not in the simulator. Please choose a street from the list.' };
  const { street, wanted, address, isExact } = found;
  if (!wanted && drivable.has(street)) return { saved: street, text: '' };
  if (wanted && !address) {
    if (!drivable.has(street)) return { saved: null, text: `Cars cannot drive in ${street}. Please choose another street.` };
    return { saved: street, text: `The simulator has no house numbers for ${street}. The drive begins in this street.` };
  }
  // A street without cars and without a number: the house in its middle stands for it.
  const all = address ? [address] : houses.in(street);
  const house = all[all.length >> 1];
  const start = house && placeFor(town, house);
  if (!start) return { saved: null, text: `Cars cannot drive in ${street}. Please choose another street.` };
  const saved = addressLabel(house);
  const missing = wanted && !isExact ? `${street} has no number ${wanted}. The nearest one is ${house.number}. ` : '';
  if (start.street === street && start.far < NEAR_HOUSE) return { saved, text: missing.trim() };
  return { saved, instead: start.street, text: `${missing}Cars cannot drive to ${wanted ? saved : street}. The nearest place for cars is in ${start.street}, ${Math.max(5, Math.round(start.far / 5) * 5)} m away.` };
}

/** The entries of the list below the field: the streets, or the numbers of a street as soon as it is written */
export function suggestions(houses: AddressBook, written: string): { value: string; label: string }[] | null {
  const parts = written.match(/^(.*?\D)\s*(\d+\s?[a-z]?)?$/i);
  // Without a space, it may be the beginning of another street.
  if (!parts || !(parts[2] || /\s$/.test(written))) return null;
  const typed = parts[1].trim();
  const street = houses.street(typed);
  if (!street) return null;
  const begin = (parts[2] ?? '').replace(/\s/g, '').toLowerCase();
  const numbers = [...new Set(houses.in(street).map((a) => a.number))].filter((n) => n.toLowerCase().startsWith(begin));
  // The browser only shows what contains the written text, so the entry repeats a short form such as "Berger Str.".
  return numbers.slice(0, NUMBERS).map((n) => ({ value: `${street} ${n}`, label: typed === street ? '' : `${parts[1].trimEnd()} ${n}` }));
}

/** So many milliseconds after an answer, somebody who presses Start has read it. */
const READ = 700;
/** Asked before a drive begins: is what stands in the field also the place where it begins? If not, the field says why. */
export let isPlaceSettled: () => true | Promise<boolean> = () => true;

/** The field for the street or address: it helps with the names, says what is wrong, and saves what is known. */
export function connectStreet(town: Town, settings: { street: string }, save: () => void) {
  const [field, help] = [$<HTMLInputElement>('street'), $('streetHelp')];
  $('streetField').toggleAttribute('hidden', !town.squares);
  const { name } = town.start.link.road;
  const here = town.name.replace('Frankfurt ', '');
  // Another version of the map can have another number for a saved address.
  const old = settings.street;
  if (old !== streetOf(old) && here !== streetOf(here) && streetOf(here) === streetOf(old)) settings.street = here;
  const isHere = here === settings.street;
  // A street from another version of the map
  if (settings.street && !isHere && name !== streetOf(settings.street)) settings.street = '';
  field.value = settings.street;
  const names = streetNames(town.network);
  const options = (list: readonly string[]) => list.map((n) => new Option(n));
  // The training looks for streets in this list, so it never has numbers in it.
  $('streetNames').replaceChildren(...options(names));
  if (!town.squares) return;

  /** Says something; only a mistake is red. */
  const say = (text: string, isMistake: boolean, more?: Node) => {
    help.textContent = t(text);
    help.toggleAttribute('data-note', !isMistake);
    if (more) help.append(' ', more);
  };
  const isAtHouse = settings.street !== streetOf(settings.street);
  const left = note.take() || (settings.street && settings.street !== old ? `The map has no ${old}. The nearest house is ${here}.` : '');
  if (isAtHouse && !isHere) say(`The house numbers could not be loaded. The drive begins in ${name}.`, true);
  else if (isAtHouse && name !== streetOf(settings.street)) say(`${left} Cars cannot drive to ${settings.street}. The drive begins nearby in ${name}.`.trim(), false);
  else if (left) say(left, false);

  const list = $('addressNames');
  let houses: AddressBook | null = null;
  /** The street whose numbers are in the list */
  let shown: string | null = null;
  const suggest = () => {
    const numbers = houses && suggestions(houses, field.value);
    const key = numbers ? field.value : '';
    if (shown === key) return;
    shown = key;
    if (numbers) list.replaceChildren(...numbers.map(({ value, label }) => Object.assign(new Option(value), label ? { label } : {})));
    else list.replaceChildren(...options([...new Set([...names, ...(houses?.streets ?? [])])].sort(new Intl.Collator('de').compare)));
  };
  const load = async () => {
    const found = await loadAddresses();
    if (found.isEmpty || houses) return found;
    houses = found;
    setAddresses(town, found);
    shown = null;
    if (document.activeElement === field) suggest();
    return found;
  };

  let asked = 0;
  let answered: string | null = null;
  let answeredAt = -Infinity;
  let working: Promise<void> | null = null;
  const commit = () => (working = decide().finally(() => (working = null)));
  const isUsed = () => field.value.trim() === settings.street;
  isPlaceSettled = () => {
    if (!working && (isUsed() || (field.value === answered && performance.now() - answeredAt > READ))) return true;
    const before = settings.street;
    // A new place loads the page again.
    return (working ?? commit()).then(() => isUsed() && settings.street === before);
  };
  const decide = async () => {
    const written = field.value;
    // The remark for this text is there already; a new one would take the button away while somebody presses it.
    if (written.trim() === settings.street || written === answered) return;
    answered = written;
    const number = ++asked;
    const answer = answerFor(town, await load(), written);
    if (number !== asked) return;
    answeredAt = performance.now();
    const { saved, text, instead } = answer;
    const use = () => {
      if (saved === null || saved === settings.street) return;
      settings.street = saved;
      // The page starts again now; the remark is for afterwards.
      if (text && !instead) note.leave(text);
      save();
    };
    if (!instead) {
      say(text, saved === null);
      return use();
    }
    // Another street is not what was asked for, so the driver decides.
    say(text, false, h('button', { type: 'button', class: 'second', onclick: use }, `Begin in ${instead}`));
  };
  field.onfocus = () => {
    suggest();
    void load();
  };
  field.oninput = () => {
    answered = null;
    // An answer to the text before does not count any more.
    asked++;
    say('', true);
    suggest();
  };
  // Whoever has chosen a street from the list may still want to add a number. So a street alone counts when the field is left.
  field.onchange = () => {
    if (document.activeElement !== field || /\d/.test(field.value) || !field.value.trim()) void commit();
  };
  field.onblur = () => void commit();
  field.onkeydown = ({ key }) => {
    if (key === 'Enter') void commit();
  };
  // The numbers on the houses need the list, too, but the drive never waits for it.
  setTimeout(() => (window.requestIdleCallback ?? setTimeout)(() => void load()), LATER);
}
