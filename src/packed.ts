/**
 * Loads a file of the map or a 3D model. On the finished website they are packed with gzip (vite.config.mjs) and come back
 * byte for byte; while developing, the files are as they are. Some servers unpack by themselves, so the first bytes decide.
 */
export async function loadPacked(url: string): Promise<ArrayBuffer> {
  const isPacked = !!import.meta.env.VITE_PACKED;
  const answer = await fetch(isPacked ? `${url}.gz` : url);
  if (!answer.ok) throw new Error(`The file ${url} is missing`);
  const bytes = await answer.arrayBuffer();
  const [first, second] = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  return first === 0x1f && second === 0x8b ? unpack(bytes) : bytes;
}

export async function unpack(bytes: ArrayBuffer): Promise<ArrayBuffer> {
  if (typeof DecompressionStream !== 'undefined') return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  // Browsers from before 2023
  const { gunzipSync } = await import('three/addons/libs/fflate.module.js');
  return gunzipSync(new Uint8Array(bytes)).buffer as ArrayBuffer;
}
