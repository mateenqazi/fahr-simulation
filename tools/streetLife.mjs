// Real shops, stops, station entrances, lamps and street furniture of Frankfurt:
//   curl -fsSG --data-urlencode data@tools/streetLife.overpassql https://overpass-api.de/api/interpreter -o data/city/layers/street-life.json
//   node tools/streetLife.mjs data/city/layers/street-life.json
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { place } from './coordinates.mjs';

/** What stands behind a shop window. The first fitting line counts; the order is also the number in the file. */
export const SHOPS = [
  ['bakery', (t) => ['bakery', 'pastry', 'confectionery'].includes(t.shop)],
  ['cafe', (t) => ['cafe', 'ice_cream'].includes(t.amenity)],
  ['pharmacy', (t) => t.amenity === 'pharmacy'],
  ['supermarket', (t) => ['supermarket', 'wholesale', 'department_store', 'doityourself'].includes(t.shop)],
  ['kiosk', (t) => ['kiosk', 'convenience', 'newsagent', 'beverages', 'tobacco', 'alcohol', 'lottery'].includes(t.shop)],
  ['food', (t) => ['butcher', 'greengrocer', 'deli', 'cheese', 'seafood', 'farm', 'health_food', 'tea', 'coffee', 'spices', 'wine', 'chocolate', 'frozen_food'].includes(t.shop)],
  ['restaurant', (t) => ['restaurant', 'fast_food', 'biergarten'].includes(t.amenity)],
  ['bar', (t) => ['bar', 'pub'].includes(t.amenity)],
  ['bank', (t) => t.amenity === 'bank'],
  ['post', (t) => t.amenity === 'post_office'],
  ['hairdresser', (t) => ['hairdresser', 'beauty', 'cosmetics', 'nails', 'massage', 'tattoo', 'perfumery'].includes(t.shop)],
  ['florist', (t) => ['florist', 'garden_centre'].includes(t.shop)],
  ['books', (t) => ['books', 'stationery', 'music', 'art', 'antiques', 'toys', 'gift', 'games'].includes(t.shop)],
  ['chemist', (t) => ['chemist', 'optician', 'hearing_aids', 'medical_supply'].includes(t.shop)],
  ['clothes', (t) => ['clothes', 'shoes', 'boutique', 'jewelry', 'bag', 'fashion_accessories', 'fabric', 'watches', 'second_hand', 'leather', 'sports'].includes(t.shop)],
  ['hotel', (t) => ['hotel', 'hostel'].includes(t.tourism)],
  ['cinema', (t) => t.amenity === 'cinema'],
  ['empty', (t) => t.shop === 'vacant'],
  ['shop', (t) => t.shop && !['no', 'mall', 'yes'].includes(t.shop) || t.craft || (t.shop === 'yes' && t.name)],
];

/** Shops without a window to the street, for example inside a station or on another floor */
const isInside = (t) => (t.level && !t.level.split(/[;,]/).some((l) => parseFloat(l) === 0 || l === '0-1')) || t.indoor === 'yes' || t.location === 'underground';
/** Erotic shops and betting offices do not belong into a game for learners, some of whom are 17. */
const NOT_SHOWN = ['erotic', 'bookmaker', 'gambling', 'cannabis'];
const tidy = (name = '') => name.replace(/\s+/g, ' ').trim().slice(0, 34);

export function streetLife(elements) {
  const life = { shops: [], stops: [], metro: [], fuel: [], memorials: [], lamps: [], benches: [], bins: [], bikes: [], post: [], recycling: [], columns: [], cabinets: [], bollards: [], fountains: [], shelters: [], clocks: [] };
  const seen = new Set();
  for (const e of elements) {
    const t = e.tags ?? {};
    const at = e.type === 'node' ? e : e.center;
    if (!at) continue;
    const { x, z } = place(at);
    const p = [Math.round(x * 10), Math.round(z * 10)];
    const put = (list, ...more) => {
      const key = `${Object.keys(life).find((k) => life[k] === list)} ${p} ${more[0] ?? ''}`;
      if (seen.has(key)) return;
      seen.add(key);
      list.push([...p, ...more]);
    };
    const angle = Number.isFinite(parseFloat(t.direction)) ? Math.round(parseFloat(t.direction)) : -1;
    if (t.railway === 'subway_entrance' || (t.public_transport === 'entrance' && t.railway)) {
      put(life.metro, tidy(t.name), angle);
      continue;
    }
    if (t.highway === 'bus_stop' && t.name) {
      put(life.stops, tidy(t.name), (t.shelter === 'yes' ? 1 : 0) + (t.bench === 'yes' ? 2 : 0) + (t.tram === 'yes' ? 4 : 0));
      continue;
    }
    if (t.amenity === 'fuel') put(life.fuel, tidy(t.name ?? t.brand));
    const kind = SHOPS.findIndex(([, fits]) => fits(t));
    if (kind >= 0) {
      const name = SHOPS[kind][0] === 'empty' ? '' : tidy(t.name ?? t.brand);
      if ((name || SHOPS[kind][0] === 'empty') && !isInside(t) && !NOT_SHOWN.includes(t.shop)) put(life.shops, kind, name);
      continue;
    }
    if (t.highway === 'street_lamp') put(life.lamps);
    else if (t.amenity === 'bench') put(life.benches, angle);
    else if (t.amenity === 'waste_basket') put(life.bins);
    else if (t.amenity === 'bicycle_parking') put(life.bikes, Math.min(12, Math.max(2, Math.round((parseInt(t.capacity, 10) || 8) / 2))));
    else if (t.amenity === 'post_box') put(life.post);
    else if (t.amenity === 'recycling' && t.recycling_type !== 'centre') put(life.recycling);
    else if (t.advertising === 'column') put(life.columns);
    else if (t.man_made === 'street_cabinet') put(life.cabinets);
    else if (t.barrier === 'bollard') put(life.bollards);
    else if (t.amenity === 'fountain') put(life.fountains);
    else if (t.amenity === 'clock' && e.type === 'node') put(life.clocks);
    else if (t.amenity === 'shelter' && t.shelter_type === 'public_transport') put(life.shelters);
    // Stumbling stones lie flat in the pavement; only what stands upright is kept.
    else if ((t.historic === 'monument' || (t.historic === 'memorial' && ['statue', 'stele', 'obelisk', 'bust', 'sculpture'].includes(t.memorial))) && t.name) put(life.memorials, tidy(t.name));
  }
  return life;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const data = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  const life = streetLife(data.elements);
  for (const [name, list] of Object.entries(life)) {
    if (!list.length) throw Error(`Empty layer ${name}`);
    list.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    console.log(name, list.length);
  }
  writeFileSync('public/maps/frankfurt/life.json', JSON.stringify({ date: data.osm3s.timestamp_osm_base, ...life }) + '\n');
}
