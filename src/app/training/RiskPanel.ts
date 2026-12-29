import { approach, sites, type History, type Site } from '../../core/learning/risk';
import { countOn } from '../../core/town/counts';
import type { Town } from '../../core/town';
import { fileOfMap } from '../addresses';
import { h } from '../dom';
import type { StartSession } from './index';

export class RiskPanel {
  readonly root = h('div', { class: 'risk' });
  private rows?: Site[];
  constructor(private town: Town, private start: StartSession) {}

  async shown() {
    this.root.textContent = 'Loading historical observations…';
    try {
      this.rows ??= sites(this.town, await fileOfMap<History[]>('observations/crashes'));
    } catch {
      this.root.textContent = 'History unavailable. Reopen this tab to retry.';
      return;
    }
    const rows = this.rows;
    const search = h('input', { type: 'search', placeholder: 'Find a street', 'aria-label': 'Find a street' });
    const list = h('select', { size: 7, 'aria-label': 'Junctions by recorded crashes' });
    const detail = h('article', { class: 'tile', 'aria-live': 'polite' });
    const choose = (site?: Site) => {
      if (!site) { detail.textContent = 'No matching junctions.'; return; }
      const { history: r, node } = site;
      const session = approach(this.town,site);
      const volume = session?.route && countOn(this.town.network.linkOf(session.route.start, session.route.start.heading).link.road);
      detail.replaceChildren(h('h3', {}, site.name), h('b', {}, r.total + ' crashes · ' + node.arms.length + ' approaches'),
        h('small', {}, [2021,2022,2023,2024,2025].map(y => y + ' (' + (r[y] ?? 0) + ')').join(' · ')),
        h('p', {}, r.cycles + ' involving bicycles · ' + r.walkers + ' involving pedestrians · ' + r.turns + ' turning or entering · ' + r.dark + ' in darkness · ' + r.wet + ' on wet roads'),
        h('small', {}, volume ? 'Matched approach · ' + volume.daily.toLocaleString('en') + ' vehicles/day · ' + volume.date : 'No matched count on this approach. Traffic is estimated.'),
        h('p', {}, 'Slow before the junction. ' + (r.cycles ? 'Check mirrors and blind spots for riders. ' : '') +
          (r.walkers ? 'Scan both pavements. ' : '') + 'Check priority before committing to the turn.'),
        session ? h('button', { onclick: () => this.start(session) }, 'Practise this junction three times') : h('small', {}, 'No connected practice approach available.'));
    };
    list.onchange = () => choose(rows[Number(list.value)]);
    search.oninput = () => refresh();
    function refresh() {
      const query = search.value.toLowerCase().trim();
      list.replaceChildren(...rows.flatMap((s,i) => s.name.toLowerCase().includes(query)
        ? [h('option', { value: String(i) }, s.history.total + ' · ' + s.name)] : []));
      list.selectedIndex = list.options.length ? 0 : -1;
      choose(list.value ? rows[Number(list.value)] : undefined);
    }
    this.root.replaceChildren(h('h3', {}, 'Frankfurt Risk Map'), h('p', {}, 'Unfallatlas 2021–2025 · injury crashes involving a car within 35 m of a modelled junction. At least five reports. Categories overlap. Counts are not probabilities or official hotspot designations.'),
      search, list, detail);
    refresh();
  }
}
