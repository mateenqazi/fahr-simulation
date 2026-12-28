import { hasMenuSound } from '../audio/opening';
import { startSound } from '../audio/context';
import { touchSound } from '../audio/touch';
import { $ } from './dom';

/** Where the mouse is, from -1 to 1 in both directions; the camera behind the menu looks a little there. */
export const pointer = { x: 0, y: 0 };

/** Makes the menu answer: the light on the glass and the town follow the mouse, and buttons have a soft sound. */
export function connectMenuMotion() {
  const menu = $('menu');
  const isCalm = matchMedia('(prefers-reduced-motion: reduce)');
  addEventListener('pointermove', (event) => {
    // A finger covers what it points at; there is nothing to follow.
    if (event.pointerType !== 'mouse' || document.body.dataset.screen !== 'menu') return;
    const calm = isCalm.matches;
    pointer.x = calm ? 0 : (event.clientX / innerWidth) * 2 - 1;
    pointer.y = calm ? 0 : (event.clientY / innerHeight) * 2 - 1;
    const { left, top } = menu.getBoundingClientRect();
    menu.style.setProperty('--x', `${event.clientX - left}px`);
    menu.style.setProperty('--y', `${event.clientY - top}px`);
  }, { passive: true });
  const buttonOf = (target: EventTarget | null) => (target instanceof Element ? target.closest('button:not(.musicSwitch), label:has(input[type=radio])') : null);
  menu.addEventListener('click', ({ target }) => {
    const button = buttonOf(target);
    // A click on a label is followed by one on its radio button.
    if (!hasMenuSound() || !button || (button.matches('label') && !(target instanceof HTMLInputElement))) return;
    startSound();
    touchSound(button.id === 'start' ? 'start' : 'choose');
  }, true);
  menu.addEventListener('pointerover', ({ target, relatedTarget, pointerType }) => {
    const button = buttonOf(target);
    if (pointerType === 'mouse' && hasMenuSound() && button && button !== buttonOf(relatedTarget)) touchSound('over');
  });
}
