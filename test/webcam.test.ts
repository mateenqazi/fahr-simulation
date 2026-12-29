import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { CAMERA_WORDS, Webcam, type CameraNeeds, type CameraState } from '../src/app/webcam/Webcam';
import { sampleOf, type FaceResult } from '../src/app/webcam/face';
import { guard, isOwnFile } from '../src/app/webcam/guard';
import type { FromWorker, ToWorker } from '../src/app/webcam/worker';
import { quiet } from '../tools/quietVision.mjs';

// No test here opens a camera: the browser is played by the code below.
function pretend({ error, isSecure = true, media = true }: { error?: string; isSecure?: boolean; media?: boolean } = {}) {
  const tracks: { stop: ReturnType<typeof vi.fn>; onended: (() => void) | null }[] = [];
  const workers: { sent: ToWorker[]; terminate: ReturnType<typeof vi.fn>; onmessage: ((e: MessageEvent<FromWorker>) => void) | null; onerror: unknown; postMessage(m: ToWorker): void }[] = [];
  const asked: MediaStreamConstraints[] = [];
  const pictures = { open: 0, made: 0 };
  const clock = { now: 10 };
  let answer: (() => void) | null = null;
  const wait = { isOn: false };
  const needs: CameraNeeds = {
    media: media ? {
      async getUserMedia(wanted) {
        asked.push(wanted!);
        if (wait.isOn) await new Promise<void>((go) => (answer = go));
        if (error) throw Object.assign(new Error(error), { name: error });
        const track = { stop: vi.fn(), onended: null };
        tracks.push(track);
        return { getTracks: () => [track] } as unknown as MediaStream;
      },
    } : undefined,
    isSecure,
    worker() {
      const worker = { sent: [] as ToWorker[], terminate: vi.fn(), onmessage: null, onerror: null as unknown, postMessage: (m: ToWorker) => void worker.sent.push(m) };
      workers.push(worker);
      return worker;
    },
    video: () => ({ readyState: 4, play: async () => {}, pause: vi.fn(), srcObject: null }) as unknown as HTMLVideoElement,
    async picture() {
      pictures.open++;
      pictures.made++;
      return { close: () => void pictures.open-- } as unknown as ImageBitmap;
    },
    now: () => clock.now, base: () => 'https://example.org/fahr-simulation/',
  };
  const camera = new Webcam(needs);
  const states: CameraState[] = [];
  camera.onState = (s) => states.push(s);
  const say = (data: FromWorker) => workers.at(-1)!.onmessage?.({ data } as MessageEvent<FromWorker>);
  return { camera, states, tracks, workers, asked, pictures, clock, say, wait, answer: () => answer?.() };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('the camera of the player', () => {
  it('is asked for only after a click, for video alone', async () => {
    const { camera, asked, states, say, workers } = pretend();
    camera.tick();
    await settle();
    expect(asked).toEqual([]);
    await camera.start();
    expect(asked).toHaveLength(1);
    expect(asked[0].audio).toBe(false);
    expect(workers[0].sent[0]).toEqual({ kind: 'load', base: 'https://example.org/fahr-simulation/', useGpu: true });
    say({ kind: 'ready', delegate: 'CPU' });
    expect(states).toEqual(['asking', 'starting', 'on']);
    expect(camera.delegate).toBe('CPU');
  });

  it('has an answer and a way to go on for every refusal', async () => {
    for (const [error, state] of [['NotAllowedError', 'denied'], ['NotFoundError', 'noDevice'], ['NotReadableError', 'busy'], ['TypeError', 'failed']] as const) {
      const { camera, workers } = pretend({ error });
      await camera.start();
      expect(camera.state).toBe(state);
      expect(workers).toEqual([]);
      expect(CAMERA_WORDS[state]).toMatch(/keys/i);
    }
    for (const without of [{ isSecure: false }, { media: false }]) {
      const { camera, asked } = pretend(without);
      await camera.start();
      expect(camera.state).toBe('unsupported');
      expect(asked).toEqual([]);
    }
  });

  it('gives back the camera and the model when it is switched off, unplugged or broken', async () => {
    for (const [end, state] of [['stop', 'off'], ['unplug', 'lost'], ['crash', 'failed']] as const) {
      const { camera, tracks, workers, say } = pretend();
      await camera.start();
      say({ kind: 'ready', delegate: 'GPU' });
      const before = tracks[0].onended;
      if (end === 'stop') camera.stop();
      if (end === 'unplug') before!();
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      if (end === 'crash') say({ kind: 'failed', reason: 'device lost' });
      expect(camera.state).toBe(state);
      expect(tracks[0].stop).toHaveBeenCalled();
      expect(workers[0].terminate).toHaveBeenCalled();
      expect(workers[0].sent.at(-1)).toEqual({ kind: 'close' });
      expect(camera.stream).toBeNull();
      // It can be tried again.
      await camera.start();
      expect(tracks).toHaveLength(2);
    }
  });

  it('gives a camera back that is allowed only after somebody has changed their mind', async () => {
    const { camera, tracks, wait, answer, workers } = pretend();
    wait.isOn = true;
    const started = camera.start();
    camera.stop();
    answer();
    await started;
    expect(tracks[0].stop).toHaveBeenCalled();
    expect(workers).toEqual([]);
    expect(camera.state).toBe('off');
  });

  it('looks at one picture after the other, rests on slow computers, and keeps none', async () => {
    const { camera, pictures, clock, say, workers } = pretend();
    await camera.start();
    say({ kind: 'ready', delegate: 'CPU' });
    const seen: number[] = [];
    camera.onSample = (s) => seen.push(s.at);
    const second = async (ms: number) => {
      const from = pictures.made;
      for (let k = 0; k < 60; k++) {
        clock.now += 1 / 60;
        camera.tick();
        await Promise.resolve();
        await Promise.resolve();
        const last = workers[0].sent.at(-1)!;
        if (last.kind === 'picture' && last.at > (seen.at(-1) ?? 0)) {
          // The worker closes what it gets.
          last.picture.close();
          say({ kind: 'sample', ms, sample: { at: last.at, faces: 1, yaw: 0, pitch: 0, confidence: 1 } });
        }
      }
      return pictures.made - from;
    };
    expect(await second(5)).toBeLessThanOrEqual(16);
    for (let k = 0; k < 8; k++) await second(120);
    expect(await second(120)).toBeLessThanOrEqual(6);
    expect(pictures.open).toBe(0);
    // Without a call in each frame, as in a pause, nothing is looked at.
    const { made } = pictures;
    clock.now += 5;
    await settle();
    expect(pictures.made).toBe(made);
  });

  it('notices a model that does not answer any more', async () => {
    const { camera, clock, say } = pretend();
    await camera.start();
    say({ kind: 'ready', delegate: 'GPU' });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    camera.tick();
    await settle();
    // The first picture may take long.
    clock.now += 15;
    camera.tick();
    expect(camera.state).toBe('on');
    say({ kind: 'sample', ms: 900, sample: { at: 1, faces: 1, yaw: 0, pitch: 0, confidence: 1 } });
    clock.now += 5;
    camera.tick();
    await settle();
    clock.now += 7;
    camera.tick();
    expect(camera.state).toBe('failed');
  });
});

describe('what a picture becomes', () => {
  const face = (more: { size?: number; x?: number; yaw?: number; count?: number } = {}): FaceResult => {
    const { size = 0.4, x = 0.5, yaw = 0, count = 1 } = more;
    const points = Array.from({ length: 40 }, (_, k) => ({ x: x + ((k % 8) / 7 - 0.5) * size * 0.7, y: 0.5 + (Math.floor(k / 8) / 4 - 0.5) * size }));
    const a = (-yaw * Math.PI) / 180;
    const data = [1, 0, 0, 0, 0, 1, 0, 0, Math.sin(a), 0, Math.cos(a), 0, 0, 0, -40, 1];
    return { faceLandmarks: Array(count).fill(points), facialTransformationMatrixes: Array(count).fill({ data }) };
  };
  it('is only an angle and how sure it is', () => {
    const sample = sampleOf(face({ yaw: 20 }), 3, 0.5);
    expect(Object.keys(sample).sort()).toEqual(['at', 'confidence', 'faces', 'pitch', 'yaw']);
    expect(sample.yaw).toBeCloseTo(20);
    expect(sample.confidence).toBe(1);
  });
  it('is less sure in the dark, at the edge, far away and turned far', () => {
    const sure = (more: Parameters<typeof face>[0], light = 0.5) => sampleOf(face(more), 1, light).confidence;
    expect(sure({}, 0.05)).toBeLessThan(0.3);
    expect(sure({ x: 0.95 })).toBeLessThan(0.3);
    expect(sure({ size: 0.1 })).toBeLessThan(0.3);
    expect(sure({ yaw: 65 })).toBeLessThan(0.5);
    expect(sampleOf(face({ count: 2 }), 1)).toMatchObject({ faces: 2, confidence: 0 });
    expect(sampleOf(face({ count: 0 }), 1)).toMatchObject({ faces: 0, confidence: 0 });
  });
});

describe('nothing leaves the computer', () => {
  const base = 'https://example.org/fahr-simulation/assets/worker.js';
  it('the worker may load its own files and nothing else', async () => {
    const own = vi.fn(async () => new Response('x'));
    const scope = { fetch: own as unknown as typeof fetch, XMLHttpRequest: class {}, WebSocket: class {}, location: { href: base }, navigator: { sendBeacon: () => true } };
    const refused = guard(scope);
    await scope.fetch('https://example.org/fahr-simulation/models/face/face_landmarker.task');
    await scope.fetch(new URL('https://example.org/fahr-simulation/vision/vision_wasm_module_internal.wasm'));
    expect(own).toHaveBeenCalledTimes(2);
    for (const [url, init] of [['https://odml.pa.googleapis.com/v1/log', { method: 'POST', body: 'x' }], ['https://example.org/other', undefined], ['https://example.org/fahr-simulation/models/face/face_landmarker.task', { method: 'POST' }], ['//evil.example/vision/a.js', undefined]] as const)
      await expect(scope.fetch(url, init)).rejects.toThrow('only its own files');
    expect(own).toHaveBeenCalledTimes(2);
    expect(refused).toHaveLength(4);
    expect(scope.XMLHttpRequest).toBeUndefined();
    expect(scope.WebSocket).toBeUndefined();
    expect(scope.navigator.sendBeacon()).toBe(false);
    expect(isOwnFile('data:text/plain,x', base)).toBe(false);
  });

  it('the statistics are taken out of the library, or the build stops', () => {
    const code = readFileSync('node_modules/@mediapipe/tasks-vision/vision_bundle.mjs', 'utf8');
    expect(code).toContain('odml.pa.googleapis.com');
    const clean = quiet(code);
    // `type.googleapis.com` is the name of a kind of data and no address.
    expect(clean.replaceAll('type.googleapis.com', '')).not.toMatch(/googleapis|gstatic/);
    expect(clean).not.toContain('setInterval(()=>{this.flush()}');
    expect(() => quiet(clean)).toThrow('has changed');
  });

  it('the version of the package and the model are the ones that were checked', () => {
    expect(JSON.parse(readFileSync('package.json', 'utf8')).dependencies['@mediapipe/tasks-vision']).toBe('1.5.0');
    expect(existsSync('public/models/face/face_landmarker.task')).toBe(true);
    expect(readFileSync('public/models/face/face_landmarker.task')).toHaveLength(3758596);
  });
});
