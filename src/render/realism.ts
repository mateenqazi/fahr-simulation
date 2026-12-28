import * as THREE from 'three/webgpu';
import {
  add, diffuseColor, packNormalToRGB, unpackRGBToNormal, float, luminance, metalness, mrt, normalView, output, pass, pow, roughness, mix, sample, smoothstep, uniform, vec4,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { denoise } from 'three/addons/tsl/display/DenoiseNode.js';
import { ssgi } from 'three/addons/tsl/display/SSGINode.js';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { LIVE } from './conditions';

/** Metres in which one surface lights or darkens another one: from the gap under a car to the width of a street */
const REACH = 9;
/** How much corners are darkened, in the shade and in the sun */
const SHADE = { dim: 0.72, sunny: 0.35 };
/** Metres from the eye of the driver to the end of the cabin */
const CABIN = { from: 1.3, to: 2 };
/** From this roughness on, a surface shows no picture of what is in front of it. Dry asphalt has about 0.9, a puddle 0.2. */
const DULL = 0.42;
/** What a surface that is no metal reflects when one looks straight at it, as for water and glass */
const HEAD_ON = 0.03;

/**
 * Light that goes from wall to wall, dark corners, and reflections in wet roads. All of it is calculated from the picture
 * itself: what is outside of it, or hidden, neither lights nor shows in a puddle. It needs WebGPU and a fast graphics card.
 */
export class Realism {
  readonly pipeline: THREE.RenderPipeline;
  private readonly picture: ReturnType<typeof pass>;
  private readonly bounced: ReturnType<typeof ssgi>;
  private readonly mirrored: ReturnType<typeof ssr>;

  constructor(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    // The windscreen covers the whole view: the data below it has to stay as it is.
    const isSolid = uniform(1).onObjectUpdate(({ material }) => (material?.transparent ? 0 : 1));
    const keep = new THREE.BlendMode(THREE.CustomBlending);
    keep.blendSrc = THREE.SrcAlphaFactor;
    keep.blendDst = THREE.OneMinusSrcAlphaFactor;
    keep.blendSrcAlpha = THREE.OneFactor;
    keep.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
    const targets = mrt({
      output,
      normal: vec4(packNormalToRGB(normalView), isSolid),
      paint: vec4(diffuseColor.rgb, isSolid),
      finish: vec4(metalness, roughness, 0, isSolid),
    });
    for (const name of ['normal', 'paint', 'finish']) targets.setBlendMode(name, keep);
    this.picture = pass(scene, camera);
    this.picture.setMRT(targets);
    for (const name of ['normal', 'paint', 'finish']) this.picture.getTexture(name).type = THREE.UnsignedByteType;

    const color = this.picture.getTextureNode('output');
    const depth = this.picture.getTextureNode('depth');
    const paint = this.picture.getTextureNode('paint');
    const finish = this.picture.getTextureNode('finish');
    const packed = this.picture.getTextureNode('normal');
    const normal = sample((at) => unpackRGBToNormal(packed.sample(at)));

    this.bounced = ssgi(color, depth, normal, camera);
    this.bounced.sliceCount.value = 1;
    this.bounced.stepCount.value = 5;
    this.bounced.radius.value = REACH;
    this.bounced.giIntensity.value = 9;
    this.bounced.thickness.value = 0.6;
    // Its pattern would change with each picture, and nothing here takes the mean of several pictures.
    this.bounced.useTemporalFiltering = false;
    const soft = denoise(vec4(this.bounced.getGINode().rgb, this.bounced.getAONode().r), { depth, normal, camera, alpha: true });
    // In the dark cabin, both would only show as single bright pixels.
    const outside = smoothstep(CABIN.from, CABIN.to, this.picture.getViewZNode().negate());
    // Dark corners lose light from the sky, but sunlight still reaches them: bright places are darkened less.
    const sunny = smoothstep(0.35, 1.1, luminance(color.rgb));
    const shade = mix(float(1), soft.a, mix(float(SHADE.dim), float(SHADE.sunny), sunny));
    const lit = vec4(add(color.rgb.mul(shade), paint.rgb.mul(soft.rgb).mul(outside)), 1);

    this.mirrored = ssr(color, depth, normal, { metalnessNode: finish.r, roughnessNode: finish.g, reflectNonMetals: true, camera });
    this.mirrored.maxDistance.value = 25;
    this.mirrored.thickness.value = 0.35;
    this.mirrored.quality.value = 0.2;
    // The flatter one looks at it, the more a wet road reflects.
    const flat = float(1).sub(normal.z.clamp(0, 1));
    const share = pow(flat, 5).mul(1 - HEAD_ON).add(HEAD_ON).max(finish.r);
    const gloss = smoothstep(DULL, 0.08, finish.g);
    const seen = this.mirrored as unknown as THREE.Node<'vec4'>;
    // `seen.rgb` has been multiplied by its alpha already.
    const mirror = share.mul(gloss).mul(outside).clamp(0, 1);
    const shown = lit.rgb.mul(float(1).sub(mirror.mul(seen.a))).add(seen.rgb.mul(mirror));
    const glow = bloom(color, 0.12, 0.35, 1.25);
    this.pipeline = new THREE.RenderPipeline(renderer, vec4(shown.add(glow.rgb.mul(LIVE.lamps)), 1));
  }

  prepare(renderer: THREE.WebGPURenderer) {
    return this.picture.compileAsync(renderer);
  }

  /** Soft light and puddles need fewer pixels than the picture. */
  set scale(share: number) {
    this.bounced.resolutionScale = share;
    this.mirrored.resolutionScale = share;
  }

  render() {
    this.pipeline.render();
  }
}
