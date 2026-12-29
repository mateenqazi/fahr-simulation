/** Small drawings of a situation, seen from above. "You" are the blue car, and you come from below. */
export type Side = 'left' | 'right' | 'top';
export interface Scene {
  road: 'junction' | 'street' | 'ring' | 'merge' | 'lanes';
  /** Other cars and where they come from */
  cars?: readonly Side[];
  /** Where you want to go */
  go?: 'left' | 'right' | 'straight';
  sign?: 'stop' | 'yield' | 'ring' | '50';
  extra?: 'walkers' | 'cyclist' | 'zebra' | 'tram' | 'bus' | 'queue';
}

const car = (x: number, y: number, turn: number, color: string) =>
  `<g transform="translate(${x} ${y}) rotate(${turn})"><rect x="-9" y="-17" width="18" height="34" rx="5" fill="${color}"/><rect x="-7" y="-9" width="14" height="8" rx="2" fill="#dfe9f1"/></g>`;
const ROAD = '#6b737b';
const lines = 'stroke="#fff" stroke-width="2" stroke-dasharray="10 9"';
const person = (x: number, y: number) => `<circle cx="${x}" cy="${y}" r="5" fill="#f7b500" stroke="#10202e" stroke-width="1.5"/>`;
const SIGNS: Record<NonNullable<Scene['sign']>, string> = {
  stop: '<polygon points="-6,-14 6,-14 14,-6 14,6 6,14 -6,14 -14,6 -14,-6" fill="#c1121c" stroke="#fff" stroke-width="2"/><text y="4" text-anchor="middle" font-size="9" font-weight="700" fill="#fff">STOP</text>',
  yield: '<path d="M-14-12H14L0 13Z" fill="#fff" stroke="#c1121c" stroke-width="4"/>',
  ring: '<circle r="14" fill="#144e8c"/><circle r="7" fill="none" stroke="#fff" stroke-width="3" stroke-dasharray="10 4.6"/>',
  50: '<circle r="13" fill="#fff" stroke="#c1121c" stroke-width="4"/><text y="5" text-anchor="middle" font-size="13" font-weight="700" fill="#10202e">50</text>',
};

function ground({ road }: Scene) {
  if (road === 'street') return `<rect x="122" width="76" height="220" fill="${ROAD}"/><path d="M160 0V220" ${lines}/>`;
  if (road === 'lanes') return `<rect x="100" width="120" height="220" fill="${ROAD}"/><path d="M140 0V220M180 0V220" ${lines}/>`;
  if (road === 'merge') return `<path d="M110 0H200V220H110Z" fill="${ROAD}"/><path d="M200 150L250 220H290L200 60Z" fill="${ROAD}"/><path d="M155 0V220" ${lines}/><path d="M200 60V150" ${lines}/>`;
  const arms = `<rect x="122" width="76" height="220" fill="${ROAD}"/><rect y="72" width="320" height="76" fill="${ROAD}"/>`;
  if (road === 'ring') return `${arms}<circle cx="160" cy="110" r="68" fill="${ROAD}"/><circle cx="160" cy="110" r="27" fill="#a9c79b" stroke="#fff" stroke-width="2"/>`;
  return `${arms}<path d="M160 0V66M160 154V220M0 110H116M204 110H320" ${lines}/>`;
}

/** The drawing as SVG. `label` says in words what one sees, for everybody who does not see it. */
export function drawScene(scene: Scene, label: string) {
  const { road, cars = [], go, sign, extra } = scene;
  const parts = [ground(scene)];
  const me = road === 'merge' ? [243, 172, -30] : road === 'lanes' ? [160, 190, 0] : [179, 192, 0];
  const others: Record<Side, [number, number, number]> = road === 'merge'
    ? { left: [178, 180, 0], right: [178, 60, 0], top: [132, 90, 0] }
    : road === 'lanes' ? { left: [120, 203, 0], right: [200, 120, 0], top: [160, 40, 0] }
      : road === 'ring' ? { left: [108, 142, 145], right: [268, 91, -90], top: [141, 24, 180] }
        : road === 'street' ? { left: [141, 60, 180], right: [179, 110, 0], top: [179, 70, 0] }
          : { left: [44, 129, 90], right: [276, 91, -90], top: [141, 30, 180] };
  if (extra === 'zebra') parts.push(...[0, 1, 2, 3, 4].map((n) => `<rect x="${126 + n * 15}" y="86" width="8" height="34" fill="#fff"/>`), person(210, 103));
  if (extra === 'walkers') parts.push(person(216, 82), person(218, 96));
  if (extra === 'tram') parts.push('<path d="M135 0V220M147 0V220" stroke="#3a4046" stroke-width="2"/><rect x="129" y="18" width="24" height="112" rx="6" fill="#1d7a86"/>', person(165, 60), person(178, 74), person(190, 66));
  if (extra === 'bus') parts.push('<rect x="172" y="28" width="24" height="76" rx="4" fill="#c1121c"/><circle cx="175" cy="103" r="4" fill="#ffb300"/><circle cx="193" cy="103" r="4" fill="#ffb300"/>');
  if (extra === 'cyclist') parts.push(`<g transform="translate(${road === 'street' ? 188 : 207} ${road === 'street' ? 96 : 176})"><path d="M0-13V13" stroke="#10202e" stroke-width="3"/><circle r="5" fill="#f7b500" stroke="#10202e" stroke-width="1.5"/></g>`);
  if (extra === 'queue') parts.push(...[30, 80, 130].flatMap((y) => [car(120, y, 0, '#c9ced2'), car(160, y, 0, '#c9ced2'), car(200, y, 0, '#c9ced2')]));
  for (const side of cars) parts.push(car(...others[side], '#c1121c'));
  parts.push(car(me[0], me[1], me[2], '#2468ad'));
  const ways = { left: 'M179 168V126Q179 91 144 91H118', right: 'M179 168V152Q179 129 202 129H220', straight: 'M179 168V60' };
  if (go && road !== 'lanes' && road !== 'merge') parts.push(`<path d="${ways[go]}" fill="none" stroke="#f7b500" stroke-width="4" marker-end="url(#tip)"/>`);
  if (sign) parts.push(`<g transform="translate(${road === 'lanes' ? 240 : 222} 176)">${SIGNS[sign]}</g>`);
  return `<svg viewBox="0 0 320 220" role="img" aria-label="${label.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}"><defs><marker id="tip" viewBox="0 0 8 8" refX="5" refY="4" markerWidth="4" markerHeight="4" orient="auto"><path d="M0 0L8 4L0 8Z" fill="#f7b500"/></marker></defs><rect width="320" height="220" fill="#cfdcc6"/>${parts.join('')}</svg>`;
}
