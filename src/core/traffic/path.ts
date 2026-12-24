import type { Point } from '../town';

export interface Pose extends Point {
  heading: number;
}

/** A line of points that can be asked for the place after a number of metres. */
export class Path {
  readonly length: number;
  private readonly at: number[] = [0];

  constructor(private readonly points: Point[]) {
    for (let k = 1; k < points.length; k++)
      this.at.push(this.at[k - 1] + Math.hypot(points[k].x - points[k - 1].x, points[k].z - points[k - 1].z));
    this.length = this.at[this.at.length - 1];
  }

  pose(s: number): Pose {
    let k = 1;
    while (k < this.points.length - 1 && this.at[k] < s) k++;
    const a = this.points[k - 1];
    const b = this.points[k];
    const share = (s - this.at[k - 1]) / (this.at[k] - this.at[k - 1]);
    return {
      x: a.x + (b.x - a.x) * share,
      z: a.z + (b.z - a.z) * share,
      heading: Math.atan2(b.x - a.x, a.z - b.z),
    };
  }
}
