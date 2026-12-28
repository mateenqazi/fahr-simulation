import * as THREE from 'three/webgpu';
import type { Block, Point } from '../../../core/town';
import { ERAS } from './eras';
import { smaller } from './plan';
import type { Surfaces } from './surfaces';

const TILES = ['#864936', '#745048', '#985439', '#525963', '#a76447', '#434c59', '#665653'];
const PIGMENTS: Record<string, string> = { red: '#984831', brown: '#734736', grey: '#61646a', black: '#33383e', white: '#f1ede4' };

export function pigment(value: string | undefined, fallback: string) {
  const name = value && (Object.hasOwn(PIGMENTS, value) ? PIGMENTS[value] : value);
  return new THREE.Color(name && (/^#[0-9a-f]{6}$/.test(name) || Object.hasOwn(THREE.Color.NAMES, name)) ? name : fallback);
}

/** OSM height includes the roof. An estimate from building:levels describes the walls. */
export function roofPlan(block: Block) {
  const { kind, style, outline, total, height, grand } = block;
  if (grand && block.roof !== 'flat') {
    // The height of such a building includes its roof.
    const whole = total ?? height;
    const wide = [5, 3, 1.5].map((far) => ({ far, inset: smaller(outline, far) })).find((o) => o.inset);
    if (wide) {
      const rise = Math.min(block.rise ?? wide.far * 1.3, whole * 0.35);
      return { form: 'grand', rise, eaves: whole - rise, inset: wide.inset };
    }
  }
  // An apartment block after the war has a low roof, too, but only where it is narrow.
  const usual = block.era && ERAS[block.era].roof;
  // No storey in the roof means a flat one, unless the map names its form.
  let form: string = block.roof ?? (block.roofLevels === 0 ? 'flat' : usual && !(usual === 'gabled' && (outline.length !== 4 || height > 22)) ? usual : kind !== 'old' || height > 32 ? 'flat'
    : outline.length === 4 && height < 12 ? (style % 3 ? 'gabled' : 'hipped') : 'mansard');
  if (kind === 'shed' || (total ?? height) <= 3) form = 'flat';
  const span = Math.min(...outline.map((p, i) => {
    const q = outline[(i + 1) % outline.length];
    return Math.hypot(p.x - q.x, p.z - q.z);
  }));
  const pitch = form === 'mansard' || outline.length !== 4 ? 2.7 : Math.min(5.2, Math.max(1.2, span * 0.34));
  // The middle heights of measured roofs with one and with two storeys in them
  const lived = block.roofLevels ? [3.7, 4.4][block.roofLevels - 1] : 0;
  const rise = form === 'flat' ? 0 : Math.min(block.rise ?? Math.max(pitch, lived), total ? total - 2.6 : height * 0.65);
  const regular = form !== 'mansard' && outline.length === 4 && outline.every((p, i) => {
    const a = outline[(i + 1) % 4], b = outline[(i + 2) % 4];
    return (a.x - p.x) * (b.z - a.z) - (b.x - a.x) * (a.z - p.z) > 0.1;
  });
  const inset = rise && !regular ? smaller(outline, 1.25) ?? smaller(outline, 0.55) : null;
  if (rise && !regular && !inset) return { form: 'flat', rise: 0, eaves: total ?? height, inset };
  return { form, rise, eaves: total ? total - rise : height, inset };
}

const point = (p: Point, y: number) => new THREE.Vector3(p.x, y, p.z);

/** A gable ends in a vertical wall. Hips shift the ridge in from both ends. */
function pitched(tiles: Surfaces, walls: Surfaces, block: Block, plan: ReturnType<typeof roofPlan>, paint: THREE.Color, tile: THREE.Color) {
  const { outline, across } = block;
  const { rise, eaves, form } = plan;
  const points = outline.map(p => point(p, eaves));
  const lengths = points.map((p, i) => p.distanceTo(points[(i + 1) % 4]));
  const start = lengths.indexOf(Math.max(...lengths)) + Number(!!across);
  const [a, b, c, d] = points.map((_, i) => points[(start + i) % 4]);
  const up = new THREE.Vector3(0, rise, 0);
  const end = (from: THREE.Vector3, to: THREE.Vector3, tip: THREE.Vector3) => {
    const normal = to.clone().sub(from).normalize();
    walls.triangle([to.toArray(), from.toArray(), tip.toArray()], [[to.distanceTo(from), 0], [0, 0], [tip.distanceTo(from), rise]], [normal.z, 0, -normal.x], paint);
  };
  if (form === 'skillion') {
    const left = d.clone().add(up), right = c.clone().add(up);
    tiles.slope(a, b, right, tile);
    tiles.slope(a, right, left, tile);
    end(b, c, right);
    end(d, a, left);
    const edge = d.clone().sub(c).normalize();
    walls.quad([d, c, right, left].map(p => p.toArray()), [[d.distanceTo(c), 0], [0, 0], [0, rise], [d.distanceTo(c), rise]], [edge.z, 0, -edge.x], paint);
    return;
  }
  const p = a.clone().lerp(d, 0.5).add(up), q = b.clone().lerp(c, 0.5).add(up);
  const inset = form === 'gabled' ? 0 : form === 'pyramidal' ? 0.5 : Math.min(0.47, 0.42 * a.distanceTo(d) / p.distanceTo(q));
  const left = p.clone().lerp(q, inset), right = q.clone().lerp(p, inset);
  tiles.slope(a, b, right, tile);
  tiles.slope(a, right, left, tile);
  tiles.slope(c, d, left, tile);
  tiles.slope(c, left, right, tile);
  if (form === 'gabled') {
    end(b, c, right);
    end(d, a, left);
  } else {
    tiles.slope(b, c, right, tile);
    tiles.slope(d, a, left, tile);
  }
}

/** Preserve the street footprint. On intricate plans use an inset roof or a closed flat cap. */
export function drawRoof(tiles: Surfaces, walls: Surfaces, block: Block, plan: ReturnType<typeof roofPlan>, paint: THREE.Color) {
  const { outline, style } = block;
  const { eaves, rise, form } = plan;
  const tile = pigment(block.roofColor, (block.era ? ERAS[block.era].tiles : TILES)[style % (block.era ? ERAS[block.era].tiles : TILES).length]);
  if (!rise) {
    walls.flat(outline, eaves, pigment(block.roofColor, '#92938c'));
    return false;
  }
  const top = plan.inset;
  if (!top) {
    pitched(tiles, walls, block, plan, paint, tile);
    return false;
  }
  for (let i = 0; i < outline.length; i++) {
    const j = (i + 1) % outline.length;
    const a = point(outline[i], eaves), b = point(outline[j], eaves);
    const c = point(top[j], eaves + rise), d = point(top[i], eaves + rise);
    tiles.slope(a, b, c, tile);
    tiles.slope(a, c, d, tile);
  }
  walls.flat(top, eaves + rise, tile.clone().multiplyScalar(0.78));
  return form === 'mansard' && rise >= 2.5;
}
