import { audioContext } from './context';
import { outputOf } from './output';

let clip: AudioBuffer | undefined;
let loading = false;
let source: AudioBufferSourceNode | undefined;
let origin = 0;

export function prepareEntrySound() {
  const ctx = audioContext();
  if (!ctx || clip || loading) return;
  loading = true;
  void fetch(import.meta.env.BASE_URL + 'audio/entry.flac')
    .then(response => response.arrayBuffer())
    .then(bytes => ctx.decodeAudioData(bytes))
    .then(buffer => { clip = buffer; })
    .catch(() => { /* Keep the engine available if the clip cannot load. */ })
    .finally(() => { loading = false; });
}

export function stopEntrySound() {
  source?.stop();
  source?.disconnect();
  source = undefined;
}

/** Start at the current film frame after decoding, resuming, or a long rendering stall. */
export function entrySound(time: number) {
  const ctx = audioContext();
  if (!ctx || !clip || time >= clip.duration) return;
  if (source && Math.abs(ctx.currentTime - origin - time) < 0.12) return;
  stopEntrySound();
  source = ctx.createBufferSource();
  source.buffer = clip;
  source.connect(outputOf(ctx));
  origin = ctx.currentTime - time;
  source.start(0, time);
}
