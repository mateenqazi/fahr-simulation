import type * as THREE from 'three/webgpu';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export type LoadModel = (path: string) => Promise<GLTF>;

/** Reads the packed model files in public/models. */
export function modelLoader(renderer: THREE.WebGPURenderer): LoadModel {
  const base = import.meta.env.BASE_URL;
  const pictures = new KTX2Loader().setTranscoderPath(base + 'basis/').detectSupport(renderer as never);
  const loader = new GLTFLoader().setKTX2Loader(pictures).setMeshoptDecoder(MeshoptDecoder);
  return (path) => loader.loadAsync(`${base}models/${path}`);
}
