import * as THREE from 'three/webgpu';
import { color, float, hash, instanceIndex, mix, smoothstep, step, texture, uv, vec3 } from 'three/tsl';
import type { Block, Point, Town } from '../../../core/town';
import { LIVE } from '../../conditions';
import { boxInMetres, instanced, merged, painted } from '../../geometry';
import { canvasTexture, matt } from '../../materials';
import { surface } from '../../surfaces/library';
import { wallMaterial } from '../../surfaces/wallMaterial';
import { glassMaterial } from '../houses';
import { balcony, door, doorFrame, WINDOW, windowFrame } from '../houses/parts';
import { FLOORS, sidesOf, smaller, type Side } from './plan';

/** Buildings are drawn in squares of this size, so that the computer can leave out what nobody sees. */
const SQUARE = 110;
/** From here on, in metres, a window is only a picture. */
const FINE = 125;

/** Light plaster and sandstone, as on the old houses in the Westend; stone and metal for offices */
const PLASTER = ['#efe6d4', '#e9dcc0', '#f4f0e6', '#ddd3c0', '#e6d3b3', '#d9d6ce', '#ead9c8', '#d8c7ab', '#e8cfa9', '#f0e9dc', '#cfd3d0', '#e2c4ac'];
const STONE = ['#c3c6c6', '#99a1a6', '#d6d3cb', '#7d858a', '#c9bda8', '#b5aca0', '#dfe0dd'];
const SLATE = ['#4a4f56', '#565b60', '#3f444a', '#7a4a3c', '#5d5650'];
const DOORS = ['#4a3020', '#2c4236', '#5b2723', '#2f3a45', '#6a4a2c'];

const pick = <T>(list: readonly T[], n: number) => list[Math.floor(n) % list.length];

/** Collects triangles with a place in the picture in metres. */
class Surfaces {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly color: number[] = [];

  triangle(points: number[][], uvs: number[][], [nx, ny, nz]: number[], { r, g, b }: THREE.Color) {
    points.forEach((p, k) => {
      this.position.push(p[0], p[1], p[2]);
      this.normal.push(nx, ny, nz);
      this.uv.push(uvs[k][0], uvs[k][1]);
      this.color.push(r, g, b);
    });
  }

  quad(p: number[][], uvs: number[][], normal: number[], paint: THREE.Color) {
    this.triangle([p[0], p[1], p[2]], [uvs[0], uvs[1], uvs[2]], normal, paint);
    this.triangle([p[0], p[2], p[3]], [uvs[0], uvs[2], uvs[3]], normal, paint);
  }

  /** A flat shape that looks up */
  flat(outline: readonly Point[], y: number, paint: THREE.Color) {
    const points = outline.map((p) => new THREE.Vector2(p.x, p.z));
    for (const face of THREE.ShapeUtils.triangulateShape(points, [])) {
      const [a, b, c] = face.map((k) => outline[k]);
      const up = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z) > 0 ? [a, b, c] : [a, c, b];
      this.triangle(up.map((p) => [p.x, y, p.z]), up.map((p) => [p.x, p.z]), [0, 1, 0], paint);
    }
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    return g;
  }

  get isEmpty() {
    return !this.position.length;
  }
}

/** Everything in one square of the town */
class Square {
  readonly walls = new Surfaces();
  readonly roofs = new Surfaces();
  readonly trims: THREE.BufferGeometry[] = [];
  readonly windows: THREE.Matrix4[] = [];
  readonly panes: THREE.Matrix4[] = [];
  readonly balconies: THREE.Matrix4[] = [];
  readonly doors: THREE.Matrix4[] = [];
  readonly doorColors: string[] = [];
}

/** A place on a wall: `s` metres along it, `y` above the ground, `out` in front of it */
function onSide({ from, along, out }: Side, s: number, y: number, more = 0, wide = 1, high = 1) {
  return new THREE.Matrix4()
    .makeRotationY(Math.atan2(out.x, out.z))
    .scale(new THREE.Vector3(wide, high, 1))
    .setPosition(from.x + along.x * s + out.x * more, y, from.z + along.z * s + out.z * more);
}

function addWalls(square: Square, { height, kind }: Block, sides: Side[], paint: THREE.Color) {
  let start = 0;
  for (const { from, to, out, width } of sides) {
    square.walls.quad(
      [[to.x, 0, to.z], [from.x, 0, from.z], [from.x, height, from.z], [to.x, height, to.z]],
      [[start + width, 0], [start, 0], [start, height], [start + width, height]], [out.x, 0, out.z], paint,
    );
    start += width;
  }
  if (kind === 'shed') return;
  const band = (side: Side, y: number, high: number, deep: number, color: string) =>
    square.trims.push(painted(boxInMetres(side.width + deep, high, deep).applyMatrix4(onSide(side, side.width / 2, y, deep / 2 - 0.02)), color));
  for (const side of sides) {
    // A wall against the next house needs no ledges.
    if (!side.bays.length) continue;
    band(side, 0.35, 0.7, 0.1, kind === 'old' ? '#a99c8b' : '#7f8588');
    band(side, height - 0.15, 0.34, kind === 'old' ? 0.34 : 0.14, kind === 'old' ? '#e2dac9' : '#8b9194');
    if (kind === 'old') band(side, 3.55, 0.18, 0.13, '#ddd4c2');
  }
}

/** Old houses have a steep roof that is flat above; the others are flat behind a low wall. */
function addRoof(square: Square, { outline, height, kind, style }: Block, sides: Side[]) {
  const slate = new THREE.Color(pick(SLATE, style / 3));
  const flat = new THREE.Color(kind === 'old' ? '#6c6f70' : '#8d908e');
  const high = 2.7;
  const top = kind === 'old' ? smaller(outline, 1.25) : null;
  if (!top) {
    square.roofs.flat(outline, height - 0.02, flat);
    return;
  }
  sides.forEach(({ from, to, out, width }, k) => {
    const [a, b] = [top[k], top[(k + 1) % top.length]];
    const slope = Math.hypot(high, 1.25);
    square.roofs.quad(
      [[to.x, height, to.z], [from.x, height, from.z], [a.x, height + high, a.z], [b.x, height + high, b.z]],
      [[width, 0], [0, 0], [1.25, slope], [width - 1.25, slope]], [out.x * 0.9, 0.42, out.z * 0.9], slate,
    );
  });
  square.roofs.flat(top, height + high, flat);
  // Windows in the roof
  for (const side of sides) {
    if (side.width < 5) continue;
    side.bays.forEach((s, n) => {
      if (n % 2 !== style % 2 || s < 1.4 || s > side.width - 1.4) return;
      const place = onSide(side, s, height, -0.75);
      square.trims.push(
        painted(boxInMetres(1.5, 2, 1.3).translate(0, 1, 0).applyMatrix4(place), '#e6ddcb'),
        painted(boxInMetres(1.8, 0.12, 1.6).translate(0, 2.05, 0.06).applyMatrix4(place), '#4b5056'),
      );
      square.windows.push(onSide(side, s, height + 1.05, -0.09, 0.92, 0.95));
    });
  }
}

function addOpenings(square: Square, { height, kind, style }: Block, sides: Side[]) {
  const floors = Math.max(1, Math.round((height - 0.6) / FLOORS[kind]));
  for (const side of sides) {
    const doorAt = side.isFront ? side.bays[style % side.bays.length] : -1;
    for (const s of side.bays)
      for (let floor = 0; floor < floors; floor++) {
        if (floor === 0 && s === doorAt) continue;
        const y = floor * FLOORS[kind] + 2;
        if (kind === 'modern') {
          square.panes.push(onSide(side, s, y, 0.03, Math.min(2.5, side.width * 0.9) / WINDOW.w, 1.35));
          continue;
        }
        square.windows.push(onSide(side, s, y, 0.02, 1, 1.12));
        if (side.isFront && floor > 0 && floor < floors - 1 && style % 4 === 0 && s === side.bays[side.bays.length >> 1]) square.balconies.push(onSide(side, s, y - 1.02));
      }
    if (doorAt < 0) continue;
    square.doors.push(onSide(side, doorAt, 0.1, 0.03));
    square.doorColors.push(pick(DOORS, style / 7));
  }
}

/** Windows as a picture: a frame, bars and glass. Some rooms are lit at night. */
function farWindows() {
  const picture = canvasTexture(64, 88, (c) => {
    c.fillStyle = '#cfcac0';
    c.fillRect(0, 0, 64, 88);
    c.fillStyle = '#f4f2ec';
    c.fillRect(7, 9, 50, 70);
    c.fillStyle = '#222b32';
    for (const [x, y, w, h] of [[11, 13, 19, 14], [34, 13, 19, 14], [11, 31, 19, 44], [34, 31, 19, 44]]) c.fillRect(x, y, w, h);
  });
  const material = new THREE.MeshStandardNodeMaterial({ map: picture, roughness: 0.35 });
  const glass = float(1).sub(smoothstep(0.02, 0.2, texture(picture, uv()).g));
  const number = hash(instanceIndex);
  const lit = step(0.52, hash(instanceIndex.add(911)));
  material.emissiveNode = vec3(mix(color('#ffb765'), color('#ffe2b0'), number)).mul(lit).mul(glass).mul(LIVE.lamps).mul(0.55);
  return material;
}

/** Large panes of offices, with a dark metal frame in the material itself */
function paneMaterial() {
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.07, metalness: 0.25 });
  const [x, y] = [uv().x, uv().y];
  const edge = float(1).sub(step(0.03, x).mul(step(x, 0.97)).mul(step(0.04, y)).mul(step(y, 0.96)).mul(float(1).sub(step(0.49, x).mul(step(x, 0.51)))));
  const number = hash(instanceIndex);
  material.colorNode = mix(mix(color('#1d2a33'), color('#33454f'), y.mul(number)), color('#4a5055'), edge);
  const lit = step(0.6, hash(instanceIndex.add(77)));
  material.emissiveNode = vec3(mix(color('#ffe9c8'), color('#dfeaff'), number)).mul(lit).mul(edge.oneMinus()).mul(LIVE.lamps).mul(0.5);
  return material;
}

/** All real buildings. Returns a function that shows the fine windows around a point. */
export function addBlocks(scene: THREE.Scene, town: Town) {
  if (!town.blocks.length) return () => {};
  const squares = new Map<string, { square: Square; x: number; z: number }>();
  for (const block of town.blocks) {
    const [i, j] = [Math.floor(block.outline[0].x / SQUARE), Math.floor(block.outline[0].z / SQUARE)];
    const key = `${i},${j}`;
    if (!squares.has(key)) squares.set(key, { square: new Square(), x: (i + 0.5) * SQUARE, z: (j + 0.5) * SQUARE });
    const { square } = squares.get(key)!;
    const sides = sidesOf(block, town);
    addWalls(square, block, sides, new THREE.Color(block.kind === 'modern' ? pick(STONE, block.style) : block.kind === 'shed' ? '#c9c5bc' : pick(PLASTER, block.style)));
    addRoof(square, block, sides);
    addOpenings(square, block, sides);
  }

  const plaster = wallMaterial(surface('plaster'));
  const ledges = wallMaterial(surface('plaster'), { bumps: 0.4 });
  const slates = wallMaterial(surface('plaster'), { bumps: 0.8, side: THREE.DoubleSide });
  const wood = matt('#ffffff', { vertexColors: true, roughness: 0.6 });
  const [frame, bars, entrance] = [windowFrame(), balcony(), doorFrame()];
  const [glass, picture, pane, leaf] = [new THREE.PlaneGeometry(WINDOW.w, WINDOW.h), new THREE.PlaneGeometry(WINDOW.w + 0.26, WINDOW.h + 0.28), new THREE.PlaneGeometry(WINDOW.w, WINDOW.h), door()];
  const [clear, far, panes, paint] = [glassMaterial(), farWindows(), paneMaterial(), matt('#ffffff', { vertexColors: true, roughness: 0.55 })];
  const levels: { x: number; z: number; fine: THREE.Group; rough: THREE.Object3D[] }[] = [];

  for (const { square, x, z } of squares.values()) {
    const add = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, places: THREE.Matrix4[], shadow = false) => {
      if (!places.length) return null;
      const mesh = instanced(geometry, material, places, shadow);
      mesh.frustumCulled = true;
      mesh.computeBoundingSphere();
      parent.add(mesh);
      return mesh;
    };
    const still = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = mesh.receiveShadow = true;
      scene.add(mesh);
    };
    still(square.walls.build(), plaster);
    still(square.roofs.build(), slates);
    if (square.trims.length) scene.add(merged(square.trims, ledges));
    add(scene, pane, panes, square.panes);
    const fine = new THREE.Group();
    add(fine, frame, wood, square.windows);
    add(fine, glass, clear, square.windows);
    add(fine, bars, wood, square.balconies, true);
    add(fine, entrance, wood, square.doors);
    const doors = add(fine, leaf, paint, square.doors);
    square.doorColors.forEach((c, n) => doors!.setColorAt(n, new THREE.Color(c)));
    scene.add(fine);
    const rough = add(scene, picture, far, square.windows);
    levels.push({ x, z, fine, rough: rough ? [rough] : [] });
  }
  return (x: number, z: number) => {
    for (const level of levels) {
      const isNear = Math.hypot(level.x - x, level.z - z) < FINE;
      level.fine.visible = isNear;
      for (const mesh of level.rough) mesh.visible = !isNear;
    }
  };
}
