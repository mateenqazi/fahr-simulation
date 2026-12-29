import { $, h } from '../app/dom';
import { countEvent, isCounting, setCounting } from '../app/counting';
import { chooseLanguage, language, LANGUAGES, t, type Language } from '../i18n';
import type { Topic } from '../core/learning/topics';
import { loadPacked } from '../packed';

/** What the visitor wants to do first in the simulator */
export type Wish = 'menu' | 'first' | Topic;
const VISITED = 'fahrsimulation-visited';

/** From now on, the page goes to the simulator directly. */
export function rememberVisit() {
  try {
    localStorage.setItem(VISITED, '1');
  } catch { /* Then the first page comes again. */ }
}

/** A link without anything about this person: no place, no settings, no drives */
export const publicLink = (href: string) => {
  const { origin, pathname } = new URL(href);
  return origin + pathname.replace(/index\.html$/, '');
};

async function share(status: HTMLElement) {
  const url = publicLink(location.href);
  try {
    // The sheet of the phone; without it, the link is copied.
    if (navigator.share) return await navigator.share({ title: 'Fahrschule Simulation Frankfurt', url });
    await navigator.clipboard.writeText(url);
    status.textContent = t('The link is copied. Send it to your computer.');
  } catch (error) {
    if ((error as Error).name !== 'AbortError') status.textContent = t('Please copy this link: {url}', { url });
  }
}

/** The choice of the place is the same as in the menu. */
async function fillDistricts(list: HTMLSelectElement) {
  const text = new TextDecoder().decode(await loadPacked(`${import.meta.env.BASE_URL}maps/frankfurt/districts.json`));
  list.append(...(JSON.parse(text) as string[]).map((name) => new Option(name, name)));
}
function savePlace(place: string) {
  if (!place) return;
  try {
    const saved = JSON.parse(localStorage.getItem('fahrsimulation') ?? '{}') as object | null;
    localStorage.setItem('fahrsimulation', JSON.stringify({ ...saved, place, street: '' }));
  } catch { /* The usual place then */ }
}

export function languageButtons() {
  return Object.entries(LANGUAGES).map(([key, { name }]) => h('button', {
    type: 'button', class: 'quiet', lang: key, 'aria-pressed': String(key === language()), onclick: () => {
      chooseLanguage(key as Language);
      const url = new URL(location.href);
      url.searchParams.delete('lang');
      location.replace(url);
    },
  }, name));
}

/** The first page for new visitors. The large simulator is only loaded when somebody wants to drive. */
export function openLanding(drive: (wish: Wish) => void, prepare: () => void) {
  const place = $<HTMLSelectElement>('landingPlace');
  void fillDistricts(place).catch(() => place.closest('label')!.setAttribute('hidden', ''));
  const dialog = $<HTMLDialogElement>('learnDialog');
  const go = (wish: Wish) => {
    dialog.close();
    savePlace(place.value);
    countEvent('startClicked', wish === 'menu' || wish === 'first' ? wish : 'topic');
    drive(wish);
  };
  for (const [id, wish] of [['landingStart', 'menu'], ['landingFirst', 'first']] as const) {
    const button = $(id);
    button.onclick = () => go(wish);
    // Whoever aims at the button probably presses it.
    button.onpointerenter = button.onfocus = () => prepare();
  }
  countEvent('landingOpened');
  const answer = (yes: boolean) => {
    setCounting(yes);
    showCounting();
    $('countState').textContent = t(yes ? 'Counting is on. You can switch it off here or in the settings.' : 'Counting is off, and nothing is kept.');
  };
  const showCounting = () => {
    $('countYes').setAttribute('aria-pressed', String(isCounting()));
    $('countNo').setAttribute('aria-pressed', String(!isCounting()));
  };
  $('countYes').onclick = () => answer(true);
  $('countNo').onclick = () => answer(false);
  showCounting();
  $('landingLanguages').replaceChildren(...languageButtons());
  $('landingShare').onclick = () => void share($('landingShared'));

  const show = async (part: 'quiz' | 'looks') => {
    const place = $('learnPlace');
    $('learnTitle').textContent = t(part === 'quiz' ? 'Quiz' : 'Looking around');
    dialog.showModal();
    try {
      const { Quiz, Looks } = await import('../learn/LearnPage');
      const page = part === 'quiz' ? new Quiz(go) : new Looks(go);
      place.replaceChildren(page.root);
      page.open();
    } catch {
      place.replaceChildren(h('p', {}, t('This part could not be loaded. Check the connection and try again.')));
    }
  };
  $('landingQuiz').onclick = () => void show('quiz');
  $('landingLooks').onclick = () => void show('looks');
  $('learnClose').onclick = () => dialog.close();
}
