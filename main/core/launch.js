'use strict';
// Сборка аргументов запуска и старт процесса Minecraft.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const crypto = require('crypto');
const { P, ensureDir, rulesAllow, osName } = require('./util');
const versions = require('./versions');
const { findJava, requiredJava, pickJava } = require('./java');
const { unzipJar } = require('./zip');

// Оптимизированные JVM-аргументы (Aikar-подобные, G1GC) в зависимости от объёма памяти и версии Java.
function optimizedJvmArgs(maxMb, javaMajor = 17) {
  const args = [
    '-XX:+UseG1GC', '-XX:+ParallelRefProcEnabled', '-XX:MaxGCPauseMillis=200',
    '-XX:+UnlockExperimentalVMOptions', '-XX:+DisableExplicitGC', '-XX:+AlwaysPreTouch',
    '-XX:G1HeapWastePercent=5', '-XX:G1MixedGCCountTarget=4', '-XX:InitiatingHeapOccupancyPercent=15',
    '-XX:G1MixedGCLiveThresholdPercent=90', '-XX:G1RSetUpdatingPauseTimePercent=5',
    '-XX:SurvivorRatio=32', '-XX:+PerfDisableSharedMem', '-XX:MaxTenuringThreshold=1',
  ];
  if (maxMb >= 12288) args.push('-XX:G1NewSizePercent=40', '-XX:G1MaxNewSizePercent=50', '-XX:G1HeapRegionSize=16M', '-XX:G1ReservePercent=15');
  else args.push('-XX:G1NewSizePercent=30', '-XX:G1MaxNewSizePercent=40', '-XX:G1HeapRegionSize=8M', '-XX:G1ReservePercent=20');
  if (javaMajor <= 8) return args.filter(a => !a.includes('G1RSetUpdating'));
  return args;
}

function offlineUuid(name) {
  const h = crypto.createHash('md5').update('OfflinePlayer:' + name).digest();
  h[6] = (h[6] & 0x0f) | 0x30;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

function subst(str, vars) {
  return String(str).replace(/\$\{([^}]+)\}/g, (_, k) => (k in vars ? vars[k] : `\${${k}}`));
}

function flattenArgs(list, vars, features) {
  const out = [];
  for (const a of list || []) {
    if (typeof a === 'string') { out.push(subst(a, vars)); continue; }
    if (a.rules && !rulesAllow(a.rules, features)) continue;
    const v = Array.isArray(a.value) ? a.value : [a.value];
    for (const x of v) out.push(subst(x, vars));
  }
  return out;
}

function extractNatives(json, nativesDir) {
  ensureDir(nativesDir);
  const AdmZipLike = null; // распаковка делается системными средствами ниже
  for (const lib of json.libraries) {
    for (const f of versions.libraryFiles(lib)) {
      if (!f.native) continue;
      const jar = path.join(P.libraries(), f.path);
      if (!fs.existsSync(jar)) continue;
      try { unzipJar(jar, nativesDir, (lib.extract && lib.extract.exclude) || []); } catch (_) {}
    }
  }
  return AdmZipLike;
}

function buildClasspath(json, versionId) {
  const cp = [];
  const seen = new Set();
  for (const lib of json.libraries) {
    for (const f of versions.libraryFiles(lib)) {
      if (f.native) continue;
      const p = path.join(P.libraries(), f.path);
      if (!seen.has(p)) { seen.add(p); cp.push(p); }
    }
  }
  const jarId = json.jar || json.inheritsFrom || versionId;
  cp.push(path.join(P.versions(), jarId, `${jarId}.jar`));
  return cp;
}

// "host", "host:25565" или {host, port} -> {host, port} либо null. Допускаются только безопасные символы.
function parseJoin(j) {
  if (!j) return null;
  let host, port = 25565;
  if (typeof j === 'string') {
    const m = /^(\[[0-9a-f:]+\]|[^\s:]+)(?::(\d{1,5}))?$/i.exec(j.trim());
    if (!m) return null;
    host = m[1]; if (m[2]) port = Number(m[2]);
  } else { host = String(j.host || ''); port = Number(j.port) || 25565; }
  if (!/^[\w.\-\[\]:]{1,253}$/.test(host) || host.startsWith('-') || port < 1 || port > 65535) return null;
  return { host, port };
}

/**
 * @param profile {id,name,mc,loader,loaderVersion,versionId,gameDir,ram,javaPath,jvmArgs,optimized,width,height,fullscreen}
 * @param account {name, uuid?, accessToken?, userType?}
 */
async function buildLaunch(profile, account, settings = {}) {
  const versionId = profile.versionId || profile.mc;
  const json = await versions.resolveVersion(versionId);
  const gameDir = ensureDir(profile.gameDir || path.join(P.profiles(), profile.id));
  const nativesDir = path.join(P.versions(), versionId, 'natives');
  extractNatives(json, nativesDir);

  // Java
  let javaPath = profile.javaPath || settings.javaPath;
  let javaMajor;
  const need = requiredJava(json, profile.mc);
  if (!javaPath) {
    const found = await findJava();
    const j = pickJava(found, need);
    if (!j) throw new Error(`Не найдена Java ${need}. Нажмите «ИГРАТЬ» ещё раз: лаунчер скачает её сам.`);
    javaPath = j.path; javaMajor = j.major;
  } else {
    javaMajor = need;
  }

  const cp = buildClasspath(json, versionId).join(path.delimiter);
  const name = (account && account.name) || 'Player';
  const vars = {
    auth_player_name: name,
    version_name: versionId,
    game_directory: gameDir,
    assets_root: P.assets(),
    assets_index_name: json.assetIndex ? json.assetIndex.id : json.assets,
    auth_uuid: (account && account.uuid) || offlineUuid(name),
    auth_access_token: (account && account.accessToken) || '0',
    clientid: '', auth_xuid: '',
    user_type: (account && account.userType) || 'legacy',
    version_type: json.type || 'release',
    natives_directory: nativesDir,
    launcher_name: 'NEXORA', launcher_version: '1.9-beta',
    classpath: cp,
    library_directory: P.libraries(),
    classpath_separator: path.delimiter,
    resolution_width: String(profile.width || 1280),
    resolution_height: String(profile.height || 720),
    user_properties: '{}',
    game_assets: path.join(P.assets(), 'virtual', 'legacy'),
    auth_session: '0',
  };
  const join = parseJoin(profile.joinServer);
  const features = { has_custom_resolution: !!(profile.width && profile.height), is_demo_user: false };
  if (join) { features.is_quick_play_multiplayer = true; vars.quickPlayMultiplayer = `${join.host}:${join.port}`; }

  let jvm, game;
  if (json.arguments) {
    jvm = flattenArgs(json.arguments.jvm, vars, features);
    game = flattenArgs(json.arguments.game, vars, features);
  } else {
    jvm = ['-Djava.library.path=' + nativesDir, '-cp', cp];
    game = String(json.minecraftArguments || '').split(' ').filter(Boolean).map(a => subst(a, vars));
  }
  if (!jvm.some(a => a === '-cp' || a === '-classpath')) jvm.push('-cp', cp);
  if (!jvm.some(a => a.startsWith('-Djava.library.path'))) jvm.unshift('-Djava.library.path=' + nativesDir);

  if (join) {
    // 1.20+: --quickPlayMultiplayer приходит из правил версии; для старых версий добавляем --server/--port.
    const supportsQuickPlay = JSON.stringify((json.arguments && json.arguments.game) || []).includes('quickPlayMultiplayer');
    if (!supportsQuickPlay) game.push('--server', join.host, '--port', String(join.port));
  }
  if (profile.fullscreen) game.push('--fullscreen');

  const ram = Math.max(512, Number(profile.ram || settings.ram || 4096));
  const memArgs = [`-Xms${Math.min(ram, 1024)}M`, `-Xmx${ram}M`];
  const tuning = profile.optimized !== false ? optimizedJvmArgs(ram, javaMajor) : [];
  const custom = String(profile.jvmArgs || settings.jvmArgs || '').split(/\s+/).filter(Boolean);
  const threadArgs = profile.threads ? [`-XX:ActiveProcessorCount=${profile.threads}`, `-XX:ParallelGCThreads=${profile.threads}`] : [];

  const args = [...memArgs, ...tuning, ...threadArgs, ...custom, ...jvm, json.mainClass, ...game];
  return { javaPath, args, cwd: gameDir, mainClass: json.mainClass };
}

function launch(spec, { onLog, onExit } = {}) {
  const child = spawn(spec.javaPath, spec.args, { cwd: spec.cwd, stdio: ['ignore', 'pipe', 'pipe'], detached: false });
  let done = false; // и 'error', и 'close' могут сработать: учитываем выход один раз (иначе двойное время игры)
  const finish = (code) => { if (done) return; done = true; onExit && onExit(code); };
  child.stdout.on('data', d => onLog && onLog(String(d)));
  child.stderr.on('data', d => onLog && onLog(String(d)));
  child.on('close', (code) => finish(code));
  child.on('error', (e) => { onLog && onLog('Не удалось запустить Java: ' + e.message + '\n'); finish(-1); });
  return child;
}

module.exports = { parseJoin, buildLaunch, launch, optimizedJvmArgs, offlineUuid, unzipJar, buildClasspath };
