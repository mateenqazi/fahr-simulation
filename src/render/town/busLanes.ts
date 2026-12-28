import { texture } from 'three/tsl';
import * as THREE from 'three/webgpu';
import { busLaneOf, laneLine, type Link } from '../../core/town';
import { paintGlow } from '../car/headlight';
import { instanced } from '../geometry';
import { canvasTexture } from '../materials';
import { once, onceShape } from '../once';
import { paintMaterial } from './markings';
import type { Part } from './part';

/** The wide line of a lane for only some vehicles; the pieces of its broken part; and pieces of the solid one on straight and bent roads */
const WIDE = 0.25;
const BROKEN = { long: 1.5, gap: 1.5 };
const PIECE = { straight: 6, bent: 1.5 };
/** The word on the road: metres from the start of the lane, between two of them, and its size */
const WORD = { first: 7, every: 90, w: 2.1, h: 4.2 };
/** Free metres to the middle of a crossing for people */
const CROSSING = 3;

/** Metres along the link at which "BUS" is written */
export function wordsOn(link: Link): number[] {
  const { from, open } = busLaneOf(link)!;
  const list: number[] = [];
  for (let s = from + WORD.first; s < open - WORD.h / 2 - 1; s += WORD.every) list.push(s);
  return list;
}

/** The line beside each bus lane, broken where cars may cross it, and the word on the road. The signs are in signs.ts. */
export function addBusLanes(scene: THREE.Object3D, part: Part) {
  const lines: THREE.Matrix4[] = [];
  const words: THREE.Matrix4[] = [];
  for (const road of part.roads) for (const link of road.links) {
    const lane = busLaneOf(link);
    if (!lane) continue;
    const { path } = link;
    const isFirst = link === road.links[0];
    const alongRoad = (s: number) => (isFirst ? s : path.length - s);
    const crossings = [...part.town.walkwaysNear(path.pose(path.length / 2), path.length / 2 + 10)].filter((c) => c.road === road).map((c) => alongRoad(c.metres));
    const isFree = (s: number, half: number) => (!part.owns || part.owns(road, alongRoad(s))) && crossings.every((c) => Math.abs(c - s) > CROSSING + half);
    const put = (list: THREE.Matrix4[], s: number, right: number, wide = 1, long = 1) => {
      const { x, z, heading } = path.beside(s, right);
      list.push(new THREE.Matrix4().makeRotationY(-heading).scale(new THREE.Vector3(wide, 1, long)).setPosition(x, 0.013, z));
    };
    const step = path.bends.length ? PIECE.bent : PIECE.straight;
    for (let s = lane.from; s < lane.open; s += step) {
      const long = Math.min(step, lane.open - s);
      if (isFree(s + long / 2, long / 2)) put(lines, s + long / 2, laneLine(link), WIDE, long + 0.03);
    }
    for (let s = lane.open + BROKEN.gap; s < lane.to - BROKEN.long; s += BROKEN.long + BROKEN.gap)
      if (isFree(s + BROKEN.long / 2, BROKEN.long / 2)) put(lines, s + BROKEN.long / 2, laneLine(link), WIDE, BROKEN.long);
    for (const s of wordsOn(link)) if (isFree(s, WORD.h / 2)) put(words, s, link.lanes[0]);
  }
  if (lines.length) scene.add(instanced(onceShape('flat', () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), paintMaterial(), lines, false));
  if (!words.length) return;
  const material = once('bus word', () => {
    const map = canvasTexture(256, 512, (c) => {
      c.fillStyle = '#dcdad2';
      c.font = 'bold 150px Arial';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      // Long letters, because a driver sees them from a flat angle
      c.translate(128, 262);
      c.scale(1, 3.6);
      c.fillText('BUS', 0, 6, 250);
    });
    const material = new THREE.MeshStandardNodeMaterial({ map, alphaTest: 0.5, alphaToCoverage: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    material.emissiveNode = texture(map).rgb.mul(paintGlow());
    return material;
  });
  scene.add(instanced(onceShape('bus word plane', () => new THREE.PlaneGeometry(WORD.w, WORD.h).rotateX(-Math.PI / 2)), material, words, false));
}
