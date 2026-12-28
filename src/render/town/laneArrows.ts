import * as THREE from 'three/webgpu';
import { isBusOnly, knowsLanes, turnsOfLane, ZEBRA, type Turn } from '../../core/town';
import { instanced } from '../geometry';
import { canvasTexture, matt } from '../materials';
import { once, onceShape } from '../once';
import { eachApproach, hasRoom } from './approaches';
import type { Part } from './part';

/** Metres before the junction at which the arrows lie */
const PLACES = [12, 34, 62];
const SIZE = { w: 2.3, h: 5.2 };

/** Draws one arrow with a point for each direction into a box that begins at 0, 0. */
export function drawLaneArrow(c: CanvasRenderingContext2D, turns: readonly Turn[], w: number, h: number) {
  const middle = w / 2;
  const thick = w * 0.1;
  c.lineWidth = thick;
  c.lineCap = 'butt';
  c.lineJoin = 'round';
  /** `long` is the length of the point, `wide` half of its width. */
  const head = (x: number, y: number, angle: number, long: number, wide: number) => {
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.beginPath();
    c.moveTo(0, -long);
    c.lineTo(wide, 0);
    c.lineTo(-wide, 0);
    c.fill();
    c.restore();
  };
  const goesOn = turns.includes('straight');
  c.beginPath();
  c.moveTo(middle, h * 0.97);
  c.lineTo(middle, h * (goesOn ? 0.2 : 0.5));
  c.stroke();
  if (goesOn) head(middle, h * 0.21, 0, h * 0.19, w * 0.17);
  for (const [turn, side] of [['left', -1], ['right', 1]] as const) {
    if (!turns.includes(turn)) continue;
    const y = goesOn ? 0.52 : 0.36;
    c.beginPath();
    c.moveTo(middle, h * (y + 0.2));
    c.quadraticCurveTo(middle, h * y, middle + side * w * 0.2, h * y);
    c.stroke();
    head(middle + side * w * 0.17, h * y, (side * Math.PI) / 2, w * 0.31, h * 0.085);
  }
}

/** White arrows show mapped turns, and the way that a mapped turn ban leaves on a street with one lane. Estimated lanes have none. */
export function addLaneArrows(scene: THREE.Object3D, part: Part) {
  const byKind = new Map<string, { turns: Turn[]; places: THREE.Matrix4[] }>();
  eachApproach(part, (link, at) => {
    if (link.closed || !knowsLanes(link) || (link.lanes.length < 2 && !link.forbidden && !link.arrival.turnLanes) || link.arrival.control === 'bend') return;
    // A short approach still needs a visible arrow before the stop line.
    const free = link.path.length - link.from.reach - link.to.reach;
    const short = link.arrival.turnLanes && free <= PLACES[0] + 8;
    const offsets = short ? [free / 2] : PLACES;
    const range = link.to.reach + PLACES[PLACES.length - 1] + ZEBRA + SIZE.h;
    const zebras = [...part.town.walkwaysNear(link.to, range)].filter(c => c.road === link.road);
    link.lanes.forEach((right, lane) => {
      const turns = turnsOfLane(link, lane);
      const kind = turns.join('+');
      if (!byKind.has(kind)) byKind.set(kind, { turns, places: [] });
      for (const metres of offsets) {
        const before = link.to.reach + metres;
        if (!hasRoom(link, before + (short ? SIZE.h / 2 + 1 : 8))) continue;
        // An arrow for cars in the bus lane would send them into it.
        if (!lane && isBusOnly(link, link.path.length - before - SIZE.h / 2)) continue;
        const along = link.road.links[0] === link ? link.path.length - before : before;
        if (zebras.some(c => Math.abs(c.metres - along) < (SIZE.h + ZEBRA) / 2 + 0.5)) continue;
        const { x, z, heading } = at(-before, right);
        byKind.get(kind)!.places.push(new THREE.Matrix4().makeRotationY(-heading).setPosition(x, 0.012, z));
      }
    });
  });
  const flat = onceShape('lane arrow', () => new THREE.PlaneGeometry(SIZE.w, SIZE.h).rotateX(-Math.PI / 2));
  for (const [kind, { turns, places }] of byKind) {
    const material = once(`lane arrow ${kind}`, () => {
      const map = canvasTexture(256, 576, (c) => {
        c.fillStyle = c.strokeStyle = '#dcdad2';
        drawLaneArrow(c, turns, 256, 576);
      });
      return matt('#ffffff', { map, alphaTest: 0.5, alphaToCoverage: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    });
    scene.add(instanced(flat, material, places, false));
  }
}
