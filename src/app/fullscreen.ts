import { t } from '../i18n';

const KEY = 'fahrsimulation-fullscreen';

/** Chrome can give the Esc key to the page. Then a short press only pauses, and holding it leaves the full screen. */
type Keyboard = { lock?: (keys: string[]) => Promise<void>; unlock?: () => void };

/**
 * A drive begins in full screen until the player leaves it. From then on, it stays a window until the player presses
 * the button again. Phones without full screen show no button.
 */
export class FullScreen {
  private wanted = true;
  private readonly keyboard = (globalThis.navigator as (Navigator & { keyboard?: Keyboard }) | undefined)?.keyboard;

  /** `onLeave` is called when the player has left the full screen, not with a button of the game. */
  constructor(private readonly buttons: readonly HTMLElement[], onLeave: () => void) {
    try {
      this.wanted = localStorage.getItem(KEY) !== 'off';
    } catch {
      // Not remembered, but it works for this visit.
    }
    let byButton = false;
    for (const button of buttons) {
      button.toggleAttribute('hidden', !document.fullscreenEnabled);
      button.onclick = () => {
        byButton = this.isOn;
        this.remember(!this.isOn);
        if (this.isOn) void document.exitFullscreen();
        else this.enter();
      };
    }
    document.addEventListener('fullscreenchange', () => {
      this.name();
      if (this.isOn) return;
      this.keyboard?.unlock?.();
      if (!byButton) {
        this.remember(false);
        onLeave();
      }
      byButton = false;
    });
    this.name();
  }

  get isOn() {
    return !!document.fullscreenElement;
  }

  /** At the start of a drive. The browser allows it only directly after a click or a key. */
  begin() {
    if (this.wanted && !this.isOn && document.fullscreenEnabled) this.enter();
  }

  private enter() {
    document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(() => this.keyboard?.lock?.(['Escape'])).catch(() => {
      // The browser does not want to: the drive works in the window, too.
    });
  }

  private remember(wanted: boolean) {
    this.wanted = wanted;
    try {
      localStorage.setItem(KEY, wanted ? 'on' : 'off');
    } catch {
      // As above
    }
  }

  private name() {
    for (const button of this.buttons) button.textContent = t(this.isOn ? 'Leave full screen' : 'Full screen');
  }
}
