import * as THREE from 'three/webgpu';
import { buildWindscreen } from '../windscreen';
import { buildDashboard, CLUSTER_AT, NAVIGATION_AT } from './Dashboard';
import type { DashInfo } from './info';
import { InstrumentCluster } from './InstrumentCluster';
import { Parts } from './InteriorMaterials';
import { NavigationScreen } from './NavigationScreen';
import { buildSteeringWheel } from './SteeringWheel';

export type { DashInfo };

/** Steering wheel turns for one turn of the front wheels */
const WHEEL_RATIO = 7;
/** The middle of the steering wheel */
export const HUB = new THREE.Vector3(-0.37, 0.9, -0.29);

/** The levers behind the steering wheel */
function buildStalk(side: number) {
  const line = new THREE.CatmullRomCurve3([[0.03, 0], [0.1, 0.012], [0.16, 0.022]].map(([x, y]) => new THREE.Vector3(side * x, y, 0)));
  const end = new THREE.CylinderGeometry(0.0085, 0.0085, 0.022, 14).rotateZ(Math.PI / 2).translate(side * 0.168, 0.0235, 0);
  const stalk = new Parts().add('rubber', '#121416', new THREE.TubeGeometry(line, 10, 0.0068, 10)).add('chrome', '#9aa0a5', end).build();
  stalk.position.z = -0.055;
  return stalk;
}

/** What the driver sees from the seat. */
export function buildCockpit() {
  const group = new THREE.Group();
  const dashboard = buildDashboard();
  const cluster = new InstrumentCluster();
  cluster.group.position.set(CLUSTER_AT.x, CLUSTER_AT.y, CLUSTER_AT.z);
  cluster.group.rotation.x = CLUSTER_AT.tilt;
  const navigation = new NavigationScreen();
  navigation.mesh.position.set(NAVIGATION_AT.x, NAVIGATION_AT.y, NAVIGATION_AT.z);
  // First turned to the driver, then tilted, as the frame around it
  navigation.mesh.rotation.set(NAVIGATION_AT.tilt, NAVIGATION_AT.turn, 0, 'YXZ');

  const column = new THREE.Group();
  column.position.copy(HUB);
  column.rotation.x = -0.42;
  const wheel = buildSteeringWheel();
  const [signalStalk, wiperStalk] = [buildStalk(-1), buildStalk(1)];
  const cover = new Parts().add('plastic', '#17191b', new THREE.CylinderGeometry(0.045, 0.058, 0.2, 28).rotateX(Math.PI / 2).translate(0, -0.01, -0.125)).build();
  column.add(wheel, signalStalk, wiperStalk, cover);

  const windscreen = buildWindscreen();
  group.add(dashboard.group, cluster.group, navigation.mesh, column, windscreen.group);

  return {
    group,
    update(info: DashInfo, steer: number, dt: number) {
      wheel.rotation.z = -steer * WHEEL_RATIO;
      signalStalk.rotation.z += (info.signal * 0.16 - signalStalk.rotation.z) * Math.min(1, dt * 14);
      wiperStalk.rotation.z = info.wipers ? -0.14 : 0;
      dashboard.showHandbrake(info.handbrake);
      windscreen.update(info.weather === 'rain', info.wipers);
      // The needles move in every picture; texts and map decide themselves when they have something new.
      cluster.update(dt, info);
      navigation.update(dt, info);
    },
  };
}
