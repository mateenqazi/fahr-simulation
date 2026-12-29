import * as THREE from 'three/webgpu';
import { cameraProjectionMatrix, cameraViewMatrix, float, Fn, ivec2, modelWorldMatrix, positionLocal, renderGroup, select, textureLoad, uniform, vec2, vec3, vec4 } from 'three/tsl';
import type { Terrain } from '../core/town';

/**
 * Hills for the eye. Everything in the game is placed, lit and shadowed in a flat world; only at the very end, the graphics
 * card moves each point up or down by the height of the ground below it. So houses, people and cars all stand on the hill
 * without knowing it. It costs one thing: what is level in the flat world leans with the hill, also the floor of a house.
 */
export function bendWorld(renderer: THREE.WebGPURenderer, terrain: Terrain) {
  const { x, z, cell, count } = terrain.file;
  // The four corners of a cell in one pixel: the graphics card has to look only once for each point.
  const corners = new Float32Array(count * count * 4);
  for (let j = 0; j < count; j++) for (let i = 0; i < count; i++)
    [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(([a, b], k) => (corners[(j * count + i) * 4 + k] = terrain.heights[Math.min(count - 1, j + b) * count + Math.min(count - 1, i + a)]));
  const map = new THREE.DataTexture(corners, count, count, THREE.RGBAFormat, THREE.FloatType);
  map.needsUpdate = true;
  /** The same triangles as in core/town/terrain.ts. The heights at the border are 0, so everything outside is flat. */
  const heightOf = Fn(([place]: [THREE.Node<'vec2'>]) => {
    const at = place.sub(vec2(x, z)).div(cell).clamp(0, count - 1.001).toVar();
    const first = at.floor().toVar();
    const part = at.sub(first).toVar();
    const cellHeights = textureLoad(map, ivec2(first)).toVar();
    const { x: a, y: b, z: c, w: d } = cellHeights;
    return select(
      part.x.add(part.y).lessThan(1),
      a.add(b.sub(a).mul(part.x)).add(c.sub(a).mul(part.y)),
      d.add(c.sub(d).mul(float(1).sub(part.x))).add(b.sub(d).mul(float(1).sub(part.y))),
    );
  });
  // The camera stands on the hill, too. One value for the whole picture.
  const eye = uniform(0).setGroup(renderGroup).onRenderUpdate(({ camera }) => (camera ? heightBelow(camera, terrain) : 0));

  type Hook = { setupModelViewProjection(builder: { camera?: THREE.Camera }): THREE.Node<'vec4'>; userData: { staysFlat?: boolean } };
  const materials = THREE.NodeMaterial.prototype as unknown as Hook;
  const usual = materials.setupModelViewProjection;
  materials.setupModelViewProjection = function (builder) {
    // The sun and the filters of the picture look at the flat world.
    if (this.userData.staysFlat || !(builder.camera as THREE.PerspectiveCamera | undefined)?.isPerspectiveCamera) return usual.call(this, builder);
    const world = modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz.toVar();
    const lifted = world.add(vec3(0, heightOf(world.xz).sub(eye), 0));
    return cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(lifted, 1))) as THREE.Node<'vec4'>;
  };

  // three.js leaves out what is not in the picture, and it asks the flat world.
  const pipeline = (renderer as unknown as { drawingPipeline: Culling }).drawingPipeline;
  const begin = pipeline.begin;
  pipeline.begin = function (camera, context) {
    begin.call(this, camera, context);
    if (!(camera as THREE.PerspectiveCamera).isPerspectiveCamera) return;
    viewOnto(camera as THREE.PerspectiveCamera, terrain, this._projScreenMatrix);
    this._frustum.setFromProjectionMatrix(this._projScreenMatrix, camera.coordinateSystem, camera.reversedDepth);
  };
}

interface Culling {
  begin(camera: THREE.Camera, context: unknown): void;
  _projScreenMatrix: THREE.Matrix4;
  _frustum: THREE.Frustum;
}

const heightBelow = ({ matrixWorld: { elements } }: THREE.Camera, terrain: Terrain) => terrain.heightAt({ x: elements[12], z: elements[14] });

/** Metres over which the slope around a camera is measured, to know what it sees */
const REACH = 60;
const lean = new THREE.Matrix4();
/** The matrix from the flat world to the picture, with the slope around the camera instead of the exact hill: good enough to know what is in sight */
export function viewOnto(camera: THREE.PerspectiveCamera, terrain: Terrain | undefined, matrix: THREE.Matrix4) {
  matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  if (!terrain) return matrix;
  const { elements } = camera.matrixWorld;
  const [x, z] = [elements[12], elements[14]];
  const slope = terrain.slopeAt({ x, z }, REACH);
  return matrix.multiply(lean.set(1, 0, 0, 0, slope.x, 1, slope.z, -slope.x * x - slope.z * z, 0, 0, 1, 0, 0, 0, 0, 1));
}
