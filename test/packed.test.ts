import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadPacked, unpack } from '../src/packed';

afterEach(() => void vi.unstubAllGlobals());
const bufferOf = (bytes: Uint8Array) => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
const model = new Uint8Array(readFileSync('public/models/cars/van-2.glb'));
const answer = (bytes: Uint8Array | null) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: !!bytes, arrayBuffer: async () => bufferOf(bytes!) })));

describe('packed files', () => {
  it('come back byte for byte, in new and in old browsers', async () => {
    const packed = bufferOf(new Uint8Array(gzipSync(model)));
    expect(new Uint8Array(await unpack(packed))).toEqual(model);
    vi.stubGlobal('DecompressionStream', undefined);
    expect(new Uint8Array(await unpack(packed))).toEqual(model);
  });

  it('may also arrive unpacked, because some servers do that by themselves', async () => {
    answer(model);
    expect(new Uint8Array(await loadPacked('van.glb'))).toEqual(model);
    answer(new Uint8Array(gzipSync(model)));
    expect(new Uint8Array(await loadPacked('van.glb'))).toEqual(model);
    answer(new Uint8Array(0));
    expect((await loadPacked('empty')).byteLength).toBe(0);
  });

  it('tell when they are missing', async () => {
    answer(null);
    await expect(loadPacked('nothing.json')).rejects.toThrow('nothing.json');
  });
});
