import * as THREE from 'three/webgpu';
import type { Point } from '../../../core/town';

/** Collects triangles with a place in the picture in metres. */
export class Surfaces {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly color: number[] = [];
  private readonly indices: number[] = [];

  private vertices(points: number[][], uvs: number[][], [nx, ny, nz]: number[], { r, g, b }: THREE.Color) {
    const start = this.position.length / 3;
    points.forEach((p, k) => {
      this.position.push(p[0], p[1], p[2]);
      this.normal.push(nx, ny, nz);
      this.uv.push(uvs[k][0], uvs[k][1]);
      this.color.push(r, g, b);
    });
    return start;
  }

  triangle(points: number[][], uvs: number[][], normal: number[], paint: THREE.Color) {
    const a = this.vertices(points, uvs, normal, paint);
    this.indices.push(a, a + 1, a + 2);
  }

  /** Share the diagonal within one face. Adjacent walls still have separate normals and UVs. */
  quad(points: number[][], uvs: number[][], normal: number[], paint: THREE.Color) {
    const a = this.vertices(points, uvs, normal, paint);
    this.indices.push(a, a + 1, a + 2, a, a + 2, a + 3);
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

  get empty() { return this.position.length === 0; }

  /** A sloping triangle with texture coordinates in metres, running down the slope. */
  slope(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, paint: THREE.Color) {
    const normal = b.clone().sub(a).cross(c.clone().sub(a));
    if (Math.abs(normal.y) < 0.00001) return;
    if (normal.y < 0) {
      normal.negate();
      [b, c] = [c, b];
    }
    normal.normalize();
    const u = new THREE.Vector3(normal.z, 0, -normal.x).normalize();
    if (!u.lengthSq()) u.x = 1;
    const v = normal.clone().cross(u);
    const points = [a, b, c];
    this.triangle(points.map(p => p.toArray()), points.map(p => [p.dot(u), p.dot(v)]), normal.toArray(), paint);
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    if (this.indices.length > this.position.length / 3) g.setIndex(this.indices);
    return g;
  }
}
