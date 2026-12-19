'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('welcomeAPI', {
  close: (payload) => ipcRenderer.send('welcome:close', payload),
  chooseIdentity: (payload) => ipcRenderer.invoke('welcome:choose', payload)
});
