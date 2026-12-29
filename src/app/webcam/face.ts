import { anglesOf, type HeadSample } from '../../core/observation/headPose';

/** The parts of a result that are used here. The points of the face stay in the worker and are gone with the next picture. */
export interface FaceResult {
  faceLandmarks: readonly (readonly { x: number; y: number }[])[];
  facialTransformationMatrixes: readonly { data: ArrayLike<number> }[];
}

/** A face smaller than this part of the picture is too far away, or a picture on a wall. */
const SMALL = { none: 0.09, sure: 0.18 };
/** From these degrees on, half of the face is hidden and the model guesses. */
const SIDE = { sure: 45, none: 75 };
/** Mean brightness from 0 to 1: below the first number, nobody can be found reliably. */
const LIGHT = { none: 0.04, sure: 0.12 };

const ramp = (value: number, none: number, sure: number) => Math.min(1, Math.max(0, (value - none) / (sure - none)));

/** One picture as a few numbers. The library gives no probability, so it is estimated from the size, the edge, the angle and the light. */
export function sampleOf(result: FaceResult, at: number, light = 1): HeadSample {
  const faces = result.faceLandmarks.length;
  const [points] = result.faceLandmarks, matrix = result.facialTransformationMatrixes[0]?.data;
  if (faces !== 1 || !points?.length || !matrix) return { at, faces, yaw: 0, pitch: 0, confidence: 0 };
  const { yaw, pitch } = anglesOf(matrix);
  const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
  const high = Math.max(...ys) - Math.min(...ys);
  const inside = points.filter((p) => p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1).length / points.length;
  const confidence = ramp(high, SMALL.none, SMALL.sure) * ramp(inside, 0.6, 0.95) * ramp(-Math.abs(yaw), -SIDE.none, -SIDE.sure) * ramp(light, LIGHT.none, LIGHT.sure);
  return { at, faces, yaw, pitch, confidence: xs.some((x) => !Number.isFinite(x)) ? 0 : confidence };
}
