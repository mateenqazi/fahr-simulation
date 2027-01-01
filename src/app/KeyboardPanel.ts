import { t } from '../i18n';
import { $, h } from './dom';
import { bindable, keyboard, keyLabel, readLayout, type Command } from './keymap';

export const labels: Record<Command, string> = {
  throttle: 'Accelerator', brake: 'Brake', hardBrake: 'Brake hard', left: 'Steer left', right: 'Steer right',
  handbrake: 'Parking brake', reverse: 'Reverse', clutch: 'Clutch', down: 'Shift down', up: 'Shift up',
  0: 'Neutral', 1: 'Gear 1', 2: 'Gear 2', 3: 'Gear 3', 4: 'Gear 4', 5: 'Gear 5', 6: 'Gear 6',
  restart: 'Restart engine', signalLeft: 'Signal left', signalRight: 'Signal right',
  lookLeft: 'Left shoulder', lookRight: 'Right shoulder', mirror: 'Look into the mirror', far: 'Look far ahead',
  camera: 'Change the camera', lights: 'Headlights', mainBeam: 'Main beam', flash: 'Flash headlights',
  wipers: 'Wipers', repeat: 'Hear the direction again', pause: 'Pause / resume', intro: 'Skip intro',
};
const groups: [string, Command[]][] = [
  ['Driving', ['throttle', 'brake', 'hardBrake', 'left', 'right', 'handbrake', 'reverse']],
  ['Manual', ['clutch', 0, 1, 2, 3, 4, 5, 6, 'down', 'up', 'restart']],
  ['Looking', ['lookLeft', 'lookRight', 'mirror', 'far', 'camera']],
  ['Signals and lights', ['signalLeft', 'signalRight', 'lights', 'mainBeam', 'flash', 'wipers']],
  ['Other controls', ['repeat', 'pause', 'intro']],
];

export function connectKeyboard() {
  const panel = $('groupKeys');
  const refresh: (() => void)[] = [];
  const notice = h('div', { role: 'status', class: 'keyNotice' });
  function update() {
    for (const render of refresh) render();
    $('skipEntry').querySelector('kbd')!.textContent = keyboard.label('intro');
  }
  function save() {
    update();
    notice.textContent = keyboard.save() ? t('Keys saved') : t('Storage unavailable. Changes apply for this visit only.');
  }
  function slotButton(id: Command, slot: 0 | 1) {
    const button = h('button', { type: 'button', class: 'second' });
    const render = () => {
      const code = keyboard.keys(id)[slot];
      button.textContent = code ? keyLabel(code) : '＋';
      button.setAttribute('aria-label', [t(labels[id]), t(slot ? 'Alternate' : 'Primary'), code ? keyLabel(code) : t('Unassigned')].join(', '));
      button.setAttribute('aria-pressed', 'false');
    };
    refresh.push(render);
    button.onclick = () => {
      button.focus();
      button.setAttribute('aria-pressed', 'true');
      button.textContent = '…';
      notice.textContent = t('Press a key. Delete clears it. Esc cancels.');
    };
    button.onblur = () => {
      if (button.ariaPressed === 'true') {
        render();
        notice.textContent = '';
      }
    };
    button.onkeydown = e => {
      if (button.ariaPressed !== 'true' || e.code === 'Tab') return;
      e.stopPropagation();
      if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
      e.preventDefault();
      if (e.repeat) return;
      if (e.code === 'Escape') {
        render();
        notice.textContent = '';
        return;
      }
      const code = ['Delete', 'Backspace'].includes(e.code) ? '' : e.code;
      if (!e.code || (code && !bindable(code))) {
        notice.textContent = t('Unsupported key. Choose another key.');
        return;
      }
      const conflict = keyboard.assign(id, slot, code);
      if (conflict !== undefined) {
        notice.textContent = t('Already used for {action}. Clear that binding first.', { action: t(labels[conflict]) });
        return;
      }
      save();
    };
    return button;
  }
  panel.append(h('p', {}, 'Select a key to change it. Esc always pauses.'),
    h('button', { class: 'second', onclick: () => {
      if (!confirm(t('Restore all default keys?'))) return;
      keyboard.reset();
      save();
    } }, 'Restore default keys'), notice);
  for (const [heading, ids] of groups) {
    panel.append(h('h3', {}, heading));
    for (const id of ids) {
      panel.append(h('div', { class: 'keyRow' }, h('span', {}, labels[id]), slotButton(id, 0), slotButton(id, 1)));
    }
  }
  update();
  void readLayout().then(() => {
    if (!panel.querySelector('[aria-pressed=true]')) update();
  });
}
