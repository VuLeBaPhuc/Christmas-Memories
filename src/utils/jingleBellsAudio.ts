// Synthesized warm music-box arrangement of "Jingle Bells" using the Web Audio API.
// Zero external asset dependency, loops seamlessly, and respects comfortable volume limits.

const MASTER_VOLUME = 0.16;
const BEAT_SEC = 0.48; // ~125 BPM cozy music-box pacing
const LOOKAHEAD_SEC = 0.25;
const SCHEDULER_INTERVAL_MS = 80;

type NoteEvent = {
  /** Offset from loop start in beats */
  beat: number;
  /** Pitch in Hz */
  freq: number;
  /** Duration in beats */
  dur: number;
  /** Relative note velocity (0..1) */
  vel?: number;
};

type BassEvent = {
  beat: number;
  freq: number;
  dur: number;
  vel?: number;
};

const NOTE: Record<string, number> = {
  C3: 130.81,
  D3: 146.83,
  E3: 164.81,
  F3: 174.61,
  G3: 196.0,
  A3: 220.0,
  B3: 246.94,
  C4: 261.63,
  D4: 293.66,
  E4: 329.63,
  F4: 349.23,
  G4: 392.0,
  A4: 440.0,
  B4: 493.88,
  C5: 523.25,
  D5: 587.33,
  E5: 659.25,
  F5: 698.46,
  G5: 783.99,
};

// Classic "Jingle Bells" chorus in C major (bars 1-8 + bars 9-16)

const MELODY: NoteEvent[] = [
  // Bar 1: Jin-gle bells
  { beat: 0, freq: NOTE.E5, dur: 0.9, vel: 0.95 },
  { beat: 1, freq: NOTE.E5, dur: 0.9, vel: 0.85 },
  { beat: 2, freq: NOTE.E5, dur: 1.85, vel: 1.0 },
  // Bar 2: Jin-gle bells
  { beat: 4, freq: NOTE.E5, dur: 0.9, vel: 0.95 },
  { beat: 5, freq: NOTE.E5, dur: 0.9, vel: 0.85 },
  { beat: 6, freq: NOTE.E5, dur: 1.85, vel: 1.0 },
  // Bar 3: Jin-gle all the way
  { beat: 8, freq: NOTE.E5, dur: 0.9, vel: 0.95 },
  { beat: 9, freq: NOTE.G5, dur: 0.9, vel: 1.0 },
  { beat: 10, freq: NOTE.C5, dur: 1.35, vel: 0.9 },
  { beat: 11.5, freq: NOTE.D5, dur: 0.5, vel: 0.82 },
  // Bar 4: way...
  { beat: 12, freq: NOTE.E5, dur: 3.6, vel: 1.0 },

  // Bar 5: Oh what fun it
  { beat: 16, freq: NOTE.F5, dur: 0.9, vel: 0.95 },
  { beat: 17, freq: NOTE.F5, dur: 0.9, vel: 0.85 },
  { beat: 18, freq: NOTE.F5, dur: 1.35, vel: 0.95 },
  { beat: 19.5, freq: NOTE.F5, dur: 0.5, vel: 0.8 },
  // Bar 6: is to ride in a
  { beat: 20, freq: NOTE.F5, dur: 0.9, vel: 0.9 },
  { beat: 21, freq: NOTE.E5, dur: 0.9, vel: 0.9 },
  { beat: 22, freq: NOTE.E5, dur: 0.9, vel: 0.85 },
  { beat: 23, freq: NOTE.E5, dur: 0.45, vel: 0.78 },
  { beat: 23.5, freq: NOTE.E5, dur: 0.45, vel: 0.8 },
  // Bar 7 (Phrase A): one-horse o-pen sleigh!
  { beat: 24, freq: NOTE.E5, dur: 0.9, vel: 0.92 },
  { beat: 25, freq: NOTE.D5, dur: 0.9, vel: 0.88 },
  { beat: 26, freq: NOTE.D5, dur: 0.9, vel: 0.85 },
  { beat: 27, freq: NOTE.E5, dur: 0.9, vel: 0.95 },
  // Bar 8: sleigh! (hey)
  { beat: 28, freq: NOTE.D5, dur: 1.85, vel: 0.96 },
  { beat: 30, freq: NOTE.G5, dur: 1.75, vel: 0.9 },
];

// Second half of chorus (bars 9-16) resolves cleanly on tonic C5
const TOTAL_LOOP_BEATS = 64;

const MELODY_PART_2: NoteEvent[] = [
  ...MELODY.slice(0, -6).map((n) => ({ ...n, beat: n.beat + 32 })),
  // Final resolution: one-horse o-pen sleigh!
  { beat: 56, freq: NOTE.G5, dur: 0.9, vel: 1.0 },
  { beat: 57, freq: NOTE.G5, dur: 0.9, vel: 0.92 },
  { beat: 58, freq: NOTE.F5, dur: 0.9, vel: 0.9 },
  { beat: 59, freq: NOTE.D5, dur: 0.9, vel: 0.9 },
  { beat: 60, freq: NOTE.C5, dur: 3.6, vel: 1.0 },
];

const ALL_MELODY: NoteEvent[] = [...MELODY, ...MELODY_PART_2];

const BASS_LINE: BassEvent[] = [
  // First 8 bars
  { beat: 0, freq: NOTE.C3, dur: 3.6, vel: 0.52 },
  { beat: 4, freq: NOTE.C3, dur: 3.6, vel: 0.48 },
  { beat: 8, freq: NOTE.C3, dur: 3.6, vel: 0.5 },
  { beat: 12, freq: NOTE.C3, dur: 3.6, vel: 0.5 },
  { beat: 16, freq: NOTE.F3, dur: 3.6, vel: 0.52 },
  { beat: 20, freq: NOTE.C3, dur: 3.6, vel: 0.5 },
  { beat: 24, freq: NOTE.D3, dur: 3.6, vel: 0.46 },
  { beat: 28, freq: NOTE.G3, dur: 3.6, vel: 0.52 },
  // Second 8 bars
  { beat: 32, freq: NOTE.C3, dur: 3.6, vel: 0.52 },
  { beat: 36, freq: NOTE.C3, dur: 3.6, vel: 0.48 },
  { beat: 40, freq: NOTE.C3, dur: 3.6, vel: 0.5 },
  { beat: 44, freq: NOTE.C3, dur: 3.6, vel: 0.5 },
  { beat: 48, freq: NOTE.F3, dur: 3.6, vel: 0.52 },
  { beat: 52, freq: NOTE.C3, dur: 3.6, vel: 0.5 },
  { beat: 56, freq: NOTE.G3, dur: 3.6, vel: 0.52 },
  { beat: 60, freq: NOTE.C3, dur: 3.8, vel: 0.56 },
];

// Gentle harmonic mid-chord sparkle on downbeats
const CHORDS: Array<{ beat: number; notes: number[] }> = [
  { beat: 0, notes: [NOTE.E4, NOTE.G4] },
  { beat: 4, notes: [NOTE.E4, NOTE.G4] },
  { beat: 8, notes: [NOTE.E4, NOTE.G4] },
  { beat: 12, notes: [NOTE.E4, NOTE.G4] },
  { beat: 16, notes: [NOTE.F4, NOTE.A4] },
  { beat: 20, notes: [NOTE.E4, NOTE.G4] },
  { beat: 24, notes: [NOTE.F4, NOTE.A4] },
  { beat: 28, notes: [NOTE.D4, NOTE.G4] },
  { beat: 32, notes: [NOTE.E4, NOTE.G4] },
  { beat: 36, notes: [NOTE.E4, NOTE.G4] },
  { beat: 40, notes: [NOTE.E4, NOTE.G4] },
  { beat: 44, notes: [NOTE.E4, NOTE.G4] },
  { beat: 48, notes: [NOTE.F4, NOTE.A4] },
  { beat: 52, notes: [NOTE.E4, NOTE.G4] },
  { beat: 56, notes: [NOTE.F4, NOTE.B4] },
  { beat: 60, notes: [NOTE.E4, NOTE.G4] },
];

let audioCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let noiseBuffer: AudioBuffer | null = null;
let schedulerId: number | null = null;
let fadeOutTimerId: number | null = null;
let isPlaying = false;
let loopStartTime = 0;
let lastScheduledStep = -1;

function ensureContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;

  if (!audioCtx || audioCtx.state === 'closed') {
    audioCtx = new Ctx();
    masterGain = audioCtx.createGain();
    masterGain.gain.setValueAtTime(0, audioCtx.currentTime);
    masterGain.connect(audioCtx.destination);
    noiseBuffer = createNoiseBuffer(audioCtx);
  }
  return audioCtx;
}

function createNoiseBuffer(ctx: AudioContext): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * 0.14);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

function playMusicBoxNote(ctx: AudioContext, dest: AudioNode, time: number, freq: number, durSec: number, vel: number) {
  const env = ctx.createGain();
  const peak = 0.28 * vel;
  env.gain.setValueAtTime(0.0001, time);
  env.gain.exponentialRampToValueAtTime(peak, time + 0.012);
  env.gain.exponentialRampToValueAtTime(0.0001, time + Math.max(0.28, durSec * 1.15));
  env.connect(dest);

  // Fundamental warm bell tone
  const osc1 = ctx.createOscillator();
  osc1.type = 'sine';
  osc1.frequency.setValueAtTime(freq, time);
  osc1.connect(env);
  osc1.start(time);
  osc1.stop(time + Math.max(0.32, durSec * 1.2));

  // Soft 2nd harmonic shimmer
  const harmonicGain = ctx.createGain();
  harmonicGain.gain.setValueAtTime(0.18, time);
  harmonicGain.connect(env);

  const osc2 = ctx.createOscillator();
  osc2.type = 'triangle';
  osc2.frequency.setValueAtTime(freq * 2, time);
  osc2.connect(harmonicGain);
  osc2.start(time);
  osc2.stop(time + Math.min(0.45, Math.max(0.22, durSec * 0.7)));
}

function playWarmBass(ctx: AudioContext, dest: AudioNode, time: number, freq: number, durSec: number, vel: number) {
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(420, time);
  filter.connect(dest);

  const env = ctx.createGain();
  const peak = 0.24 * vel;
  env.gain.setValueAtTime(0.0001, time);
  env.gain.linearRampToValueAtTime(peak, time + 0.06);
  env.gain.exponentialRampToValueAtTime(0.0001, time + durSec);
  env.connect(filter);

  const osc = ctx.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(freq, time);
  osc.connect(env);
  osc.start(time);
  osc.stop(time + durSec + 0.05);
}

function playSoftChord(ctx: AudioContext, dest: AudioNode, time: number, notes: number[]) {
  notes.forEach((freq) => {
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(0.06, time + 0.05);
    env.gain.exponentialRampToValueAtTime(0.0001, time + BEAT_SEC * 3.4);
    env.connect(dest);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, time);
    osc.connect(env);
    osc.start(time);
    osc.stop(time + BEAT_SEC * 3.5);
  });
}

function playSleighBell(ctx: AudioContext, dest: AudioNode, time: number, accent: boolean) {
  if (!noiseBuffer) return;

  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(accent ? 7600 : 6800, time);
  filter.Q.setValueAtTime(2.6, time);

  const env = ctx.createGain();
  const peak = accent ? 0.07 : 0.042;
  env.gain.setValueAtTime(0.0001, time);
  env.gain.linearRampToValueAtTime(peak, time + 0.008);
  env.gain.exponentialRampToValueAtTime(0.0001, time + 0.11);

  src.connect(filter);
  filter.connect(env);
  env.connect(dest);
  src.start(time);
  src.stop(time + 0.13);
}

function scheduleAhead() {
  if (!isPlaying || !audioCtx || !masterGain) return;
  const ctx = audioCtx;
  const dest = masterGain;
  const now = ctx.currentTime;
  const loopDurSec = TOTAL_LOOP_BEATS * BEAT_SEC;

  // Schedule on half-beat integer grid (0..TOTAL_LOOP_BEATS * 2 - 1)
  const totalHalfBeats = TOTAL_LOOP_BEATS * 2;
  const currentBeatFloat = (now - loopStartTime) / BEAT_SEC;
  const horizonBeatFloat = (now + LOOKAHEAD_SEC - loopStartTime) / BEAT_SEC;

  const startStep = Math.max(lastScheduledStep + 1, Math.floor(currentBeatFloat * 2));
  const endStep = Math.floor(horizonBeatFloat * 2);

  for (let step = startStep; step <= endStep; step += 1) {
    const loopIndex = Math.floor(step / totalHalfBeats);
    const localHalfBeat = step % totalHalfBeats;
    const localBeat = localHalfBeat / 2;
    const when = loopStartTime + loopIndex * loopDurSec + localBeat * BEAT_SEC;

    if (when < now - 0.05) continue;

    for (const note of ALL_MELODY) {
      if (Math.abs(note.beat - localBeat) < 0.001) {
        playMusicBoxNote(ctx, dest, when, note.freq, note.dur * BEAT_SEC, note.vel ?? 1);
      }
    }

    for (const bass of BASS_LINE) {
      if (Math.abs(bass.beat - localBeat) < 0.001) {
        playWarmBass(ctx, dest, when, bass.freq, bass.dur * BEAT_SEC, bass.vel ?? 0.5);
      }
    }

    for (const chord of CHORDS) {
      if (Math.abs(chord.beat - localBeat) < 0.001) {
        playSoftChord(ctx, dest, when, chord.notes);
      }
    }

    // Subtle sleigh bell jingle on every integer beat
    if (localHalfBeat % 2 === 0) {
      playSleighBell(ctx, dest, when, localHalfBeat % 8 === 0);
    }

    lastScheduledStep = step;
  }
}

export function startJingleBells(): void {
  const ctx = ensureContext();
  if (!ctx || !masterGain) return;

  if (fadeOutTimerId !== null) {
    window.clearTimeout(fadeOutTimerId);
    fadeOutTimerId = null;
  }

  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {
      // Ignore autoplay errors if blocked by browser policy
    });
  }

  if (isPlaying) return;

  isPlaying = true;
  loopStartTime = ctx.currentTime + 0.06;
  lastScheduledStep = -1;

  masterGain.gain.cancelScheduledValues(ctx.currentTime);
  masterGain.gain.setValueAtTime(Math.max(0.0001, masterGain.gain.value), ctx.currentTime);
  masterGain.gain.linearRampToValueAtTime(MASTER_VOLUME, ctx.currentTime + 0.45);

  scheduleAhead();
  schedulerId = window.setInterval(scheduleAhead, SCHEDULER_INTERVAL_MS);
}

export function stopJingleBells(): void {
  if (!isPlaying && schedulerId === null) return;

  isPlaying = false;
  if (schedulerId !== null) {
    window.clearInterval(schedulerId);
    schedulerId = null;
  }

  if (audioCtx && masterGain && audioCtx.state !== 'closed') {
    const now = audioCtx.currentTime;
    masterGain.gain.cancelScheduledValues(now);
    masterGain.gain.setValueAtTime(masterGain.gain.value, now);
    masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.32);

    fadeOutTimerId = window.setTimeout(() => {
      if (!isPlaying && masterGain && audioCtx && audioCtx.state !== 'closed') {
        masterGain.gain.setValueAtTime(0, audioCtx.currentTime);
      }
      fadeOutTimerId = null;
    }, 360);
  }
}
