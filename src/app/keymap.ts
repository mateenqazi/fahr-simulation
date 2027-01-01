import { language, t } from '../i18n';

// Physical codes keep held controls stable when Shift is used as the clutch.
const held = {
  throttle: ['ArrowUp', 'KeyW'], brake: ['ArrowDown', 'KeyS'], hardBrake: ['Space'],
  left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], clutch: ['ShiftLeft', 'ShiftRight'],
  lookLeft: ['KeyZ'], lookRight: ['KeyX'], mirror: ['KeyM'], far: ['KeyF'], flash: ['KeyG'],
};
const pressed = {
  handbrake: ['KeyH'], signalLeft: ['KeyQ'], signalRight: ['KeyE'], reverse: ['KeyR'],
  0: ['KeyN'], 1: ['Digit1'], 2: ['Digit2'], 3: ['Digit3'], 4: ['Digit4'], 5: ['Digit5'], 6: ['Digit6'],
  down: ['KeyJ'], up: ['KeyK'], restart: ['KeyT'], camera: ['KeyC'], repeat: ['KeyI'],
  lights: ['KeyL'], mainBeam: ['KeyB'], wipers: ['KeyP'],
};
export type Held = keyof typeof held;
export const isHeld = (id: Command): id is Held => Object.hasOwn(held, id);
export type Action = keyof typeof pressed;
const defaults = { ...held, ...pressed, pause: [], intro: ['Space', 'Enter'] };
export type Command = keyof typeof defaults;
export const commands: Command[] = Object.keys(defaults).map(id => /^\d$/.test(id) ? Number(id) : id) as Command[];
type Pair = [string, string];
type Layout = Record<Command, Pair>;
const storageKey = 'fahrsimulation-keys-v1';
const initial = () => Object.fromEntries(commands.map(id => [id, [defaults[id][0] ?? '', defaults[id][1] ?? '']])) as Layout;

// Keep browser shortcuts and menu navigation (Tab, Escape) available.
export const bindable = (code: string) => /^(Key[A-Z]|Digit\d|Arrow(Up|Down|Left|Right)|Shift(Left|Right)|Space|Enter|Home|End|PageUp|PageDown|Insert|Backquote|Minus|Equal|BracketLeft|BracketRight|Backslash|Semicolon|Quote|Comma|Period|Slash|Intl(Backslash|Ro|Yen)|Numpad(\d|Enter|Decimal|Add|Subtract|Multiply|Divide|Comma|Equal))$/.test(code);

type LayoutAPI = { getLayoutMap?: () => Promise<ReadonlyMap<string, string>> };
let characters: ReadonlyMap<string, string> | undefined;

/** Use printed characters when the browser exposes them, retaining physical codes for input. */
export async function readLayout() {
  const api = (navigator as Navigator & { keyboard?: LayoutAPI }).keyboard;
  try { characters = await api?.getLayoutMap?.(); }
  catch { /* The browser may block keyboard layout access. */ }
}

export function keyLabel(code: string) {
  const character = characters?.get(code);
  if (character?.trim() && !code.startsWith('Numpad')) return character.toUpperCase();
  const names: Record<string, string> = {
    ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Space: t('Space'),
    ShiftLeft: t('Left Shift'), ShiftRight: t('Right Shift'),
  };
  if (language() === 'de' && (code === 'KeyZ' || code === 'KeyY')) return code === 'KeyZ' ? 'Y' : 'Z';
  return names[code] ?? code.replace(/^(Key|Digit)/, '').replace('Numpad', 'Num·');
}

// Intro shortcuts may overlap driving keys. Pause is active in both contexts.
function overlaps(a: Command, b: Command) {
  return a === 'pause' || b === 'pause' || (a === 'intro') === (b === 'intro');
}

export class Keymap {
  private layout = initial();

  constructor(saved?: string | null) {
    try {
      const data = JSON.parse(saved ?? 'null');
      for (const id of commands) {
        const pair = data?.[id];
        if (!Array.isArray(pair) || pair.length !== 2 ||
          pair.some(code => typeof code !== 'string' || (code && !bindable(code)))) return;
        for (const code of pair) {
          if (code && (pair[0] === pair[1] || commands.some(other =>
            other !== id && overlaps(id, other) && data[other]?.includes(code)))) return;
        }
      }
      this.layout = data;
    } catch { /* Corrupt preferences leave the entire default layout intact. */ }
  }

  keys(id: Command): readonly string[] { return this.layout[id]; }
  label(id: Command) { return keyLabel(this.layout[id].find(Boolean) ?? '') || t('Unassigned'); }

  driving(code: string): Held | Action | undefined {
    if (!code) return;
    return commands.find((id): id is Held | Action => id !== 'intro' && id !== 'pause' && this.layout[id].includes(code));
  }

  assign(id: Command, slot: 0 | 1, code: string) {
    if (code && !bindable(code)) throw new Error('Unsupported key');
    if (code && this.layout[id][slot] !== code) {
      const conflict = commands.find(other => overlaps(id, other) && this.layout[other].includes(code));
      if (conflict !== undefined) return conflict;
    }
    this.layout[id][slot] = code;
  }

  reset() { this.layout = initial(); }

  save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(this.layout));
      return true;
    } catch { return false; }
  }
}

function load() {
  try { return new Keymap(localStorage.getItem(storageKey)); }
  catch { return new Keymap(); }
}
export const keyboard = load();
