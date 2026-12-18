"use strict";

const api = globalThis.browser ?? globalThis.chrome;
const fields = ["sourceLanguage", "targetLanguage"];
const defaults = { sourceLanguage: "auto", targetLanguage: "zho_Hans" };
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

function queryTabs() {
  return new Promise((resolve, reject) => {
    api.tabs.query({}, (tabs) => {
      const error = api.runtime.lastError;
      if (error) reject(new Error(error.message));
      else resolve(tabs);
    });
  });
}

function createTab(properties) {
  return new Promise((resolve, reject) => {
    api.tabs.create(properties, (tab) => {
      const error = api.runtime.lastError;
      if (error) reject(new Error(error.message));
      else resolve(tab);
    });
  });
}

function waitForTab(tabId) {
  return new Promise((resolve, reject) => {
    let finished = false;
    const finish = (error) => {
      if (finished) return;
      finished = true;
      api.tabs.onUpdated.removeListener(onUpdated);
      if (error) reject(error);
      else resolve();
    };
    const onUpdated = (updatedTabId, changeInfo) => {
      if (updatedTabId === tabId && changeInfo.status === "complete") finish();
    };

    api.tabs.onUpdated.addListener(onUpdated);
    api.tabs.get(tabId, (tab) => {
      const error = api.runtime.lastError;
      if (error) finish(new Error(error.message));
      else if (tab.status === "complete") finish();
    });
  });
}

async function ensureEngineTab() {
  const engineUrl = api.runtime.getURL("engine.html");
  const tabs = await queryTabs();
  if (tabs.some((tab) => tab.url === engineUrl)) return;
  const tab = await createTab({ url: engineUrl, active: false });
  await waitForTab(tab.id);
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

function readSettings() {
  return Object.fromEntries(fields.map((id) => [id, document.getElementById(id).value]));
}

document.getElementById("start").addEventListener("click", async () => {
  try {
    const settings = readSettings();
    await storageSet({ settings });
    status.textContent = "Preparing the local models…";
    await ensureEngineTab();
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
