import { connectKeyboard } from './KeyboardPanel';
import { $ } from './dom';
import { renewWeather } from './weatherAge';

/**
 * Everything that is not important enough for the main page. It lies over the menu or the pause and leaves the screen
 * below as it is, so a drive that waits is not touched.
 */
export class SettingsPanel {
  private readonly root = $('settings');
  private readonly tabs = [...this.root.querySelectorAll<HTMLElement>('[role=tab]')];
  private opener: HTMLElement | null = null;

  constructor() {
    renewWeather();
    connectKeyboard();
    $('closeSettings').onclick = () => this.close();
    for (const tab of this.tabs) {
      tab.onclick = () => this.choose(tab);
      tab.onkeydown = (e) => this.move(e, tab);
    }
  }

  get isOpen() {
    return !!this.opener;
  }

  /** `isDriving` leaves only what can change in the middle of a drive. */
  open(opener: HTMLElement, isDriving: boolean) {
    this.opener = opener;
    this.root.toggleAttribute('data-driving', isDriving);
    for (const tab of this.tabs) tab.toggleAttribute('hidden', isDriving && !tab.hasAttribute('data-while-driving'));
    document.body.dataset.settings = '';
    const chosen = this.shown.find((tab) => tab.ariaSelected === 'true') ?? this.shown[0];
    this.choose(chosen);
    chosen.focus();
  }

  /** The keyboard goes on where it was before. */
  close() {
    delete document.body.dataset.settings;
    this.opener?.focus();
    this.opener = null;
  }

  private get shown() {
    return this.tabs.filter((tab) => !tab.hasAttribute('hidden'));
  }

  private choose(chosen: HTMLElement) {
    for (const tab of this.tabs) {
      tab.ariaSelected = String(tab === chosen);
      // The Tab key reaches only the chosen one; the arrows reach the others.
      tab.tabIndex = tab === chosen ? 0 : -1;
      $(tab.getAttribute('aria-controls')!).toggleAttribute('hidden', tab !== chosen);
    }
  }

  private move(e: KeyboardEvent, from: HTMLElement) {
    const { shown } = this;
    const at = shown.indexOf(from);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1 + shown.length, Home: 0, End: shown.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const tab = shown[to % shown.length];
    this.choose(tab);
    tab.focus();
  }
}
