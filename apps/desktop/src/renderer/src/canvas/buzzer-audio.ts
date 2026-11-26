const MUTE_KEY = 'sim.muted';

/** Plays each buzzer's tone through Web Audio; one square-wave oscillator per buzzer element. */
class BuzzerAudio {
  private ctx: AudioContext | null = null;
  private readonly voices = new Map<HTMLElement, { osc: OscillatorNode; gain: GainNode }>();
  private mutedState = localStorage.getItem(MUTE_KEY) === '1';
  private readonly listeners = new Set<() => void>();

  get muted(): boolean {
    return this.mutedState;
  }

  setMuted(muted: boolean): void {
    this.mutedState = muted;
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    if (muted) for (const el of [...this.voices.keys()]) this.set(el, 0);
    this.listeners.forEach((l) => l());
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Number of buzzers currently sounding (used by the self-test). */
  get activeVoices(): number {
    return this.voices.size;
  }

  get contextState(): string {
    return this.ctx?.state ?? 'none';
  }

  set(el: HTMLElement, frequency: number): void {
    const voice = this.voices.get(el);
    if (frequency <= 0 || this.mutedState) {
      if (!voice) return;
      voice.gain.gain.setTargetAtTime(0, voice.osc.context.currentTime, 0.005);
      voice.osc.stop(voice.osc.context.currentTime + 0.05);
      this.voices.delete(el);
      return;
    }
    if (voice) {
      voice.osc.frequency.setTargetAtTime(frequency, voice.osc.context.currentTime, 0.002);
      return;
    }
    this.ctx ??= new AudioContext();
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.value = frequency;
    gain.gain.value = 0.06; // square waves are loud; keep it gentle
    osc.connect(gain).connect(this.ctx.destination);
    osc.start();
    this.voices.set(el, { osc, gain });
  }
}

export const buzzerAudio = new BuzzerAudio();
(window as unknown as { __buzzerAudio: BuzzerAudio }).__buzzerAudio = buzzerAudio;
