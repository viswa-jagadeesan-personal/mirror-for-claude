// Stand-in for the Mac helper (mac_audio.swift) in tests on any system: writes
// 16 kHz 16-bit mono to standard output at real speed: two bursts of loud sound
// (1.2 s each, like two sentences) with 1.2 s of quiet after each, then quiet
// until it is stopped. MIRROR_STANDIN_FAIL=permission plays a refused permission.
if (process.env.MIRROR_STANDIN_FAIL === 'permission') { process.stderr.write('permission or start failed: The user declined TCCs for application\n'); process.exit(1); }
process.stderr.write('capturing\n');
const piece = (loud) => { const b = Buffer.alloc(3200); if (loud) for (let i = 0; i < 1600; i++) b.writeInt16LE(Math.round((Math.random() * 2 - 1) * 0.3 * 32767), i * 2); return b; };
const plan = []; for (let k = 0; k < 2; k++) { for (let i = 0; i < 12; i++) plan.push(true); for (let i = 0; i < 12; i++) plan.push(false); }
let at = 0;
setInterval(() => { process.stdout.write(piece(at < plan.length && plan[at])); at++; }, 100);
