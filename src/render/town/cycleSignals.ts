import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { cycleBand, hasGreenArrow, isAllowed, lightState, type Light, type Link } from '../../core/town';
import { instanced } from '../geometry';
import { canvasTexture, matt } from '../materials';
import { once, onceShape } from '../once';
import { eachApproach } from './approaches';
import { drawBicycle } from './cycleways';
import type { Part } from './part';
import { roadsideInstances } from './roadside';
import { LAMP_OFF, LAMP_ON, SHOWS } from './trafficLights';
import { polesBeside, tramTurn } from './tramSignals';

const HEAD = { y: 2.1, step: 0.19 };

/**
 * Does a cycle lane or track lead to this light, in the direction of the cars? Whether such a place really has a light of
 * its own for bicycles is not in the map: these heads are estimated, and show the program of the cars.
 */
export function hasCycleSignal(link: Link) {
  const band = cycleBand(link);
  return link.arrival.control === 'light' && isAllowed(link) && !!band && band.kind !== 'shared' && !band.isReversed;
}

/** Zeichen 721: with a green arrow, bicycles may turn right at red after they have stopped. */
const arrowFace = () =>
  canvasTexture(128, 128, (c) => {
    c.fillStyle = '#0d0f10';
    c.fillRect(0, 0, 128, 128);
    c.fillStyle = c.strokeStyle = '#19b35a';
    c.lineWidth = 13;
    c.beginPath();
    c.moveTo(18, 38);
    c.lineTo(80, 38);
    c.stroke();
    c.beginPath();
    c.moveTo(74, 12);
    c.lineTo(114, 38);
    c.lineTo(74, 64);
    c.fill();
    c.strokeStyle = '#f2f2ee';
    c.translate(34, 66);
    drawBicycle(c, 60, 58);
  });

/** Small lights with a bicycle, and the green arrow where the map has it. Returns a function that switches the lamps. */
export function addCycleSignals(scene: THREE.Object3D, part: Part) {
  const heads: { link: Link; at: THREE.Matrix4 }[] = [];
  const arrows: THREE.Matrix4[] = [];
  eachApproach(part, (link, at) => {
    const isHead = hasCycleSignal(link);
    if (!isHead && !hasGreenArrow(link)) return;
    // The first place belongs to the tram.
    const place = polesBeside(part, link, at)[tramTurn(part, link) ? 1 : 0];
    if (!place) return;
    const matrix = new THREE.Matrix4().makeRotationY(-place.heading).setPosition(place.x, 0, place.z);
    if (isHead) heads.push({ link, at: matrix });
    if (hasGreenArrow(link)) arrows.push(matrix);
  });
  const grey = () => once('sign metal', () => matt('#8d9296', { metalness: 0.7, roughness: 0.45 }));
  if (arrows.length) {
    const board = instanced(onceShape('cycle arrow', () => new THREE.PlaneGeometry(0.32, 0.32).translate(0, 1.55, 0.05)), once('cycle arrow face', () => {
      const map = arrowFace();
      return new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: '#ffffff', emissiveIntensity: 0.16, roughness: 0.5 });
    }), arrows, false);
    const post = instanced(onceShape('cycle arrow post', () => new THREE.CylinderGeometry(0.035, 0.035, 1.8, 8).translate(0, 0.9, 0)), grey(), arrows);
    scene.add(board, post);
    if (part.objects) roadsideInstances(part.objects, 'signal', arrows, [[board, arrows], [post, arrows]]);
  }
  if (!heads.length) return () => {};
  const places = heads.map((h) => h.at);
  const poles = instanced(onceShape('cycle light pole', () => mergeGeometries([
    new THREE.CylinderGeometry(0.04, 0.04, 2.4, 8).translate(0, 1.2, 0), new THREE.BoxGeometry(0.2, 0.6, 0.15).translate(0, HEAD.y, 0.06),
  ])!), once('light pole material', () => matt('#24282b', { roughness: 0.6, side: THREE.DoubleSide })), places);
  const lampPlaces = places.flatMap((p) => [0, 1, 2].map((n) => p.clone().multiply(new THREE.Matrix4().makeTranslation(0, HEAD.y + (1 - n) * HEAD.step, 0.14))));
  const lamps = instanced(onceShape('cycle lamp', () => new THREE.CircleGeometry(0.08, 18)), once('cycle lamp face', () => new THREE.MeshBasicMaterial({
    map: canvasTexture(64, 64, (c) => {
      c.fillStyle = '#000000';
      c.fillRect(0, 0, 64, 64);
      c.strokeStyle = '#ffffff';
      c.translate(5, 7);
      drawBicycle(c, 54, 46);
    }),
  })), lampPlaces, false);
  scene.add(poles, lamps);
  if (part.objects) roadsideInstances(part.objects, 'signal', places, [[poles, places], [lamps, lampPlaces]]);
  const shown: (Light | null)[] = heads.map(() => null);
  return (time: number) => heads.forEach(({ link }, k) => {
    const light = lightState(link.arrival, time);
    if (light === shown[k]) return;
    shown[k] = light;
    SHOWS[light].forEach((on, n) => lamps.setColorAt(k * 3 + n, (on ? LAMP_ON : LAMP_OFF)[n]));
    lamps.instanceColor!.needsUpdate = true;
  });
}
