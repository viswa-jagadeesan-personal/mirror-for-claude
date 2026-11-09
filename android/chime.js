// The Mirror for Claude app's own alert sound: a short two-note chime made here as a
// WAV (no sound files to ship). The app plays it through its alert channel, so
// alerts ring even when the phone's default notification tone is set to None
// (seen on the Redmi on 2026-11-08: notification_sound=null, every app using
// the default tone was silent).
//   require('./chime').wav() -> Buffer (16-bit mono PCM WAV, ~0.7 s)
const RATE = 22050;

function wav() {
  const notes = [{ f: 880, at: 0 }, { f: 1318.5, at: 0.16 }];   // A5 then E6
  const len = Math.round(RATE * 0.72);
  const pcm = new Float64Array(len);
  for (const n of notes) {
    const start = Math.round(n.at * RATE);
    for (let i = start; i < len; i++) {
      const t = (i - start) / RATE;
      const attack = Math.min(1, t / 0.006);              // no click at the start
      const env = attack * Math.exp(-t * 7.5);
      pcm[i] += env * (Math.sin(2 * Math.PI * n.f * t) + 0.28 * Math.sin(4 * Math.PI * n.f * t) + 0.08 * Math.sin(6 * Math.PI * n.f * t));
    }
  }
  let peak = 0; for (const v of pcm) peak = Math.max(peak, Math.abs(v));
  const data = Buffer.alloc(len * 2);
  for (let i = 0; i < len; i++) {
    const fade = i > len - 400 ? (len - i) / 400 : 1;     // no click at the end
    data.writeInt16LE(Math.round((pcm[i] / peak) * 0.85 * fade * 32767), i * 2);
  }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

module.exports = { wav, RATE };
