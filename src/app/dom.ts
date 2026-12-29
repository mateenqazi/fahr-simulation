import { t } from '../i18n';

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export function element(tag: string, text: string) {
  const el = document.createElement(tag);
  el.textContent = t(text);
  return el;
}

type Child = Node | string | null | undefined | false;
const SPOKEN = new Set(['aria-label', 'placeholder', 'title']);
/** An element with attributes, event handlers (`onclick`) and children. Fixed texts come in the language of the page, except below a `lang`. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attributes: Record<string, unknown> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (value === undefined || value === false) continue;
    if (typeof value === 'function' || key in el && typeof value !== 'string') Object.assign(el, { [key]: value });
    else el.setAttribute(key, value === true ? '' : SPOKEN.has(key) ? t(String(value)) : String(value));
  }
  el.append(...children.filter((c): c is Node | string => !!c).map((c) => (typeof c === 'string' && !attributes.lang ? t(c) : c)));
  return el;
}
