import type { Damage } from '../../core/car/damage';
import { tramStop } from '../../core/hazards/tram';
import * as THREE from 'three/webgpu';
import type { CarModel } from '../../core/car';
import type { Task } from '../../core/exam';
import { tramExit, tramLinks, type Door, type Hazards, type Obstruction } from '../../core/hazards';
import { curve, lanePoint, type Point, type Town } from '../../core/town';
import { buildBody } from '../car/body';
import { boxInMetres, instanced, merged, painted } from '../geometry';
import { canvasTexture, matt } from '../materials';
import type { CarLevels } from '../models/carModel';
import { discard, once, onceShape } from '../once';

export interface Scenery {
  hazards: Hazards | null;
  task: Task | null;
}

/** Metres in which obstacles are drawn, and after which the list is made anew */
const VISIBLE = 230;
const STEP = 25;
/** Rails: distance between them, and the length of a piece */
const RAIL = { gauge: 1.435, piece: 5 };

const board = () => once('works board', () => canvasTexture(256, 64, (c) => {
  c.fillStyle = '#f4f3ee';
  c.fillRect(0, 0, 256, 64);
  c.fillStyle = '#c1121c';
  for (let x = -64; x < 256; x += 64) {
    c.beginPath();
    for (const [dx, y] of [[0, 64], [32, 64], [96, 0], [64, 0]]) c.lineTo(x + dx, y);
    c.fill();
  }
}));

const worksSign = () => once('works sign', () => canvasTexture(256, 256, (c) => {
  c.clearRect(0, 0, 256, 256);
  c.lineJoin = 'round';
  c.fillStyle = '#ffffff';
  c.strokeStyle = '#c1121c';
  c.lineWidth = 24;
  c.beginPath();
  c.moveTo(128, 28);
  c.lineTo(236, 218);
  c.lineTo(20, 218);
  c.closePath();
  c.fill();
  c.stroke();
  // A person with a shovel
  c.fillStyle = c.strokeStyle = '#111';
  c.lineWidth = 13;
  c.lineCap = 'round';
  c.beginPath();
  c.arc(122, 98, 11, 0, 7);
  c.fill();
  c.beginPath();
  c.moveTo(118, 118);
  c.lineTo(106, 152);
  c.lineTo(88, 190);
  c.moveTo(106, 152);
  c.lineTo(126, 190);
  c.moveTo(118, 122);
  c.lineTo(146, 146);
  c.lineTo(166, 188);
  c.stroke();
  c.beginPath();
  c.arc(172, 194, 22, Math.PI, 0);
  c.fill();
}));

const standing = (color = '#ffffff', map?: THREE.Texture) => matt(color, map ? { map, emissiveMap: map, emissive: '#ffffff', emissiveIntensity: 0.12, roughness: 0.5 } : { vertexColors: true });

/** A hole in the road behind red and white boards, with a sign and warning lamps */
function buildWorks({ link, from, to, width }: Obstruction) {
  const group = new THREE.Group();
  const { half } = link.road;
  const at = (along: number, right: number, y = 0) => {
    const { x, z, heading } = link.path.beside(along, right);
    return { position: new THREE.Vector3(x, y, z), turn: -heading };
  };
  const put = (o: THREE.Object3D, along: number, right: number, turn = 0) => {
    const place = at(along, right);
    o.position.copy(place.position);
    o.rotation.y = place.turn + turn;
    group.add(o);
  };
  const fence = (wide: number) => {
    const g = new THREE.Group();
    const face = new THREE.Mesh(new THREE.BoxGeometry(wide, 0.26, 0.04), once('works board material', () => standing('#ffffff', board())));
    face.position.y = 0.95;
    face.castShadow = true;
    g.add(face, merged([-1, 1].flatMap((s) => [
      painted(boxInMetres(0.05, 1.05, 0.05).translate(s * (wide / 2 - 0.12), 0.52, 0), '#8d9296'), painted(boxInMetres(0.22, 0.09, 0.6).translate(s * (wide / 2 - 0.12), 0.045, 0), '#26282a'),
    ]), once('works legs', () => standing())));
    for (const s of [-1, 1]) {
      const lamp = new THREE.Mesh(onceShape('works lamp', () => new THREE.CylinderGeometry(0.07, 0.07, 0.12, 12).rotateX(Math.PI / 2)), once('works lamp material', () => new THREE.MeshBasicMaterial({ color: '#ffb21c' })));
      lamp.position.set(s * (wide / 2 - 0.12), 1.16, 0);
      g.add(lamp);
    }
    return g;
  };
  const middle = half - width / 2;
  put(fence(width - 0.1), from + 0.1, middle);
  put(fence(width - 0.1), to - 0.1, middle, Math.PI);
  const long = to - from;
  for (let s = from + 1.7; s < to - 0.5; s += 3) put(fence(Math.min(2.6, long / 3)), s, half - width + 0.08, Math.PI / 2);
  // Dug-up ground and a heap of sand
  const earth = merged([
    painted(boxInMetres(width - 0.7, 0.05, long - 2).translate(0, 0.025, 0), '#4a3f33'), painted(new THREE.SphereGeometry(0.85, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.75, 1.5), '#a58a5e'),
  ], once('works legs', () => standing()));
  put(earth, (from + to) / 2, middle);
  const sign = new THREE.Group();
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95), once('works sign material', () => standing('#ffffff', worksSign())));
  (face.material as THREE.MeshStandardMaterial).alphaTest = 0.5;
  face.position.set(0, 2.1, 0.03);
  sign.add(face, merged([painted(new THREE.CylinderGeometry(0.03, 0.03, 2.4, 8).translate(0, 1.2, 0), '#8d9296')], once('works legs', () => standing())));
  put(sign, from - 26, half + 0.7);
  return group;
}

/** Everything of one drive that is not part of the town: obstacles, doors, rails and the places of exercises */
export class HazardView {
  private readonly group = new THREE.Group();
  private readonly shown = new Map<Obstruction, THREE.Object3D>();
  private readonly panels = new Map<Obstruction, ReturnType<typeof buildBody>['damage'][]>();
  private readonly doors: THREE.Mesh[] = [];
  private rails: THREE.Object3D | null = null;
  private target: { of: Task['target']; mesh: THREE.Object3D } | null = null;
  private last: Point = { x: Infinity, z: Infinity };
  private from: Hazards | null = null;
  private extra = 0;

  constructor(scene: THREE.Scene, private readonly town: Town, private readonly models: CarLevels) {
    scene.add(this.group);
  }

  update(scenery: Scenery | null, camera: Point, _time: number, damage?: Damage) {
    const hazards = scenery?.hazards ?? null;
    if (hazards !== this.from) {
      this.from = hazards;
      this.last = { x: Infinity, z: Infinity };
    }
    this.showTarget(scenery?.task ?? null);
    this.showDoors(hazards?.doors.doors ?? []);
    const extra = hazards?.obstructions.extra.length ?? 0;
    if (Math.hypot(camera.x - this.last.x, camera.z - this.last.z) >= STEP || extra !== this.extra) {
      this.refresh(hazards, camera, extra);
    }
    for (const [obstacle, panels] of this.panels) {
      panels.forEach((show, i) => show(damage?.get(obstacle.bodies[i])));
    }
  }

  private refresh(hazards: Hazards | null, camera: Point, extra: number) {
    this.extra = extra;
    this.last = { x: camera.x, z: camera.z };
    this.showObstacles(hazards, camera);
    this.showRails(hazards, camera);
  }

  private showObstacles(hazards: Hazards | null, camera: Point) {
    const near = new Set(hazards ? hazards.obstructions.near(camera, VISIBLE) : []);
    for (const [o, object] of this.shown) {
      if (near.has(o)) continue;
      this.panels.get(o)?.forEach(show => show());
      this.panels.delete(o);
      discard(object);
      this.shown.delete(o);
    }
    for (const o of near) {
      if (this.shown.has(o)) continue;
      const object = o.kind === 'roadworks' ? buildWorks(o) : this.buildCars(o);
      this.shown.set(o, object);
      this.group.add(object);
    }
  }

  private buildCars(o: Obstruction) {
    const group = new THREE.Group();
    const panels: ReturnType<typeof buildBody>['damage'][] = [];
    this.panels.set(o, panels);
    o.bodies.forEach((body, n) => {
      const colors = ['#e4e4df', '#27466e', '#767d83', '#8f1f1b'];
      // The geometry belongs to all cars: only the frame around it is new.
      const { group: car, update, damage } = buildBody(this.models[(body.model ?? 'van') as CarModel], colors[(n + Math.floor(o.from)) % colors.length], false);
      panels.push(damage);
      car.position.set(body.x, 0, body.z);
      car.rotation.y = -body.heading;
      update(0, 0, { braking: false, signal: 0, blink: o.kind === 'delivery', hazard: o.kind === 'delivery', head: false });
      group.add(car);
    });
    // `discard` must not free the shared models.
    group.traverse((m) => m instanceof THREE.Mesh && onceShape(`hazard ${m.geometry.uuid}`, () => m.geometry));
    return group;
  }

  private showDoors(doors: readonly (Door & { side: number })[]) {
    doors.forEach((door, n) => {
      if (!this.doors[n]) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.05, 0.06).translate(0.475, 0.85, 0), matt('#7d858a', { roughness: 0.4, metalness: 0.3 }));
        mesh.castShadow = true;
        this.group.add(mesh);
        this.doors.push(mesh);
      }
      const { car, side, open } = door;
      const mesh = this.doors[n];
      const [c, s] = [Math.cos(car.heading), Math.sin(car.heading)];
      const [right, ahead] = [side * (car.size!.width / 2 - 0.03), 0.85];
      mesh.position.set(car.x + c * right + s * ahead, 0, car.z + s * right - c * ahead);
      // Closed, the door lies along the car; open, it stands across.
      mesh.rotation.y = -car.heading + (side > 0 ? -Math.PI / 2 * (1 - open) : Math.PI + (Math.PI / 2) * (1 - open));
    });
    this.doors.forEach((mesh, n) => (mesh.visible = n < doors.length));
  }

  private showRails(hazards: Hazards | null, camera: Point) {
    if (this.rails) discard(this.rails);
    this.rails = null;
    if (!this.town.squares && !hazards?.settings.hazards) return;
    const lines = tramLinks(this.town);
    const places: THREE.Matrix4[] = [];
    const wires: THREE.Matrix4[] = [];
    const signs = new THREE.Group();
    const piece = (a: Point, b: Point) => {
      const [dx, dz] = [b.x - a.x, b.z - a.z];
      const long = Math.hypot(dx, dz);
      if (long < 0.05) return;
      const [rx, rz] = [-dz / long, dx / long];
      wires.push(new THREE.Matrix4().makeRotationY(-Math.atan2(dx, -dz)).scale(new THREE.Vector3(1, 1, long + 0.02))
        .setPosition((a.x + b.x) / 2, 5.05, (a.z + b.z) / 2));
      for (const s of [-1, 1]) places.push(new THREE.Matrix4().makeRotationY(-Math.atan2(dx, -dz)).scale(new THREE.Vector3(1, 1, long + 0.05))
        .setPosition((a.x + b.x) / 2 + (rx * s * RAIL.gauge) / 2, 0.016, (a.z + b.z) / 2 + (rz * s * RAIL.gauge) / 2));
    };
    const follow = (points: readonly Point[]) => points.forEach((p, k) => k && piece(points[k - 1], p));
    for (const road of this.town.network.roadsNear(camera, VISIBLE)) for (const link of road.links) {
      if (!lines.has(link)) continue;
      const lane = link.lanes.length - 1;
      const [first, last] = [link.from.reach, link.path.length - link.to.reach];
      const count = Math.max(1, Math.ceil((last - first) / (link.path.points.length === 2 ? 40 : RAIL.piece)));
      follow(Array.from({ length: count + 1 }, (_, k) => lanePoint(link, first + ((last - first) * k) / count, lane)));
      // Where the real stops are known, the street furniture has them.
      const stop = this.town.life ? undefined : tramStop(link);
      if (stop) {
        const p = link.path.beside(stop.along, road.half + 1.6);
        if (!this.town.hitsBuilding(p) && !this.town.network.onRoad(p)) {
          const pole = new THREE.Mesh(onceShape('tram pole', () => new THREE.CylinderGeometry(.035,.035,3,8).translate(0,1.5,0)),
            once('tram pole finish', () => matt('#5b6760')));
          const plate = new THREE.Mesh(onceShape('tram plate', () => new THREE.PlaneGeometry(1.6, .8)),
            once('tram station '+stop.name, () => matt('#fff', { map: canvasTexture(512,256,c => {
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
              c.fillText(stop.name,256,225,484);
            }) })));
          plate.position.set(0,2.85,.05);
          pole.add(plate);
          pole.position.set(p.x,0,p.z);
          pole.rotation.y = -p.heading;
          signs.add(pole);
        }
      }
      const exit = tramExit(link);
      if (exit && lines.has(exit)) follow(curve(link, exit, lane));
    }
    if (!places.length) return;
    const material = once('rail', () => matt('#6f7579', { metalness: 0.7, roughness: 0.35, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    this.rails = signs;
    this.rails.add(instanced(onceShape('wire shape', () => new THREE.BoxGeometry(0.022, 0.022, 1)), once('contact wire', () => matt('#393938')), wires, false));
    this.rails.add(instanced(onceShape('rail shape', () => new THREE.PlaneGeometry(0.075, 1).rotateX(-Math.PI / 2)), material, places, false));
    this.group.add(this.rails);
  }

  /** The marked place of an exercise: asphalt with white lines */
  private showTarget(task: Task | null) {
    const of = task?.target.length ? task.target : null;
    if (this.target?.of === of || (!this.target && !of)) return;
    if (this.target) discard(this.target.mesh);
    this.target = null;
    if (!task || !of) return;
    const mesh = new THREE.Group();
    const isBay = task.id === 'bay';
    const height = isBay ? 0.18 : 0.016;
    const corners = of.map((p) => new THREE.Vector3(p.x, height, p.z));
    if (isBay) {
      const ground = new THREE.BufferGeometry().setFromPoints([corners[0], corners[1], corners[2], corners[0], corners[2], corners[3]]);
      ground.computeVertexNormals();
      const floor = new THREE.Mesh(ground, once('bay floor', () => matt('#55595b', { side: THREE.DoubleSide, roughness: 0.95 })));
      floor.receiveShadow = true;
      mesh.add(floor);
    }
    const lines = corners.map((a, k) => {
      const b = corners[(k + 1) % corners.length];
      const long = a.distanceTo(b);
      return new THREE.Matrix4().makeRotationY(-Math.atan2(b.x - a.x, a.z - b.z)).scale(new THREE.Vector3(1, 1, long + 0.1)).setPosition((a.x + b.x) / 2, height + 0.008, (a.z + b.z) / 2);
    });
    mesh.add(instanced(onceShape('bay line', () => new THREE.PlaneGeometry(0.11, 1).rotateX(-Math.PI / 2)), once('bay line material', () => matt('#f2efe4', { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })), lines, false));
    this.group.add(mesh);
    this.target = { of, mesh };
  }
}
