import * as THREE from 'three/webgpu';
import { color, mix, output, positionView, positionWorld, smoothstep, texture, uv, vec4, vertexColor } from 'three/tsl';
import { seeded } from '../../../core/random';
import { isInside, type Point, type Tower } from '../../../core/town';
import { LIVE } from '../../conditions';
import { canvasTexture } from '../../materials';
import { EDGE, edgeShare, hazeShare } from '../../sky/haze';
import { once } from '../../once';
import { onlySharedChanges } from '../../sharedChanges';
import { domTower, langerFranz } from '../landmarks/towers';
import { HEIGHTS, HIGHRISES } from './highrises';
import { Surfaces } from './surfaces';

const GLASS = ['#749db7', '#b9c9d0', '#548396', '#d2bdab', '#889eaa', '#738594'];
/** No camera is ever this high, in metres. The menu shows the town from 66 metres. */
export const ABOVE_ALL_CAMERAS = 80;
const metal = new THREE.Color('#bec6c7');
const slate = new THREE.Color('#49555e');

function circle(p: Point, radius: number, count = 24): Point[] {
  return Array.from({ length: count }, (_, n) => {
    const a = n * 2 * Math.PI / count;
    return { x: p.x + radius * Math.cos(a), z: p.z + radius * Math.sin(a) };
  });
}

/** Metres to the far plane of the camera: the skyline fades out before it. */
export const SKYLINE_FAR = 12000;
/** The air above the roofs. All numbers here belong to `towerSight` and to the same formula in `towerMaterial`. */
const AIR = {
  /** Metres after which clear air leaves 1/e of a colour: about 34 km of sight, as on an ordinary dry day. Estimated. */
  clear: 8700,
  /** Metres above the street between which the haze of the street gives way to clear air */
  roofs: [25, 140],
  /** Wetness of the weather (LIVE.wet: 0 when it is clear, 0.15 in fog, 1 in rain) and density of the haze from which on there is no clear air. All times of day in clear weather have to stay below the first density. */
  wet: [0.02, 0.14], haze: [0.0006, 0.0015],
  /** Metres in which the last rest disappears, so that nothing is cut off at the far plane */
  end: [9000, 11500],
} as const;

/** The share of its own colour that a part of a tower keeps, `metres` away and `height` metres above the street. The same as in `towerMaterial`, for the tests. */
export function towerSight(metres: number, height: number, haze: number, wet = 0) {
  const { smoothstep, lerp } = THREE.MathUtils;
  const street = Math.exp(-metres * haze);
  const roofs = smoothstep(height, ...AIR.roofs);
  const isClear = (1 - smoothstep(wet, ...AIR.wet)) * (1 - smoothstep(haze, ...AIR.haze));
  return lerp(street, Math.max(street, Math.exp(-metres / AIR.clear)), roofs * isClear) * (1 - smoothstep(metres, EDGE.from, EDGE.to) * (1 - roofs)) * (1 - smoothstep(metres, ...AIR.end));
}

type Look = Tower['crown'] | 'ezb' | 'omni' | 'taunus' | 'trianon' | 'opern' | 'japan' | 'silver' | 'henninger';
/**
 * Towers that everybody in Frankfurt knows. OSM has only their plan and sometimes a height; where it is missing or wrong, the
 * well-known height stands here.
 */
const KNOWN: (Point & { look?: Look; height?: number })[] = [
  ...HEIGHTS,
  // Westendstraße 1: the walls end at 200 m, the crown reaches 208 m.
  { x: -46, z: 882, height: 200 },
  { x: 2890, z: 1050, look: 'ezb', height: 185 }, { x: 720, z: 772, look: 'omni', height: 190 }, { x: 712, z: 880, look: 'taunus', height: 170 },
  { x: 258, z: 640, look: 'trianon', height: 186 }, { x: 510, z: 262, look: 'opern', height: 170 }, { x: 674, z: 802, look: 'japan', height: 115 },
  { x: 440, z: 982, look: 'silver', height: 166 }, { x: 2197, z: 2372, look: 'henninger', height: 140 }, { x: -735, z: 681, look: 'messe', height: 257 },
];
/** The twin towers of Deutsche Bank, 155 m; the map has only the low building around them (22 m). */
const TWINS: Point[][] = [
  [[408.4, 480.6], [430.5, 478.5], [452.4, 489.5], [432.9, 519.9], [407.7, 525.4], [395.5, 505]],
  [[392.5, 552.9], [376.3, 578.2], [351.3, 583.5], [345.7, 558.5], [357.6, 540.6], [382, 535]],
].map((ring) => ring.map(([x, z]) => ({ x, z })));

const middleOf = (ring: readonly Point[]) => ring.reduce((p, q) => ({ x: p.x + q.x / ring.length, z: p.z + q.z / ring.length }), { x: 0, z: 0 });
/** A line made smaller and turned around its middle */
const turned = (ring: readonly Point[], scale: number, angle: number, dx = 0, dz = 0) => {
  const m = middleOf(ring);
  const [c, s] = [Math.cos(angle) * scale, Math.sin(angle) * scale];
  return ring.map((p) => ({ x: m.x + dx + (p.x - m.x) * c - (p.z - m.z) * s, z: m.z + dz + (p.x - m.x) * s + (p.z - m.z) * c }));
};

/** One flat triangle that looks away from an axis, up or down */
function facet(batch: Surfaces, corners: [Point, number][], axis: Point, paint: THREE.Color, uvs?: number[][]) {
  let points = corners.map(([p, y]) => new THREE.Vector3(p.x, y, p.z));
  let places = uvs ?? points.map((p) => [p.x, p.y]);
  const normal = points[1].clone().sub(points[0]).cross(points[2].clone().sub(points[0]));
  if (normal.lengthSq() < 1e-6) return;
  const from = points.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(3);
  if (normal.x * (from.x - axis.x) + normal.z * (from.z - axis.z) < 0) {
    normal.negate();
    points = [points[0], points[2], points[1]];
    places = [places[0], places[2], places[1]];
  }
  batch.triangle(points.map((p) => p.toArray()), places, normal.normalize().toArray(), paint);
}

/** The lower side of what stands out, as one sees it from the street */
function under(batch: Surfaces, ring: Point[], y: number, paint: THREE.Color) {
  for (const face of THREE.ShapeUtils.triangulateShape(ring.map((p) => new THREE.Vector2(p.x, p.z)), [])) {
    const [a, b, c] = face.map((k) => ring[k]);
    const down = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z) > 0 ? [a, c, b] : [a, b, c];
    batch.triangle(down.map((p) => [p.x, y, p.z]), down.map((p) => [p.x, p.z]), [0, -1, 0], paint);
  }
}

/** Walls between two different lines, as on a twisted tower */
function twisted(batch: Surfaces, low: Point[], y0: number, high: Point[], y1: number, paint: THREE.Color) {
  const axis = middleOf(low);
  const v = Math.max(1, Math.round((y1 - y0) / 3.65)) / 8;
  let u = 0;
  low.forEach((a, k) => {
    const m = (k + 1) % low.length;
    const end = u + Math.max(1, Math.round(Math.hypot(low[m].x - a.x, low[m].z - a.z) / 2.15)) / 8;
    facet(batch, [[a, y0], [low[m], y0], [high[m], y1]], axis, paint, [[u, 0], [end, 0], [end, v]]);
    facet(batch, [[a, y0], [high[m], y1], [high[k], y1]], axis, paint, [[u, 0], [end, v], [u, v]]);
    u = end;
  });
}

/** One continuous curtain wall per side, regardless of the number of storeys. */
function shell(batch: Surfaces, ring: Point[], bottom: number, top: number, paint: THREE.Color) {
  let u = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    if (d < 0.01) return;
    const end = u + Math.max(1, Math.round(d / 2.15)) / 8;
    const v = Math.max(1, Math.round((top - bottom) / 3.65)) / 8;
    batch.quad([[b.x, bottom, b.z], [a.x, bottom, a.z], [a.x, top, a.z], [b.x, top, b.z]],
      [[end, 0], [u, 0], [u, v], [end, v]], [(b.z - a.z) / d, 0, (a.x - b.x) / d], paint);
    u = end;
  });
}

/** Stylised crowns on the mapped footprints. The long-distance model is also the near model. */
export function towerGeometry(towers: Tower[]) {
  const glass = new Surfaces(), trim = new Surfaces(), glow = new Surfaces();
  for (const { outline, style, height: mapped, crown } of towers) {
    const known = KNOWN.find((p) => isInside(p, outline));
    const look: Look = known?.look ?? crown;
    const height = known?.height ?? mapped;
    const centre = outline.reduce((p, q) => ({ x: p.x + q.x / outline.length, z: p.z + q.z / outline.length }), { x: 0, z: 0 });
    const scaled = (k: number) => outline.map(p => ({ x: centre.x + (p.x - centre.x) * k, z: centre.z + (p.z - centre.z) * k }));
    const cap = (ring: Point[], bottom: number, top: number, tint = metal) => {
      shell(trim, ring, bottom, top, tint);
      // Nobody can look down on a higher roof.
      if (top < ABOVE_ALL_CAMERAS) trim.flat(ring, top, tint);
    };
    const paint = (tone: string) => new THREE.Color(tone);
    /** A thin line of light around the tower */
    const shine = (ring: Point[], y0: number, y1: number, tone: string) => shell(glow, ring, y0, y1, paint(tone));
    const mast = (from: number, to: number) => {
      cap(circle(centre, 1.15, 8), from, from + (to - from) * 0.4);
      cap(circle(centre, 0.54, 8), from + (to - from) * 0.4, to);
    };
    if (crown === 'europa') {
      cap(outline, 0, 7);
      cap(circle(centre, 7), 7, height * 0.76);
      for (let n = 0; n < 6; n++) {
        const y = height * 0.62 + n * 4.1;
        cap(circle(centre, [15, 23, 28, 29, 27, 24][n]), y, y + 4.1, n === 3 || n === 4 ? slate : metal);
      }
      mast(height * 0.76, height);
      continue;
    }
    if (look === 'ezb') {
      // Two slim towers of glass that turn against each other, 185 and 165 m high, and between them a glass hall
      shell(glass, outline, 0, 15, paint('#8fa7b1'));
      trim.flat(outline, 15, metal);
      const plan = (list: number[][]) => list.map(([x, z]) => ({ x, z }));
      const north = plan([[2866, 1036], [2897.9, 1028.6], [2924.4, 1041.8], [2921.8, 1060.5], [2885, 1071], [2868, 1057]]);
      const south = plan([[2877.6, 1099.8], [2851.2, 1085.4], [2823.5, 1081.3], [2826.2, 1064], [2843.5, 1048.6], [2873, 1073.5]]);
      for (const [ring, top, angle, tone] of [[north, 185, 0.3, '#7f9dac'], [south, 165, -0.3, '#8ba7b3']] as const) {
        const high = turned(ring, 0.9, angle);
        twisted(glass, ring, 15, high, top - 7, paint(tone));
        // The roofs slope as well.
        cap(high, top - 7.5, top - 6.8, slate);
        const m = middleOf(high);
        high.forEach((a, k) => {
          const b = high[(k + 1) % high.length];
          facet(trim, [[a, top - 6.8], [b, top - 6.8], [{ x: m.x + (high[0].x - m.x) * 0.5, z: m.z + (high[0].z - m.z) * 0.5 }, top]], m, metal);
        });
      }
      shell(glass, plan([[2866, 1042], [2874, 1070], [2848, 1078], [2844, 1052]]), 15, 142, paint('#c3d3d9'));
      for (const y of [46, 78, 110]) shell(trim, plan([[2867, 1041], [2875.5, 1071], [2847, 1079], [2843, 1051]]), y, y + 3, metal);
      continue;
    }
    if (look === 'omni') {
      // Eight floors swing out one after the other, as in a dance.
      shell(glass, outline, 0, 62, paint('#6d8c9c'));
      cap(scaled(1.006), 61, 62.2, metal);
      for (let n = 0; n < 8; n++) {
        const [y, a] = [62 + n * 4.4, (n / 8) * 2 * Math.PI];
        const ring = turned(outline, 1, 0, 4.8 * Math.sin(a), 4.8 * (1 - Math.cos(a)) - 2);
        shell(glass, ring, y, y + 3.9, paint('#6d8c9c'));
        cap(turned(ring, 1.012, 0), y + 3.7, y + 4.5, metal);
        under(trim, ring, y, metal);
      }
      shell(glass, outline, 97.2, height, paint('#6d8c9c'));
      under(trim, outline, 97.2, metal);
      cap(scaled(1.006), height - 1.2, height + 0.2, metal);
      for (const y of [30, 128, 160]) shell(trim, scaled(1.012), y, y + 0.9, metal);
      continue;
    }
    const messe = look === 'messe';
    const top = { messe: 188, commerzbank: 224, trianon: 170, taunus: 156, japan: 103, henninger: 111, main: 170 }[look as string] ?? height;
    const tone = { messe: '#b98a7c', main: '#6fa0c2', commerzbank: '#c9d0cf', taunus: '#c6ccc9', trianon: '#8b9ba3', opern: '#e2d8c0', japan: '#b58d7a', silver: '#d3dadd', henninger: '#d8c8aa' }[look as string];
    const tint = new THREE.Color(tone ?? GLASS[style % GLASS.length]);
    // Stone is lighter than the picture of the glass.
    if (look === 'opern' || look === 'henninger' || look === 'taunus') tint.multiplyScalar(1.4);
    shell(glass, outline, 0, top, tint);
    cap(scaled(1.006), top - 0.9, top + 0.15, look === 'opern' || look === 'henninger' ? paint(tone!) : slate);
    if (look === 'office' || look === 'silver') {
      // Recessed service floors and metal mullions break up the large glass elevations.
      const band = scaled(1.012);
      if (look === 'silver') {
        for (const y of [56, 108]) shell(trim, band, y, y + 4, slate);
        shell(trim, band, top - 9, top, paint('#c5ccd0'));
      } else if (style % 3 === 0) {
        for (let y = 12; y < top - 4; y += 14.6) shell(trim, band, y, y + 0.85, metal);
      } else if (style % 3 === 1) {
        for (const p of outline) cap(circle(p, 0.52, 4), 0, top, metal);
      }
    } else if (messe) {
      // Messeturm, 257 m: red granite, a square body, out of it a round one, and the pyramid that everybody knows as the pencil
      const stone = paint(tone!);
      for (const p of outline) cap(circle(p, 1.55, 6), 0, top + 0.6, stone);
      for (const y of [18, 62, 106, 150, 181]) shell(trim, scaled(1.012), y, y + 1.1, stone);
      const round = (r: number) => circle(centre, r, 28);
      shell(glass, round(19.3), top, 217, tint);
      for (const y of [202, 215.6]) cap(round(20.2), y, y + 1.8, stone);
      const ring = scaled(0.64);
      cap(ring, 217, 220, stone);
      ring.forEach((a, k) => facet(trim, [[a, 220], [ring[(k + 1) % ring.length], 220], [centre, height]], centre, paint('#c7b2a4')));
      shine(scaled(0.655), 218.6, 219.4, '#ffd9a0');
      cap(circle(centre, 0.4, 6), height - 3, height + 1, metal);
      shine(circle(centre, 0.7, 6), height + 0.4, height + 1.6, '#ff3a2a');
    } else if (look === 'commerzbank') {
      // Commerzbank Tower, 259 m and 300 m with its mast: three round corners of different height, and gardens of four floors that climb around it
      const inner = (p: Point) => ({ x: p.x + (centre.x - p.x) * 0.16, z: p.z + (centre.z - p.z) * 0.16 });
      for (const [n, end] of [[0, 259], [8, 246], [15, 236]]) {
        if (!outline[n]) continue;
        const at = inner(outline[n]);
        cap(circle(at, 5.6, 16), 0, end - 6, paint('#dfe2df'));
        shell(glass, circle(at, 4.9, 16), end - 6, end, tint);
        cap(circle(at, 5.3, 16), end - 0.6, end + 0.4, metal);
        shine(circle(at, 5.75, 16), end - 8, end - 6.4, '#ffd447');
      }
      const wide = scaled(1.006);
      const sides = [[2, 6], [10, 14], [17, 21]];
      sides.forEach(([from, to], n) => {
        for (let y = 24 + n * 14.6; y < top - 14; y += 43.8) for (let k = from; k < to; k++) {
          const [a, b] = [wide[k], wide[k + 1]];
          if (!a || !b) continue;
          const d = Math.hypot(b.x - a.x, b.z - a.z) || 1;
          trim.quad([[b.x, y, b.z], [a.x, y, a.z], [a.x, y + 13, a.z], [b.x, y + 13, b.z]], [[0, 0], [1, 0], [1, 1], [0, 1]], [(b.z - a.z) / d, 0, (a.x - b.x) / d], paint('#3d5358'));
        }
      });
      shell(glass, scaled(0.8), top, 236, tint);
      shine(scaled(0.81), 233, 236, '#ffd447');
      const at = inner(outline[0]);
      for (const [r, from, to, tone] of [[1.5, 259, 276, '#e4e6e4'], [0.9, 276, 290, '#c8402f'], [0.5, 290, 300, '#e4e6e4']] as const) cap(circle(at, r, 8), from, to, paint(tone));
      shine(circle(at, 0.8, 6), 299, 300.4, '#ff3a2a');
    } else if (look === 'westend') {
      const halo = circle(centre, 23, 36);
      halo.forEach((p, i) => {
        if (i < 19) cap(circle(p, 0.65, 6), top - 4, top + 6);
      });
      const arc = halo.slice(0, 20).concat(circle(centre, 19, 36).slice(0, 20).reverse());
      cap(arc, top + 6, top + 8);
    } else if (look === 'main') {
      // Main Tower, 200 m and 240 m with its mast. The round part of the plan is the higher tower with the platform on its roof.
      const round = { x: 658.8, z: 676.8 };
      cap(circle(round, 16.2, 32), top, top + 1, metal);
      shell(glass, circle(round, 15.9, 32), top, 196, paint('#79add0'));
      cap(circle(round, 16.4, 32), 195, 200, metal);
      shine(circle(round, 16.5, 32), 197.4, 198.4, '#9fd0ff');
      for (const [r, from, to, tone] of [[1.3, 200, 213, '#e8e8e4'], [1, 213, 222, '#c8402f'], [0.8, 222, 231, '#e8e8e4'], [0.55, 231, 240, '#c8402f']] as const) cap(circle(round, r, 8), from, to, paint(tone));
      shine(circle(round, 0.9, 6), 239, 240.4, '#ff3a2a');
    } else if (look === 'taunus') {
      // The corners of the light stone front are cut back at the top.
      shell(glass, turned(outline, 0.9, 0), top, height, tint);
      cap(turned(outline, 0.906, 0), height - 1, height + 0.2, paint('#dfe1dc'));
      for (const p of [outline[4], outline[13], outline[14], outline[15]]) if (p) cap(circle(p, 0.9, 4), 0, top, paint('#dfe1dc'));
    } else if (look === 'trianon') {
      // A pyramid that stands on its tip, held by the three corners
      const corners = [{ x: 293, z: 646 }, { x: 250.5, z: 613.5 }, { x: 244, z: 667.5 }];
      const m = middleOf(corners);
      for (const p of corners) cap(circle(p, 2.6, 8), top, height - 2, metal);
      corners.forEach((a, k) => facet(glass, [[a, height - 1], [corners[(k + 1) % 3], height - 1], [m, top + 0.5]], m, paint('#8fb2c4'), [[0, 1], [1, 1], [0.5, 0]]));
      cap(turned(corners, 1.06, 0), height - 1.2, height, metal);
    } else if (look === 'opern') {
      for (const p of outline.filter((_, n) => n % 8 === 0)) cap(circle(p, 0.6, 4), 0, top, paint('#efe8d8'));
      for (let y = 22; y < top; y += 36.5) shell(trim, scaled(1.008), y, y + 0.8, paint('#efe8d8'));
    } else if (look === 'japan') {
      // A roof that reaches far out, like a lantern of a temple
      shell(glass, scaled(0.72), top, height - 2.4, paint('#d8e2e4'));
      cap(scaled(1.14), height - 2.4, height, paint('#a87c69'));
      under(trim, scaled(1.14), height - 2.4, slate);
      for (let y = 14; y < top; y += 29.2) shell(trim, scaled(1.012), y, y + 1, paint('#c59d89'));
    } else if (look === 'henninger') {
      // Henninger Turm, 140 m: homes under a wide barrel, as on the old silo of the brewery
      cap(scaled(1.1), top, top + 2.4, paint('#c9b58f'));
      under(trim, scaled(1.16), top + 2.4, paint('#c9b58f'));
      under(trim, scaled(1.1), top, paint('#c9b58f'));
      shell(glass, scaled(1.16), top + 2.4, 131, paint('#cdbb98'));
      for (const y of [119, 125.5, 130]) cap(scaled(1.18), y, y + 1.2, paint('#e6dcc4'));
      shell(glass, scaled(0.86), 131, 138.6, paint('#cdbb98'));
      cap(scaled(0.9), 138.6, height, paint('#e6dcc4'));
    }
  }
  return { glass, trim, glow };
}

/** Deutsche Bank: two mirrors with many edges */
export function twinTowers() {
  const glass = new Surfaces(), trim = new Surfaces();
  TWINS.forEach((ring, n) => {
    shell(glass, ring, 21, 155, new THREE.Color(n ? '#8bb4cc' : '#9cc0d3'));
    shell(trim, turned(ring, 1.006, 0), 151, 155.2, slate);
    for (const y of [22, 86]) shell(trim, turned(ring, 1.008, 0), y, y + 3, slate);
  });
  return { glass, trim };
}

/** The high-rises that the map has only as a low block, or not at all */
export function moreTowers() {
  const glass = new Surfaces(), trim = new Surfaces();
  for (const { height, from, tone, ring, bands, posts, look } of HIGHRISES) {
    if (look === 'stone') continue;
    const paint = new THREE.Color(tone);
    if (look === 'disc') {
      disc(glass, trim, ring, from, height, paint);
      continue;
    }
    shell(glass, ring, from, height, paint);
    const edge = turned(ring, 1.006, 0);
    shell(trim, edge, height - 1.2, height + 0.2, slate);
    if (height < ABOVE_ALL_CAMERAS) trim.flat(edge, height + 0.2, slate);
    if (posts) for (const p of ring) shell(trim, circle(p, 0.5, 4), from, height, metal);
    if (bands) for (let y = from + bands; y < height - 3; y += bands) shell(trim, turned(ring, 1.008, 0), y, y + 0.85, metal);
  }
  return { glass, trim };
}

/** An upright round slab of glass. Its lower end lies in the low building; `ring` begins with one long side. */
function disc(glass: Surfaces, trim: Surfaces, [a, b, c, d]: Point[], from: number, top: number, paint: THREE.Color) {
  const [long, radius] = [Math.hypot(b.x - a.x, b.z - a.z), (top - from) / 2];
  const spot = (p: Point, q: Point, angle: number): number[] => {
    const t = 0.5 + (Math.sin(angle) * radius) / long;
    return [p.x + (q.x - p.x) * t, from + radius - Math.cos(angle) * radius, p.z + (q.z - p.z) * t];
  };
  const count = 36;
  const out = [(b.z - a.z) / long, 0, (a.x - b.x) / long];
  for (const [p, q, side] of [[a, b, 1], [d, c, -1]] as const) {
    for (let k = 1; k < count - 1; k++) {
      const angles = [0, k, k + 1].map((n) => (n * 2 * Math.PI) / count);
      // From the front, the first side has its left end at `b`.
      if (side > 0) angles.reverse();
      glass.triangle(angles.map((w) => spot(p, q, w)), angles.map((w) => [(Math.sin(w) * radius) / 17.2, (radius - Math.cos(w) * radius) / 29.2]), out.map((v) => v * side), paint);
    }
  }
  for (let k = 0; k < count; k++) {
    const [low, high] = [k, k + 1].map((n) => (n * 2 * Math.PI) / count);
    const middle = (low + high) / 2;
    const normal = [(Math.sin(middle) * (b.x - a.x)) / long, -Math.cos(middle), (Math.sin(middle) * (b.z - a.z)) / long];
    trim.quad([spot(a, b, low), spot(a, b, high), spot(d, c, high), spot(d, c, low)], [[0, 0], [1, 0], [1, 1], [0, 1]], normal, metal);
  }
}

/** A repeating eight-storey section with transoms, blinds and a separate night light mask. */
function facade(lights: boolean) {
  const random = seeded(449);
  const map = canvasTexture(512, 512, c => {
    c.fillStyle = lights ? '#000000' : '#afb8bb';
    c.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 512; y += 64) for (let x = 0; x < 512; x += 64) {
      const light = random(), blind = random(), tone = Math.round(147 + random() * 44);
      c.fillStyle = lights ? (light > 0.83 ? '#ffda99' : light > 0.73 ? '#b2cfee' : '#000000') : `rgb(${tone - 22},${tone - 5},${tone})`;
      c.fillRect(x + 2, y + 4, 60, 48);
      if (blind > 0.65) {
        c.fillStyle = lights ? '#2b241d' : '#bcc6c7';
        c.fillRect(x + 2, y + 4, 60, 24 * blind);
      }
      c.fillStyle = lights ? '#000000' : '#46515c';
      c.fillRect(x + 31, y + 4, 2, 48);
      c.fillRect(x, y + 52, 64, 3);
    }
  });
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return map;
}

/** `shine` is the light of the paint itself at night: strong on lamps, weak where the city lights up old stone. */
function towerMaterial(windows: boolean, shine = 0) {
  const material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, fog: false, roughness: windows ? 0.22 : 0.61, metalness: windows ? 0.38 : 0.12 });
  if (windows) {
    material.map = facade(false);
    material.emissiveNode = texture(facade(true), uv()).rgb.mul(LIVE.lamps).mul(0.65);
  }
  if (shine) {
    material.metalness = 0;
    material.roughness = 0.85;
    material.emissiveNode = vertexColor().rgb.mul(color(shine > 1 ? '#ffffff' : '#ffcf96')).mul(LIVE.lamps).mul(shine);
  }
  // Match the street haze up to the surrounding rooftops. Otherwise a foreground
  // roof can disappear in the mist and leave a sharp cut across a clearer tower.
  // Above them, in dry weather, the air is much clearer than the haze of the streets. The foot of a tower goes with the houses
  // around it, the top stays in sight. Keep `towerSight` the same.
  const metres = positionView.length();
  const aboveRoofs = smoothstep(...AIR.roofs, positionWorld.y);
  const street = hazeShare().oneMinus();
  const isClear = smoothstep(...AIR.wet, LIVE.wet).oneMinus().mul(smoothstep(...AIR.haze, LIVE.haze).oneMinus());
  const high = metres.div(AIR.clear).negate().exp().max(street);
  const clear = mix(street, high, aboveRoofs.mul(isClear)).mul(edgeShare().mul(aboveRoofs.oneMinus()).oneMinus()).mul(smoothstep(...AIR.end, metres).oneMinus());
  material.outputNode = vec4(mix(LIVE.horizon, output.rgb, clear), 1);
  return material;
}

export function addSkyline(scene: THREE.Scene, towers: Tower[]) {
  if (!towers.length) return;
  const add = (geometry: THREE.BufferGeometry, name: string, make: () => THREE.Material, shadow = true) => {
    const material = once(name, make);
    onlySharedChanges(material);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = shadow;
    scene.add(mesh);
  };
  const { glass, trim, glow } = towerGeometry(towers);
  const own = [{ glass, trim }];
  // The next ones are not in the list of the map.
  const isFrankfurt = towers.some((t) => t.crown === 'messe');
  if (isFrankfurt) own.push(twinTowers(), moreTowers());
  for (const batches of own) {
    if (!batches.glass.empty) add(batches.glass.build(), 'tower glazing', () => towerMaterial(true));
    if (!batches.trim.empty) add(batches.trim.build(), 'tower metal', () => towerMaterial(false));
  }
  if (!glow.empty) add(glow.build(), 'tower lights', () => towerMaterial(false, 1.5), false);
  if (isFrankfurt) for (const { geometry } of [...domTower(), ...langerFranz()]) add(geometry, 'tower stone', () => towerMaterial(false, 0.2));
}
