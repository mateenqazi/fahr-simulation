import { HIGHRISES } from '../blocks/highrises';
import { DARK_RED, DOM, RED } from './altstadt';
import { Kit, regular, ringOf } from './kit';

const [LIGHT, DEEP] = ['#ae7d6b', '#33393d'];

/** The upper storeys of the cathedral tower: eight sides with open arches, a dome of stone and its lantern, 95 m high. It is drawn with the skyline, so one finds the old town from far away. */
export function domTower() {
  const k = new Kit();
  const c = k.at(DOM.x, 0, DOM.z, DOM.turn);
  const eight = (r: number) => regular(0, 0, r, 8, Math.PI / 8);
  const arch = (w: number, h: number, y: number): [number, number][] => [[-w / 2, y], [w / 2, y], [w / 2, y + h - w * 0.9], [w * 0.3, y + h - w * 0.36], [0, y + h], [-w * 0.3, y + h - w * 0.36], [-w / 2, y + h - w * 0.9]];
  const { square, top } = DOM;
  c.prism(eight(7.9), square, square + 1.6, DARK_RED, { bottom: true });
  c.prism(eight(6.7), square, 66, RED);
  for (const wall of c.fronts(eight(6.7))) {
    wall.panel(arch(3.6, 20.4, 43), 0, 0.3, LIGHT).panel(arch(2.7, 19, 43.6), 0.3, 0.34, DEEP);
    wall.box(0.26, 17, 0.2, 0, 43.6, 0.4, LIGHT).box(2.7, 0.4, 0.24, 0, 52, 0.4, LIGHT);
    // Piers between the arches end in small towers
    wall.box(1, 27.4, 1, wall.width / 2, square, 0.1, RED);
    wall.cone(regular(wall.width / 2, 0.1, 0.95, 4, Math.PI / 4), 66, wall.width / 2, 73.5, 0.1, DARK_RED, 'stone');
    wall.panel([[-2.3, 65], [2.3, 65], [0, 70.6]], -0.3, 0.4, LIGHT);
    for (const x of [-2, -1, 0, 1, 2]) wall.box(0.24, 1.3, 0.24, x, 66.2, -0.2, LIGHT);
    wall.box(wall.width, 0.24, 0.3, 0, 67.4, -0.2, LIGHT);
  }
  // The dome with eight ribs
  const curve: [number, number][] = [[5.7, 66], [5.6, 69.4], [5, 73], [3.9, 76.4], [2.5, 79.4], [2, 80.6]];
  for (let n = 0; n < curve.length - 1; n++) {
    const [[r0, y0], [r1, y1]] = [curve[n], curve[n + 1]];
    c.loft(eight(r0), y0, eight(r1), y1, RED);
    for (const [k0, a] of eight(1).entries()) {
      const b = eight(1)[k0];
      const side = [-a[1] * 0.28, a[0] * 0.28];
      c.face([[a[0] * r0 * 1.05 - side[0], y0, a[1] * r0 * 1.05 - side[1]], [a[0] * r0 * 1.05 + side[0], y0, a[1] * r0 * 1.05 + side[1]], [b[0] * r1 * 1.05 + side[0], y1, b[1] * r1 * 1.05 + side[1]], [b[0] * r1 * 1.05 - side[0], y1, b[1] * r1 * 1.05 - side[1]]], [a[0], 0.3, a[1]], LIGHT);
    }
  }
  c.prism(eight(2.5), 80.4, 81.2, DARK_RED, { bottom: true }).prism(eight(1.7), 81.2, 87, RED);
  for (const wall of c.fronts(eight(1.7))) wall.panel(arch(0.8, 4.6, 81.7), 0, 0.05, DEEP);
  c.prism(eight(2.2), 86.8, 87.5, DARK_RED, { bottom: true }).cone(eight(2), 87.5, 0, top - 1.6, 0, DARK_RED, 'stone');
  c.box(0.16, 2.6, 0.16, 0, top - 2.6, 0, '#d8ad45').box(0.16, 0.16, 1.1, 0, top - 1, 0, '#d8ad45');
  return k.build();
}

/**
 * "Langer Franz", the tower of the town hall, 60 m. The plan is that of the map and the height is published; storeys, windows
 * and the low roof that it has had since the war are estimated.
 */
export function langerFranz() {
  const k = new Kit();
  const { ring: plan } = HIGHRISES.find((h) => h.name === 'Langer Franz')!;
  const ring = ringOf(plan);
  const [x, z] = [0, 1].map((n) => ring.reduce((sum, p) => sum + p[n] / ring.length, 0));
  const scaled = (s: number): [number, number][] => ring.map(([a, b]) => [x + (a - x) * s, z + (b - z) * s]);
  const [plaster, edge] = ['#e3d3b4', '#b48a6e'];
  k.prism(ring, 0, 50, plaster, { top: null });
  k.prism(scaled(1.04), 0, 5.4, edge);
  for (const y of [18, 34]) k.prism(scaled(1.03), y, y + 0.6, edge, { bottom: true });
  // The gallery, and above it the narrower top
  k.prism(scaled(1.12), 48.6, 50.6, edge, { bottom: true });
  k.prism(scaled(0.9), 50.6, 55.6, plaster, { top: null });
  k.prism(scaled(1.02), 55.4, 56, edge, { bottom: true });
  k.cone(scaled(1), 56, x, 60, z, '#5d6664', 'stone');
  for (const wall of k.fronts(ring)) {
    for (let y = 8; y < 46; y += 4.4) wall.box(1, 2.1, 0.08, 0, y, 0.04, DEEP);
    wall.box(1.8, 3, 0.08, 0, 51.6, -0.1, DEEP);
  }
  return k.build();
}
