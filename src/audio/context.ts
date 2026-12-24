let ctx: AudioContext | null = null;

export const audioContext = () => ctx;

/** Browsers allow sound only after a click, so the menu buttons call this. */
export function startSound() {
  ctx ??= new AudioContext();
  void ctx.resume();
}
