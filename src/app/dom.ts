export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export function element(tag: string, text: string) {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
}
