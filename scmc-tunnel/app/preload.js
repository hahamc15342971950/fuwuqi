'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('scmc', {
  boot: () => ipcRenderer.invoke('boot'),
  saveSettings: (s) => ipcRenderer.invoke('settings:save', s),
  regenIdentity: () => ipcRenderer.invoke('identity:regen'),
  start: () => ipcRenderer.invoke('tunnel:start'),
  stop: () => ipcRenderer.invoke('tunnel:stop'),
  copy: (t) => ipcRenderer.invoke('clipboard:write', t),
  openUrl: (u) => ipcRenderer.invoke('open:url', u),
  onState: (fn) => ipcRenderer.on('tunnel:state', (_e, s) => fn(s)),
  onLog: (fn) => ipcRenderer.on('tunnel:log', (_e, l) => fn(l)),
});
