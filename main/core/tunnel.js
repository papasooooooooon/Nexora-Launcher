'use strict';
// Доступ к вашему серверу аккаунтов через интернет без роутера и VPN: Cloudflare Quick Tunnel (программа cloudflared, официальная,
// скачивается с GitHub при первом включении). Адрес вида https://xxxx.trycloudflare.com меняется при каждом включении.
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { P, ensureDir, download } = require('./util');

const URL_RE = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i;
const BASE = 'https://github.com/cloudflare/cloudflared/releases/latest/download/';

function assetName(platform = process.platform, arch = process.arch) {
  const a = arch === 'arm64' ? 'arm64' : 'amd64';
  if (platform === 'win32') return 'cloudflared-windows-' + (arch === 'ia32' ? '386' : 'amd64') + '.exe';
  if (platform === 'darwin') return `cloudflared-darwin-${a}.tgz`;
  return `cloudflared-linux-${a}`;
}

let state = { state: 'off', url: '', error: '' };
let child = null;
let timer = null;
const info = () => ({ ...state });
const set = (s, url = '', error = '') => { state = { state: s, url, error }; };

async function ensureBinary(dl = download) {
  const name = assetName();
  const dir = ensureDir(path.join(P.root(), 'tools'));
  const bin = path.join(dir, process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared');
  if (fs.existsSync(bin) && fs.statSync(bin).size > 1e6) return bin;
  if (name.endsWith('.tgz')) {
    const tgz = path.join(dir, name);
    await dl(BASE + name, tgz);
    await new Promise((res, rej) => execFile('tar', ['-xzf', tgz, '-C', dir], (e) => (e ? rej(new Error('Не удалось распаковать cloudflared')) : res())));
    fs.rmSync(tgz, { force: true });
  } else {
    await dl(BASE + name, bin);
  }
  if (process.platform !== 'win32') fs.chmodSync(bin, 0o755);
  return bin;
}

// opts: { spawnFn, binPath, timeoutMs, dl } — для тестов
async function start(localPort, opts = {}) {
  if (state.state === 'on' || state.state === 'starting' || state.state === 'downloading') return info();
  const spawnFn = opts.spawnFn || spawn;
  try {
    set('downloading');
    const bin = opts.binPath || (await ensureBinary(opts.dl));
    set('starting');
    child = spawnFn(bin, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${localPort}`], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  } catch (e) { set('error', '', 'Не удалось подготовить доступ через интернет: ' + e.message); return info(); }

  return new Promise((resolve) => {
    const finish = () => resolve(info());
    const onData = (chunk) => {
      const m = URL_RE.exec(String(chunk));
      if (m && state.state === 'starting') { clearTimeout(timer); set('on', m[0]); finish(); }
    };
    child.stdout && child.stdout.on('data', onData);
    child.stderr && child.stderr.on('data', onData);
    child.on('error', (e) => { clearTimeout(timer); set('error', '', 'Не удалось запустить cloudflared: ' + e.message); child = null; finish(); });
    child.on('exit', (code) => {
      clearTimeout(timer);
      if (state.state !== 'off') set(state.state === 'on' ? 'off' : 'error', '', state.state === 'on' ? '' : `Туннель завершился (код ${code}). Проверьте интернет или антивирус.`);
      child = null; finish();
    });
    timer = setTimeout(() => { if (state.state === 'starting') { stop(); set('error', '', 'Cloudflare не выдал адрес за отведённое время. Проверьте интернет и повторите.'); finish(); } }, opts.timeoutMs || 45000);
  });
}

function stop() {
  clearTimeout(timer);
  const c = child; child = null;
  set('off');
  if (c) { try { c.kill(); } catch (_) { /* уже завершён */ } }
  return info();
}

module.exports = { start, stop, info, assetName, URL_RE };
