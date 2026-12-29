/**
 * The words of the page. English is the text in the program itself; another language is a list from the English text to its own one.
 * What the examiner says is something else: that voice stays German, with its own setting.
 *
 * A next language needs a list, its name here and, for Arabic or Urdu, `rtl`. Nothing is translated for them yet.
 */
type Words = Readonly<Record<string, string>>;
export const LANGUAGES = {
  en: { name: 'English', locale: 'en-GB', dir: 'ltr', load: null },
  de: { name: 'Deutsch', locale: 'de-DE', dir: 'ltr', load: () => import('./de') },
} as const satisfies Record<string, { name: string; locale: string; dir: 'ltr' | 'rtl'; load: (() => Promise<{ words: Words }>) | null }>;
export type Language = keyof typeof LANGUAGES;

const KEY = 'fahrsimulation-language';
const isLanguage = (v: unknown): v is Language => typeof v === 'string' && Object.hasOwn(LANGUAGES, v);

/** What somebody has chosen, otherwise the first language of the browser that the page knows */
export function preferred(saved: string | null, wanted: readonly string[]): Language {
  if (isLanguage(saved)) return saved;
  for (const tag of wanted) {
    const short = tag.toLowerCase().split('-')[0];
    if (isLanguage(short)) return short;
  }
  return 'en';
}

function read(): Language {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(KEY);
  } catch {
    // Without storage, the language of the browser counts each time.
  }
  // A link can name the language, so that a search engine finds both.
  const asked = typeof location === 'undefined' ? null : new URLSearchParams(location.search ?? '').get('lang');
  return preferred(isLanguage(asked) ? asked : saved, globalThis.navigator?.languages ?? []);
}

let current: Language = 'en';
let words: Words | null = null;
/** Texts with places for values, as patterns: so a sentence that was put together, also in an old report, is still found. */
let patterns: { is: RegExp; names: string[]; to: string; fixed: number }[] = [];
export const language = () => current;
export const locale = () => LANGUAGES[current].locale;

/** Remembers a choice. The page has to load again, because many texts are already written. */
export function chooseLanguage(next: Language) {
  try {
    localStorage.setItem(KEY, next);
  } catch { /* For this visit only. */ }
}

const PLACE = /\{(\w+)\}/g;
const own = (text: string) => (words && Object.hasOwn(words, text) ? words[text] : null);
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function readPatterns(all: Words) {
  patterns = Object.entries(all).filter(([en]) => /\{\w+\}/.test(en)).map(([en, to]) => {
    const names = [...en.matchAll(PLACE)].map(([, name]) => name);
    return { is: new RegExp(`^${en.split(PLACE).map((part, n) => (n % 2 ? '(.+?)' : escaped(part))).join('')}$`), names, to, fixed: en.replace(PLACE, '').length };
    // The text with the most words of its own is the best one.
  }).sort((a, b) => b.fixed - a.fixed);
}

function fromPattern(text: string): string | null {
  for (const { is, names, to, fixed } of patterns) {
    const found = is.exec(text);
    // A value never reaches into the next sentence.
    if (!found || found.slice(1).some((v) => /[.!?] \S/.test(v))) continue;
    // A text like "{a} of {b}" would fit to many others, so only numbers count there.
    if (fixed < 7 && !found.slice(1).every((v) => /^[\d.:]+$/.test(v))) continue;
    return to.replace(PLACE, (_, name: string) => {
      const value = found[names.indexOf(name) + 1];
      return /^\d+\.\d+$/.test(value) ? Number(value).toLocaleString(locale(), { minimumFractionDigits: value.split('.')[1].length }) : own(value) ?? value;
    });
  }
  return null;
}

/** Several sentences in one text: each part is looked for alone, the longest first. */
function bySentence(text: string): string | null {
  const ends = [...text.matchAll(/[.!?] (?=\S)/g)].map((m) => m.index + 1);
  for (const end of ends.reverse()) {
    const first = text.slice(0, end);
    const start = own(first) ?? fromPattern(first);
    if (start !== null) return `${start} ${found(text.slice(end + 1)) ?? text.slice(end + 1)}`;
  }
  return null;
}
const found = (text: string): string | null => own(text) ?? fromPattern(text) ?? bySentence(text);

/** The text in the language of the page. `{name}` stands for a value. A text that is not in the list stays English. */
export function t(text: string, values?: Record<string, string | number>): string {
  if (!values) return (words && found(text)) ?? text;
  return (own(text) ?? text).replace(PLACE, (all, name: string) => {
    const value = values[name];
    return value === undefined ? all : typeof value === 'number' ? value.toLocaleString(locale()) : value;
  });
}
/** Is there a translation? For the tests */
export const isKnown = (text: string) => found(text) !== null;

/** One text for one thing and another one for several: `{n}` is the number. */
export const count = (n: number, one: string, many: string) => t(new Intl.PluralRules(locale()).select(n) === 'one' ? one : many, { n });

const NAMES = ['aria-label', 'placeholder', 'title', 'label', 'alt'];
/** Translates everything below an element. Text with its own language, such as the words of the examiner, stays as it is. */
export function translate(root: Element) {
  if (current === 'en') return;
  if (root.closest('[lang]:not(html), [translate="no"]')) return;
  for (const name of NAMES) {
    const text = root.getAttribute(name);
    if (text) root.setAttribute(name, t(text));
  }
  for (const node of [...root.childNodes]) {
    if (node.nodeType === Node.ELEMENT_NODE) translate(node as Element);
    else if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) {
      const [, before, text, after] = node.textContent.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
      node.textContent = before + t(text.replace(/\s+/g, ' ')) + after;
    }
  }
}

/** Called once, before anything is shown. When the list cannot be loaded, the page stays English. */
export async function openLanguage(chosen: Language = read()) {
  const { load } = LANGUAGES[chosen];
  try {
    words = load && (await load()).words;
    current = chosen;
  } catch {
    [words, current] = [null, 'en'];
  }
  readPatterns(words ?? {});
  if (typeof document === 'undefined' || !document.documentElement) return;
  document.documentElement.lang = current;
  document.documentElement.dir = LANGUAGES[current].dir;
  translate(document.body);
}
