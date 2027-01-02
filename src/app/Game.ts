import { keyboard } from './keymap';
import type { Conditions } from '../core/conditions';
import { berlinMinutes } from '../render/car/cockpit/info';
import { isPlaceSettled } from './addresses';
import { parkingSound, streetSound, engineSound, impactSound, quiet, rainSound, sirenSound, speak, startSound, transitSound, warn } from '../audio';
import { entrySound, prepareEntrySound, stopEntrySound } from '../audio/entry';
import { entryAt } from '../core/entry';
import { MAX_MINOR, OFFICIAL_MINUTES, routeAhead, type Plan } from '../core/exam';
import { daytimeAt, densityAt } from '../core/hazards';
import { signalAhead } from '../core/signalAhead';
import { recordOf } from '../core/progress';
import { mapOf } from '../core/routing';
import { learningPlan } from '../core/learning/plan';
import { topics } from '../core/learning/topics';
import { FirstDrive } from '../core/learning/firstDrive';
import { nearby } from './training/topics';
import { roughly } from '../core/events';
import { resume } from '../core/checkpoint';
import { assistanceFor, modeOf, newSeed, type Assistance, type Session } from '../core/session';
import type { CarLights, DashInfo } from '../render/car';
import { exitsByLane, turnsOfLane, type Town } from '../core/town';
import type { OnStep, View } from '../render/View';
import { SIGNAL_VIEW } from '../render/ViewCamera';
import { Controls, type Action } from './Controls';
import { ObservationPanel } from './webcam/ObservationPanel';
import type { Seen } from '../core/observation/gaze';
import type { HeadSample } from '../core/observation/headPose';
import { SURE, type Attention } from '../core/observation/Observer';
import type { Wish } from '../landing';
import { topicSession } from './training/topics';
import { countEvent, isCounting, setCounting } from './counting';
import { checkpoints, easier, HEALTHY, MOST_TRIES, writeAttempt, type Attempt } from './recovery';
import { chooseLanguage, count, language, t, type Language } from '../i18n';
import { $ } from './dom';
import { pointer } from './menuMotion';
import { Drive } from './Drive';
import { ParkingSensors } from './parkingSensors';
import { pivotOf } from '../core/car';
import { FullScreen } from './fullscreen';
import { Hud } from './Hud';
import { PreparationPanel } from './PreparationPanel';
import { Report } from './report';
import { frankfurtWeather, weatherOf, type Snapshot } from '../core/weather';
import { solar } from '../core/solar';
import { connectSettings, type Settings } from './settings';
import { SettingsPanel } from './SettingsPanel';
import { Training } from './training';
import { saveReport, sessionFor } from './training/ProgressPanel';
import { store } from './training/store';

/** What the navigation shows about the lanes, from left to right */
const lanesOf = ({ link, exit }: Plan) =>
  exitsByLane(link).map((exits, lane) => ({ turns: turnsOfLane(link, lane), fits: exits.includes(exit) })).reverse();

/** The exit of a roundabout that the examiner wants */
const ringOf = ({ link, exit, ringExit }: Plan) =>
  ringExit ? { exit: ringExit, turned: exit.path.pose(0).heading - link.arrival.heading } : null;

const GAZE_WORDS: Record<Seen, string> = {
  forward: 'You look at the road.', interiorMirror: 'You look into the mirror in the middle.', leftMirror: 'You look into the left mirror.', rightMirror: 'You look into the right mirror.',
  leftShoulder: 'You look over the left shoulder.', rightShoulder: 'You look over the right shoulder.', unknown: 'The camera is not sure.', unavailable: 'The camera gives no picture.',
};

type Screen = 'menu' | 'training' | 'entry' | 'prepare' | 'drive' | 'pause' | 'report' | 'lost';

/** The number stays; the sentence comes in the language of the page. */
const lessonText = ({ message }: FirstDrive) => {
  const [step, text] = message.split(' · ');
  return `${step} · ${t(text, {
    brake: keyboard.label('brake'), handbrake: keyboard.label('handbrake'), throttle: keyboard.label('throttle'),
    left: keyboard.label('left'), right: keyboard.label('right'), mirror: keyboard.label('mirror'),
    signalRight: keyboard.label('signalRight'), lookRight: keyboard.label('lookRight'),
  })}`;
};
const RULE = 'The test has parts in town, on faster roads if there are some near, and one driving exercise. At the end you pull over on the right. The driving part of the official test lasts at least {minutes} minutes. One serious fault, or minor faults that weigh more than {weight} together, end the test. No test has a map in the car: listen to the examiner. In the real test, there are also no hints, and you see your faults only at the end.';
/** Seconds between two savings of the place, in case the page is closed or the browser stops */
const SAVE_EVERY = 5;
/** How often a new test is chosen when it has the same way as the last one */
const OTHER_WAYS = 8;
/** Metres from the streets that are already built; farther away, a drive has to load first. */
const BUILT = 150;

/** The most people on the pavements around the driver, for each quality of the picture */
const PEOPLE = { low: 24, medium: 40, high: 60, ultra: 60 };

/** Connects everything: screens, keys, the drive, the picture and the sound. */
export class Game {
  screen: Screen = 'menu';
  drive: Drive;
  private readonly hud = new Hud(warn);
  private readonly report = new Report();
  private readonly controls = new Controls(() => this.screen === 'drive', (action) => this.act(action));
  private entryTime = 0;
  private impactTime = 0;
  private pausedFrom: 'entry' | 'drive' = 'drive';
  private last = performance.now() / 1000;
  /** Seconds of a good picture since the page was opened, and when the drive was saved last */
  private healthy = 0;
  private savedAt = 0;

  private snapshot?: Snapshot;
  private readonly settings: Settings;
  /** Hints, notes about faults, directions on the screen and the map. The real test has none of them. */
  private lesson: FirstDrive | null = null;
  private assistance: Assistance = assistanceFor('free');
  /** The page for training is only made when somebody opens it. */
  private training: Training | null = null;
  private preparation: PreparationPanel | null = null;
  private isPrepared = false;
  /** Around which place the streets are built */
  private built: { x: number; z: number };
  private isLoading = false;
  private readonly fullScreen: FullScreen;
  private readonly settingsPanel = new SettingsPanel();
  private readonly looking = new ObservationPanel();
  private readonly sensors = new ParkingSensors();

  constructor(private readonly view: View, private readonly town: Town, private readonly attempt: Attempt = { tries: 0, resume: false }) {
    this.drive = new Drive('free', undefined, town);
    this.built = town.start;
    for (const credit of document.querySelectorAll('.credit')) credit.toggleAttribute('hidden', !town.credit);
    $('rule').textContent = t(RULE, { minutes: OFFICIAL_MINUTES, weight: MAX_MINOR });
    this.looking.onSample = (sample) => this.hearHead(sample);
    this.connectButtons();
    this.fullScreen = new FullScreen([$('fullScreen'), $('pauseFullScreen'), $('settingsFullScreen')], () => {
      if (this.screen === 'drive' || this.screen === 'entry') this.togglePause();
    });
    let start: string | undefined;
    let chosen: Settings['quality'] | undefined;
    this.settings = connectSettings(town, (s) => {
      start ??= s.place + s.street;
      if (s.place + s.street !== start) return location.reload();
      // After a problem with the graphics card, a simpler picture until somebody chooses another one
      chosen ??= s.quality;
      view.setQuality(easier(attempt.tries).low && s.quality === chosen ? 'low' : s.quality);
      view.setMirrorView(s.mirrorView);
      this.controls.touch.configure(s.touch ?? 'auto', action => {
        if (this.screen === 'drive') this.act(action);
      }, () => {
        if (this.screen === 'drive') this.togglePause();
      });
      const mode = s.observation ?? 'keyboard';
      this.looking.setMode(mode);
      this.drive.observer.mode = mode;
      if (this.screen !== 'pause') return view.setConditions(s);
      // A drive that waits keeps its own time and weather; only help and language change.
      this.assistance = assistanceFor(this.drive.exam.continuing ? 'route' : this.drive.session!.kind, s.hints === 'on');
      this.hud.setEnglish(s.english === 'on');
    });
    addEventListener('keydown', (e) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || !e.code) return;
      if (e.code === 'Escape') return this.togglePause();
      if (this.settingsPanel.isOpen) return;
      if (keyboard.keys('pause').includes(e.code) && (this.screen === 'drive' || this.screen === 'entry' || this.screen === 'pause')) {
        e.preventDefault();
        return this.togglePause();
      }
      if (this.screen === 'entry' && keyboard.keys('intro').includes(e.code)) {
        e.preventDefault();
        this.beginDriving();
      }
    });
    addEventListener('resize', () => this.controls.touch.release());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.screen === 'drive') this.togglePause();
    });
    addEventListener('blur', () => {
      if (this.screen === 'drive' || this.screen === 'entry') this.togglePause();
    });
  }

  /** Shows the menu when the graphics card is ready. */
  async open(onStep: OnStep = () => {}) {
    const { car, traffic, pedestrians } = this.drive;
    const info = this.dashInfo({ braking: false, signal: 0, blink: false, head: false });
    this.fillPavements();
    await this.view.prepare(car, info, { cars: traffic.cars, people: [...pedestrians.people, ...this.drive.strollers.people] }, onStep);
    this.show('menu');
    this.view.onFrame((seconds) => this.frame(seconds));
    this.view.onLost((why) => this.lose(why));
    this.offerToResume();
  }

  /** The graphics card has given up. Everything stops at once, and the drive is kept. */
  private lose(why: string) {
    if (this.screen === 'lost') return;
    console.warn('The picture was lost.', why);
    countEvent('pictureLost');
    const isDriving = this.screen === 'drive' || this.screen === 'prepare' || this.screen === 'entry' || this.screen === 'pause';
    if (isDriving) checkpoints.save(this.drive);
    const { session, exam } = this.drive;
    const canGoOn = isDriving && !!session && !exam.finished;
    const tries = this.attempt.tries + 1;
    const isOver = tries > MOST_TRIES;
    $('lostText').textContent = isOver
      ? t('The graphics card has stopped several times, also with the simplest picture. Close other programs and tabs, update the browser, or try another device.')
      : t('The graphics card has stopped working. This can happen when it has little memory or after an update.');
    $('lostDrive').textContent = !canGoOn ? '' : modeOf(session.kind) === 'exam' ? t('Your test was interrupted and has no result. You can go on without a grade.') : t('Your place in the drive is saved in this browser.');
    $('lostResume').hidden = !canGoOn || isOver;
    $('lostRetry').hidden = isOver;
    const again = (resume: boolean) => {
      writeAttempt({ tries: Math.min(tries, MOST_TRIES), resume });
      location.reload();
    };
    // Only a click loads the page again, so it can never go on by itself for ever.
    $('lostResume').onclick = () => again(true);
    $('lostRetry').onclick = () => again(false);
    $('lostMenu').onclick = () => {
      checkpoints.clear();
      again(false);
    };
    this.show('lost');
    $(canGoOn && !isOver ? 'lostResume' : isOver ? 'lostMenu' : 'lostRetry').focus();
  }

  /** After a lost picture or a closed page: the last drive can go on, as practice. */
  private offerToResume() {
    const saved = checkpoints.read();
    const row = $('resumeDrive');
    row.hidden = !saved;
    if (!saved) return;
    const minutes = Math.max(1, Math.round(saved.time / 60));
    $('resumeText').textContent = count(minutes, 'Your last drive was interrupted after about one minute.', 'Your last drive was interrupted after about {n} minutes.');
    const go = () => {
      const again = resume(this.town, saved);
      if (typeof again === 'string') return void ($('resumeText').textContent = t(again));
      row.hidden = true;
      this.resumed = again.notes.map((note) => t(note));
      this.start(again.session);
    };
    $('resumeStart').onclick = go;
    $('resumeForget').onclick = () => {
      checkpoints.clear();
      row.hidden = true;
      $('start').focus();
    };
    if (this.attempt.resume) {
      writeAttempt({ ...this.attempt, resume: false });
      $('resumeStart').focus();
    }
  }
  /** What the driver has to know about a drive that goes on */
  private resumed: string[] = [];

  /** What the visitor has chosen on the first page */
  begin(wish: Wish) {
    if (wish === 'menu') return;
    if (wish === 'first') return $('firstDrive').click();
    try {
      this.start(topicSession(this.town, wish));
    } catch (error) {
      alert(t((error as Error).message));
    }
  }

  private connectButtons() {
    const counts = $<HTMLInputElement>('countSwitch');
    counts.checked = isCounting();
    counts.onchange = () => setCounting(counts.checked);
    const words = $<HTMLSelectElement>('language');
    words.value = language();
    words.onchange = () => {
      chooseLanguage(words.value as Language);
      const url = new URL(location.href);
      url.searchParams.delete('lang');
      location.replace(url);
    };
    const live = $<HTMLInputElement>('liveWeather');
    let request = 0;
    live.onchange = async () => {
      const current = ++request;
      this.snapshot = undefined;
      const status = $('weatherStatus');
      status.textContent = live.checked ? t('Fetching Frankfurt weather… Manual weather applies until ready.') : '';
      if (!live.checked) return;
      try {
        const sample = await frankfurtWeather();
        if (request !== current) return;
        this.snapshot = sample;
        status.textContent = `${sample.temperature_2m} °C · ${sample.cloud_cover}% cloud · wind ${sample.wind_speed_10m} km/h · ${sample.snowfall ? 'snow modelled as rain with lower grip' : weatherOf(sample)}`;
      } catch {
        if (request !== current) return;
        live.checked = false;
        status.textContent = t('Weather unavailable. Using manual settings.');
      }
    };
    const replay = () => $('firstDrive').textContent = t('Replay first drive');
    try { if (localStorage.getItem('firstDriveDone')) replay(); } catch { /* Optional history */ }
    $('firstDrive').onclick = () => {
      const begin = () => {
        const target = nearby(this.town, 'right', true);
        if (!target?.start) return alert(t('No suitable right turn here. Choose another district.'));
        this.start({ kind: 'free', firstDrive: true, preparation: true, start: target.start,
          title: 'First drive', conditions: { daytime: 'day', weather: 'clear' },
          hazards: { density: 'light', hazards: false } });
      };
      const settled = isPlaceSettled();
      if (settled === true) begin();
      else void settled.then(ok => ok && begin());
    };
    $('start').onclick = () => {
      const begin = () => this.start({ kind: this.settings.drive });
      const settled = isPlaceSettled();
      // Sound and full screen are only allowed directly in a click, so nothing waits without need.
      if (settled === true) begin();
      else void settled.then((isSettled) => isSettled && begin());
    };
    $('openSettings').onclick = () => this.settingsPanel.open($('openSettings'), false);
    $('pauseSettings').onclick = () => this.settingsPanel.open($('pauseSettings'), true);
    $('openTraining').onclick = () => this.openTraining();
    $('skipEntry').onclick = () => this.beginDriving();
    $('skipLesson').onclick = () => {
      if (!this.lesson || this.pausedFrom !== 'drive') return;
      this.lesson = null;
      $('lessonCoach').textContent = '';
      this.show('drive');
    };
    $('resume').onclick = () => this.togglePause();
    $('end').onclick = () => {
      if (this.pausedFrom === 'entry') {
        this.view.setConditions(this.settings);
        this.show('menu');
      } else this.finish();
    };
    $('continuePractice').onclick = () => {
      if (!this.drive.exam.continuePractice()) return;
      this.assistance = assistanceFor('route');
      this.hud.reset(true, this.settings.english === 'on');
      $('lessonCoach').textContent = t('Ungraded practice · exam result kept');
      this.show('drive');
    };
    $('again').onclick = () => {
      const { seed: _, ...session } = this.drive.session!;
      this.start(session);
    };
    $('sameAgain').onclick = () => {
      countEvent('trainingRepeated');
      this.start(this.drive.session!);
    };
    $('toMenu').onclick = () => {
      this.leave();
      this.show('menu');
    };
    $('learnNext').onclick = () => {
      this.leave();
      this.openTraining('Learn');
    };
    $('toProgress').onclick = () => {
      this.leave();
      this.openTraining('Progress');
    };
  }

  /** Away from a finished drive: behind the menu, the town goes on by itself. */
  private leave() {
    this.view.roadside?.update(2);
    this.drive = new Drive('free', undefined, this.town);
    this.looking.end();
    this.fillPavements();
    this.built = this.town.start;
    // A repeated drive can have had another weather than the menu says.
    this.view.setConditions(this.settings);
  }

  private openTraining(tab?: string) {
    if (this.isLoading) return;
    this.training ??= new Training($('training'), this.town, this.controls.wheel, (session) => this.start(session), () => this.show('menu'));
    this.show('training');
    this.training.choose(tab);
  }

  private show(screen: Screen) {
    if (this.screen === 'training' && screen !== 'training') this.training?.close();
    if (this.screen === 'entry') stopEntrySound();
    this.screen = screen;
    document.body.dataset.screen = screen;
    const entering = screen === 'entry' || (screen === 'pause' && this.pausedFrom === 'entry');
    document.body.toggleAttribute('data-entering', entering);
    if (!entering) $('view').style.removeProperty('opacity');
    $('skipLesson').hidden = screen !== 'pause' || !this.lesson || entering;
    if (screen === 'pause') $('end').textContent = t(entering ? 'Back to menu' : 'End the drive');
    document.body.toggleAttribute('data-manual', !!this.drive.car.manual);
    this.controls.release();
    if (screen === 'drive') this.controls.touch.update(this.drive);
    if (screen !== 'report') this.report.close();
    if (screen === 'drive') return;
    engineSound(0, 0, false);
    streetSound();
    rainSound(false);
    sirenSound();
    transitSound();
    quiet();
  }

  /** Adds the choices of the menu to what is asked for. A session that already has a seed stays exactly as it was. */
  private complete(wanted: Partial<Session> & Pick<Session, 'kind'>): Session {
    const { settings, town } = this;
    const { x, z, heading } = town.start;
    const solarTime = wanted.kind === 'free' && !wanted.seed && $<HTMLInputElement>('solarTime').checked ? Date.now() : undefined;
    const daytime = solarTime ? solar(solarTime).daytime : settings.daytime;
    const snapshot = wanted.kind === 'free' && !wanted.seed ? this.snapshot : undefined;
    const weather = snapshot ? weatherOf(snapshot) : settings.weather;
    const { week } = settings;
    // The sun of December sets in the afternoon, but the traffic follows the clock.
    const hour = solarTime ? daytimeAt(berlinMinutes(solarTime)) : daytime;
    const density = !settings.density || settings.density === 'auto' ? densityAt(hour, week) : settings.density;
    const isTest = wanted.kind === 'exam' || wanted.kind === 'practice';
    return {
      map: mapOf(town), seed: newSeed(), conditions: { daytime, weather, week, solarTime, snapshot }, handling: settings.handling ?? 'realistic',
      transmission: settings.transmission ?? 'automatic',
      hazards: { density, hazards: settings.hazards !== 'off' },
      ...(wanted.route || wanted.task ? {} : { start: { x, z, heading } }),
      ...(isTest ? { minutes: Number(settings.minutes ?? 20), withTask: settings.exercise !== 'off', preparation: settings.preparation === 'on' } : {}),
      ...wanted,
    };
  }

  private start(wanted: Partial<Session> & Pick<Session, 'kind'>) {
    if (this.isLoading) return;
    startSound();
    prepareEntrySound();
    let session = this.complete(wanted);
    let drive: Drive;
    try {
      drive = new Drive(modeOf(session.kind), session.conditions, this.town, session);
      // A new test never has the way of the last one. "Same drive again" brings its own seed and stays as it was.
      if (modeOf(session.kind) === 'exam') {
        const last = store.lastTest();
        for (let n = 0; n < OTHER_WAYS && wanted.seed === undefined && drive.exam.route === last; n++) {
          session = { ...session, seed: newSeed() };
          drive = new Drive(modeOf(session.kind), session.conditions, this.town, session);
        }
        store.setLastTest(drive.exam.route);
      }
    } catch (error) {
      return alert(t((error as Error).message));
    }
    if (session.kind === 'exam' || session.kind === 'practice') countEvent('examStarted', session.kind);
    this.fullScreen.begin();
    const { car } = drive;
    const isBuilt = Math.hypot(car.x - this.built.x, car.z - this.built.z) <= BUILT;
    // Whoever starts at once may be faster than the graphics card, which still prepares the cabin.
    if (isBuilt && this.view.isDriveReady) return this.enter(drive, session);
    this.isLoading = true;
    document.body.dataset.loading = '';
    const streets = isBuilt ? Promise.resolve() : this.view.goTo(car).catch(() => {
      // Without connection, the streets are there and the houses are missing.
    });
    streets.then(() => this.view.whenDriveReady()).then(() => this.enter(drive, session)).finally(() => {
      this.isLoading = false;
      delete document.body.dataset.loading;
    });
  }

  /** People walk on the pavements before anybody looks, as many as this computer can draw. */
  private fillPavements() {
    const { drive, view } = this;
    drive.roadside ??= view.roadside;
    drive.strollers.most = PEOPLE[view.quality.level.quality];
    drive.strollers.fill(drive.car);
  }

  private enter(drive: Drive, session: Session) {
    drive.roadside = this.view.roadside;
    drive.roadside?.update(2);
    this.drive = drive;
    drive.observer.mode = this.settings.observation ?? 'keyboard';
    this.looking.begin();
    this.lesson = session.firstDrive ? new FirstDrive() : null;
    $('lessonCoach').textContent = (this.lesson && lessonText(this.lesson)) ?? this.resumed.join(' ');
    this.resumed = [];
    $('resumeDrive').hidden = true;
    this.fillPavements();
    this.impactTime = 0;
    this.built = { x: drive.car.x, z: drive.car.z };
    this.assistance = assistanceFor(session.kind, this.settings.hints === 'on');
    this.isPrepared = !drive.exam.preparation;
    this.view.setConditions(session.conditions ?? this.settings);
    this.view.setPreparation(drive.exam.preparation);
    this.view.camera.reset();
    this.view.camera.inside = true;
    document.body.dataset.camera = 'inside';
    this.hud.reset(this.assistance.liveFaults, this.settings.english === 'on');
    this.entryTime = 0;
    this.show('entry');
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) this.beginDriving();
  }

  private get weather() {
    return (this.drive.session?.conditions ?? this.settings).weather;
  }

  private beginDriving() {
    if (this.screen !== 'entry' && this.screen !== 'prepare') return;
    const { preparation } = this.drive.exam;
    if (preparation && !this.isPrepared) {
      this.preparation ??= new PreparationPanel($('prepare'), (p) => this.view.setPreparation(p), () => {
        this.isPrepared = true;
        this.beginDriving();
      });
      this.show('prepare');
      return this.preparation.show(preparation, this.assistance.liveFaults, this.settings.english === 'on');
    }
    this.show('drive');
    this.drive.observer.reset(this.drive.exam.time);
    this.hud.update(0, this.drive, this.drive.driver(this.controls.looks), this.assistance.coach);
  }

  private finish() {
    const { exam, session } = this.drive;
    exam.endDrive();
    this.drive.situations?.close();
    checkpoints.clear();
    this.countEnd();
    const record = exam.continuing ? null : session && recordOf(exam, session, session.conditions ?? this.settings);
    // Whoever only looked for a moment has not driven.
    $('continuePractice').hidden = exam.result !== 'failed';
    if (record && (record.metres > 30 || exam.result === 'failed' || record.tasks.length)) store.addDrive(record);
    // The map needs the size of the visible page.
    const next = learningPlan(store.drives())[0];
    $('learnNext').textContent = `${t('Practice plan')} · ${t(topics[next.topic])}`;
    this.show('report');
    this.report.show(exam, record && {
      save: () => saveReport(record),
      topic: n => record.faults[n]?.topic,
      train: topic => this.begin(topic),
      practise: (n) => {
        const again = sessionFor(this.town, record.faults[n]);
        if (again) this.start(again);
      },
    }, this.drive.situations?.list);
    if (this.lesson) {
      $('verdict').textContent = t(this.lesson.done ? 'First drive complete' : 'First drive ended early');
      $('verdictEn').textContent = this.lesson.done ? t('You practised lane control, observation, turning and stopping.') : t('Try again · {text}', { text: lessonText(this.lesson) });
    }
  }

  /** For the counts on this device; without a yes, nothing happens here */
  private countEnd() {
    const { exam, session } = this.drive;
    if (this.lesson?.done) countEvent('firstDriveDone');
    if (exam.continuing || !session) return;
    if (exam.mode === 'exam') countEvent('examEnded', exam.result === 'passed' || exam.result === 'failed' ? exam.result : 'cancelled');
    else if (!this.lesson?.done && exam.result !== 'trained') countEvent('leftEarly', roughly(exam.time));
  }

  private togglePause() {
    if (this.settingsPanel.isOpen) return this.settingsPanel.close();
    if (this.screen === 'prepare' || this.screen === 'training') return;
    if (this.screen === 'drive' || this.screen === 'entry') {
      this.pausedFrom = this.screen;
      this.show('pause');
    } else if (this.screen === 'pause') {
      // A look from before the pause is over.
      this.drive.observer.reset(this.drive.exam.time);
      this.looking.begin();
      if (this.lesson && !this.lesson.done) $('lessonCoach').textContent = lessonText(this.lesson);
      this.hud.refreshHintKey();
      this.show(this.pausedFrom);
    }
  }

  private act(action: Action) {
    const { drive, view } = this;
    if (action === 'signalLeft') drive.indicator.toggle(-1);
    if (action === 'signalRight') drive.indicator.toggle(1);
    if (action === 'reverse' && !drive.car.manual) drive.toggleReverse();
    if (drive.car.manual && (typeof action === 'number' || action === 'reverse' || action === 'up' || action === 'down' || action === 'restart')) {
      drive.shift(action === 'reverse' ? -1 : action, this.controls.pedals.clutch ?? 0);
    }
    if (action === 'handbrake') drive.toggleHandbrake();
    // An examiner sits in the car: there is no view from outside.
    if (action === 'camera' && this.assistance.navigation) {
      view.camera.inside = !view.camera.inside;
      document.body.dataset.camera = view.camera.inside ? 'inside' : 'outside';
    }
    if (action === 'lights') drive.toggleLights();
    if (action === 'mainBeam') drive.toggleMainBeam();
    if (action === 'wipers') drive.wipers = !drive.wipers;
    if (action === 'repeat') {
      speak(drive.exam.lastSpeech);
      this.hud.repeat();
    }
  }

  private frame(seconds: number) {
    this.looking.tick(this.screen === 'drive' || this.settingsPanel.isOpen);
    const dt = Math.min(0.1, Math.max(0, seconds - this.last));
    this.last = seconds;
    if (this.screen === 'lost') return;
    if (this.attempt.tries && (this.healthy += dt) > HEALTHY) {
      this.attempt.tries = 0;
      writeAttempt(null);
    }
    if (this.screen === 'drive' && seconds - this.savedAt > SAVE_EVERY) {
      this.savedAt = seconds;
      checkpoints.save(this.drive);
    }
    if (this.screen === 'entry') {
      this.entryTime += dt;
      const shot = entryAt(this.entryTime);
      entrySound(this.entryTime);
      $('view').style.opacity = String(1 - shot.fade);
      engineSound(0, shot.sweep, shot.running);
      rainSound(this.weather === 'rain', shot.cabin);
      if (shot.finished) this.beginDriving();
    } else if (this.screen === 'drive') this.advance(dt);
    if (this.inMenu) this.drive.moveOthers(dt, seconds, null);
    this.draw(dt, seconds);
  }

  private advance(dt: number) {
    const { drive, controls } = this;
    controls.wheel.poll();
    const pedals = controls.pedals;
    const previous = drive.car.impact, glass = drive.car.glass;
    if (!drive.exam.finished) drive.update(dt, pedals, controls.looks);
    else for (const p of [...drive.pedestrians.people, ...drive.strollers.people]) p.fall?.update(dt, p);
    const seen = this.attention;
    if (this.lesson) {
      const { car } = drive;
      const { link, along, right } = drive.town.network.linkOf(car, car.heading);
      const step = this.lesson.step;
      this.lesson.update(dt, { parked: !!car.handbrake, speed: car.speed,
        centred: Math.abs(right - link.lanes[0]) < 1, mirror: seen.mirror,
        signal: drive.indicator.side === 1, shoulder: seen.look === 1,
        turns: drive.exam.encounters.counts.right ?? 0, braking: pedals.brake > 0,
        clear: along > link.from.reach + 5 && along < link.path.length - link.to.reach });
      if (this.lesson.done) {
        try { localStorage.setItem('firstDriveDone', '1'); } catch { /* Optional history */ }
        $('firstDrive').textContent = t('Replay first drive');
        return this.finish();
      }
      if (step !== this.lesson.step) $('lessonCoach').textContent = lessonText(this.lesson);
    }
    drive.strollers.most = PEOPLE[this.view.quality.level.quality];
    drive.roadside?.update(dt);
    const hit = drive.car.impact;
    if (hit && hit !== previous) impactSound(hit.strength, glass !== drive.car.glass && !!drive.car.glass, hit.surface);
    controls.touch.update(drive);
    this.hud.update(dt, drive, drive.driver(controls.looks), this.assistance.coach);
    const { inside } = this.view.camera;
    sirenSound(drive.traffic.emergency, drive.car, inside, drive.town.hitsBuilding);
    for (const text of drive.exam.speech.splice(0)) speak(text);
    streetSound(drive.car, drive.traffic.cars, drive.session?.conditions ?? this.settings, inside, drive.town.hitsBuilding, drive.town, drive.exam.time);
    transitSound(drive.car, drive.traffic.cars, inside, drive.town.hitsBuilding, drive.passengers.people);
    engineSound(drive.car.speed, pedals.throttle, true, drive.car.motion, this.weather === 'rain', inside);
    rainSound(this.weather === 'rain', inside);
    this.sensors.update(dt, drive);
    if (this.settings.parkingTones !== 'off' && !drive.exam.finished) parkingSound(this.sensors.room);
    if (drive.exam.finished) {
      // Keep the last impact visible briefly while the assessed drive stays frozen.
      if ((drive.car.glass || hit?.surface) && (this.impactTime += dt) < 1.4) return;
      this.finish();
    }
  }

  /** The training page also has the town behind it. */
  private get inMenu() {
    return this.screen === 'menu' || this.screen === 'training';
  }

  private draw(dt: number, seconds: number) {
    const { shown: car, behind, indicator, traffic, pedestrians } = this.drive;
    const damage = this.drive.damage;
    const others = { damage, playerDents: damage.get(this.drive.car), cars: traffic.cars, people: [...pedestrians.people, ...this.drive.strollers.people], behind: this.inMenu ? 0 : behind, scenery: { hazards: this.drive.hazards, task: this.drive.exam.task } };
    if (this.inMenu) return this.view.drawMenu(dt, seconds, others, pointer);
    // In a pause, the picture stands still.
    const moved = this.screen === 'drive' || this.screen === 'entry' ? dt : 0;
    const lights = { braking: (car.motion?.brake ?? this.controls.pedals.brake) > 0, signal: indicator.side, blink: indicator.lit, head: this.drive.lights, main: this.drive.mainBeam || (this.screen === 'drive' && this.controls.flash) };
    const info = this.dashInfo(lights);
    if (this.screen === 'entry' || (this.screen === 'pause' && this.pausedFrom === 'entry')) {
      info.entry = entryAt(this.entryTime);
    }
    const eyes = this.screen === 'prepare' && this.preparation ? this.preparation.eyes : this.eyes;
    this.view.drawDrive(this.screen === 'prepare' ? dt : moved, car, eyes, lights, info, others, this.screen === 'drive' ? signalAhead(this.town, car, SIGNAL_VIEW) : null);
  }

  /** Where the driver looks now, whatever tells it */
  private get attention(): Attention {
    return this.drive.observer.at(this.drive.exam.time);
  }

  private get eyes() {
    const { look, mirror, gaze, source } = this.attention;
    // The observer already filters stale/uncertain samples and prioritises deliberate manual looks.
    if (source === 'webcam' && this.view.camera.inside && this.settings.headView !== 'off') {
      const valid = gaze !== 'unknown' && gaze !== 'unavailable' && this.looking.webcam.state === 'on';
      return { look: 0, mirror: false, far: this.controls.far, calm: this.wantsCalm.matches,
        head: valid ? this.looking.tracker.cockpitTurn() : undefined };
    }
    return { look, mirror, far: this.controls.far, side: gaze === 'leftMirror' ? -1 : gaze === 'rightMirror' ? 1 : 0, calm: this.wantsCalm.matches };
  }
  private readonly wantsCalm = matchMedia('(prefers-reduced-motion: reduce)');

  /** A picture of the camera was taken a moment ago: it belongs to that moment of the drive. */
  private hearHead(sample: HeadSample) {
    const { drive, looking } = this;
    const reading = looking.tracker.read(sample);
    if (this.settingsPanel.isOpen) looking.showGaze(GAZE_WORDS[reading.confidence < SURE ? 'unknown' : reading.gaze]);
    if (this.screen !== 'drive') return;
    const late = Math.min(0.5, Math.max(0, performance.now() / 1000 - sample.at));
    drive.observer.add({ ...reading, at: Math.max(0, drive.exam.time - late) }, drive.exam.time);
  }

  /** What the displays in the car show. */
  private dashInfo({ signal, blink, head, main }: CarLights): DashInfo {
    const { car, exam, town, wipers } = this.drive;
    const { plan } = exam;
    const { daytime, weather, solarTime }: Conditions = this.drive.session?.conditions ?? this.settings;
    return {
      plan: this.assistance.map && plan?.announced ? plan : null,
      trams: this.assistance.map ? this.drive.traffic.cars.filter(c => c.model === 'tram') : [],
      town, help: this.assistance.map, grade: exam.gradeFor(car),
      route: this.assistance.map ? routeAhead(town.network, car, plan) : [],
      signal, blink, wipers,
      handbrake: !!car.handbrake,
      lights: head, mainBeam: !!main,
      abs: car.abs !== undefined,
      x: car.x, z: car.z, heading: car.heading, speed: car.speed, reverse: car.reverse,
      rear: car.reverse && this.settings.rearCamera !== 'off' ? { steer: car.steer, pivot: pivotOf(car), room: this.sensors.room } : null,
      manualGear: car.manual?.gear, motion: car.motion, glass: car.glass,
      throttle: this.controls.pedals.throttle,
      limit: town.network.limitAt(car),
      next: this.assistance.map && plan?.announced ? { turn: plan.turn, ring: ringOf(plan), metres: exam.metresToPlan(car) ?? 0, lanes: lanesOf(plan) } : null,
      daytime, weather, solarTime,
      time: exam.time,
    };
  }
}
