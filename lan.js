// Phone over Wi-Fi helpers for mirror_web.js (plain Node, any system).
//  - pickAddresses(): this computer's home-network addresses, best first.
//    Windows adds virtual adapters for WSL, Hyper-V, Docker, VirtualBox and
//    VMware; a phone can never reach those, and Node lists them first (the QR
//    code once pointed at WSL's 172.21.96.1 instead of the Wi-Fi's 192.168.1.8).
//  - firewall(): on Windows, whether the firewall lets this Node in on the
//    network type of the current Wi-Fi (Public / Private / Domain), asked
//    through PowerShell so it works in any Windows language (netsh's words
//    are translated). About 2.5 s, so it runs in the background.
const os = require('os');
const fs = require('fs');
const { execFile } = require('child_process');

const VIRTUAL = /vethernet|\bwsl\b|hyper-v|docker|virtualbox|vbox|vmware|vmnet|loopback|bluetooth|^veth|^br-|^virbr|^lxc|^lxd/i;
const WIRELESS = /wi-?fi|wlan|wireless|^wl|^en0$/i;

function pickAddresses(ifaces = os.networkInterfaces()) {
  const all = [];
  for (const [name, list] of Object.entries(ifaces || {})) {
    for (const i of list || []) if (i && (i.family === 'IPv4' || i.family === 4) && !i.internal && !/^169\.254\./.test(i.address)) all.push({ name, ip: i.address });
  }
  const real = all.filter((a) => !VIRTUAL.test(a.name));
  const rank = (a) => (WIRELESS.test(a.name) ? 0 : 2) + (/^192\.168\./.test(a.ip) ? 0 : /^10\./.test(a.ip) ? 0.5 : /^172\.(1[6-9]|2\d|3[01])\./.test(a.ip) ? 0.7 : 1);
  return (real.length ? real : all).map((a, n) => ({ ...a, n })).sort((a, b) => rank(a) - rank(b) || a.n - b.n).map(({ name, ip }) => ({ name, ip }));
}

// { checked, category, firewallOn, allow: [...], block: [...], verdict }
// verdict: 'allowed' | 'blocked' | 'ask' (Windows will ask once) | 'off' | 'unknown'
function firewall(done, program = process.execPath) {
  if (process.platform !== 'win32' && !process.env.MIRROR_FIREWALL_FAKE) return done({ checked: false, verdict: 'unknown' });
  if (process.env.MIRROR_FIREWALL_FAKE) { try { return done(judge(JSON.parse(process.env.MIRROR_FIREWALL_FAKE))); } catch { return done({ checked: false, verdict: 'unknown' }); } }
  let real = program; try { real = fs.realpathSync.native(program); } catch {}
  const ps = `$ErrorActionPreference='SilentlyContinue'
$c = Get-NetConnectionProfile | Where-Object { $_.IPv4Connectivity -ne 'Disconnected' } | Select-Object -First 1
$cat = "$($c.NetworkCategory)"; if ($cat -eq 'DomainAuthenticated') { $cat = 'Domain' }
$on = $true; if ($cat) { $on = [bool](Get-NetFirewallProfile -Name $cat).Enabled }
$r = @(Get-NetFirewallApplicationFilter -Program $env:MIRROR_NODE | Get-NetFirewallRule | Where-Object { "$($_.Enabled)" -eq 'True' -and "$($_.Direction)" -eq 'Inbound' } | ForEach-Object { @{ profile = "$($_.Profile)"; action = "$($_.Action)" } })
@{ category = $cat; firewallOn = $on; rules = $r } | ConvertTo-Json -Compress -Depth 4`;
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 15000, env: { ...process.env, MIRROR_NODE: real } }, (err, out) => {
    if (err) return done({ checked: false, verdict: 'unknown' });
    try { done(judge(JSON.parse(String(out).trim()))); } catch { done({ checked: false, verdict: 'unknown' }); }
  });
}
function judge(raw) {
  const rules = Array.isArray(raw.rules) ? raw.rules : raw.rules ? [raw.rules] : [];
  const cat = String(raw.category || '');
  const covers = (p) => /any/i.test(p) || (cat && new RegExp(`\\b${cat}\\b`, 'i').test(p));
  const allow = rules.filter((r) => /allow/i.test(r.action)).map((r) => r.profile);
  const block = rules.filter((r) => /block/i.test(r.action)).map((r) => r.profile);
  let verdict = 'ask';
  if (raw.firewallOn === false) verdict = 'off';
  else if (block.some(covers)) verdict = 'blocked';          // a Block rule wins in Windows' firewall
  else if (allow.some(covers)) verdict = 'allowed';
  return { checked: true, category: cat || 'unknown', firewallOn: raw.firewallOn !== false, allow, block, verdict };
}

module.exports = { pickAddresses, firewall, judge };
