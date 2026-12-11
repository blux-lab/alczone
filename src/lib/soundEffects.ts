let sharedCueCtx: AudioContext | null = null;

function getCueContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedCueCtx || sharedCueCtx.state === 'closed') {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    sharedCueCtx = new Ctor();
  }
  if (sharedCueCtx.state === 'suspended') {
    sharedCueCtx.resume().catch(() => {});
  }
  return sharedCueCtx;
}

function playTone(freq: number, durationMs: number, volume: number, delayMs = 0): void {
  const ctx = getCueContext();
  if (!ctx) return;
  const now = ctx.currentTime + delayMs / 1000;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationMs / 1000);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationMs / 1000 + 0.02);
}

export function playMessagePing(): void {
  playTone(680, 90, 0.05, 0);
  playTone(920, 120, 0.04, 65);
}

export function playVoiceJoinCue(): void {
  playTone(440, 110, 0.06, 0);
  playTone(660, 140, 0.06, 85);
}

export function playVoiceLeaveCue(): void {
  playTone(580, 110, 0.06, 0);
  playTone(390, 150, 0.05, 85);
}

export function playMuteCue(muted: boolean): void {
  playTone(muted ? 320 : 520, 75, 0.045, 0);
}
