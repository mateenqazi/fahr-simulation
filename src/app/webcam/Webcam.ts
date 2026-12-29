import type { HeadSample } from '../../core/observation/headPose';
import type { FromWorker, ToWorker } from './worker';

export type CameraState = 'off' | 'asking' | 'starting' | 'on' | 'denied' | 'noDevice' | 'busy' | 'lost' | 'unsupported' | 'failed';
/** Words for the player, with a way to go on in every case */
export const CAMERA_WORDS: Record<CameraState, string> = {
  off: 'The camera is off.',
  asking: 'Please answer the question of your browser.',
  starting: 'Loading the head tracking …',
  on: 'The camera is on. Pictures are used on this computer only and not kept.',
  denied: 'The browser did not allow the camera. Looks with the keys Z, X and M work as before. You can allow it in the address bar.',
  noDevice: 'No camera was found. Looks with the keys Z, X and M work as before.',
  busy: 'Another program is using the camera. Close it and try again; the keys work as before.',
  lost: 'The camera has stopped. Until it is back, missing looks do not count as faults. The keys work as before.',
  unsupported: 'This browser or address cannot use a camera safely. The keys work as before.',
  failed: 'The head tracking could not start. The keys work as before.',
};

/** Pictures in a second that are looked at, and their width: enough for a head, and little work */
const RATE = 15;
const SIZE = { width: 320, height: 240 };
/** Seconds without an answer of the model until something is wrong. For the first picture, the graphics card prepares everything. */
const SILENT = { first: 30, later: 6 };
/** The model may take this much of the time between two pictures; slower computers get fewer pictures. */
const SHARE = 0.5;

export interface CameraNeeds {
  media: Pick<MediaDevices, 'getUserMedia'> | undefined;
  isSecure: boolean;
  worker: () => Pick<Worker, 'postMessage' | 'terminate'> & { onmessage: ((e: MessageEvent<FromWorker>) => void) | null; onerror: unknown };
  video: () => HTMLVideoElement;
  picture: (video: HTMLVideoElement) => Promise<ImageBitmap>;
  /** Seconds */
  now: () => number;
  base: () => string;
}
const browser = (): CameraNeeds => ({
  media: globalThis.navigator?.mediaDevices,
  isSecure: !!globalThis.isSecureContext && typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap !== 'undefined' && typeof Worker !== 'undefined',
  worker: () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'head tracking' }),
  video: () => Object.assign(document.createElement('video'), { muted: true, playsInline: true }),
  picture: (video) => createImageBitmap(video, { resizeWidth: SIZE.width, resizeHeight: SIZE.height, resizeQuality: 'low' }),
  now: () => performance.now() / 1000,
  base: () => new URL(import.meta.env.BASE_URL, location.href).href,
});

/** The camera of the player. Nothing happens before `start`, and `stop` gives everything back: the camera, the model and its memory. */
export class Webcam {
  state: CameraState = 'off';
  /** Milliseconds that the model needs for one picture, and where it calculates */
  cost = 0;
  delegate: 'GPU' | 'CPU' | null = null;
  /** For a preview, only while the player wants to see it */
  stream: MediaStream | null = null;
  onSample: (sample: HeadSample) => void = () => {};
  onState: (state: CameraState) => void = () => {};
  private video: HTMLVideoElement | null = null;
  private worker: ReturnType<CameraNeeds['worker']> | null = null;
  private isBusy = false;
  private hasAnswered = false;
  private nextAt = 0;
  private askedAt = 0;
  /** Each start has its number, so that an answer of an older one changes nothing. */
  private run = 0;

  constructor(private readonly needs: CameraNeeds = browser()) {}

  private set(state: CameraState) {
    if (this.state === state) return;
    this.state = state;
    this.onState(state);
  }

  /** Call it only after a click. */
  async start() {
    if (this.state === 'on' || this.state === 'asking' || this.state === 'starting') return;
    const { needs } = this;
    if (!needs.isSecure || !needs.media?.getUserMedia) return this.set('unsupported');
    const run = ++this.run;
    this.set('asking');
    let stream: MediaStream;
    try {
      stream = await needs.media.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24, max: 30 } } });
    } catch (error) {
      if (run !== this.run) return;
      const { name } = error as DOMException;
      return this.set(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'noDevice' : name === 'NotReadableError' || name === 'AbortError' ? 'busy' : 'failed');
    }
    // Switched off while the browser was asking
    if (run !== this.run) return stream.getTracks().forEach((t) => t.stop());
    this.stream = stream;
    for (const track of stream.getTracks()) track.onended = () => run === this.run && this.end('lost');
    this.set('starting');
    try {
      const video = (this.video = needs.video());
      video.srcObject = stream;
      await video.play();
      if (run !== this.run) return;
      const worker = (this.worker = needs.worker());
      worker.onmessage = ({ data }) => run === this.run && this.hear(data);
      worker.onerror = (e: ErrorEvent) => run === this.run && this.fail(e?.message ?? 'The worker stopped.');
      this.send({ kind: 'load', base: needs.base(), useGpu: true });
    } catch (error) {
      if (run === this.run) this.fail((error as Error).message);
    }
  }

  private send(message: ToWorker, move: Transferable[] = []) {
    this.worker?.postMessage(message, move);
  }

  private hear(data: FromWorker) {
    if (data.kind === 'ready') {
      this.delegate = data.delegate;
      this.nextAt = 0;
      this.isBusy = false;
      this.set('on');
    } else if (data.kind === 'failed') this.fail(data.reason);
    else {
      this.isBusy = false;
      this.hasAnswered = true;
      this.cost = this.cost ? this.cost * 0.9 + data.ms * 0.1 : data.ms;
      this.onSample(data.sample);
    }
  }

  /** Looks at the next picture when it is time. Call it in each frame while looks are needed; without calls, the model rests. */
  tick() {
    const now = this.needs.now();
    if (this.state !== 'on') return;
    if (this.isBusy) {
      if (now - this.askedAt > (this.hasAnswered ? SILENT.later : SILENT.first)) this.fail('The model gave no answer in time.');
      return;
    }
    const { video } = this;
    if (now < this.nextAt || !video || video.readyState < 2) return;
    this.isBusy = true;
    this.askedAt = now;
    this.nextAt = now + Math.max(1 / RATE, this.cost / 1000 / SHARE);
    const { run } = this;
    this.needs.picture(video).then((picture) => {
      if (run !== this.run || !this.worker) return picture.close();
      this.send({ kind: 'picture', picture, at: now }, [picture]);
    }).catch(() => {
      if (run === this.run) this.isBusy = false;
    });
  }

  /** The reason is for somebody who looks for the mistake. It has no picture and no angle in it. */
  private fail(reason: string) {
    console.warn('Head tracking stopped:', reason);
    this.end('failed');
  }

  /** Gives everything back. */
  stop() {
    this.end('off');
  }

  private end(state: CameraState) {
    this.run++;
    for (const track of this.stream?.getTracks() ?? []) {
      track.onended = null;
      track.stop();
    }
    this.stream = null;
    if (this.video) {
      this.video.pause();
      this.video.srcObject = null;
    }
    this.video = null;
    if (this.worker) {
      this.worker.onmessage = null;
      this.send({ kind: 'close' });
      this.worker.terminate();
    }
    this.worker = null;
    this.isBusy = this.hasAnswered = false;
    this.cost = 0;
    this.delegate = null;
    this.set(state);
  }
}
