import { EXAM_AREA, placeStart, PRACTICE_PLACES, type PracticePlace } from '../../core/practicePlaces';
import { loadAddresses } from '../addresses';
import { t } from '../../i18n';
import type { Town } from '../../core/town';
import { h } from '../dom';
import type { StartSession } from './index';
import { routeFor } from './RoutePanel';

/** Places in the city where it is good to begin */
export class PlacesPanel {
  readonly root: HTMLElement;

  constructor(private readonly town: Town, private readonly start: StartSession) {
    this.root = h('div', {},
      h('h3', {}, 'Near TÜV Frankfurt-Rebstock'),
      h('p', {}, 'Distances are straight lines from Am Römerhof 15. These are simulator routes on public roads. Confirm your meeting point with your driving school.'),
      h('div', { class: 'cards' }, ...EXAM_AREA.map(place => this.tile(place, true))),
      this.meetingPoint(),
      h('h3', {}, 'Other Frankfurt practice areas'),
      h('div', { class: 'cards' }, ...PRACTICE_PLACES.filter(p => !EXAM_AREA.includes(p)).map(place => this.tile(place))));
  }

  private meetingPoint() {
    const input = h('input', { required: true, autocomplete: 'off', placeholder: 'Am Römerhof 15' });
    const result = h('div', { class: 'cards', role: 'status' });
    const find = async (event: Event) => {
      event.preventDefault();
      const query = input.value.trim();
      result.replaceChildren(t('Looking up the address…'));
      const book = await loadAddresses();
      if (query !== input.value.trim()) return;
      const match = book.find(query);
      if (!match?.isExact || !match.address || match.address.isEstimated) {
        result.replaceChildren(t('Enter an exact Frankfurt street and house number on this map.'));
        return;
      }
      const { street, x, z } = match.address;
      result.replaceChildren(this.tile({
        id: 'meeting', en: street, de: street, street, near: { x, z }, byAddress: true,
        about: 'Practise turns near your meeting point.', wanted: ['left', 'right'],
      }, true));
    };
    input.oninput = () => result.replaceChildren();
    return h('form', { class: 'meetingPoint', onsubmit: find },
      h('label', {}, 'Different meeting point in Frankfurt?', input),
      h('button', { type: 'submit', class: 'second' }, 'Find practice start'), result);
  }

  private tile(place: PracticePlace, distance = false) {
    const start = placeStart(this.town, place);
    const message = h('small', { role: 'status' }, !start ? 'No suitable start nearby' : distance
      ? t('About {metres} m from the address', { metres: Math.round(Math.hypot(start.x - place.near.x, start.z - place.near.z) / 10) * 10 })
      : t('Approximate start: {street}', { street: place.street }));
    const route = () => {
      const { route, missing } = routeFor(this.town, place.wanted, place.en, start);
      // Without its main thing, the route would promise something that does not come.
      if (missing.length === place.wanted.length) return void (message.textContent = t('No fitting route was found from here. Please try again.'));
      this.start({ kind: 'route', route, title: place.en });
    };
    return h('div', { class: 'tile' }, h('b', {}, place.en), place.de !== place.en && h('span', { lang: 'de' }, place.de), h('p', {}, place.about), message,
      ...(start ? [
        h('button', { onclick: route }, 'Practice route'),
        h('button', { class: 'second', onclick: () => this.start({ kind: 'free', start, title: place.en }) }, 'Free drive'),
        h('button', { class: 'second', onclick: () => this.start({ kind: 'exam', start, title: place.en }) }, 'Practice test from here'),
      ] : []));
  }
}
