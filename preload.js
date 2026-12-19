'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('petAPI', {
  dragStart: (offset) => ipcRenderer.send('drag:start', offset),
  dragEnd: () => ipcRenderer.send('drag:end'),
  hover: (inside) => ipcRenderer.send('hover', inside),
  menu: () => ipcRenderer.send('menu'),
  setSkin: (file) => ipcRenderer.invoke('skin:set', webUtils.getPathForFile(file)),
  getOutfits: () => ipcRenderer.invoke('outfits:get'),
  saveOutfit: (id) => ipcRenderer.send('outfit:save', id),
  onOutfits: (cb) => ipcRenderer.on('outfits', (_e, data) => cb(data)),
  onOutfit: (cb) => ipcRenderer.on('outfit', (_e, data) => cb(data)),
  onFrameNext: (cb) => ipcRenderer.on('frame:next', () => cb()),
  onPosePlay: (cb) => ipcRenderer.on('pose:play', (_e, id) => cb(id)),
  onSingPlay: (cb) => ipcRenderer.on('sing:play', () => cb()),
  onSleepPlay: (cb) => ipcRenderer.on('sleep:play', () => cb()),
  onListenPlay: (cb) => ipcRenderer.on('listen:play', () => cb()),
  onDancePlay: (cb) => ipcRenderer.on('dance:play', () => cb()),
  onCursor: (cb) => ipcRenderer.on('cursor', (_e, data) => cb(data)),
  onMotion: (cb) => ipcRenderer.on('motion', (_e, data) => cb(data)),
  onConfig: (cb) => ipcRenderer.on('config', (_e, data) => cb(data)),
  onSay: (cb) => ipcRenderer.on('say', () => cb()),
  onRemind: (cb) => ipcRenderer.on('remind', (_e, text) => cb(text)),
  onChatOpen: (cb) => ipcRenderer.on('chat:open', () => cb()),
  onChatClose: (cb) => ipcRenderer.on('chat:close', () => cb()),
  onChatAct: (cb) => ipcRenderer.on('chat:act', (_e, kind) => cb(kind)),
  closeChat: () => ipcRenderer.send('chat:close')
});
