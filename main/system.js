'use strict';
// Мониторинг CPU / RAM / температуры. FPS приходит только от игры (см. README: нужен мод-репортёр),
// поэтому здесь отдаём null, если данных нет.
const os = require('os');
const fs = require('fs');
const { execFile } = require('child_process');

let prev = null;
function cpuTimes() {
  let idle = 0, total = 0;
  for (const c of os.cpus()) { for (const k in c.times) total += c.times[k]; idle += c.times.idle; }
  return { idle, total };
}
function cpuUsage() {
  const cur = cpuTimes();
  if (!prev) { prev = cur; return 0; }
  const di = cur.idle - prev.idle, dt = cur.total - prev.total;
  prev = cur;
  return dt > 0 ? Math.round((1 - di / dt) * 100) : 0;
}

// Температура: Linux — /sys/class/thermal и hwmon; Windows — WMI (часто недоступно); macOS — нет без сторонних утилит.
function cpuTemp() {
  return new Promise((resolve) => {
    if (process.platform === 'linux') {
      try {
        const base = '/sys/class/thermal';
        const vals = [];
        for (const d of fs.readdirSync(base)) {
          if (!d.startsWith('thermal_zone')) continue;
          const v = parseInt(fs.readFileSync(`${base}/${d}/temp`, 'utf8'), 10);
          if (v > 0 && v < 150000) vals.push(v / 1000);
        }
        return resolve(vals.length ? Math.round(Math.max(...vals)) : null);
      } catch (_) { return resolve(null); }
    }
    if (process.platform === 'win32') {
      execFile('powershell', ['-NoProfile', '-Command', "(Get-CimInstance -Namespace root/wmi -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction SilentlyContinue | Select -First 1).CurrentTemperature"], { timeout: 4000 }, (e, out) => {
        const k = parseFloat(String(out || '').trim());
        resolve(!e && k > 0 ? Math.round(k / 10 - 273.15) : null);
      });
      return;
    }
    resolve(null);
  });
}

async function snapshot(childPid) {
  const total = os.totalmem(), free = os.freemem();
  const snap = { cpu: cpuUsage(), ramUsedMb: Math.round((total - free) / 1048576), ramTotalMb: Math.round(total / 1048576), temp: await cpuTemp(), cores: os.cpus().length, gameRssMb: null };
  if (childPid && process.platform === 'linux') {
    try {
      const m = /VmRSS:\s+(\d+) kB/.exec(fs.readFileSync(`/proc/${childPid}/status`, 'utf8'));
      if (m) snap.gameRssMb = Math.round(parseInt(m[1], 10) / 1024);
    } catch (_) {}
  }
  return snap;
}

function recommendedRam() {
  const totalMb = Math.round(os.totalmem() / 1048576);
  const rec = totalMb <= 4096 ? 2048 : totalMb <= 8192 ? 3072 : totalMb <= 16384 ? 6144 : 8192;
  return { totalMb, recommendedMb: rec, maxMb: Math.max(1024, totalMb - 1024) };
}

module.exports = { snapshot, recommendedRam };
