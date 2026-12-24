import * as THREE from 'three';
import type { CarState } from '../core/car';
import { buildCar, type CarLights } from './car';
import { buildTown } from './town';
import { ViewCamera } from './ViewCamera';

/** Draws the town and the car. The app does not need to know three.js. */
export class View {
  readonly camera = new ViewCamera();
  private readonly renderer: THREE.WebGLRenderer;
  private readonly town = buildTown();
  private readonly car = buildCar();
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

  drawMenu(seconds: number, car: CarState) {
    this.camera.circleTown(seconds);
    this.draw(seconds, car, false, { braking: false, signal: 0, blink: false });
  }

  drawDrive(dt: number, time: number, car: CarState, look: number, lights: CarLights) {
    this.camera.follow(dt, car, look);
    this.draw(time, car, this.camera.inside, lights);
  }

  private draw(time: number, car: CarState, inside: boolean, lights: CarLights) {
    const { camera } = this.camera;
    this.car.update(car, inside, lights);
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
