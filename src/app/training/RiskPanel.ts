import { t } from '../../i18n';
import { drawTown } from '../../render/mapDrawing';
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
    this.root.textContent = t('Loading historical observations…');
    try {
      this.rows ??= sites(this.town, await fileOfMap<History[]>('observations/crashes'));
    } catch {
      this.root.textContent = t('History unavailable. Reopen this tab to retry.');
      return;
    }
    const rows = this.rows;
    const search = h('input', { type: 'search', placeholder: 'Find a street', 'aria-label': 'Find a street' });
    const list = h('select', { size: 7, 'aria-label': 'Junctions by recorded crashes' });
    const detail = h('article', { class: 'tile', 'aria-live': 'polite' });
    const map = h('canvas', { width: 840, height: 480, 'aria-label': 'Nearby crash counts. Select a junction using the street list or a marker.' });
    const choose = (site?: Site) => {
      map.hidden = !site;
      if (!site) { detail.textContent = t('No matching junctions.'); return; }
      const { history: r, node } = site;
      const ctx = map.getContext('2d')!;
      ctx.setTransform(1,0,0,1,0,0);
      ctx.fillStyle = '#e5ece9';
      ctx.fillRect(0,0,840,480);
      ctx.translate(420-node.x,240-node.z);
      drawTown(ctx,this.town,node,500,{ land: '#e5ece9', block: '#cfd4d2', edge: '#b7c2c3', road: '#fff',
        zebra: '#8d999f', water: '#a6cbe6', forest: '#bfd6b6', park: '#d3e5c8' },[],1.5);
      const visible = rows.filter(s => Math.abs(node.x-s.node.x)<420 && Math.abs(node.z-s.node.z)<240);
      for (const s of [...visible,site]) {
        const {x,z} = s.node;
        ctx.fillStyle = s === site ? '#134980' : '#a44623';
        ctx.beginPath();
        ctx.arc(x,z,17,0,2*Math.PI);
        ctx.fill();
        ctx.fillStyle = 'white';
        ctx.font = 'bold 16px system-ui';
        ctx.textAlign = 'center';
        ctx.fillText(String(s.history.total),x,z+5);
      }
      map.onclick = e => {
        const x = e.offsetX * 840 / map.clientWidth - 420 + node.x;
        const z = e.offsetY * 480 / map.clientHeight - 240 + node.z;
        const hit = visible.find(s => Math.hypot(s.node.x-x,s.node.z-z)<=17);
        if (!hit) return;
        if (search.value) { search.value = ''; refresh(); }
        list.value = String(rows.indexOf(hit));
        choose(hit);
      };
      const session = approach(this.town,site);
      const volume = session?.route && countOn(this.town.network.linkOf(session.route.start, session.route.start.heading).link.road);
      detail.replaceChildren(h('h3', {}, site.name), h('b', {}, r.total + ' crashes · ' + node.arms.length + ' approaches'),
        h('small', {}, [2021,2022,2023,2024,2025].map(y => y + ' (' + (r[y] ?? 0) + ')').join(' · ')),
        h('p', {}, r.cycles + ' involving bicycles · ' + r.walkers + ' involving pedestrians · ' + r.turns + ' turning or entering · ' + r.dark + ' in darkness · ' + r.wet + ' on wet roads'),
        h('small', {}, volume ? t('Matched approach · {n} vehicles/day · {date}', { n: volume.daily, date: volume.date }) : 'No matched count on this approach. Traffic is estimated.'),
        h('p', {}, t('Slow before the junction.') + ' ' + (r.cycles ? t('Check mirrors and blind spots for riders.') + ' ' : '') +
          (r.walkers ? t('Scan both pavements.') + ' ' : '') + t('Check priority before committing to the turn.')),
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
      h('div', { class: 'riskLayout' }, h('div', {}, search, list, detail), map));
    refresh();
  }
}
