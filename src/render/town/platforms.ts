import * as THREE from 'three/webgpu';
import type { Point, Town } from '../../core/town';
import type { Platform, Segment } from '../../core/town/details';
import { shopBoard } from './houses/shops';
import { merged, painted } from '../geometry';
import { canvasTexture, matt } from '../materials';
import { once, onceShape } from '../once';
import type { Part } from './part';

function closest(p: Point, { a, b }: Segment) {
  const x = b.x - a.x, z = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.z - a.z) * z) / (x * x + z * z)));
  const dx = a.x + t * x - p.x, dz = a.z + t * z - p.z;
  return { dx, dz, distance: Math.hypot(dx, dz) };
}

/** Face the tracks. Where the simplified carriageway overlaps the platform, try a short shift away. */
export function platformSite(town: Town, p: Platform) {
  const centre = fitAt(town, p, p.shelter);
  if (centre?.shelter || (centre && !p.shelter) || p.shape.length < 2) return centre;
  // A bounding box centre can fall in a lane or beyond a curved platform.
  // Search the surveyed edges, closest first, before giving up the shelter.
  const candidates: Point[] = [];
  for (let i=1; i<p.shape.length; i++) {
    const a = p.shape[i-1], b = p.shape[i];
    const count = Math.ceil(Math.hypot(a.x-b.x, a.z-b.z)/4);
    for (let k=0; k<count; k++) {
      const t = (k+.5)/count;
      candidates.push({ x: a.x+(b.x-a.x)*t, z: a.z+(b.z-a.z)*t });
    }
  }
  const distance = (q: Point) => Math.hypot(q.x-p.x, q.z-p.z);
  let fallback = centre;
  for (const q of candidates.sort((a,b) => distance(a)-distance(b))) {
    const site = fitAt(town, q, p.shelter);
    if (site?.shelter || (site && !p.shelter)) return site;
    fallback ??= site;
  }
  return fallback;
}

function fitAt(town: Town, p: Point, covered: boolean) {
  const lines = [...town.details!.lines.near(p, 32)].filter(l => !l.separated);
  const rail = lines.filter(l => l.kind === 'tram' || l.kind === 'light_rail')
    .map(l => closest(p, l)).sort((a, b) => a.distance - b.distance)[0];
  if (!rail || rail.distance > 32 || rail.distance < 0.1) return;
  const yaw = Math.atan2(rail.dx, rail.dz), sin = Math.sin(yaw), cos = Math.cos(yaw);
  const clear = (q: Point) => !town.network.onRoad(q) && !town.hitsBuilding(q) &&
    lines.every(l => closest(q, l).distance > (l.kind === 'cycle' ? 1 : 1.4));
  for (const shelter of covered ? [true, false] : [false]) {
    for (const shift of [0, 0.75, 1.5, 2.25, 3]) {
      const x = p.x - shift * sin, z = p.z - shift * cos;
      const at = (u: number, v: number) => ({ x: x + u*cos + v*sin, z: z - u*sin + v*cos });
      if (!clear({ x, z })) continue;
      if (shelter && ![-2, -1, 0, 1, 2].every(u => [-0.8, 0, 0.8].every(v => clear(at(u, v))))) continue;
      return { x, z, yaw, shelter, at };
    }
  }
}

export function stopSign(name: string) {
  const pole = new THREE.Mesh(onceShape('tram pole', () => new THREE.CylinderGeometry(.035,.035,3,8).translate(0,1.5,0)),
    once('tram pole finish', () => matt('#5b6760')));
  const plate = new THREE.Mesh(onceShape('tram plate', () => new THREE.PlaneGeometry(1.8, .9)),
    once('tram station '+name, () => matt('#fff', { map: canvasTexture(512,256,c => {
      c.fillStyle = '#faf9ef';
      c.fillRect(0,0,512,256);
      c.beginPath();
      c.arc(256,86,74,0,Math.PI*2);
      c.lineWidth = 10;
      c.strokeStyle = '#087743';
      c.fillStyle = '#ffe13d';
      c.fill();
      c.stroke();
      c.fillStyle = '#087743';
      c.textAlign = 'center';
      c.font = 'bold 136px sans-serif';
      c.fillText('H',256,134);
      c.fillStyle = '#192623';
      c.font = 'bold 48px sans-serif';
      c.fillText(name,256,225,484);
    }) })));
  plate.position.set(0,2.85,.05);
  const back = plate.clone();
  back.rotation.y = Math.PI;
  back.position.z = -.05;
  pole.add(plate, back);
  return pole;
}

export function addPlatforms(group: THREE.Group, { square, town, objects }: Part) {
  if (!square || !town.details || !town.squares) return;
  const size = town.squares.size;
  const centre = { x: square.x + size/2, z: square.z + size/2 };
  for (const p of town.details.platforms.near(centre, size/2)) {
    if (p.x < square.x || p.x >= square.x + size || p.z < square.z || p.z >= square.z + size) continue;
    const site = platformSite(town, p);
    if (!site) continue;
    const station = new THREE.Group();
    station.name = 'Tram · ' + p.name;
    station.position.set(site.x, 0.14, site.z);
    station.rotation.y = site.yaw;
    const sign = stopSign(p.name || 'Straßenbahn');
    sign.position.x = site.shelter ? 1.88 : 0;
    sign.rotation.y = Math.PI / 2;
    station.add(sign);
    const post = (u: number, v: number) => objects?.push({ ...site.at(u, v), kind: 'platform', radius: 0.08, tilt() {} });
    post(sign.position.x, 0);
    if (site.shelter) {
      const parts: THREE.BufferGeometry[] = [];
      const box = (w: number, h: number, d: number, x: number, y: number, z: number, tint: string) =>
        parts.push(painted(new THREE.BoxGeometry(w,h,d).translate(x,y,z), tint));
      const steel = '#365654';
      // Paving under the shelter, with a contrasting tactile band on the boarding side.
      box(4,.09,1.6,0,-.015,0,'#9b9c9b');
      for (let i=0; i<4; i++) box(4,.012,.035,0,.035,.56+i*.056,'#edead7');
      for (let i=0; i<15; i++) box(.095,.06,.02,-1.62+i*.21,1.34,-.6,'#eff5ee');
      box(3.35,.13,1.55,-.25,2.48,0,steel);
      if (p.name) {
        const map = shopBoard(p.name, '#15413f');
        const material = matt('#fff', { map, emissiveMap: map, emissive: '#515151' });
        const header = new THREE.Mesh(new THREE.PlaneGeometry(3.3,.28), material);
        header.position.set(-.25,2.42,.82);
        header.userData.own = [map, material];
        station.add(header);
      }
      box(3.35,.045,.04,-.25,2.56,.76,'#82c8bc');
      for (const x of [-1.76, 1.26]) {
        box(.085,2.45,.085,x,1.22,-.62,steel);
        post(x,-.62);
      }
      for (const x of [-1, .5]) box(.075,.48,.41,x,.24,-.26,steel);
      for (const z of [-.42,-.26,-.1]) box(2.3,.07,.14,-.25,.48,z,'#aa7852');
      box(.54,.84,.06,1.02,1.53,-.52,'#f3eedc');
      for (let i=0; i<10; i++) box(.44,.015,.01,1.02,1.84-i*.067,-.48,i ? '#70797c' : '#00786e');
      station.add(merged(parts, once('platform paint', () => matt('#fff', { vertexColors: true }))));
      const glass = new THREE.Mesh(onceShape('shelter pane', () => new THREE.BoxGeometry(3,2.2,.03)),
        once('shelter glass', () => matt('#97ced4', { transparent:true, opacity:.34, depthWrite:false })));
      glass.position.set(-.25,1.26,-.62);
      station.add(glass);
      for (let i=1; i<9; i++) post(-1.76 + i*3.02/9,-.62);
      for (let i=0; i<6; i++) post(-1.32 + i*.43,-.14);
    }
    group.add(station);
  }
}
