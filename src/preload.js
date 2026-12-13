const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  hasFfmpeg: () => ipcRenderer.invoke('has-ffmpeg'),
  config: () => ipcRenderer.invoke('config'),
  scan: (tab) => ipcRenderer.invoke('scan', tab),
  addFolder: (tab) => ipcRenderer.invoke('add-folder', tab),
  pathOf: (file) => webUtils.getPathForFile(file),
  dropFolders: (tab, paths) => ipcRenderer.invoke('drop-folders', tab, paths),
  setConfirmDelete: (value) => ipcRenderer.invoke('set-confirm-delete', value),
  removeFolder: (tab, folder) => ipcRenderer.invoke('remove-folder', tab, folder),
  trash: (files) => ipcRenderer.invoke('trash', files),
  reveal: (file) => ipcRenderer.invoke('reveal', file),
  drag: (files) => ipcRenderer.send('drag', files),
  thumb: (file) => ipcRenderer.invoke('thumb', file),
  proxy: (file) => ipcRenderer.invoke('proxy', file)
});
