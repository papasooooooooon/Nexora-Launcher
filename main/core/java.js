'use strict';
// Автопоиск Java и подбор подходящей версии под Minecraft.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { P, ensureDir, download, osName } = require('./util');
const { unzipJar } = require('./zip');

const exe = process.platform === 'win32' ? 'java.exe' : 'java';

function candidateRoots() {
  const roots = new Set();
  const add = (p) => p && roots.add(p);
  add(process.env.JAVA_HOME);
  if (process.platform === 'win32') {
    for (const base of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], 'C:\\Program Files']) {
      if (!base) continue;
      for (const vendor of ['Java', 'Eclipse Adoptium', 'Microsoft', 'Zulu', 'BellSoft', 'Amazon Corretto', 'Semeru']) {
        const d = path.join(base, vendor);
        try { for (const n of fs.readdirSync(d)) add(path.join(d, n)); } catch (_) {}
      }
    }
  } else if (process.platform === 'darwin') {
    for (const d of ['/Library/Java/JavaVirtualMachines', path.join(process.env.HOME || '', 'Library/Java/JavaVirtualMachines')]) {
      try { for (const n of fs.readdirSync(d)) add(path.join(d, n, 'Contents', 'Home')); } catch (_) {}
    }
  } else {
    for (const d of ['/usr/lib/jvm', '/usr/java', '/opt/java', '/opt/jdk', path.join(process.env.HOME || '', '.sdkman/candidates/java')]) {
      try { for (const n of fs.readdirSync(d)) add(path.join(d, n)); } catch (_) {}
    }
  }
  try { for (const n of fs.readdirSync(P.runtimes())) add(path.join(P.runtimes(), n)); } catch (_) {}
  return [...roots];
}

function probe(javaPath) {
  return new Promise((resolve) => {
    execFile(javaPath, ['-version'], { timeout: 8000 }, (err, stdout, stderr) => {
      const out = String(stderr || '') + String(stdout || '');
      const m = out.match(/version "([^"]+)"/);
      if (!m) return resolve(null);
      const raw = m[1];
      const major = raw.startsWith('1.') ? parseInt(raw.split('.')[1], 10) : parseInt(raw.split('.')[0], 10);
      resolve({ path: javaPath, version: raw, major, is64: /64-Bit/i.test(out) });
    });
  });
}

async function findJava() {
  const paths = new Set();
  for (const r of candidateRoots()) {
    const p = path.join(r, 'bin', exe);
    if (fs.existsSync(p)) paths.add(p);
  }
  paths.add(exe); // из PATH
  const found = (await Promise.all([...paths].map(probe))).filter(Boolean);
  const seen = new Set();
  return found.filter(j => { const k = j.major + j.path; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => b.major - a.major);
}

// Требуемая major-версия Java для версии Minecraft.
function requiredJava(versionJson, mcVersion) {
  if (versionJson && versionJson.javaVersion && versionJson.javaVersion.majorVersion) return versionJson.javaVersion.majorVersion;
  const m = /^(\d+)\.(\d+)/.exec(mcVersion || '');
  if (!m) return 8;
  const minor = parseInt(m[2], 10);
  if (minor >= 21) return 21;
  if (minor === 20 && /^1\.20\.[5-9]/.test(mcVersion)) return 21;
  if (minor >= 18) return 17;
  if (minor === 17) return 16;
  return 8;
}

function pickJava(list, needMajor) {
  const exact = list.find(j => j.major === needMajor);
  if (exact) return exact;
  // Старым версиям (≤1.16, нужна Java 8) более новая Java не подходит: ломаются загрузчики классов.
  if (needMajor <= 8) return null;
  const higher = list.filter(j => j.major > needMajor).sort((a, b) => a.major - b.major)[0];
  return higher || null;
}

// ---------- автоустановка Java (Eclipse Temurin JRE с api.adoptium.net) ----------
function adoptiumUrl(major) {
  const os = { windows: 'windows', osx: 'mac', linux: 'linux' }[osName()];
  const arch = process.arch === 'arm64' ? 'aarch64' : process.arch === 'ia32' ? 'x32' : 'x64';
  return `https://api.adoptium.net/v3/binary/latest/${major}/ga/${os}/${arch}/jre/hotspot/normal/eclipse`;
}

// Находит папку, внутри которой лежит bin/java (на macOS это Contents/Home).
function findJavaHome(dir) {
  if (fs.existsSync(path.join(dir, 'bin', exe))) return dir;
  for (const n of fs.readdirSync(dir)) {
    const sub = path.join(dir, n);
    try { if (fs.statSync(sub).isDirectory()) { const r = findJavaHome(sub); if (r) return r; } } catch (_) {}
  }
  return null;
}

async function installJava(major, progress = () => {}) {
  if (major === 16) major = 17; // Temurin 16 не выпускается, 17 совместима
  const target = path.join(ensureDir(P.runtimes()), `jre-${major}`);
  const existing = findJavaHome(target.replace(/$/, '')) && fs.existsSync(target) ? findJavaHome(target) : null;
  if (existing) return path.join(existing, 'bin', exe);
  const win = process.platform === 'win32';
  const archive = path.join(ensureDir(P.cache()), `jre-${major}${win ? '.zip' : '.tar.gz'}`);
  progress({ stage: `Загрузка Java ${major}`, done: 0, total: 1 });
  await download(adoptiumUrl(major), archive);
  const tmp = target + '.tmp';
  fs.rmSync(tmp, { recursive: true, force: true });
  ensureDir(tmp);
  progress({ stage: `Установка Java ${major}`, done: 0, total: 1 });
  if (win) unzipJar(archive, tmp);
  else await new Promise((resolve, reject) => execFile('tar', ['-xzf', archive, '-C', tmp], (e) => (e ? reject(new Error('Не удалось распаковать Java: ' + e.message)) : resolve())));
  const home = findJavaHome(tmp);
  if (!home) { fs.rmSync(tmp, { recursive: true, force: true }); throw new Error('В архиве Java не найден bin/java'); }
  fs.rmSync(target, { recursive: true, force: true });
  fs.renameSync(home === tmp ? tmp : home, target);
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.rmSync(archive, { force: true });
  const javaPath = path.join(target, 'bin', exe);
  if (process.platform !== 'win32') { try { fs.chmodSync(javaPath, 0o755); } catch (_) {} }
  if (!(await probe(javaPath))) throw new Error('Скачанная Java не запускается');
  return javaPath;
}

// Найти подходящую Java или скачать её сами.
async function ensureJava(needMajor, userPath, progress) {
  if (userPath) return userPath;
  const j = pickJava(await findJava(), needMajor);
  if (j) return j.path;
  return installJava(needMajor, progress);
}

module.exports = { findJava, probe, requiredJava, pickJava, installJava, ensureJava, adoptiumUrl };
