import { bridgeMesh } from './bridges';
import { streetSites } from './amenities';
import { addPlatforms } from './platforms';
import { addMappedWays } from './mappedWays';
import { Roadside, type RoadObject } from '../../core/car/roadside';
import { addMarkets } from './markets';
import * as THREE from 'three/webgpu';
import { facesOf, type Barrier, type Box, type Crossing, type Face, type Node, type Point, type Road, type Square, type Town } from '../../core/town';
import { LAYER } from '../layers';
import { discard } from '../once';
import { addBlocks } from './blocks';
import { addNames } from './names';
import { addSkyline } from './blocks/skyline';
import { addCycleways } from './cycleways';
import { drape } from './drape';
import { addFurniture } from './furniture';
import { addGardens } from './gardens';
import { addAsphalt, LandShapes, wideLand, type WideLand } from './ground';
import { nameBoard } from './blocks/storefronts';
import { addStreets, freeze, type TownView } from './index';
import { addHouseNumbers, enamel } from './houseNumbers';
import { layOnHills } from './hills';
import { LandMap } from './LandMap';
import { Looks } from './Looks';
import type { Part } from './part';
import { addLampLight, addStreetLamps } from './streetLamps';
import { addBusLanes } from './busLanes';
import { addCycleSignals } from './cycleSignals';
import { addRailings } from './railings';
import { addFords } from './fords';
import { addTrafficLights } from './trafficLights';
import { addTramSignals } from './tramSignals';
import { addTrees } from './trees';
import { viewOnto } from '../bend';
import { nextTurn } from '../compile';

/** Houses are loaded and drawn up to this distance in metres. Behind it, haze hides everything. */
const VISIBLE = 720;
/** Metres between two looks at the squares through which a road goes */
const LOOK = 20;
/** Milliseconds after which missing houses are asked for again */
const AGAIN = 5000;
/** The squares are chosen anew when the driver has moved this far. */
const STEP = 40;
/** Milliseconds in each picture for building new squares */
const BUDGET = 2;
/** Milliseconds of building behind the loading page before other work has its turn */
const STRETCH = 30;
/** Farther away than this, the small things of a square are not drawn. */
const SMALL = 470;
/**
 * From this distance in metres on, something of this width in metres is less than three pixels wide in the finest mirror
 * (a picture of 305 pixels for 27 degrees), so the mirrors leave it out.
 */
const MIRROR = { from: 200, width: 0.8 };
/** Squares nearer than this are drawn for every camera: their shadows can reach into the picture. More than the length of the shadow area. */
const NEARBY = 190;
/** Metres around a square for what moves a little or comes later, such as leaves in the wind and numbers on the walls */
const MARGIN = 4;
/** Land that is wider than this does not belong to one square. */
const WIDE = 450;

/** Things in a square that are too narrow for a far mirror. What shines stays: at night, even a small lamp is seen from far away. */
function narrowThings(group: THREE.Object3D) {
  const found: THREE.Object3D[] = [];
  const [size, scale] = [new THREE.Vector3(), new THREE.Vector3()];
  group.traverse((o) => {
    if (!(o instanceof THREE.InstancedMesh) || !o.count || o.layers.mask !== 1) return;
    const { emissiveNode, isMeshStandardMaterial, isMeshStandardNodeMaterial } = o.material as THREE.MeshStandardNodeMaterial & { isMeshStandardMaterial?: boolean };
    if (emissiveNode || !(isMeshStandardMaterial || isMeshStandardNodeMaterial)) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    const [, width] = o.geometry.boundingBox!.getSize(size).toArray().sort((a: number, b: number) => b - a);
    const { array } = o.instanceMatrix;
    let largest = 0;
    for (let n = 0; n < o.count; n++) for (const k of [0, 4, 8]) largest = Math.max(largest, scale.fromArray(array, n * 16 + k).length());
    if (width * largest <= MIRROR.width) found.push(o);
  });
  return found;
}

/** A box around all parts, also the hidden ones. The balls that three.js has for each part are enough. */
function boxAround(root: THREE.Object3D) {
  const all = new THREE.Box3(), one = new THREE.Box3(), ball = new THREE.Sphere();
  root.updateMatrixWorld();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    if (o instanceof THREE.InstancedMesh) {
      if (!o.count) return;
      if (!o.boundingSphere) o.computeBoundingSphere();
      ball.copy(o.boundingSphere!);
    } else {
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
      ball.copy(o.geometry.boundingSphere!);
    }
    all.union(ball.applyMatrix4(o.matrixWorld).getBoundingBox(one));
  });
  return all.expandByScalar(MARGIN);
}

type Items = Pick<Part, 'nodes' | 'roads' | 'crossings' | 'barriers'> & { faces: readonly Face[] };

/** What is drawn of one square */
interface Piece {
  objects: RoadObject[];
  square: Square;
  /** The same square without its houses. It stays until this one is ready. */
  before?: Piece;
  middle: Point;
  group: THREE.Group;
  /** Signs, markings, lamps and other things that nobody sees from far away */
  small: THREE.Group;
  distant: THREE.Group;
  /** Around everything that is drawn of it */
  box: THREE.Box3;
  /** What the mirrors leave out from far away, and whether they do so now */
  narrow: { things: THREE.Object3D[]; isOut: boolean };
  /** Steps that are still to do */
  work: Iterator<void> | null;
  lights: (time: number) => void;
  heads: THREE.Vector3[];
  windows: (x: number, z: number) => void;
}

interface WideFace {
  face: Face;
  box: Box;
  /** Its lines, as soon as a square needs them */
  land?: WideLand;
}

/** Draws the part of a city that is around the driver. New squares are built in small steps while driving. */
export class CityView implements TownView {
  readonly roadside = new Roadside();
  private readonly pieces = new Map<string, Piece>();
  private readonly items = new Map<string, { [K in keyof Items]: Items[K][number][] }>();
  private readonly wide: WideFace[] = [];
  private readonly map: LandMap;
  private readonly lightLamps: ReturnType<typeof addLampLight>;
  private last: Point = { x: Infinity, z: Infinity };
  private queue: Piece[] = [];
  /** When the houses were asked for the last time */
  private asked = 0;
  private lateFrames = 0;
  prepareNew?: (part: THREE.Object3D) => Promise<void> | void;
  /** Built, but not shown yet: the graphics card still prepares something that is new in them. */
  private readonly waiting = new Set<Piece>();
  private readonly looks = new Looks();

  constructor(private readonly scene: THREE.Scene, private readonly town: Town) {
    const { network, crossings, barriers } = town;
    this.map = new LandMap(town);
    addSkyline(scene, town.squares?.skyline ?? []);
    const put = <K extends keyof Items>(kind: K, p: Point, item: Items[K][number]) => (this.itemsOf(town.squareAt(p).join('_'))[kind] as unknown[]).push(item);
    for (const node of network.nodes) put('nodes', node, node as Node);
    for (const road of network.roads) {
      // On a long road, the lines and lamps belong to the square in which they are. Otherwise they would go with its middle.
      const touched = new Set<string>();
      const count = Math.max(1, Math.ceil(road.path.length / LOOK));
      for (let k = 0; k <= count; k++) touched.add(this.squareOf(road, (road.path.length * k) / count));
      for (const key of touched) this.itemsOf(key).roads.push(road);
    }
    for (const crossing of crossings) put('crossings', crossing, crossing as Crossing);
    for (const barrier of barriers) put('barriers', barrier, barrier as Barrier);
    for (const face of facesOf(network)) {
      const box: [number, number, number, number] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const { path } of face.links)
        for (const { x, z } of path.points) {
          box[0] = Math.min(box[0], x);
          box[1] = Math.max(box[1], x);
          box[2] = Math.min(box[2], z);
          box[3] = Math.max(box[3], z);
        }
      if (face.isOutside || box[1] - box[0] > WIDE || box[3] - box[2] > WIDE) this.wide.push({ face, box: face.isOutside ? [-Infinity, Infinity, -Infinity, Infinity] : box });
      else put('faces', { x: (box[0] + box[1]) / 2, z: (box[2] + box[3]) / 2 }, face);
    }
    const asphalt = new THREE.Group();
    addAsphalt(asphalt, town);
    freeze(asphalt);
    scene.add(asphalt);
    this.lightLamps = addLampLight(scene);
  }

  /** The square of a place on a road. All parts of the picture ask here, so that nothing is drawn twice or left out. */
  private squareOf({ path }: Road, metres: number) {
    const s = Math.min(path.length, Math.max(0, Math.round(metres / LOOK) * LOOK));
    return this.town.squareAt(path.pose(s)).join('_');
  }

  private itemsOf(key: string) {
    let items = this.items.get(key);
    if (!items) this.items.set(key, (items = { nodes: [], roads: [], crossings: [], barriers: [], faces: [] }));
    return items;
  }

  update(time: number, x: number, z: number, isLate = false) {
    const now = performance.now();
    const isMissing = this.town.hasMissing && now - this.asked > AGAIN;
    if (isMissing || Math.hypot(x - this.last.x, z - this.last.z) > STEP) {
      this.asked = now;
      this.last = { x, z };
      void this.town.loadAround(this.last, VISIBLE + STEP);
    }
    this.map.update({ x, z });
    this.choose();
    // Even on a slow device, periodically advance a pending tile.
    if (!isLate || ++this.lateFrames >= 6) {
      this.work(isLate ? 0.5 : BUDGET);
      this.lateFrames = 0;
    }
    const heads: THREE.Vector3[] = [];
    const half = this.town.squares!.size / 2;
    for (const piece of this.pieces.values()) {
      piece.windows(x, z);
      const edge = Math.hypot(...[piece.middle.x - x, piece.middle.z - z].map((d) => Math.max(0, Math.abs(d) - half)));
      const isOut = edge > MIRROR.from + (piece.narrow.isOut ? 0 : 10);
      if (isOut !== piece.narrow.isOut && !piece.work) {
        piece.narrow.isOut = isOut;
        for (const thing of piece.narrow.things) thing.layers.set(isOut ? LAYER.small : 0);
      }
      const far = Math.hypot(piece.middle.x - x, piece.middle.z - z);
      piece.small.visible = far < SMALL + (piece.small.visible ? STEP : 0);
      piece.distant.visible = !piece.small.visible;
      if (!piece.small.visible) continue;
      piece.lights(time);
      // While the houses of a square come later, its first version is still in sight.
      piece.before?.lights(time);
      heads.push(...piece.heads);
    }
    this.lightLamps(heads, x, z);
  }

  finish() {
    this.choose();
    this.work(Infinity);
    for (const piece of [...this.waiting]) this.show(piece);
  }

  lateThings() {
    const shape = new THREE.PlaneGeometry(0.01, 0.01);
    const things = [nameBoard(new THREE.DataTexture(new Uint8Array(4), 1, 1)), enamel()].map((material) => new THREE.Mesh(shape, material));
    // As the real ones: a number is on a wall in the sun.
    things[1].receiveShadow = true;
    return things;
  }

  async finishInSteps() {
    this.choose();
    while (this.queue.length) {
      this.work(STRETCH);
      await nextTurn();
    }
  }

  /** Begins new pieces and throws away those that are far behind. */
  private choose() {
    const { loaded } = this.town;
    const before = this.queue.length;
    for (const [key, square] of loaded) {
      const piece = this.pieces.get(key);
      // The houses of this square came later than the streets.
      if (piece?.square !== square) this.pieces.set(key, this.begin(square, piece));
    }
    // The nearest square first; one that has begun is finished before.
    const far = ({ middle }: Piece) => Math.hypot(middle.x - this.last.x, middle.z - this.last.z);
    if (this.queue.length > before) this.queue = [...this.queue.slice(0, 1), ...this.queue.slice(1).sort((a, b) => far(a) - far(b))];
    for (const [key, piece] of this.pieces) if (!loaded.has(key)) {
      this.end(piece);
      this.pieces.delete(key);
    }
  }

  private begin(square: Square, before?: Piece): Piece {
    const half = this.town.squares!.size / 2;
    const piece: Piece = {
      square, before, objects: [],
      middle: { x: square.x + half, z: square.z + half }, group: new THREE.Group(), small: new THREE.Group(), distant: new THREE.Group(), box: new THREE.Box3(), narrow: { things: [], isOut: false }, work: null, lights: () => {}, heads: [], windows: () => {},
    };
    piece.distant.visible = false;
    piece.group.add(piece.small, piece.distant);
    piece.work = this.build(square, piece);
    this.queue.push(piece);
    return piece;
  }

  private end(piece: Piece) {
    if (piece.before) this.end(piece.before);
    piece.before = undefined;
    piece.work = null;
    this.waiting.delete(piece);
    this.queue = this.queue.filter((p) => p !== piece);
    this.roadside.remove(piece.objects);
    discard(piece.group);
  }

  /** Goes on with the pieces that are not ready, for a few milliseconds. */
  private work(budget: number) {
    const until = performance.now() + budget;
    while (this.queue.length && performance.now() < until) {
      const [piece] = this.queue;
      if (!piece.work?.next().done) continue;
      piece.work = null;
      freeze(piece.group);
      piece.narrow.things = narrowThings(piece.small);
      this.queue.shift();
      this.waiting.add(piece);
      const isNew = this.looks.onlyNew(piece.group, (part) => (budget === Infinity ? undefined : this.prepareNew?.(part) || undefined));
      if (isNew) void isNew.catch(() => {}).then(() => this.show(piece));
      else this.show(piece);
    }
  }

  lookFrom(camera: THREE.PerspectiveCamera | null) {
    const { frustum, matrix } = this;
    if (camera) {
      viewOnto(camera, this.town.terrain, matrix);
      frustum.setFromProjectionMatrix(matrix, camera.coordinateSystem, camera.reversedDepth);
      this.eye.setFromMatrixPosition(camera.matrixWorld);
    }
    for (const { group, before, box } of this.pieces.values()) {
      group.visible = !camera || box.distanceToPoint(this.eye) < NEARBY || frustum.intersectsBox(box);
      // The version without houses has a smaller box and does not stay for long.
      if (before) before.group.visible = true;
    }
  }

  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private readonly eye = new THREE.Vector3();

  private show(piece: Piece) {
    // It may have been thrown away or shown in the meantime.
    if (!this.waiting.delete(piece)) return;
    piece.box = boxAround(piece.group);
    this.scene.add(piece.group);
    this.roadside.add(piece.objects);
    if (piece.before) this.end(piece.before);
    piece.before = undefined;
  }

  private *build(square: Square, piece: Piece): Generator<void> {
    const { town, map } = this;
    const { group, small, middle } = piece;
    const { faces, ...items } = this.itemsOf(square.key);
    const { size } = town.squares!;
    const part: Part = {
      town, ...items, objects: piece.objects, seed: Math.abs(square.x * 31 + square.z * 17) % 100000, buildings: [], blocks: square.blocks, trees: square.trees,
      land: [...town.landNear(middle, size / 2)], square,
      owns: (road, metres) => this.squareOf(road, metres) === square.key,
    };
    const shapes = new LandShapes(town, map);
    for (const face of faces) {
      yield* shapes.add(face);
      yield;
    }
    const box: Box = [square.x, square.x + size, square.z, square.z + size];
    for (const w of this.wide) {
      if (w.box[0] > box[1] || w.box[1] < box[0] || w.box[2] > box[3] || w.box[3] < box[2]) continue;
      yield* shapes.addWide((w.land ??= wideLand(w.face, town)), box);
      yield;
    }
    shapes.addIslands(items.nodes);
    yield* shapes.build(group);
    addStreets(small, part);
    addBusLanes(small, part);
    yield* addCycleways(small, part);
    yield;
    addMappedWays(small, part);
    addPlatforms(small, part);
    yield;
    // The detailed street-life renderer owns these objects when both layers are available.
    const sites = town.life ? [] : streetSites(town, square);
    addRailings(small, part);
    addGardens(small, part, sites);
    const [showLights, showFords] = [addTrafficLights(small, part), addFords(small, part)];
    const [showTrams, showCycles] = [addTramSignals(small, part), addCycleSignals(small, part)];
    piece.lights = (time) => {
      showTrams(time);
      showCycles(time);
      showLights(time);
      showFords(time);
    };
    piece.heads = addStreetLamps(small, part, sites);
    yield;
    yield* addTrees(small, part, piece.distant);
    yield;
    addNames(small, part, sites);
    addMarkets(small, part);
    yield;
    const showTiny = yield* addFurniture(small, part);
    yield;
    yield* drape(group, part, middle, size * 0.75);
    for (const span of town.bridges.spans) if (items.nodes.includes(span.left.from)) group.add(bridgeMesh(span));
    yield* layOnHills(group, town.terrain);
    yield;
    const showWindows = yield* addBlocks(group, part);
    const showNumbers = addHouseNumbers(small, part);
    piece.windows = (x, z) => {
      showTiny(x, z);
      showNumbers(x, z);
      showWindows(x, z);
    };
  }
}
