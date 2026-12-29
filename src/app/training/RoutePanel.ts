import { t } from '../../i18n';
import { ALL_REQUIREMENTS, changeRoute, checkRoute, generateRoute, mapOf, MAX_POINTS, POINT_LIMIT_MESSAGE, readRoute, REQUIREMENTS, tooManyPoints, validateRoute, type Requirement, type SavedRoute } from '../../core/routing';
import { studyRoute } from '../../core/roadStudy';
import { seeded } from '../../core/random';
import { newSeed, type Session } from '../../core/session';
import { findStreet, spotAt, streetNames, type Link, type Point, type Pose, type Town } from '../../core/town';
import { h } from '../dom';
import { RouteMap } from './RouteMap';
import { download, store } from './store';

const pose = ({ x, z, heading }: Pose): Pose => ({ x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100, heading: Math.round(heading * 1e4) / 1e4 });

/** The places that keep a generated route on its way: one road out of a few, and the last one */
export function viaOf(links: readonly Link[], every = 3): Pose[] {
  return links.flatMap((link, k) => {
    if (!k || (k % every && k !== links.length - 1)) return [];
    return [pose(link.path.beside(link.path.length / 2, link.lanes[0]))];
  });
}

export const newRoute = (town: Town, name: string, start: Pose, via: Pose[]): SavedRoute =>
  ({ id: `${Date.now()}-${newSeed()}`, name, map: mapOf(town), start: pose(start), via, created: new Date().toISOString() });

/** Makes a route for some requirements, from a place or the usual start. */
export function routeFor(town: Town, wanted: readonly Requirement[], name: string, from: Pose | null, metres = 1500) {
  const start = (from && spotAt(town, from, from.heading)) ?? town.start;
  const { links } = generateRoute(town, start.link, wanted, seeded(newSeed()), metres);
  // Keep the destination even on long routes. Check coverage again after spacing out the pins.
  const every = Math.max(1, Math.ceil((links.length - 1) / MAX_POINTS));
  const route = newRoute(town, name, start, viaOf(links, every));
  const { covered } = checkRoute(town, route);
  return { route, missing: wanted.filter(r => !covered.has(r)) };
}

/** Making, checking, saving and driving routes */
export class RoutePanel {
  readonly root: HTMLElement;
  private readonly map: RouteMap;
  private route: SavedRoute;
  private readonly wanted = new Set<Requirement>(['rightFirst', 'left', 'right']);
  private mode: 'start' | 'via' = 'start';
  private readonly list = h('ul', { class: 'routes' });
  private readonly facts = h('div', { class: 'facts', role: 'status' });
  private readonly message = h('p', { class: 'message', role: 'status' });
  private readonly name = h('input', { type: 'text', maxLength: 80, placeholder: 'Name of the route' });
  private readonly notes = h('input', { type: 'text', maxLength: 500, placeholder: 'What to look out for' });
  private readonly instructor = h('input', { type: 'text', maxLength: 80, placeholder: 'Name of the instructor', autocomplete: 'off' });
  private readonly onlyApproved = h('input', { type: 'checkbox', onchange: () => this.showList() });
  private readonly modes: Record<'start' | 'via', HTMLButtonElement>;

  constructor(private readonly town: Town, private readonly drive: (session: Partial<Session> & Pick<Session, 'kind'>) => void) {
    const canvas = h('canvas', { class: 'routeMap', tabIndex: 0, role: 'img', 'aria-label': 'Map for choosing the start and the points of a route. Arrow keys move, plus and minus zoom, Enter chooses the middle.' });
    this.map = new RouteMap(canvas, town, (p) => this.choose(p));
    this.route = newRoute(town, '', town.start, []);
    this.modes = {
      start: h('button', { class: 'second', onclick: () => this.setMode('start') }, 'Set the start'),
      via: h('button', { class: 'second', onclick: () => this.setMode('via') }, 'Add points'),
    };
    const street = h('input', { type: 'text', list: 'streetNames', placeholder: 'Find a street', 'aria-label': 'Find a street', onchange: () => this.findStreet(street.value) });
    const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: () => void this.importFile(file) });
    this.name.onchange = () => this.change({ name: this.name.value });
    this.notes.onchange = () => this.change({ notes: this.notes.value });
    const boxes = ALL_REQUIREMENTS.map((r) => h('label', { class: 'check' },
      h('input', { type: 'checkbox', checked: this.wanted.has(r), onchange: (e: Event) => void ((e.target as HTMLInputElement).checked ? this.wanted.add(r) : this.wanted.delete(r)) }), REQUIREMENTS[r].en));
    this.root = h('div', { class: 'routePanel' },
      h('div', { class: 'side' },
        h('section', {}, h('h3', {}, 'Saved routes'), h('label', { class: 'check' }, this.onlyApproved, 'Only routes approved by an instructor'), this.list,
          h('div', { class: 'buttons small' }, h('button', { class: 'second', onclick: () => this.open(newRoute(town, '', town.start, [])) }, 'New route'), h('button', { class: 'second', onclick: () => file.click() }, 'Open a file'), file)),
        h('section', {}, h('h3', {}, 'Make a route with'), h('div', { class: 'checks' }, ...boxes), h('button', { class: 'second', onclick: () => this.generate() }, 'Find a route')),
      ),
      h('div', { class: 'editor' },
        h('div', { class: 'buttons small' }, this.modes.start, this.modes.via,
          h('button', { class: 'second', onclick: () => this.change({ via: this.route.via.slice(0, -1) }) }, 'Remove last point'),
          town.squares ? street : null,
          h('button', { class: 'second', 'aria-label': 'Zoom in', onclick: () => this.map.zoom(1.4) }, '+'), h('button', { class: 'second', 'aria-label': 'Zoom out', onclick: () => this.map.zoom(1 / 1.4) }, '−')),
        canvas, this.facts, this.message,
        h('div', { class: 'fields' }, h('label', {}, 'Name', this.name), h('label', {}, 'Notes', this.notes)),
        h('div', { class: 'buttons' }, h('button', { onclick: () => this.drive({ kind: 'route', route: this.route, title: this.route.name || 'Route' }) }, 'Drive this route'),
          h('button', { class: 'second', onclick: () => this.save() }, 'Save'),
          h('button', { class: 'second', onclick: () => this.drive({ kind: 'free', start: this.route.start }) }, 'Free drive from the start'),
          h('button', { class: 'second', onclick: () => this.drive({ kind: 'exam', start: this.route.start }) }, 'Test from the start')),
        h('details', {}, h('summary', {}, 'For instructors'), h('p', {}, 'Drive the route once yourself, then approve it. Any later change removes the approval. The name is not checked: it only says who approved the route on this computer.'),
          h('div', { class: 'buttons small' }, this.instructor, h('button', { class: 'second', onclick: () => this.approve() }, 'Approve the route'), h('button', { class: 'second', onclick: () => this.exportFile() }, 'Save as a file'))),
      ),
    );
    this.setMode('start');
    this.showList();
    this.refresh(true);
  }

  /** Shows a route in the editor. */
  open(route: SavedRoute, text = '') {
    this.route = route;
    [this.name.value, this.notes.value] = [route.name, route.notes ?? ''];
    this.setMode(route.via.length ? 'via' : 'start');
    this.refresh(true);
    this.message.textContent = t(text);
  }

  /** The panel is visible again: the map needs its size. */
  shown() {
    this.map.redraw();
    this.showList();
  }

  private setMode(mode: 'start' | 'via') {
    this.mode = mode;
    for (const [name, button] of Object.entries(this.modes)) button.setAttribute('aria-pressed', String(name === mode));
  }

  private choose(p: Point) {
    const spot = this.town.network.locate(p).far < 25 ? spotAt(this.town, p) : null;
    if (!spot) return void (this.message.textContent = t('Please click on a road where cars may drive. The side of the road gives the direction.'));
    if (this.mode === 'start') {
      this.change({ start: pose(spot) });
      this.setMode('via');
    } else if (this.route.via.length >= MAX_POINTS) this.message.textContent = t(POINT_LIMIT_MESSAGE);
    else this.change({ via: [...this.route.via, pose(spot)] });
  }

  private change(change: Partial<SavedRoute>) {
    this.route = changeRoute(this.route, change);
    this.message.textContent = '';
    this.refresh();
  }

  private refresh(fit = false) {
    const check = checkRoute(this.town, this.route);
    this.map.show({ start: this.route.start, via: this.route.via, links: this.route.via.length ? check.links : [] }, fit);
    if (!this.route.via.length) return void this.facts.replaceChildren(h('p', {}, 'Choose the start on the map, then click on the points where the route goes. Click on the right side of the road for your direction. Orange roads allow 70 km/h or more.'));
    const names = (list: Iterable<Requirement>) => [...list].map((r) => REQUIREMENTS[r].en).join(', ');
    const { validation } = this.route;
    // The name can still be missing while somebody draws.
    const problems = check.problems.filter((p) => !p.includes('needs a name'));
    this.facts.replaceChildren(
      h('p', {}, h('b', {}, `${(check.metres / 1000).toFixed(1)} km, about ${Math.max(1, Math.round(check.minutes))} minutes`), validation ? ` · Approved by ${validation.by}, ${validation.date.slice(0, 10)}` : ' · Not approved by an instructor'),
      h('p', {}, `Contains: ${names(check.covered) || 'nothing special'}.`),
      ...problems.map((p) => h('p', { class: 'problem' }, p)),
    );
    const last = check.targets.at(-1);
    if (!last || problems.length) return;
    const steps = studyRoute(check.links, check.start.link.path.project(check.start).along, last.along);
    const list = h('div', { class: 'studyList' });
    steps.forEach((step, i) => {
      const row = h('button', { type: 'button', 'aria-pressed': 'false', onclick: () => {
        list.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
        row.setAttribute('aria-pressed', 'true');
        this.map.lookAt(step.point);
      } }, h('b', {}, (i + 1) + '. ' + step.street), h('span', {}, step.limits),
      h('small', {}, [step.notes, step.action].filter(Boolean).join(' · ')));
      list.append(row);
    });
    this.facts.append(h('details', { class: 'studyRoute' },
      h('summary', {}, t('Study streets and junctions ({n})', { n: steps.length })),
      h('p', {}, 'Select a step to centre the map. Rules reflect this simulation. “Sim. Spur” marks an inferred lane. Check current signs on the road.'),
      list));
  }

  private generate() {
    if (!this.wanted.size) return void (this.message.textContent = t('Please choose at least one thing for the route.'));
    const names = [...this.wanted].map((r) => REQUIREMENTS[r].en);
    const { route, missing } = routeFor(this.town, [...this.wanted], names.slice(0, 3).join(', '), this.route.start);
    this.open(route, missing.length ? `Not found near here: ${missing.map((r) => REQUIREMENTS[r].en).join(', ')}.` : 'This route contains everything that you chose.');
  }

  private save() {
    if (tooManyPoints(this.route)) return void (this.message.textContent = t(POINT_LIMIT_MESSAGE));
    if (!this.name.value.trim()) {
      this.name.focus();
      return void (this.message.textContent = t('Please give the route a name first.'));
    }
    this.message.textContent = t(store.saveRoute(this.route) ? 'Saved in this browser.' : 'The browser does not allow saving. Use "Save as a file" instead.');
    this.showList();
  }

  private approve() {
    try {
      this.route = validateRoute(this.town, this.route, this.instructor.value, new Date().toISOString());
      this.save();
      this.refresh();
    } catch (error) {
      this.message.textContent = t((error as Error).message);
    }
  }

  private exportFile() {
    download(`${(this.route.name || 'route').replace(/[^\p{L}\p{N}]+/gu, '-')}.json`, JSON.stringify(this.route, null, 2), 'application/json');
  }

  private async importFile(field: HTMLInputElement) {
    const [file] = field.files ?? [];
    field.value = '';
    if (!file) return;
    let route: SavedRoute | null = null;
    try {
      const data: unknown = JSON.parse(await file.text());
      if (tooManyPoints(data)) return void (this.message.textContent = t(POINT_LIMIT_MESSAGE));
      route = readRoute(data);
    } catch {
      // Not JSON
    }
    if (!route) return void (this.message.textContent = t('This file does not contain a route.'));
    if (route.map !== mapOf(this.town)) return void (this.message.textContent = t(`This route belongs to ${route.map === 'practice' ? 'the practice town' : 'Frankfurt'}. Please choose that place in the menu first.`));
    const saved = store.saveRoute(route);
    this.showList();
    this.open(route, saved ? 'The route was opened and saved.' : 'The route was opened but could not be saved in this browser.');
  }

  private findStreet(written: string) {
    const name = findStreet(this.town.network, written);
    const road = name && this.town.network.roads.find((r) => r.name === name && streetNames(this.town.network).includes(name));
    if (!road) return void (this.message.textContent = t('This street is not on the simulator map.'));
    this.map.lookAt(road.path.pose(road.path.length / 2));
  }

  private showList() {
    const all = store.routes().filter((r) => r.map === mapOf(this.town) && (!this.onlyApproved.checked || r.validation));
    this.list.replaceChildren(...all.map((r) => h('li', {},
      h('button', { class: 'plain', onclick: () => this.open(r) }, h('b', {}, new Text(r.name)), h('small', {}, r.validation ? `Approved by ${r.validation.by}` : 'Not approved')),
      h('button', { class: 'plain remove', 'aria-label': `Delete ${r.name}`, onclick: () => {
        if (!confirm(t('Delete the route "{name}"?', { name: r.name }))) return;
        store.removeRoute(r.id);
        this.showList();
      } }, '×'))));
    if (!all.length) this.list.append(h('li', { class: 'empty' }, this.onlyApproved.checked ? 'No approved routes yet.' : 'No saved routes yet.'));
  }
}
