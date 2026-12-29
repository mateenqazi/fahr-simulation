import { placeStart, PRACTICE_PLACES, type PracticePlace } from '../../core/practicePlaces';
import type { Town } from '../../core/town';
import { h } from '../dom';
import type { StartSession } from './index';
import { routeFor } from './RoutePanel';

/** Places in the city where it is good to begin */
export class PlacesPanel {
  readonly root: HTMLElement;

  constructor(private readonly town: Town, private readonly start: StartSession) {
    this.root = h('div', {},
      h('p', {}, 'The exact spot is chosen by the simulator, near the middle of the named street. These are not official test routes or test centres.'),
      h('div', { class: 'cards' }, ...PRACTICE_PLACES.map((place) => this.tile(place))));
  }

  private tile(place: PracticePlace) {
    const start = placeStart(this.town, place);
    const message = h('small', { role: 'status' }, start ? `Approximate start: ${place.street}` : 'Not on this map');
    const route = () => {
      const { route, missing } = routeFor(this.town, place.wanted, place.en, start);
      // Without its main thing, the route would promise something that does not come.
      if (missing.length === place.wanted.length) return void (message.textContent = 'No fitting route was found from here. Please try again.');
      this.start({ kind: 'route', route, title: place.en });
    };
    return h('div', { class: 'tile' }, h('b', {}, place.en), h('span', { lang: 'de' }, place.de), h('p', {}, place.about), message,
      ...(start ? [
        h('button', { onclick: route }, 'Practice route'),
        h('button', { class: 'second', onclick: () => this.start({ kind: 'free', start, title: place.en }) }, 'Free drive'),
        h('button', { class: 'second', onclick: () => this.start({ kind: 'exam', start, title: place.en }) }, 'Practice test from here'),
      ] : []));
  }
}
