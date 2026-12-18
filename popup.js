"use strict";

const api = globalThis.browser ?? globalThis.chrome;
const defaults = {
  baseUrl: "https://api.openai.com/v1",
  apiKey: "",
  transcriptionModel: "gpt-4o-mini-transcribe",
  translationModel: "gpt-4o-mini",
  targetLanguage: "Chinese"
};
const fields = ["baseUrl", "apiKey", "transcriptionModel", "translationModel", "targetLanguage"];
const status = document.getElementById("status");

function storageGet(keys) {
  return new Promise((resolve, reject) => {
    api.storage.local.get(keys, (result) => {
      const error = api.runtime.lastError;
      if (error) reject(new Error(error.message));
      else resolve(result);
    });
  });
}

function storageSet(values) {
  return new Promise((resolve, reject) => {
    api.storage.local.set(values, () => {
      const error = api.runtime.lastError;
      if (error) reject(new Error(error.message));
      else resolve();
    });
  });
}

function queryActiveTab() {
  return new Promise((resolve, reject) => {
    api.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const error = api.runtime.lastError;
      if (error) reject(new Error(error.message));
      else if (!tabs[0]?.id) reject(new Error("No active browser tab was found."));
      else resolve(tabs[0]);
    });
  });
}

function sendToTab(tabId, message) {
  return new Promise((resolve, reject) => {
    api.tabs.sendMessage(tabId, message, (response) => {
      const error = api.runtime.lastError;
      if (error) reject(new Error("This page cannot be controlled by the extension. Try a regular web page."));
      else resolve(response);
    });
  });
}

function readForm() {
  return Object.fromEntries(fields.map((id) => [id, document.getElementById(id).value.trim()]));
}

async function saveSettings() {
  const settings = readForm();
  if (!settings.baseUrl || !settings.apiKey || !settings.transcriptionModel ||
      !settings.translationModel || !settings.targetLanguage) {
    throw new Error("Fill in all settings before saving.");
  }
  await storageSet({ settings });
  return settings;
}

document.getElementById("save").addEventListener("click", async () => {
  try {
    await saveSettings();
    status.textContent = "Settings saved in this browser.";
  } catch (error) {
    status.textContent = error.message;
  }
});

document.getElementById("start").addEventListener("click", async () => {
  try {
    const settings = await saveSettings();
    const tab = await queryActiveTab();
    const response = await sendToTab(tab.id, { type: "start-subtitles", settings });
    status.textContent = response?.ok ? response.message : (response?.error ?? "Could not start subtitles.");
  } catch (error) {
    status.textContent = error.message;
  }
});

document.getElementById("stop").addEventListener("click", async () => {
  try {
    const tab = await queryActiveTab();
    const response = await sendToTab(tab.id, { type: "stop-subtitles" });
    status.textContent = response?.ok ? "Subtitles stopped." : (response?.error ?? "Could not stop subtitles.");
  } catch (error) {
    status.textContent = error.message;
  }
});

storageGet(["settings"])
  .then(({ settings }) => {
    const values = { ...defaults, ...settings };
    for (const id of fields) document.getElementById(id).value = values[id];
  })
  .catch((error) => {
    status.textContent = `Could not load settings: ${error.message}`;
  });
