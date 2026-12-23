'use strict';

const { app, BrowserWindow, ipcMain, clipboard, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { randomKey, KEY_RE } = require('./lib/protocol');
const { Tunnel } = require('./lib/tunnel');

let win = null;
let tunnel = null;

const dataDir = () => app.getPath('userData');
const identityFile = () => path.join(dataDir(), 'identity.json');
const settingsFile = () => path.join(dataDir(), 'settings.json');

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return fallback; }
}
function writeJson(file, obj) {
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(obj, null, 2)); } catch (_) {}
}

function getIdentity() {
  let id = readJson(identityFile(), null);
  if (!id || !KEY_RE.test(id.key || '')) {
    id = { key: randomKey(), createdAt: Date.now() };
    writeJson(identityFile(), id);
  }
  return id;
}

function getSettings() {
  const s = readJson(settingsFile(), {});
  return {
    host: s.host || 'scmc-data.83166954.workers.dev',
    port: (s.port && Number(s.port) !== 7000) ? Number(s.port) : 443,
    localPort: Number(s.localPort) || 25565,
  };
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function buildTunnel() {
  const s = getSettings();
  const id = getIdentity();
  tunnel = new Tunnel({
    host: s.host,
    port: s.port,
    idKey: id.key,
    localPort: s.localPort,
    onState: (st) => send('tunnel:state', st),
    onLog: (line) => send('tunnel:log', line),
  });
  return tunnel;
}

function createWindow() {
  win = new BrowserWindow({
    width: 980, height: 720, minWidth: 780, minHeight: 600,
    backgroundColor: '#07080d',
    autoHideMenuBar: true,
    title: 'SCMC 隧道',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.on('closed', () => { win = null; });
}

app.whenReady().then(() => {
  createWindow();

  ipcMain.handle('boot', () => ({
    identity: getIdentity(),
    settings: getSettings(),
    version: app.getVersion(),
  }));

  ipcMain.handle('settings:save', (_e, s) => {
    writeJson(settingsFile(), {
      host: String(s.host || '').trim(),
      port: Number(s.port) || 443,
      localPort: Number(s.localPort) || 25565,
    });
    return getSettings();
  });

  ipcMain.handle('identity:regen', () => {
    const id = { key: randomKey(), createdAt: Date.now() };
    writeJson(identityFile(), id);
    return id;
  });

  ipcMain.handle('tunnel:start', () => {
    if (!tunnel) buildTunnel();
    const s = getSettings();
    if (!s.host) return { ok: false, error: '还没填 Worker 地址' };
    if (tunnel.state.status === 'online' || tunnel.state.status === 'connecting') {
      return { ok: true, state: tunnel.snapshot() };
    }
    tunnel.host = s.host; tunnel.port = s.port; tunnel.localPort = s.localPort;
    tunnel.start();
    return { ok: true, state: tunnel.snapshot() };
  });

  ipcMain.handle('tunnel:stop', () => {
    if (tunnel) tunnel.stop();
    return { ok: true };
  });

  ipcMain.handle('clipboard:write', (_e, text) => { clipboard.writeText(String(text)); return true; });

  ipcMain.handle('open:url', (_e, url) => { shell.openExternal(url); return true; });

  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => { if (tunnel) tunnel.stop(); });

// 防止多开抢同一个身份证
if (!app.requestSingleInstanceLock()) app.quit();
else app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
