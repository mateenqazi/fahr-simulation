import { FRAME_TIMING, VEHICLE } from '../core/simulationConfig';
import * as THREE from 'three/webgpu';
import { pass, vec4 } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { buildEntryScene } from './EntryScene';
import type { Damage, Dent } from '../core/car/damage';
import { CAR, type CarState } from '../core/car';
import type { SignalAhead } from '../core/signalAhead';
import type { Walker } from '../core/pedestrians';
import { FLAT, PAVEMENT_TOP, PRACTICE_TOWN, standOn, type Pose, type Stand, type Town } from '../core/town';
import type { TrafficCar } from '../core/traffic';
import type { Preparation } from '../core/vehicle/preparation';
import { buildPlayerCar, type CarLights, type DashInfo, type MirrorChoice } from './car';
import type { Conditions } from '../core/conditions';
import { bendWorld } from './bend';
import { nextPicture, withoutPauses } from './compile';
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
import { paintAhead } from './surfaces/ahead';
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
const LATE = FRAME_TIMING.lateSeconds;

/** Metres between the left and the right wheels */
const WHEELS_APART = VEHICLE.trackWidth;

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

/** What does not depend on the town */
/** Whether the graphics card has given up, and whom to tell */
interface Loss {
  why: string | null;
  tell(why: string): void;
}

export interface Loaded {
  renderer: THREE.WebGPURenderer;
  lost: Loss;
  cars: CarLevels;
  people: PersonModel[];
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
  /** Is the picture of the rear camera on the display? Then it and the mirrors take turns. */
  private seesBehind = false;
  private wasReverse = false;
  private readonly mirrorSchedule = new MirrorSchedule();
  private last = 0;
  private readonly film: Film;
  private readonly springs = new Suspension();
  /** Is the last picture from the film? Then a drive first has to put its things away. */
  private isFilming = false;

  private constructor(private readonly renderer: THREE.WebGPURenderer, cars: CarLevels, people: PersonModel[], private readonly town: Town) {
    // The view places everything itself, once for each picture. Otherwise it would happen again for each mirror.
    this.scene.matrixAutoUpdate = this.scene.matrixWorldAutoUpdate = false;
    if (town.squares?.skyline?.length) this.camera.camera.far = SKYLINE_FAR;
    if (town.terrain) {
      const { terrain } = town;
      bendWorld(renderer, terrain);
      this.camera.heightAt = (p) => terrain.heightAt(p);
    }
    this.streets = addTown(this.scene, town);
    this.showParked = addParkedCars(this.scene, town, cars);
    this.hazards = new HazardView(this.scene, town, cars);
    this.rain = addRain(this.scene);
    this.player = buildPlayerCar(cars.hatchback);
    this.entry = buildEntryScene(cars.hatchback[0], people[0]);
    this.scene.add(this.entry.group);
    this.showTraffic = buildTraffic(this.scene, cars, (car, long) => this.standAt(car, long, 0));
    this.people = buildPedestrians(this.scene, people, (p) => town.relief?.heightAt(p, p.isOnRoad) ?? (p.isOnRoad ? 0 : PAVEMENT_TOP));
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

  /** Uses WebGPU where the browser has it, otherwise WebGL 2. Needs no map, so it can go on while the map is on its way. */
  static async load(canvas: HTMLCanvasElement, forceWebGL = false): Promise<Loaded> {
    // From 5 centimetres to 12 kilometres: only the reversed depth is exact enough, so that far walls and roofs do not flicker.
    const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, forceWebGL, reversedDepthBuffer: true });
    const lost: Loss = { why: null, tell: () => {} };
    const usual = renderer.onDeviceLost.bind(renderer);
    const gone = (why: string) => {
      // One loss often brings more messages.
      if (lost.why) return;
      lost.why = why;
      lost.tell(why);
    };
    renderer.onDeviceLost = (info) => {
      usual(info);
      gone(`${info.api}: ${info.reason || info.message || 'unknown'}`);
    };
    const report = renderer.onError.bind(renderer);
    // The types of three.js say text, but it gives an object with the kind of the error.
    renderer.onError = (info) => {
      report(info);
      if (/OutOfMemory/i.test((info as unknown as { type?: string }).type ?? '')) gone('out of memory');
    };
    await renderer.init();
    const load = modelLoader(renderer);
    const [cars, people] = await Promise.all([loadCars(load), loadPeople(load), paintAhead()]);
    return { renderer, cars, people, lost };
  }

  static async create(loading: Promise<Loaded>, town: Town = PRACTICE_TOWN, onStep: OnStep = () => {}) {
    await onStep('cars');
    const { renderer, cars, people, lost } = await loading;
    await onStep('streets');
    const view = new View(renderer, cars, people, town);
    view.loss = lost;
    return view;
  }

  private loss: Loss = { why: null, tell: () => {} };
  /** Calls once when the graphics card has given up; at once when that is already so. */
  onLost(tell: (why: string) => void) {
    this.loss.tell = tell;
    if (this.loss.why) tell(this.loss.why);
  }

  get backend() {
    return 'isWebGPUBackend' in this.renderer.backend ? 'WebGPU' : 'WebGL';
  }

  /**
   * Draws everything once behind the loading screen. The graphics card prepares each material
   * when it sees it first; without this, the start of a drive would freeze for seconds.
   * What only a drive shows follows behind the menu, see `whenDriveReady`.
   */
  async prepare(car: CarState, info: DashInfo, others: Others, onStep: OnStep = () => {}) {
    this.isReady = true;
    const lights = { braking: false, signal: 0, blink: false, head: true };
    this.player.group.visible = true;
    this.player.update(car, true, lights, { ...info, weather: 'rain', wipers: true }, 0, this.camera.suspension);
    this.player.showOutside();
    this.camera.follow(0, car, { look: 0, mirror: false });
    this.showTraffic(others.cars, 0, 0);
    this.people.update(others.people, 0, null);
    this.people.showAll();
    this.sky.follow(this.camera.camera);
    const coolDown = this.showTraffic.warm();
    this.entry.group.visible = this.player.mirrorView.group.visible = false;
    const rain = this.rain.visible;
    this.rain.visible = false;
    seeNight(this.camera.camera, true);

    await withoutPauses(async () => {
      // The graphics card is busy with the cars and the people while the streets are built.
      const work = [this.compileAll()];
      // Also what is hidden until somebody comes near, such as the fine windows
      this.streets.prepareNew = (part) => void work.push(this.compilePart(part));
      this.streets.update(0, car.x, car.z);
      await this.streets.finishInSteps();
      this.showParked(car.x, car.z);
      await onStep('materials');
      this.streets.prepareNew = undefined;
      await Promise.all([...work, this.compileAll()]);
    });
    // The setting may be saved from the last visit.
    if (this.quality.level.realism) await this.wantRealism();
    coolDown();
    await onStep('mirrors');
    this.seeAll(() => {
      this.plain.render();
      this.glowing.render();
      this.realism?.render();
    });
    this.camera.inside = true;
    this.camera.reset();
    this.rain.visible = rain;
    await this.whenDrawn();
    this.driveReady = this.prepareDrive().catch((error: unknown) => {
      // Then the graphics card prepares the cabin when it is seen first.
      console.warn('The cabin could not be prepared.', error);
    }).then(() => {
      this.isDriveReady = true;
    });
  }

  /** The cabin, the mirrors, the rain and the way into the car are not in the picture of the menu, so the menu does not wait for them. */
  private async prepareDrive() {
    const { camera } = this.camera;
    const { player, entry, rain } = this;
    const parts = [player.group, player.cockpit.group, player.mirrorView.group, entry.group, rain];
    /** Shows what belongs to a drive only while `work` runs; the menu goes on in between. */
    const shown = <T>(work: () => T) => {
      const before = parts.map((o) => o.visible);
      parts.forEach((o) => (o.visible = true));
      try {
        return work();
      } finally {
        parts.forEach((o, n) => (o.visible = before[n]));
      }
    };
    const late = this.streets.lateThings();
    await shown(() => {
      if (late.length) this.scene.add(...late);
      const work = this.compileAll();
      late.forEach((o) => o.removeFromParent());
      return work;
    });
    await player.mirrors.prepare(this.renderer, this.scene, (work) => this.seeAll(work));
    await nextPicture();
    // Brings the shapes and pictures of the cabin to the graphics card. Nobody sees this one.
    shown(() => player.mirrors.drawUnseen(this.renderer, this.scene, camera));
    await this.whenDrawn();
    this.streets.prepareNew = (part) => this.compilePart(part);
  }

  private driveReady: Promise<void> = Promise.resolve();
  /** Can a drive begin without waiting for the graphics card? */
  isDriveReady = false;
  whenDriveReady() {
    return this.driveReady;
  }

  private async whenDrawn() {
    const { device } = this.renderer.backend as { device?: { queue: { onSubmittedWorkDone(): Promise<unknown> } } };
    await device?.queue.onSubmittedWorkDone();
  }

  /** Prepares all that is in the scene now. three.js makes its list at once and then works on it. */
  private compileAll() {
    return this.seeAll(() => this.picture.compileAsync(this.renderer));
  }

  /** The same for something that comes into the scene later */
  private compilePart(part: THREE.Object3D) {
    const { renderer } = this;
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(this.picture.renderTarget);
    try {
      return this.seeAll(() => renderer.compileAsync(part, this.camera.camera, this.scene), part);
    } finally {
      renderer.setRenderTarget(before);
    }
  }

  /** During `work`, also what lies outside the view counts; many materials at the same time are much faster than one by one. */
  private seeAll<T>(work: () => T, root: THREE.Object3D = this.scene): T {
    const culled: THREE.Object3D[] = [];
    const lods: THREE.LOD[] = [];
    root.traverse((o) => {
      if (o.frustumCulled) culled.push(o);
      o.frustumCulled = false;
      if (o instanceof THREE.LOD) {
        o.autoUpdate = false;
        o.levels.forEach((l) => (l.object.visible = true));
        lods.push(o);
      }
    });
    root.updateMatrixWorld();
    try {
      return work();
    } finally {
      culled.forEach((o) => (o.frustumCulled = true));
      lods.forEach((o) => (o.autoUpdate = true));
    }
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
      // While the cabin is prepared behind the menu, the pictures are slower than this computer can draw them.
      if (this.isDriveReady && this.quality.measure(seconds - this.last, this.isMoving)) this.applyQuality();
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
    this.player.update(car, false, lights, null, dt, undefined, undefined, this.standAt(car, CAR.wheelbase, 0));
    this.player.lean(this.springs.pitch, this.springs.roll, this.springs.bounce);
  }

  /** How a car stands on ramps and kerbs. Without `wide`, only its axles count and it is on the road. */
  private standAt({ x, z, heading }: Pose, long: number, wide: number): Stand {
    const { relief, network } = this.town;
    const deck = this.town.bridges.at({ x, z, heading });
    if (deck) return { up: deck.up, pitch: Math.atan(deck.grade), roll: 0 };
    if (!relief || (!wide && !relief.isRaisedNear({ x, z }, long))) return FLAT;
    const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
    const heights = [[1, -1], [1, 1], [-1, -1], [-1, 1]].map(([ahead, right]) => {
      const p = { x: x + (sin * ahead * long + cos * right * wide) / 2, z: z + (-cos * ahead * long + sin * right * wide) / 2 };
      return relief.heightAt(p, !wide || network.onRoad(p));
    });
    return standOn(heights, long, wide || 1);
  }

  /** The tyres take the edge off a kerb: the car of the player needs a moment to its new height. */
  private rest(dt: number, car: CarState) {
    const wanted = this.standAt(car, CAR.wheelbase, WHEELS_APART);
    const far = Math.hypot(car.x - this.stood.x, car.z - this.stood.z);
    this.stood = { x: car.x, z: car.z };
    // Put somewhere else, for example at the start
    const part = far > 3 ? 1 : 1 - Math.exp(-dt * 24);
    const { up, pitch, roll } = this.stand;
    this.stand = { up: up + (wanted.up - up) * part, pitch: pitch + (wanted.pitch - pitch) * part, roll: roll + (wanted.roll - roll) * part };
  }

  private stand: Stand = FLAT;
  private stood = { x: Infinity, z: Infinity };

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
    this.rest(dt, car);
    if (this.town.terrain) {
      const { ahead, right } = this.town.terrain.slopeFor(car);
      const [pitch, roll] = [Math.atan(ahead), Math.atan(right)];
      this.camera.hill = { pitch, roll };
      this.player.mirrors.lean(pitch, roll);
    }
    this.camera.follow(dt, car, eyes, info.grade, signal, this.stand);
    this.isMoving = Math.abs(car.speed) > 0.3;
    // The same time for every picture, so that the road does not get sharp and soft in turns.
    LIVE.motion.value.set(Math.sin(car.heading), -Math.cos(car.heading)).multiplyScalar(Math.min(1, Math.abs(car.speed) * EXPOSURE));
    if (entry) this.camera.settle(entry.settle);
    this.player.group.visible = true;
    // Adapt gradually when switching between exterior and tinted cabin views.
    const targetExposure = this.sky.look.exposure * (this.camera.inside ? 1.08 : 1);
    this.renderer.toneMappingExposure += (targetExposure - this.renderer.toneMappingExposure) * (1 - Math.exp(-dt * 3));
    this.player.update(car, this.camera.inside, lights, info, dt, this.camera.suspension, others.playerDents, this.stand);
    if (this.camera.inside) this.entry.drive(this.player.cockpit, this.camera.suspension, entry);
    this.player.mirrorView.update(this.camera.camera, this.camera.inside && !entry);
    this.seesBehind = !!info.rear && this.camera.inside;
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
    this.scene.updateMatrixWorld();
    const lookFrom = (eye: THREE.PerspectiveCamera) => this.streets.lookFrom(eye);
    // A resized render target is blank. Fill all three before showing the cockpit.
    const refresh = inside && this.refreshMirrors;
    // Its first picture comes at once; an old one from the last time would be wrong.
    const isFirst = this.seesBehind && !this.wasReverse;
    const reverseDue = inside && this.seesBehind && (isFirst || this.frame % (level.quality === 'low' ? 4 : 2) === 0);
    this.wasReverse = this.seesBehind;
    if (isFirst) this.player.renderReverse(this.renderer, this.scene, lookFrom);
    const mirrorDue = inside && (!reverseDue || refresh) && this.mirrorSchedule.due(this.last, level.quality, this.isLate, refresh);
    if (refresh) this.player.renderMirror(this.renderer, this.scene, true, lookFrom);
    this.refreshMirrors = !inside;
    // While driving, the glow does not come or go.
    if (!this.isMoving) this.hasGlow = level.glow;
    // It does not come or go while driving either: the light of the whole street would change.
    if (!this.isMoving) this.hasRealism = level.realism && !!this.realism;
    // The shadows in the film reach much farther than those of a drive.
    if (!film) camera.updateMatrixWorld();
    this.streets.lookFrom(film ? null : camera);
    if (this.hasRealism) this.realism!.render();
    else (this.hasGlow ? this.glowing : this.plain).render();
    if (reverseDue && !isFirst) this.player.renderReverse(this.renderer, this.scene, lookFrom);
    if (mirrorDue && !refresh) this.player.renderMirror(this.renderer, this.scene, false, lookFrom);
    // Whoever looks at the scene besides these pictures finds all of it.
    this.streets.lookFrom(null);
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
