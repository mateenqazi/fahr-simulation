import type { Pixels } from './pixels';
import type { SurfaceName } from './recipes';

/** What the workers have calculated and nobody has used yet */
export const painted = new Map<SurfaceName, Pixels>();

/** The large ones first, so that no worker is left alone with one of them at the end */
const ORDER: SurfaceName[] = ['sett', 'asphalt', 'paving', 'grass', 'brick', 'roofTiles', 'leather', 'plaster', 'hedge', 'cobble', 'blocks', 'softPlastic', 'brushed', 'bark', 'cloth'];

/** Calculates all surfaces beside the page while the map and the models are on their way. Without workers, `surface` does it later. */
function paint(): Promise<void> {
  if (typeof Worker === 'undefined') return Promise.resolve();
  const waiting = [...ORDER];
  const count = Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - 2));
  return Promise.all(Array.from({ length: count }, () => new Promise<void>((done) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    } catch {
      return done();
    }
    const end = () => {
      worker.terminate();
      done();
    };
    const next = () => {
      const name = waiting.shift();
      if (name) worker.postMessage(name);
      else end();
    };
    worker.onmessage = ({ data }: MessageEvent<{ name: SurfaceName; pixels: Pixels }>) => {
      painted.set(data.name, data.pixels);
      next();
    };
    worker.onerror = end;
    next();
  }))).then(() => {});
}

let work: Promise<void> | undefined;
/** Begins with the first call; every further one waits for the same work. */
export const paintAhead = () => (work ??= paint());
