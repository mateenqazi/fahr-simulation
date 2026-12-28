import { existsSync, readFileSync } from 'node:fs';

const forms = new Map([
  ['flat', 'flat'], ['gabled', 'gabled'], ['gambrel', 'mansard'], ['mansard', 'mansard'],
  ['hipped', 'hipped'], ['half-hipped', 'hipped'], ['pyramidal', 'pyramidal'], ['skillion', 'skillion'],
]);
const landmarks = new Map([
  [23916129, 'messe'], [183060777, 'commerzbank'], [183069536, 'westend'],
  [11526963, 'main'], [673138931, 'europa'],
]);
/** Metres of a storey, as in src/render/town/blocks/plan.ts */
const FLOORS = { o: 3.3, m: 3.4 };
/** The year in which a building was finished, where the map has one: "1905", "1905-06-01", "before 1905" */
export const yearOf = (tags) => Number(/(?<!\d)(1[0-9]|20)\d\d(?!\d)/.exec(tags.start_date ?? '')?.[0]) || undefined;
const colour = (s) => /^#[a-f0-9]{6}$/i.test(s) || /^[a-z]{3,20}$/i.test(s ?? '') ? s.toLowerCase() : undefined;

// Match the original footprints, before the road importer moves any corners.
// Reject partial buildings, neighbouring properties and ambiguous matches.
export function surveyIndex(path) {
  const cells = new Map();
  const cell = (x, z) => Math.floor(x / 20) + ',' + Math.floor(z / 20);
  if (existsSync(path)) {
    for (const record of JSON.parse(readFileSync(path, 'utf8'))) {
      const [x0, z0, x1, z1] = record;
      const key = cell((x0 + x1) / 2, (z0 + z1) / 2);
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(record);
    }
  }
  return (shape, area) => {
    const xs = shape.map((p) => p.x), zs = shape.map((p) => p.z);
    const box = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
    const x = (box[0] + box[2]) / 2, z = (box[1] + box[3]) / 2;
    const keys = new Set([cell(x - 3, z - 3), cell(x - 3, z + 3), cell(x + 3, z - 3), cell(x + 3, z + 3)]);
    let match;
    for (const key of keys) for (const record of cells.get(key) ?? []) {
      if (Math.abs(record[4] - area) > area * 0.18 || box.some((v, n) => Math.abs(v - record[n]) > 2.4)) continue;
      if (match) return;
      match = record;
    }
    return match;
  };
}

/** A sparse table keyed by square and index in the unchanged collision map. */
export function architecture(source) {
  const find = surveyIndex(source + '/layers/frankfurt-heights.json');
  const details = {};
  const skyline = [];
  let measured = 0;
  function add(key, index, block, element, shape, area) {
    const [kind, height, style, ...outline] = block;
    const tags = element.tags;
    const entry = {};
    if (height >= 65) {
      const crown = landmarks.get(element.id) ?? 'office';
      skyline.push([crown, Math.min(350, parseFloat(tags.height) || height), style, ...outline]);
      entry.tower = true;
    } else {
      const match = !tags.height && kind !== 's' && find(shape, area);
      const roof = forms.get(tags['roof:shape']);
      const rise = parseFloat(tags['roof:height']);
      if (roof) entry.roof = roof;
      if (tags['roof:orientation'] === 'across') entry.across = true;
      if (rise > 0 && rise < 15) entry.rise = rise;
      if (tags.height) entry.total = height;
      if (match && match[5] < 65 && match[5] > 3 && match[6] < 13) {
        entry.total = match[5];
        measured++;
        entry.roof ??= match[6] < 0.6 ? 'flat' : 'hipped';
        if (match[6] >= 0.6 && entry.roof !== 'flat') entry.rise ??= match[6];
      }
      if (colour(tags['building:colour'])) entry.wallColor = colour(tags['building:colour']);
      if (colour(tags['roof:colour'])) entry.roofColor = colour(tags['roof:colour']);
      if (tags['building:material'] === 'brick') entry.brick = true;
      // The wall alone would show another number of storeys where its height is measured, or where the storeys are low.
      const floors = parseFloat(tags['building:levels']);
      if (kind !== 's' && Number.isInteger(floors) && floors > 0 && (entry.total || Math.max(1, Math.round((height - 0.35) / FLOORS[kind])) !== floors)) entry.floors = floors;
      if (kind !== 's' && yearOf(tags)) entry.year = yearOf(tags);
      if (tags.building === 'retail' || tags.building === 'supermarket' || tags.shop) entry.shop = true;
    }
    if (Object.keys(entry).length) (details[key] ??= {})[index] = entry;
  }
  return { add, details, skyline, report: () => ({ measured, towers: skyline.length }) };
}
