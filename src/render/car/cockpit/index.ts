import * as THREE from 'three/webgpu';
import { buildWindscreen } from '../windscreen';
import { buildDashboard, CLUSTER_AT, NAVIGATION_AT } from './Dashboard';
import type { DashInfo } from './info';
import { buildIgnition } from './Ignition';
import { InstrumentCluster } from './InstrumentCluster';
import { Parts } from './InteriorMaterials';
import { NavigationScreen } from './NavigationScreen';
import { ReverseScreen } from './ReverseScreen';
import { buildSteeringWheel } from './SteeringWheel';

export type { DashInfo };

/** Steering wheel turns for one turn of the front wheels */
// About 2.5 steering-wheel turns from lock to lock.
const WHEEL_RATIO = 13;
/** The middle of the steering wheel */
const HUB = new THREE.Vector3(-0.37, 0.891, -0.312);

/** The levers behind the steering wheel */
function buildStalk(side: number) {
  const line = new THREE.CatmullRomCurve3([[0.03, 0], [0.1, 0.012], [0.16, 0.022]].map(([x, y]) => new THREE.Vector3(side * x, y, 0)));
  const end = new THREE.CylinderGeometry(0.0085, 0.0085, 0.022, 14).rotateZ(Math.PI / 2).translate(side * 0.168, 0.0235, 0);
  const stalk = new Parts().add('rubber', '#121416', new THREE.TubeGeometry(line, 10, 0.0068, 10)).add('chrome', '#9aa0a5', end).build();
  stalk.position.z = -0.055;
  return stalk;
}

/** What the driver sees from the seat. */
/** `rearPicture` is what the rear camera sees. */
export function buildCockpit(rearPicture?: THREE.Texture) {
  const group = new THREE.Group();
  const dashboard = buildDashboard();
  const ignition = buildIgnition();
  const cluster = new InstrumentCluster();
  cluster.group.position.set(CLUSTER_AT.x, CLUSTER_AT.y, CLUSTER_AT.z);
  cluster.group.rotation.x = CLUSTER_AT.tilt;
  const navigation = new NavigationScreen();
  navigation.mesh.position.set(NAVIGATION_AT.x, NAVIGATION_AT.y, NAVIGATION_AT.z);
  // First turned to the driver, then tilted, as the frame around it
  navigation.mesh.rotation.set(NAVIGATION_AT.tilt, NAVIGATION_AT.turn, 0, 'YXZ');

  const reverse = rearPicture && new ReverseScreen(rearPicture);
  if (reverse) {
    reverse.group.position.copy(navigation.mesh.position);
    reverse.group.rotation.copy(navigation.mesh.rotation);
    group.add(reverse.group);
  }

  const column = new THREE.Group();
  column.position.copy(HUB);
  column.rotation.x = -0.34;
  const wheel = buildSteeringWheel();
  const [signalStalk, wiperStalk] = [buildStalk(-1), buildStalk(1)];
  const cover = new Parts().add('plastic', '#17191b', new THREE.CylinderGeometry(0.045, 0.058, 0.2, 28).rotateX(Math.PI / 2).translate(0, -0.01, -0.125)).build();
  column.add(wheel, signalStalk, wiperStalk, cover);

  const windscreen = buildWindscreen();
  group.add(ignition.group, dashboard.group, cluster.group, navigation.mesh, column, windscreen.group);

  return {
    group, wheel,
    update(info: DashInfo, steer: number, dt: number) {
      wheel.rotation.z = -steer * WHEEL_RATIO;
      signalStalk.rotation.z += (info.signal * 0.16 - signalStalk.rotation.z) * Math.min(1, dt * 14);
      wiperStalk.rotation.z = info.wipers ? -0.14 : 0;
      ignition.update(info.entry);
      dashboard.showHandbrake(info.handbrake && (!info.entry || info.entry.power > 0));
      windscreen.update(info.weather === 'rain', info.wipers, info.glass);
      // The displays update independently of the wheel and stalks.
      cluster.update(dt, info);
      // The map waits behind the picture of the camera and is there again at once.
      if (!info.rear) navigation.update(dt, info);
      reverse?.update(dt, info.rear);
    },
  };
}
