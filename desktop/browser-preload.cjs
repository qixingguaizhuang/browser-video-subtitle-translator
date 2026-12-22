"use strict";

const { ipcRenderer } = require("electron");

const MAX_AUDIO_BASE64_CHARS = 15_000_000;

window.addEventListener("message", (event) => {
  if (event.source !== window || event.data?.source !== "subtitle-desktop-capture") {
    return;
  }

  const { type, epoch, audio, mimeType, message } = event.data;
  if (!Number.isSafeInteger(epoch)) {
    return;
  }

  if (type === "audio" && typeof audio === "string" && audio.length <= MAX_AUDIO_BASE64_CHARS) {
    ipcRenderer.send("browser:capture-event", { type, epoch, audio, mimeType });
  } else if (type === "seek") {
    ipcRenderer.send("browser:capture-event", { type, epoch });
  } else if (type === "error" && typeof message === "string") {
    ipcRenderer.send("browser:capture-event", { type, epoch, message: message.slice(0, 300) });
  }
});
