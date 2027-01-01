const prompts = [
  'Hold {brake} and press {handbrake} to release the parking brake.',
  'When clear, ease up to about 20 km/h with {throttle}.',
  'Stay centred with {left} and {right}. Prepare to turn right.',
  'Check your mirror with {mirror} before signalling.',
  'Signal right with {signalRight} before the turn.',
  'Check your right shoulder with {lookRight}, then look ahead.',
  'Yield to people and traffic. Turn right when safe.',
  'Clear the junction, then brake to a safe stop with {brake}.',
];

export class FirstDrive {
  step = 0;
  private held = 0;
  private turns = 0;
  get done() { return this.step === prompts.length; }
  get message() { return (this.step + 1) + ' / ' + prompts.length + ' · ' + prompts[this.step]; }

  update(dt: number, s: { parked: boolean; speed: number; centred: boolean; mirror: boolean;
    signal: boolean; shoulder: boolean; turns: number; braking: boolean; clear: boolean }) {
    if (this.done) return;
    const ready = [!s.parked, s.speed >= 4.5, s.centred && s.speed > 1, s.mirror,
      s.signal, s.signal && s.shoulder, s.turns > this.turns, s.clear && s.braking && Math.abs(s.speed) < 0.1];
    if (this.step < 6) this.turns = s.turns;
    this.held = ready[this.step] ? this.held + dt : 0;
    if (this.held > 0 && this.held >= (this.step === 2 || this.step === 7 ? 1 : 0)) {
      this.step++;
      this.held = 0;
    }
  }
}
