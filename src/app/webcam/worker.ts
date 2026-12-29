import './closeNetwork';
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { loadPacked } from '../../packed';
import { sampleOf } from './face';

/** Messages to this worker, and what it answers. A picture comes in, a few angles go out; nothing else. */
export type ToWorker = { kind: 'load'; base: string; useGpu: boolean } | { kind: 'picture'; picture: ImageBitmap; at: number } | { kind: 'close' };
export type FromWorker = { kind: 'ready'; delegate: 'GPU' | 'CPU' } | { kind: 'failed'; reason: string } | { kind: 'sample'; sample: import('../../core/observation/headPose').HeadSample; ms: number };

const scope = self as unknown as { postMessage(message: FromWorker): void; onmessage: ((e: MessageEvent<ToWorker>) => void) | null; close(): void };
let model: FaceLandmarker | null = null;
let last = 0;
/** Sixteen times twelve pixels are enough to know how bright it is. */
const small = new OffscreenCanvas(16, 12).getContext('2d', { willReadFrequently: true })!;

/** The library asks for its program by itself. On the finished website it is packed, still from there and still through the guard. */
function unpackProgram() {
  const guarded = self.fetch;
  self.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.endsWith('.wasm')) return guarded(input, init);
    return new Response(await loadPacked(url), { headers: { 'Content-Type': 'application/wasm' } });
  };
}
if (import.meta.env.VITE_PACKED) unpackProgram();

async function load(base: string, useGpu: boolean) {
  const files = await FilesetResolver.forVisionTasks(`${base}vision`, true);
  let reason = '';
  for (const delegate of useGpu ? ['GPU', 'CPU'] as const : ['CPU'] as const) {
    try {
      model = await FaceLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: `${base}models/face/face_landmarker.task`, delegate },
        // Two, only to notice that somebody else is there
        runningMode: 'VIDEO', numFaces: 2, outputFacialTransformationMatrixes: true, outputFaceBlendshapes: false,
      });
      return scope.postMessage({ kind: 'ready', delegate });
    } catch (error) {
      reason = (error as Error).message;
    }
  }
  scope.postMessage({ kind: 'failed', reason });
}

function brightness(picture: ImageBitmap) {
  small.drawImage(picture, 0, 0, 16, 12);
  const { data } = small.getImageData(0, 0, 16, 12);
  let sum = 0;
  for (let k = 0; k < data.length; k += 4) sum += data[k] * 0.3 + data[k + 1] * 0.59 + data[k + 2] * 0.11;
  return sum / (data.length / 4) / 255;
}

scope.onmessage = ({ data }) => {
  if (data.kind === 'load') void load(data.base, data.useGpu);
  if (data.kind === 'close') {
    model?.close();
    model = null;
    small.clearRect(0, 0, 16, 12);
    scope.close();
  }
  if (data.kind !== 'picture') return;
  const { picture, at } = data;
  try {
    if (!model) return;
    const begin = performance.now();
    // The library wants a clock that never stands still.
    last = Math.max(last + 1, Math.round(at * 1000));
    const sample = sampleOf(model.detectForVideo(picture, last), at, brightness(picture));
    scope.postMessage({ kind: 'sample', sample, ms: performance.now() - begin });
  } catch (error) {
    scope.postMessage({ kind: 'failed', reason: (error as Error).message });
  } finally {
    picture.close();
  }
};
