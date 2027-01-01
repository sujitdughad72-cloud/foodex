import type { AlertSeverity } from '../shared/types';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => undefined);
  }
  return sharedAudioCtx;
}

export function playFloodAlertTone(severity: AlertSeverity): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const isDanger = severity === 'DANGER';
    const pulses = isDanger ? 3 : 2;
    const baseFreq = isDanger ? 880 : 620;
    const duration = isDanger ? 0.18 : 0.14;
    const gap = isDanger ? 0.11 : 0.12;
    const startAt = ctx.currentTime + 0.02;

    for (let i = 0; i < pulses; i++) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = isDanger ? 'sawtooth' : 'sine';
      osc.frequency.setValueAtTime(baseFreq, startAt + i * (duration + gap));
      gain.gain.setValueAtTime(0.001, startAt + i * (duration + gap));
      gain.gain.exponentialRampToValueAtTime(0.14, startAt + i * (duration + gap) + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, startAt + i * (duration + gap) + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(startAt + i * (duration + gap));
      osc.stop(startAt + i * (duration + gap) + duration + 0.02);
    }
  } catch {
    // Browser autoplay policy may block audio until user interacts
  }
}

export function triggerFloodVibration(severity: AlertSeverity): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    const pattern = severity === 'DANGER' ? [400, 150, 400, 150, 600] : [200, 100, 200];
    navigator.vibrate(pattern);
  } catch {
    // Ignore unsupported vibration API errors
  }
}
