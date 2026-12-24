import type { Text } from '../core/exam';

/** Speaks German with a voice of this computer. Without one, the text on the screen has to do. */
export function speak(text: Text) {
  const synth = window.speechSynthesis;
  if (!synth) return;
  synth.cancel();
  const voice = synth.getVoices().find((v) => v.localService && v.lang.startsWith('de'));
  if (!voice) return;
  const line = new SpeechSynthesisUtterance(text.de);
  line.voice = voice;
  line.lang = voice.lang;
  synth.speak(line);
}

export const quiet = () => window.speechSynthesis?.cancel();
