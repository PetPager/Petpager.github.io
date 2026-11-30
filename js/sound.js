// Little square-wave beeps, made on the fly (no sound files).
let ctx = null;
let muted = false;
try { muted = localStorage.getItem('petpager.muted') === '1'; } catch (e) { /* private mode */ }

export const isMuted = () => muted;
export function setMuted(m) {
  muted = m;
  try { localStorage.setItem('petpager.muted', m ? '1' : '0'); } catch (e) { /* ignore */ }
}

// iPhones only allow sound after a touch, so we wake the speaker on the first one.
export function unlock() {
  try {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state !== 'running') ctx.resume();
  } catch (e) { /* no audio */ }
}

function tone(freq, start, dur, type = 'square', vol = 0.05) {
  if (muted || !ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime + start;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(vol, t);
  g.gain.setValueAtTime(vol, t + dur * 0.8);
  g.gain.linearRampToValueAtTime(0, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t); o.stop(t + dur + 0.02);
}

export const key = () => tone(2200, 0, 0.035, 'square', 0.03);
export const no = () => { tone(330, 0, 0.12); tone(260, 0.14, 0.18); };
export const call = () => { tone(1900, 0, 0.07); tone(2400, 0.1, 0.07); tone(1900, 0.2, 0.07); tone(2400, 0.3, 0.09); };
export const eat = () => { tone(900, 0, 0.05); tone(700, 0.25, 0.05); tone(900, 0.5, 0.05); };
export const happy = () => [1047, 1319, 1568, 2093].forEach((f, i) => tone(f, i * 0.09, 0.08));
export const sad = () => [784, 659, 523, 392].forEach((f, i) => tone(f, i * 0.16, 0.14, 'triangle', 0.08));
export const jingle = () => [784, 988, 1175, 988, 1568].forEach((f, i) => tone(f, i * 0.11, 0.1));
export const flip = () => { tone(1400, 0, 0.03); tone(1800, 0.05, 0.04); };

// Number keys play two-tone dial sounds, like an old phone keypad.
const ROWS = [697, 770, 852, 941];
const COLS = [1209, 1336, 1477];
export function dial(i) {
  tone(ROWS[Math.floor(i / 3)], 0, 0.12, 'sine', 0.06);
  tone(COLS[i % 3], 0, 0.12, 'sine', 0.06);
}
