import { getSettings } from './settings';

/**
 * Звук без ассетов: короткие сигналы синтезируются WebAudio. Так игра остаётся одним
 * html-файлом и не тянет за собой звуковые файлы.
 */
export type SoundName = 'tap' | 'mega' | 'blocked' | 'ok' | 'error' | 'quota' | 'radar';

let ctx: AudioContext | null = null;

function context(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const ctor = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
    ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!ctor) return null;
  if (!ctx) {
    try {
      ctx = new ctor();
    } catch {
      return null;
    }
  }
  // Браузер держит звук выключенным, пока игрок не коснулся экрана.
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
  return ctx;
}

function tone(audio: AudioContext, freq: number, start: number, duration: number, gain: number, type: OscillatorType): void {
  const osc = audio.createOscillator();
  const amp = audio.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), start + 0.01);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(amp);
  amp.connect(audio.destination);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

/** Проигрывает сигнал, если звук включён в настройках. */
export function play(name: SoundName): void {
  const { sound, volume } = getSettings();
  if (!sound || volume <= 0) return;
  const audio = context();
  if (!audio) return;
  const t = audio.currentTime;
  const v = volume;
  if (name === 'tap') {
    // Лёгкий разнобой по высоте, чтобы частые тапы не превращались в гул.
    tone(audio, 500 + Math.random() * 80, t, 0.06, 0.22 * v, 'triangle');
  } else if (name === 'mega') {
    tone(audio, 660, t, 0.09, 0.28 * v, 'triangle');
    tone(audio, 990, t + 0.07, 0.16, 0.28 * v, 'triangle');
  } else if (name === 'radar') {
    // Короткий свип вверх: радар «сканирует» астероид и находит жилу.
    tone(audio, 420, t, 0.12, 0.2 * v, 'sine');
    tone(audio, 760, t + 0.1, 0.16, 0.22 * v, 'sine');
  } else if (name === 'blocked') {
    tone(audio, 170, t, 0.14, 0.2 * v, 'square');
  } else if (name === 'ok') {
    tone(audio, 700, t, 0.08, 0.22 * v, 'sine');
    tone(audio, 940, t + 0.08, 0.14, 0.22 * v, 'sine');
  } else if (name === 'error') {
    tone(audio, 230, t, 0.18, 0.2 * v, 'sawtooth');
  } else {
    [523, 659, 784].forEach((freq, i) => tone(audio, freq, t + i * 0.09, 0.18, 0.28 * v, 'triangle'));
  }
}
