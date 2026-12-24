import * as THREE from 'three';
import type { CarState } from '../core/car';
import type { Pedestrian } from '../core/pedestrians';
import type { TrafficCar } from '../core/traffic';
import { buildCar, type CarLights } from './car';
import { buildPedestrians } from './pedestrians';
import { buildTown } from './town';
import { buildTraffic } from './traffic';
import { ViewCamera } from './ViewCamera';

/** Everybody besides the player. */
export interface Others {
  cars: readonly TrafficCar[];
  people: readonly Pedestrian[];
}

/** Draws the town and the car. The app does not need to know three.js. */
export class View {
  readonly camera = new ViewCamera();
  private readonly renderer: THREE.WebGLRenderer;
  private readonly town = buildTown();
  private readonly car = buildCar();
  private readonly showTraffic = buildTraffic(this.town.scene);
  private readonly showPeople = buildPedestrians(this.town.scene);
  private frame = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.town.scene.add(this.car.group);
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  /** Calls back before each picture, with the time in seconds. */
  onFrame(callback: (seconds: number) => void) {
    this.renderer.setAnimationLoop((ms) => callback(ms / 1000));
  }

  /** The town from above, without the car of the player. */
  drawMenu(seconds: number, others: Others) {
    this.camera.circleTown(seconds);
    this.car.group.visible = false;
    this.draw(seconds, others, false);
  }

  drawDrive(dt: number, time: number, car: CarState, look: number, lights: CarLights, others: Others) {
    this.camera.follow(dt, car, look);
    this.car.group.visible = true;
    this.car.update(car, this.camera.inside, lights);
    this.draw(time, others, this.camera.inside);
  }

  private draw(time: number, others: Others, inside: boolean) {
    const { camera } = this.camera;
    this.showTraffic(others.cars, time);
    this.showPeople(others.people);
    this.town.update(time, camera.position.x, camera.position.z);
    // Every second picture is enough for the mirror.
    if (inside && this.frame++ % 2 === 0) this.car.renderMirror(this.renderer, this.town.scene);
    this.renderer.render(this.town.scene, camera);
  }

  private resize() {
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.camera.resize(innerWidth, innerHeight);
  }
}
