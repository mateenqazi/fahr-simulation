import { Calibrator, STEPS, type CalibrationStep, type Trouble } from '../../core/observation/calibrate';
import { usesWebcam, type ObservationMode } from '../../core/observation/gaze';
import { HeadTracker, readCalibration, USUAL, type Calibration, type HeadSample } from '../../core/observation/headPose';
import { $ } from '../dom';
import { CAMERA_WORDS, type CameraState, Webcam } from './Webcam';

const KEY = 'fahrsimulation-head';
const WORDS: Record<CalibrationStep, string> = {
  neutral: 'Sit as you drive, look at the road on the screen, and keep still.',
  interiorMirror: 'Turn the head to the mirror in the middle: a little to the right and up.',
  leftMirror: 'Turn the head to the left mirror.',
  rightMirror: 'Turn the head to the right mirror.',
  leftShoulder: 'Look over your left shoulder, as far as it is comfortable.',
  rightShoulder: 'Look over your right shoulder, as far as it is comfortable.',
};
const TROUBLE: Record<Trouble, string> = {
  noFace: 'No face is in the picture. Move into the middle, or take away what covers it.',
  manyFaces: 'More than one face is in the picture. Only the driver may be there.',
  unsure: 'The face is hard to see. More light from the front helps; glasses are no problem, reflections on them can be.',
  moving: 'Keep the head still for a moment.',
  wrongSide: 'The camera sees a turn to the other side. If you did turn as asked, switch on “Camera swaps left and right”.',
  tooSmall: 'Turn a little farther. If you cannot, skip this position.',
  sameAsMirror: 'Turn farther than for the mirror on this side. If you cannot, skip this position.',
};
interface Saved { calibration: Calibration; swap: boolean }

function load(): Saved | null {
  try {
    const data = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null;
    const calibration = readCalibration(data?.calibration);
    return calibration && { calibration, swap: data?.swap === true };
  } catch {
    return null;
  }
}

/** The part of the settings about looking: the choice of a device, the camera with its explanation, and the calibration */
export class ObservationPanel {
  readonly tracker: HeadTracker;
  private swap: boolean;
  private isCalibrated: boolean;
  private calibrator: Calibrator | null = null;
  private preview: HTMLVideoElement | null = null;
  private mode: ObservationMode = 'keyboard';
  /** Gets each picture as numbers, after a swap of the sides; while somebody calibrates, nobody else does. */
  onSample: (sample: HeadSample) => void = () => {};

  constructor(readonly webcam = new Webcam()) {
    const saved = load();
    this.tracker = new HeadTracker(saved?.calibration ?? USUAL);
    this.swap = !!saved?.swap;
    this.isCalibrated = !!saved;
    webcam.onState = (state) => this.showState(state);
    webcam.onSample = (sample) => this.take(this.swap ? { ...sample, yaw: -sample.yaw } : sample);
    $('cameraSwitch').onclick = () => (webcam.state === 'on' || webcam.state === 'starting' || webcam.state === 'asking' ? webcam.stop() : void webcam.start());
    $('calibrate').onclick = () => (this.calibrator ? this.endCalibration() : this.beginCalibration());
    $('calibrateSkip').onclick = () => this.go(() => this.calibrator?.skip());
    $('calibrateBack').onclick = () => this.go(() => this.calibrator?.back());
    $('cameraPreview').onchange = () => this.showPreview();
    const swap = $<HTMLInputElement>('cameraSwap');
    swap.checked = this.swap;
    swap.onchange = () => {
      this.swap = swap.checked;
      // Angles that were measured the other way round are wrong now.
      this.use(USUAL, false);
      if (this.calibrator) this.beginCalibration();
    };
    for (const name of ['sensitivity', 'deadZone', 'smoothing'] as const) {
      const field = $<HTMLInputElement>(name);
      field.oninput = () => this.use({ ...this.tracker.calibration, [name]: Number(field.value) }, this.isCalibrated);
    }
    addEventListener('pagehide', () => webcam.stop());
    this.showNumbers();
    this.showState(webcam.state);
  }

  setMode(mode: ObservationMode) {
    this.mode = mode;
    const needs = usesWebcam(mode);
    $('cameraPart').hidden = !needs;
    if (!needs) {
      this.endCalibration();
      this.webcam.stop();
    }
  }

  /** The drive begins or goes on: a player who has chosen the camera has clicked for it. */
  begin() {
    if (usesWebcam(this.mode) && this.webcam.state === 'off') void this.webcam.start();
    this.tracker.reset();
  }

  /** Back in the menu, no camera stays on. */
  end() {
    this.endCalibration();
    this.webcam.stop();
  }

  /** Call it in each frame in which somebody looks: during a drive, and while the settings are open. */
  tick(isNeeded: boolean) {
    if (isNeeded || this.calibrator || this.preview) this.webcam.tick();
  }

  get isCalibrating() {
    return !!this.calibrator;
  }

  private take(sample: HeadSample) {
    const { calibrator } = this;
    if (!calibrator) return this.onSample(sample);
    calibrator.add(sample);
    this.showCalibration();
  }

  private use(calibration: Calibration, isCalibrated: boolean) {
    this.tracker.calibration = calibration;
    this.tracker.reset();
    this.isCalibrated = isCalibrated;
    try {
      localStorage.setItem(KEY, JSON.stringify({ calibration, swap: this.swap } satisfies Saved));
    } catch {
      // It works for this visit.
    }
    this.showNumbers();
  }

  private beginCalibration() {
    if (this.webcam.state !== 'on') return;
    this.calibrator = new Calibrator(this.tracker.calibration);
    this.showCalibration();
  }

  private endCalibration() {
    this.calibrator = null;
    this.showCalibration();
  }

  private go(move: () => void) {
    move();
    this.showCalibration();
  }

  private showCalibration() {
    const { calibrator } = this;
    if (calibrator && !calibrator.step) {
      const { result } = calibrator;
      this.calibrator = null;
      if (result) this.use(result, true);
      $('calibrateText').textContent = 'Done. Try it: the line below says where you look.';
    }
    const { step } = this.calibrator ?? {};
    $('calibrateBox').hidden = !step;
    $('calibrate').textContent = step ? 'Stop calibrating' : this.isCalibrated ? 'Calibrate again' : 'Calibrate';
    if (!step) return;
    const text = `${STEPS.indexOf(step) + 1} of ${STEPS.length}: ${WORDS[step]}`;
    // A screen reader says it again only when it changes.
    if ($('calibrateText').textContent !== text) $('calibrateText').textContent = text;
    const trouble = this.calibrator!.trouble ? TROUBLE[this.calibrator!.trouble] : '';
    if ($('calibrateTrouble').textContent !== trouble) $('calibrateTrouble').textContent = trouble;
    $<HTMLProgressElement>('calibrateProgress').value = this.calibrator!.progress;
    $<HTMLButtonElement>('calibrateSkip').disabled = step === 'neutral';
    $<HTMLButtonElement>('calibrateBack').disabled = step === 'neutral';
  }

  /** Says in the settings where the player looks at the moment. */
  showGaze(text: string) {
    if ($('gazeNow').textContent !== text) $('gazeNow').textContent = text;
  }

  private showNumbers() {
    const { calibration } = this.tracker;
    for (const name of ['sensitivity', 'deadZone', 'smoothing'] as const) $<HTMLInputElement>(name).value = String(calibration[name]);
    $('calibrate').textContent = this.isCalibrated ? 'Calibrate again' : 'Calibrate';
  }

  private showState(state: CameraState) {
    const isOn = state === 'on';
    $('cameraState').textContent = CAMERA_WORDS[state] + (isOn && !this.isCalibrated ? ' Please calibrate it once.' : '');
    $('cameraSwitch').textContent = isOn || state === 'starting' || state === 'asking' ? 'Switch the camera off' : 'Switch the camera on';
    $<HTMLButtonElement>('calibrate').disabled = !isOn;
    $<HTMLInputElement>('cameraPreview').disabled = !isOn;
    if (!isOn) {
      this.tracker.reset();
      $<HTMLInputElement>('cameraPreview').checked = false;
      this.endCalibration();
      this.showGaze('');
    }
    this.showPreview();
  }

  /** Only when somebody asks for it, and turned round like a mirror: so left is left. The angles do not come from this picture. */
  private showPreview() {
    const wanted = $<HTMLInputElement>('cameraPreview').checked && this.webcam.stream;
    if (!wanted) {
      if (this.preview) this.preview.srcObject = null;
      this.preview?.remove();
      this.preview = null;
      return;
    }
    if (this.preview) return;
    this.preview = Object.assign(document.createElement('video'), { muted: true, playsInline: true, autoplay: true, srcObject: wanted });
    this.preview.className = 'cameraPreview';
    this.preview.setAttribute('aria-label', 'Your camera, turned round like a mirror');
    $('previewPlace').append(this.preview);
  }
}
