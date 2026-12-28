import * as THREE from 'three/webgpu';
import { pass, vec4 } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { buildEntryScene } from './EntryScene';
import type { Damage, Dent } from '../core/car/damage';
import type { CarState } from '../core/car';
import type { SignalAhead } from '../core/signalAhead';
import type { Walker } from '../core/pedestrians';
import { PRACTICE_TOWN, type Town } from '../core/town';
import type { TrafficCar } from '../core/traffic';
import type { Preparation } from '../core/vehicle/preparation';
import { buildPlayerCar, type CarLights, type DashInfo, type MirrorChoice } from './car';
import type { Conditions } from '../core/conditions';
import { LIVE } from './conditions';
import { seeNight } from './layers';
import { loadCars, type CarLevels } from './models/carModel';
import { Film, type FilmFrame } from './menu/Film';
import { modelLoader } from './models/load';
import { loadPeople, type PersonModel } from './models/personModel';
import { buildPedestrians } from './people';
import { MirrorSchedule, QualityControl, type QualityChoice } from './quality';
import { HazardView, type Scenery } from './hazards';
import { addRain } from './rain';
import { Realism } from './realism';
import { Suspension } from './Suspension';
import { Sky } from './sky';
import { addTown, type TownView } from './town';
import { SKYLINE_FAR } from './town/blocks/skyline';
import { addParkedCars } from './town/parkedCars';
import { usePhotoTone } from './tone';
import { buildTraffic } from './traffic';
import { ViewCamera, type Eyes } from './ViewCamera';

/** Seconds for which the eye sees the ground go by in one picture */
const EXPOSURE = 1 / 55;
/** Seconds after which a picture comes late */
const LATE = 1 / 45;

/** Metres around the middle of a shot from above in which there are shadows */
const FILM_SHADOWS = 105;

/** Everybody besides the player. */
export interface Others {
  damage?: Damage;
  playerDents?: readonly Dent[];
  cars: readonly TrafficCar[];
  people: readonly Walker[];
  /** Obstacles and the place of an exercise */
  scenery?: Scenery | null;
  /** The picture shows them this many seconds before their present place. */
  behind?: number;
}

/** What takes long before the first picture. The work waits for the answer, so that the page can show the step. */
export type PrepareStep = 'cars' | 'streets' | 'materials' | 'mirrors';
export type OnStep = (step: PrepareStep) => Promise<void> | void;

/** Draws the town and the car. The app does not need to know three.js. */
export class View {
  readonly camera = new ViewCamera();
  readonly quality = new QualityControl();
  private readonly scene = new THREE.Scene();
  private readonly sky = new Sky(this.scene);
  private readonly streets: TownView;
  get roadside() { return this.streets.roadside; }
  private readonly showParked: ReturnType<typeof addParkedCars>;
  private readonly hazards: HazardView;
  private readonly rain: ReturnType<typeof addRain>;
  private readonly entry: ReturnType<typeof buildEntryScene>;
  private readonly player: ReturnType<typeof buildPlayerCar>;
  private readonly showTraffic: ReturnType<typeof buildTraffic>;
  private readonly people: ReturnType<typeof buildPedestrians>;
  /** The same picture with and without glow around lamps */
  private readonly glowing: THREE.RenderPipeline;
  private readonly plain: THREE.RenderPipeline;
  private readonly picture: ReturnType<typeof pass>;
  /** The most realistic picture; null until it is wanted for the first time, and where the browser has no WebGPU */
  private realism: Realism | null = null;
  private hasRealism = false;
  private isPreparing = false;
  private isReady = false;
  private frame = 0;
  private readonly looks = new THREE.Vector3();
  /** Does the car of the player drive? */
  private isMoving = false;
  /** The picture before took too long. What can wait does so once, so that the drive stays smooth. */
  private isLate = false;
  private hasGlow = true;
  private refreshMirrors = true;
  private readonly mirrorSchedule = new MirrorSchedule();
  private last = 0;
  private readonly film: Film;
  private readonly springs = new Suspension();
  /** Is the last picture from the film? Then a drive first has to put its things away. */
  private isFilming = false;

  private constructor(private readonly renderer: THREE.WebGPURenderer, cars: CarLevels, people: PersonModel[], private readonly town: Town) {
    if (town.squares?.skyline?.length) this.camera.camera.far = SKYLINE_FAR;
    this.streets = addTown(this.scene, town);
    this.showParked = addParkedCars(this.scene, town, cars);
    this.hazards = new HazardView(this.scene, town, cars);
    this.rain = addRain(this.scene);
    this.player = buildPlayerCar(cars.hatchback);
    this.entry = buildEntryScene(cars.hatchback[0], people[0]);
    this.scene.add(this.entry.group);
    this.showTraffic = buildTraffic(this.scene, cars);
    this.people = buildPedestrians(this.scene, people);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    usePhotoTone(renderer);
    this.scene.add(this.player.group, this.player.mirrorView.group);
    this.picture = pass(this.scene, this.camera.camera);
    const color = this.picture.getTextureNode('output');
    // The soft edges of leaves and signs must not make the picture transparent.
    this.glowing = new THREE.RenderPipeline(renderer, vec4(color.add(bloom(color, 0.32, 0.5, 1.2)).rgb, 1));
    this.plain = new THREE.RenderPipeline(renderer, vec4(color.rgb, 1));
    this.film = new Film(town, matchMedia('(prefers-reduced-motion: reduce)').matches);
    addEventListener('resize', () => this.resize());
    this.applyQuality();
  }

  /** Uses WebGPU where the browser has it, otherwise WebGL 2. */
  static async create(canvas: HTMLCanvasElement, forceWebGL = false, town: Town = PRACTICE_TOWN, onStep: OnStep = () => {}) {
    await onStep('cars');
    // From 5 centimetres to 12 kilometres: only the reversed depth is exact enough, so that far walls and roofs do not flicker.
    const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, forceWebGL, reversedDepthBuffer: true });
    await renderer.init();
    const load = modelLoader(renderer);
    const [cars, people] = await Promise.all([loadCars(load), loadPeople(load)]);
    await onStep('streets');
    return new View(renderer, cars, people, town);
  }

  get backend() {
    return 'isWebGPUBackend' in this.renderer.backend ? 'WebGPU' : 'WebGL';
  }

  /**
   * Draws everything once behind the loading screen. The graphics card prepares each material
   * when it sees it first; without this, the start of a drive would freeze for seconds.
   */
  async prepare(car: CarState, info: DashInfo, others: Others, onStep: OnStep = () => {}) {
    this.isReady = true;
    const lights = { braking: false, signal: 0, blink: false, head: true };
    const rain = this.rain.visible;
    this.rain.visible = true;
    this.player.group.visible = true;
    this.player.update(car, true, lights, { ...info, weather: 'rain', wipers: true }, 0, this.camera.suspension);
    this.player.showAll();
    this.camera.follow(0, car, { look: 0, mirror: false });
    this.showTraffic(others.cars, 0, 0);
    this.people.update(others.people, 0, null);
    this.people.showAll();
    this.streets.update(0, car.x, car.z);
    this.streets.finish();
    this.showParked(car.x, car.z);
    this.sky.follow(this.camera.camera);
    await onStep('materials');

    const coolDown = this.showTraffic.warm();
    // Also what lies outside the view; many materials at the same time are much faster than one by one.
    const culled: THREE.Object3D[] = [];
    const lods: THREE.LOD[] = [];
    this.scene.traverse((o) => {
      if (o.frustumCulled) culled.push(o);
      o.frustumCulled = false;
      if (o instanceof THREE.LOD) {
        o.autoUpdate = false;
        o.levels.forEach((l) => (l.object.visible = true));
        lods.push(o);
      }
    });
    this.entry.group.visible = true;
    seeNight(this.camera.camera, true);
    await this.picture.compileAsync(this.renderer);
    // The setting may be saved from the last visit.
    if (this.quality.level.realism) await this.wantRealism();
    coolDown();
    this.entry.group.visible = false;
    // This picture shows a mirror: it must not be in sight while the mirrors are drawn.
    this.player.mirrorView.group.visible = false;
    await onStep('mirrors');
    await this.player.mirrors.prepare(this.renderer, this.scene);
    this.player.mirrorView.group.visible = true;
    this.plain.render();
    this.glowing.render();
    this.realism?.render();
    culled.forEach((o) => (o.frustumCulled = true));
    lods.forEach((o) => (o.autoUpdate = true));
    this.camera.inside = true;
    this.camera.reset();
    this.rain.visible = rain;
    const { device } = this.renderer.backend as { device?: { queue: { onSubmittedWorkDone(): Promise<unknown> } } };
    await device?.queue.onSubmittedWorkDone();
  }

  /** Seat and mirrors as the driver has set them; null when everything is right */
  setPreparation(preparation: Preparation | null) {
    this.camera.seat = preparation?.seat ?? 0;
    this.player.mirrors.turn(preparation?.mirrors ?? null);
    this.refreshMirrors = true;
  }

  /** Builds the streets around another start, so that the drive does not begin in an empty town. */
  async goTo(p: { x: number; z: number }) {
    await this.town.loadAround(p, 720);
    this.streets.update(0, p.x, p.z);
    this.streets.finish();
  }

  setConditions(conditions: Conditions) {
    this.sky.show(conditions);
    this.renderer.toneMappingExposure = this.sky.look.exposure;
    this.rain.visible = conditions.weather === 'rain';
  }

  setQuality(choice: QualityChoice) {
    this.quality.choice = choice;
    this.applyQuality();
  }

  setMirrorView(choice: MirrorChoice) {
    this.player.mirrorView.choice = choice;
  }

  /** Calls back before each picture, with the time in seconds. */
  onFrame(callback: (seconds: number) => void) {
    void this.renderer.setAnimationLoop((ms: number) => {
      const seconds = ms / 1000;
      if (this.quality.measure(seconds - this.last, this.isMoving)) this.applyQuality();
      this.isLate = seconds - this.last > LATE && !this.isLate;
      this.last = seconds;
      LIVE.time.value = seconds;
      callback(seconds);
    });
  }

  /** The film behind the menu: a car of the traffic is drawn as the car of the player, and the camera follows it. */
  /** `pointer` is where the mouse is, from -1 to 1. */
  drawMenu(dt: number, seconds: number, others: Others, pointer = { x: 0, y: 0 }) {
    const frame = this.film.update(dt, seconds, others.cars);
    const { x, z } = this.camera.camera.position;
    this.isFilming = true;
    this.entry.group.visible = this.player.mirrorView.group.visible = false;
    this.isMoving = false;
    this.camera.look(dt, pointer);
    this.camera.film(frame, frame.star);
    // The road gets soft as in a real film, but not from one shot to the next one.
    const share = frame.isCut || dt <= 0 ? 0 : EXPOSURE / dt;
    LIVE.motion.value.set((frame.eye.x - x) * share, (frame.eye.z - z) * share).clampLength(0, 1);
    this.renderer.toneMappingExposure = this.sky.look.exposure * frame.light;
    this.showStar(dt, seconds, frame);
    this.draw(dt, seconds, others, false, frame);
  }

  private showStar(dt: number, seconds: number, { star, isCut }: FilmFrame) {
    this.player.group.visible = !!star;
    if (!star) return;
    const { x, z, heading, speed, steer, signal } = star;
    const lights = { braking: star.braking, signal, blink: seconds % 0.7 < 0.35, head: LIVE.lamps.value > 0 };
    if (isCut) this.springs.reset(speed);
    const car = { x, z, heading, speed, steer, reverse: false };
    this.springs.update(dt, car);
    this.player.update(car, false, lights, null, dt);
    this.player.lean(this.springs.pitch, this.springs.roll, this.springs.bounce);
  }

  /** The lens, the light and the springs of the film must not stay for the drive. */
  private endFilm() {
    this.isFilming = false;
    this.camera.camera.clearViewOffset();
    this.renderer.toneMappingExposure = this.sky.look.exposure;
    this.player.lean(0, 0, 0);
  }

  drawDrive(dt: number, car: CarState, eyes: Eyes, lights: CarLights, info: DashInfo, others: Others, signal: SignalAhead | null = null) {
    if (this.isFilming) this.endFilm();
    const entry = info.entry;
    this.entry.group.visible = !!entry && !entry.cabin;
    if (entry && !entry.cabin) {
      this.entry.draw(this.camera.camera, car, entry);
      this.player.group.visible = this.player.mirrorView.group.visible = false;
      return this.draw(dt, info.time, others, false);
    }
    this.camera.follow(dt, car, eyes, info.grade, signal);
    this.isMoving = Math.abs(car.speed) > 0.3;
    // The same time for every picture, so that the road does not get sharp and soft in turns.
    LIVE.motion.value.set(Math.sin(car.heading), -Math.cos(car.heading)).multiplyScalar(Math.min(1, Math.abs(car.speed) * EXPOSURE));
    if (entry) this.camera.settle(entry.settle);
    this.player.group.visible = true;
    // Adapt gradually when switching between exterior and tinted cabin views.
    const targetExposure = this.sky.look.exposure * (this.camera.inside ? 1.08 : 1);
    this.renderer.toneMappingExposure += (targetExposure - this.renderer.toneMappingExposure) * (1 - Math.exp(-dt * 3));
    this.player.update(car, this.camera.inside, lights, info, dt, this.camera.suspension, others.playerDents);
    if (this.camera.inside) this.entry.drive(this.player.cockpit, this.camera.suspension, entry);
    this.player.mirrorView.update(this.camera.camera, this.camera.inside && !entry);
    this.draw(dt, info.time, others, this.camera.inside);
  }

  private draw(dt: number, time: number, others: Others, inside: boolean, film: FilmFrame | null = null) {
    const { camera } = this.camera;
    const { level } = this.quality;
    this.showTraffic(others.cars, time, dt, others.behind, film?.star, others.damage);
    this.hazards.update(others.scenery ?? null, camera.position, time, others.damage);
    this.people.update(others.people, dt, camera.position, others.behind, camera.getWorldDirection(this.looks));
    this.streets.update(time, camera.position.x, camera.position.z, this.isLate);
    this.showParked(camera.position.x, camera.position.z, others.damage);
    seeNight(camera);
    this.frame++;
    if (this.frame % level.shadowEvery === 0) this.sky.follow(camera, film?.wide, FILM_SHADOWS);
    // A resized render target is blank. Fill all three before showing the cockpit.
    const refresh = inside && this.refreshMirrors;
    const mirrorDue = inside && this.mirrorSchedule.due(this.last, level.quality, this.isLate, refresh);
    if (refresh) this.player.renderMirror(this.renderer, this.scene, true);
    this.refreshMirrors = !inside;
    // While driving, the glow does not come or go.
    if (!this.isMoving) this.hasGlow = level.glow;
    // It does not come or go while driving either: the light of the whole street would change.
    if (!this.isMoving) this.hasRealism = level.realism && !!this.realism;
    if (this.hasRealism) this.realism!.render();
    else (this.hasGlow ? this.glowing : this.plain).render();
    if (mirrorDue && !refresh) this.player.renderMirror(this.renderer, this.scene);
  }

  /** Prepares the realistic picture the first time that it is wanted. Until it is ready, the usual one goes on. */
  private async wantRealism() {
    // The light between walls needs a kind of picture that not every graphics card can draw into.
    if (this.isPreparing || this.realism || this.backend !== 'WebGPU' || !this.renderer.hasFeature('rg11b10ufloat-renderable')) return;
    this.isPreparing = true;
    try {
      const realism = new Realism(this.renderer, this.scene, this.camera.camera);
      realism.scale = 0.4;
      seeNight(this.camera.camera, true);
      await realism.prepare(this.renderer);
      this.realism = realism;
    } catch (error) {
      console.warn('The realistic light could not start; the usual picture goes on.', error);
    } finally {
      this.isPreparing = false;
    }
  }

  private applyQuality() {
    const { level } = this.quality;
    if (level.realism && this.isReady) void this.wantRealism();
    this.renderer.setPixelRatio(level.pixels < 1 ? level.pixels : Math.min(devicePixelRatio, level.pixels));
    this.sky.shadowSize = level.shadowSize;
    if (this.player.mirrors.resize(level.mirrorSize)) this.refreshMirrors = true;
    this.resize();
  }

  private resize() {
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.camera.resize(innerWidth, innerHeight);
  }
}
