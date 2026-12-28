import type * as THREE from 'three/webgpu';
import { exp, float, positionView, smoothstep } from 'three/tsl';
import { LIVE } from '../conditions';

/** Houses are there up to 720 metres. Between these distances everything fades into the horizon, so that they do not end in an edge. */
export const EDGE = { from: 500, to: 700 };

const far = () => positionView.length();
/** Share of the haze in front of a point (0 to 1), as real air has it. `share` makes the air thinner. */
export const hazeShare = (share: THREE.Node<'float'> = float(1)) => exp(far().mul(LIVE.haze).mul(share).negate()).oneMinus();
/** 0 where the houses are complete, 1 where they may be missing */
export const edgeShare = () => smoothstep(EDGE.from, EDGE.to, far());
