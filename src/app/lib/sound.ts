/** Game sounds made on the spot with the Web Audio API, so there are no files to download. */

export type Sound = "dice" | "land" | "step" | "out" | "capture" | "home" | "six" | "turn" | "tick" | "win" | "lose";

const MUTE_KEY = "ludo-muted";
let context: AudioContext | null = null;

export const isMuted = () => typeof localStorage !== "undefined" && localStorage.getItem(MUTE_KEY) === "1";
export const setMuted = (muted: boolean) => localStorage.setItem(MUTE_KEY, muted ? "1" : "0");

function audio() {
  if (typeof window === "undefined" || !window.AudioContext) return null;
  context ??= new AudioContext();
  if (context.state === "suspended") void context.resume();
  return context;
}

/** Phones only allow sound after a touch, so call this once when a game screen opens. */
export function unlockSound() {
  const wake = () => void audio();
  window.addEventListener("pointerdown", wake, { once: true });
  return () => window.removeEventListener("pointerdown", wake);
}

/** One note: starts at `from` Hz, slides to `to`, and fades out. */
function note(ctx: AudioContext, at: number, from: number, to: number, seconds: number, type: OscillatorType = "sine", volume = 0.18) {
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();
  const start = ctx.currentTime + at;
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(from, start);
  oscillator.frequency.exponentialRampToValueAtTime(to, start + seconds);
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + seconds);
  oscillator.connect(gain).connect(ctx.destination);
  oscillator.start(start);
  oscillator.stop(start + seconds);
}

const tune = (ctx: AudioContext, notes: number[], gap: number, type: OscillatorType = "triangle") => notes.forEach((hz, i) => note(ctx, i * gap, hz, hz, gap * 2, type));

const SOUNDS: Record<Sound, (ctx: AudioContext) => void> = {
  dice: (ctx) => Array.from({ length: 9 }, (_, i) => note(ctx, i * 0.07, 190 + ((i * 137) % 260), 90, 0.05, "square", 0.09)),
  land: (ctx) => note(ctx, 0, 240, 80, 0.14, "triangle", 0.3),
  step: (ctx) => note(ctx, 0, 620, 420, 0.07, "triangle", 0.16),
  out: (ctx) => note(ctx, 0, 300, 900, 0.22, "triangle", 0.22),
  capture: (ctx) => {
    note(ctx, 0, 700, 90, 0.35, "sawtooth", 0.14);
    note(ctx, 0.3, 140, 60, 0.2, "square", 0.12);
  },
  home: (ctx) => tune(ctx, [659, 784, 988, 1319], 0.09),
  six: (ctx) => tune(ctx, [784, 1047], 0.09),
  turn: (ctx) => tune(ctx, [523, 784], 0.11, "sine"),
  tick: (ctx) => note(ctx, 0, 1200, 1200, 0.04, "sine", 0.1),
  win: (ctx) => tune(ctx, [523, 659, 784, 1047, 784, 1047, 1319], 0.13),
  lose: (ctx) => tune(ctx, [392, 330, 262, 196], 0.18, "sine"),
};

export function play(sound: Sound) {
  if (isMuted()) return;
  const ctx = audio();
  if (ctx) SOUNDS[sound](ctx);
}
