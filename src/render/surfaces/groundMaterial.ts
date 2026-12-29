import * as THREE from 'three/webgpu';
import {
  attribute, cameraViewMatrix, color, dFdx, dFdy, float, mix, normalWorldGeometry, positionWorld, sin, smoothstep, texture, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import { LIVE } from '../conditions';
import type { LandMap } from '../town/LandMap';
import { surface as library } from './library';
import type { Surface } from './surface';

interface Options {
  tint?: string;
  /** How well water stays on it: 1 for the road, 0 for grass */
  puddles?: number;
  /** What lies on the lawn: blue water, red forest, green park */
  land?: LandMap['node'];
  /** The picture lies along the road: the geometry has `place`, metres to the right and along, and `across`, the direction to the right. */
  isAlong?: boolean;
}

/**
 * The part of the ground that one pixel sees, made longer by the way that the ground goes by in one picture. The road
 * becomes smooth with the speed, as for the eye or a camera; sharp stones would flicker.
 */
function moved(side: THREE.Node<'vec2'>, motion: THREE.Node<'vec2'> = LIVE.motion) {
  const share = side.dot(motion).div(side.length().mul(motion.length()).max(1e-9));
  return side.add(motion.mul(share));
}

/** A material for flat ground. The picture lies on the world, so neighbours always fit together. */
export function groundMaterial(surface: Surface, { tint = '#ffffff', puddles = 0, land, isAlong = false }: Options = {}) {
  const material = new THREE.MeshStandardNodeMaterial();
  // The map of the land goes with the driver.
  if (land) material.userData.hasOwnChanges = true;
  // Numbers that differ between the grounds are uniforms, so that all of them share one shader: each takes a while to prepare.
  const metres = uniform(surface.metres);
  const onEarth = positionWorld.xz;
  const place = isAlong ? attribute<'vec2'>('place', 'vec2') : onEarth;
  const across = attribute<'vec2'>('across', 'vec2');
  const ahead = vec2(across.y, across.x.negate());
  const motion = isAlong ? vec2(LIVE.motion.dot(across), LIVE.motion.dot(ahead)) : LIVE.motion;
  const blurred = (picture: THREE.Texture) => texture(picture, place.div(metres)).grad(moved(dFdx(place), motion).div(metres), moved(dFdy(place), motion).div(metres));
  const near = blurred(surface.color);
  // The same picture, very large, hides the repetition. Large stones would be seen as such, so they take the one of asphalt.
  const wide = isAlong ? texture(library('asphalt').color, onEarth.div(38.8)).g : texture(surface.color, place.div(uniform(surface.metres * 9.7))).g;
  const shape = blurred(surface.shape);

  // Blend a rotated field into lawns so the dry patches do not repeat in rows.
  const oblique = vec2(place.x.mul(0.8).add(place.y.mul(0.6)), place.y.mul(0.8).sub(place.x.mul(0.6)));
  const detail = land ? mix(near.rgb, texture(surface.color, oblique.div(13.71)).rgb, 0.48) : near.rgb;
  const base = detail.mul(uniform(new THREE.Color(tint))).mul(wide.mul(0.9).add(float(0.72)));

  const flat = smoothstep(0.9, 1, normalWorldGeometry.y);
  // Low places fill with water when it rains: about a fifth of the road. The level is 1 at the usual brightness of the picture.
  const level = wide.div(uniform(isAlong ? library('asphalt').mean : surface.mean));
  const water = float(1).sub(smoothstep(0.84, 0.95, level)).mul(smoothstep(0.4, 1, LIVE.wet)).mul(uniform(puddles)).mul(flat);
  const river = land ? smoothstep(0.35, 0.65, land.b.sub(land.r)).mul(flat) : float(0);
  const woods = land ? smoothstep(0.3, 0.7, land.r.sub(land.b)) : float(0);
  const slabs = library('paving');
  const paved = land ? smoothstep(0.42, 0.58, land.r.min(land.b)) : float(0);
  const damp = LIVE.wet.mul(uniform(puddles ? 1 : 0.5));
  const soil = mix(base, base.mul(vec3(0.74, 0.62, 0.52)), woods);
  const ground = land ? mix(soil, texture(slabs.color, place.div(slabs.metres)).rgb.mul(texture(slabs.color, place.div(slabs.metres * 9.7)).g.mul(0.9).add(0.72)), paved) : soil;
  // Wet asphalt becomes nearly black; concrete stays much brighter, so that one can always see the edge of the road.
  const dry = ground.mul(mix(float(1), uniform(puddles === 1 ? 0.48 : 0.74), damp)).mul(mix(float(1), float(0.7), water));
  // Snow: closed on lawns and pavements, thinner and dirty on the road, where the darker wheel tracks of ground.ts lie on it.
  const isRoad = puddles >= 0.8;
  const cover = smoothstep(uniform(isRoad ? 0.25 : 0.05), uniform(isRoad ? 0.75 : 0.4), LIVE.snow.add(level.sub(1).mul(0.5))).mul(uniform(isRoad ? 0.72 : 0.94));
  const snow = cover.mul(smoothstep(0, 0.1, LIVE.snow)).mul(flat).mul(river.oneMinus());
  const white = uniform(new THREE.Color(isRoad ? '#c9cbcd' : '#e9edf1'));
  material.colorNode = vec4(mix(mix(dry, color('#27464a'), river), white, snow), 1);
  material.roughnessNode = mix(mix(mix(mix(shape.a, shape.a.mul(0.68).max(0.45), damp), shape.a.mul(0.16).add(0.09), water), float(0.22), river), float(0.9), snow);
  // The sky near the horizon would make the river white.
  if (land) material.aoNode = mix(float(1), float(0.5), river);
  material.metalnessNode = float(0);

  const bumps = shape.rgb.mul(2).sub(1);
  const strength = flat.mul(float(1).sub(paved.mul(0.85))).mul(float(1).sub(water.mul(0.95))).mul(float(1).sub(river.mul(0.9)));
  // Small waves that run across the river
  const wave = (x: number, z: number, speed: number) => sin(positionWorld.x.mul(x).add(positionWorld.z.mul(z)).add(LIVE.time.mul(speed)));
  const waves = land ? vec2(wave(1.1, 0.5, 1.3).add(wave(-2.7, 1.9, 2.1).mul(0.7)), wave(0.4, 1.3, 1.1).add(wave(2.2, 2.9, -1.9).mul(0.7))).mul(river).mul(0.075) : vec2(0, 0);
  const slope = isAlong ? across.mul(bumps.x).add(ahead.mul(bumps.y)) : bumps.xy;
  const up = vec3(slope.x.mul(strength).add(waves.x), bumps.z, slope.y.mul(strength).add(waves.y)).normalize();
  const world = mix(normalWorldGeometry, up, flat).normalize();
  material.normalNode = cameraViewMatrix.mul(vec4(world, 0)).xyz.normalize();
  return material;
}
