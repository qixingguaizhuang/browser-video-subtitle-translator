"use strict";

const { contextBridge, ipcRenderer } = require("electron");

function subscribe(channel, callback) {
  const listener = (_event, data) => callback(data);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld("subtitleApp", {
  getSettings: () => ipcRenderer.invoke("app:get-settings"),
  saveSettings: (settings) => ipcRenderer.invoke("app:save-settings", settings),
  chooseModelDirectory: () => ipcRenderer.invoke("app:choose-model-directory"),
  openModelDirectory: () => ipcRenderer.invoke("app:open-model-directory"),
  openModelPage: (modelId) => ipcRenderer.invoke("app:open-model-page", modelId),
  navigate: (url) => ipcRenderer.invoke("browser:navigate", url),
  goBack: () => ipcRenderer.invoke("browser:history", "back"),
  goForward: () => ipcRenderer.invoke("browser:history", "forward"),
  reload: () => ipcRenderer.invoke("browser:reload"),
  startCapture: () => ipcRenderer.invoke("capture:start"),
  stopCapture: () => ipcRenderer.invoke("capture:stop"),
  showCaption: (text) => ipcRenderer.invoke("caption:show", text),
  clearCaption: () => ipcRenderer.invoke("caption:clear"),
  setCaptionStyle: (style) => ipcRenderer.invoke("caption:set-style", style),
  translateRemotely: (request) => ipcRenderer.invoke("translation:remote", request),
  onAudio: (callback) => subscribe("capture:audio", callback),
  onSeek: (callback) => subscribe("capture:seek", callback),
  onBrowserStatus: (callback) => subscribe("browser:status", callback),
  onCaptureStatus: (callback) => subscribe("capture:status", callback)
});
