/*
 * YEH FILE KYA KARTI HAI: QR order ke alert ki ghanti.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - unlockSound: browser mein awaaz chalu karta hai
 * - soundBlocked: awaaz band hai ya nahi batata hai
 * - ring: tez ghanti bajata hai
 */

let audio: AudioContext | undefined;

/** Browsers keep sound off until the page has been touched once. */
export function unlockSound() {
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') void audio.resume();
  } catch {}
}

export const soundBlocked = () => audio?.state !== 'running';

/** Louder and longer than the kitchen chime, so the two cannot be confused. */
export function ring() {
  unlockSound();
  if (!audio || audio.state !== 'running') return;
  const start = audio.currentTime;
  const notes = [988, 1319, 988, 1319, 1568];
  for (const [i, freq] of notes.entries()) {
    const at = start + i * 0.17;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.6, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.3);
    osc.connect(gain).connect(audio.destination);
    osc.start(at);
    osc.stop(at + 0.32);
  }
}
